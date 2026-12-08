-- ============================================================================
-- Cuadralo Insights ("Oportunidades de crecimiento")
-- Business Intelligence & Growth Strategy Persistence, Deduplication & RLS
--
-- Safeguards:
--   - Strict multi-tenant isolation + manager-only access (owner/admin) via
--     private.can_manage_business(business_id). Employees are blocked at DB layer.
--   - Least-privilege table grants (no TRUNCATE, TRIGGER, or REFERENCES).
--   - Deterministic deduplication via UNIQUE (business_id, fingerprint) while
--     preserving completed and dismissed history.
--   - Periodic run logging (business_insight_runs) for caching and cost control.
-- ============================================================================

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_business(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.business_insights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  fingerprint text NOT NULL CHECK (length(trim(fingerprint)) BETWEEN 3 AND 160),
  category text NOT NULL CHECK (category IN ('sales', 'inventory', 'profitability', 'expenses')),
  insight_type text NOT NULL CHECK (
    insight_type IN (
      'sales_growth',
      'pricing_margin',
      'low_rotation',
      'expense_reduction',
      'cross_sell_promo',
      'strategic_restock',
      'demand_trend',
      'loss_prevention'
    )
  ),
  priority text NOT NULL CHECK (priority IN ('high', 'medium', 'low')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'dismissed')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 240),
  finding text NOT NULL CHECK (length(trim(finding)) BETWEEN 3 AND 1200),
  strategy text NOT NULL CHECK (length(trim(strategy)) BETWEEN 3 AND 1600),
  period_label text NOT NULL CHECK (length(trim(period_label)) BETWEEN 2 AND 120),
  period_start date NOT NULL,
  period_end date NOT NULL,
  impact_amount numeric(14,2) CHECK (impact_amount IS NULL OR impact_amount >= 0),
  impact_label text,
  currency text NOT NULL DEFAULT 'DOP' CHECK (length(trim(currency)) BETWEEN 3 AND 10),
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_context_prompt text NOT NULL CHECK (length(trim(ai_context_prompt)) BETWEEN 10 AND 4000),
  ai_enriched boolean NOT NULL DEFAULT false,
  language text NOT NULL DEFAULT 'es' CHECK (language IN ('es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht')),
  generated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '12 hours'),
  completed_at timestamptz,
  dismissed_at timestamptz,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_insights_period_valid CHECK (period_end >= period_start)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_business_insights_business_fingerprint
  ON public.business_insights (business_id, fingerprint);

CREATE INDEX IF NOT EXISTS idx_business_insights_business_status_priority
  ON public.business_insights (business_id, status, priority, generated_at DESC);

CREATE TABLE IF NOT EXISTS public.business_insight_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  trigger_source text NOT NULL DEFAULT 'auto' CHECK (trigger_source IN ('auto', 'manual')),
  language text NOT NULL DEFAULT 'es' CHECK (language IN ('es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht')),
  data_sufficiency text NOT NULL DEFAULT 'sufficient' CHECK (data_sufficiency IN ('sufficient', 'limited', 'insufficient')),
  insights_generated integer NOT NULL DEFAULT 0 CHECK (insights_generated >= 0),
  ai_enriched boolean NOT NULL DEFAULT false,
  data_signature text CHECK (data_signature IS NULL OR length(data_signature) <= 240),
  tokens_used integer NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_insight_runs_business_created
  ON public.business_insight_runs (business_id, created_at DESC);

-- Updated-at trigger
CREATE OR REPLACE FUNCTION public.touch_business_insights_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_business_insights_updated_at ON public.business_insights;
CREATE TRIGGER trg_business_insights_updated_at
  BEFORE UPDATE ON public.business_insights
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_business_insights_updated_at();

-- Explicit least-privilege table grants
REVOKE ALL ON TABLE public.business_insights FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.business_insights TO authenticated;

REVOKE ALL ON TABLE public.business_insight_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.business_insight_runs TO authenticated;

-- Strict Row-Level Security (owner & admin only, tenant isolated)
ALTER TABLE public.business_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_insight_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS business_insights_select_manager ON public.business_insights;
CREATE POLICY business_insights_select_manager ON public.business_insights
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS business_insights_insert_manager ON public.business_insights;
CREATE POLICY business_insights_insert_manager ON public.business_insights
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS business_insights_update_manager ON public.business_insights;
CREATE POLICY business_insights_update_manager ON public.business_insights
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS business_insights_delete_manager ON public.business_insights;
CREATE POLICY business_insights_delete_manager ON public.business_insights
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS business_insight_runs_select_manager ON public.business_insight_runs;
CREATE POLICY business_insight_runs_select_manager ON public.business_insight_runs
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS business_insight_runs_insert_manager ON public.business_insight_runs;
CREATE POLICY business_insight_runs_insert_manager ON public.business_insight_runs
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND (created_by IS NULL OR created_by = (SELECT auth.uid()))
    AND private.can_manage_business(business_id)
  );

-- Atomic sync RPC: upserts fresh active insights while preserving completed/dismissed history
CREATE OR REPLACE FUNCTION public.sync_business_insights(
  p_business_id uuid,
  p_insights jsonb,
  p_language text DEFAULT 'es',
  p_trigger_source text DEFAULT 'auto',
  p_data_sufficiency text DEFAULT 'sufficient',
  p_ai_enriched boolean DEFAULT false,
  p_data_signature text DEFAULT NULL,
  p_tokens_used integer DEFAULT 0
)
RETURNS SETOF public.business_insights
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_fingerprints text[] := ARRAY[]::text[];
  v_count integer := 0;
  v_lang text := CASE WHEN p_language IN ('es','en','pt','fr','it','de','nl','ht') THEN p_language ELSE 'es' END;
  v_source text := CASE WHEN p_trigger_source IN ('auto','manual') THEN p_trigger_source ELSE 'auto' END;
  v_suff text := CASE WHEN p_data_sufficiency IN ('sufficient','limited','insufficient') THEN p_data_sufficiency ELSE 'sufficient' END;
BEGIN
  IF v_uid IS NULL OR NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'Forbidden: manager role required for business insights' USING ERRCODE = '42501';
  END IF;

  -- Serialize concurrent syncs for the same business to prevent duplicate runs or race conditions
  PERFORM pg_advisory_xact_lock(hashtext('business_insights:' || p_business_id::text));

  IF p_insights IS NOT NULL AND jsonb_typeof(p_insights) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_insights)
    LOOP
      v_fingerprints := array_append(v_fingerprints, v_item->>'fingerprint');
      v_count := v_count + 1;

      INSERT INTO public.business_insights (
        business_id,
        fingerprint,
        category,
        insight_type,
        priority,
        status,
        title,
        finding,
        strategy,
        period_label,
        period_start,
        period_end,
        impact_amount,
        impact_label,
        currency,
        metrics,
        ai_context_prompt,
        ai_enriched,
        language,
        generated_at,
        expires_at,
        updated_by
      )
      VALUES (
        p_business_id,
        v_item->>'fingerprint',
        v_item->>'category',
        v_item->>'insight_type',
        v_item->>'priority',
        'active',
        v_item->>'title',
        v_item->>'finding',
        v_item->>'strategy',
        v_item->>'period_label',
        (v_item->>'period_start')::date,
        (v_item->>'period_end')::date,
        CASE WHEN v_item ? 'impact_amount' AND v_item->>'impact_amount' IS NOT NULL THEN (v_item->>'impact_amount')::numeric(14,2) ELSE NULL END,
        NULLIF(v_item->>'impact_label', ''),
        COALESCE(NULLIF(v_item->>'currency', ''), 'DOP'),
        COALESCE(v_item->'metrics', '{}'::jsonb),
        v_item->>'ai_context_prompt',
        COALESCE((v_item->>'ai_enriched')::boolean, p_ai_enriched),
        v_lang,
        now(),
        now() + interval '12 hours',
        v_uid
      )
      ON CONFLICT (business_id, fingerprint)
      DO UPDATE SET
        category = EXCLUDED.category,
        insight_type = EXCLUDED.insight_type,
        priority = EXCLUDED.priority,
        title = EXCLUDED.title,
        finding = EXCLUDED.finding,
        strategy = EXCLUDED.strategy,
        period_label = EXCLUDED.period_label,
        period_start = EXCLUDED.period_start,
        period_end = EXCLUDED.period_end,
        impact_amount = EXCLUDED.impact_amount,
        impact_label = EXCLUDED.impact_label,
        currency = EXCLUDED.currency,
        metrics = EXCLUDED.metrics,
        ai_context_prompt = EXCLUDED.ai_context_prompt,
        ai_enriched = EXCLUDED.ai_enriched,
        language = EXCLUDED.language,
        generated_at = now(),
        expires_at = now() + interval '12 hours',
        updated_by = v_uid
      WHERE public.business_insights.status = 'active';
    END LOOP;
  END IF;

  -- Remove stale active insights that are no longer triggered by current business data,
  -- while strictly preserving completed and dismissed history rows.
  DELETE FROM public.business_insights
  WHERE business_id = p_business_id
    AND status = 'active'
    AND (cardinality(v_fingerprints) = 0 OR NOT (fingerprint = ANY(v_fingerprints)));

  INSERT INTO public.business_insight_runs (
    business_id,
    trigger_source,
    language,
    data_sufficiency,
    insights_generated,
    ai_enriched,
    data_signature,
    tokens_used,
    created_by
  )
  VALUES (
    p_business_id,
    v_source,
    v_lang,
    v_suff,
    v_count,
    p_ai_enriched,
    NULLIF(left(trim(COALESCE(p_data_signature, '')), 240), ''),
    GREATEST(0, COALESCE(p_tokens_used, 0)),
    v_uid
  );

  RETURN QUERY
  SELECT *
  FROM public.business_insights
  WHERE business_id = p_business_id
  ORDER BY
    CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END,
    CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
    generated_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_business_insights(uuid, jsonb, text, text, text, boolean, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_business_insights(uuid, jsonb, text, text, text, boolean, text, integer) TO authenticated;
