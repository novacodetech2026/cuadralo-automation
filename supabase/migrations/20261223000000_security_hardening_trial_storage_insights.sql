-- ============================================================================
-- Security Hardening: Trial Notifications, Storage RBAC & Insights search_path
--
-- Scope (exclusively points 1–4):
--   1. public.sync_trial_notifications(uuid):
--        Keep non-member/unauthenticated rejection (42501), and return no-op
--        JSON ({ emitted: 'none', notificationId: null }) without error when
--        called by a non-owner member (employee/admin), so employees never see
--        errors and cannot mutate subscription status or emit owner alerts.
--   2. private.storage_path_belongs_to_manager(text) + storage.objects RLS:
--        Confirm USAGE on schema private for authenticated, grant EXECUTE only
--        to authenticated (revoked from PUBLIC and anon), and harden policies:
--        - expense-receipts: SELECT/INSERT/UPDATE/DELETE owner & admin only.
--        - product-images:   SELECT all members; INSERT/UPDATE/DELETE owner & admin only.
--        - ai-attachments:   SELECT/INSERT/UPDATE/DELETE all members (unchanged).
--   3. public.sync_business_insights(...):
--        Lock search_path to pg_catalog, pg_temp with fully qualified calls,
--        preserving exact signature, permissions, and behavior.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.sync_trial_notifications(p_business_id uuid)
--    App callers verified:
--      - src/repositories/subscriptionRepository.ts -> syncTrialNotifications()
--      - src/store/CuadraloContext.tsx (invoked when role === 'owner')
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_trial_notifications(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_sub public.business_subscriptions%ROWTYPE;
  v_plan_name text := 'Cuadralo';
  v_now timestamptz := pg_catalog.now();
  v_seconds_left double precision;
  v_date_tag text;
  v_emitted text := 'none';
  v_notif_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  -- Non-owner members (employees/admins) exit silently without mutating state
  -- or emitting owner-only trial alerts.
  IF NOT private.is_business_owner(p_business_id) THEN
    RETURN pg_catalog.jsonb_build_object(
      'emitted', 'none',
      'notificationId', NULL
    );
  END IF;

  SELECT *
  INTO v_sub
  FROM public.business_subscriptions bs
  WHERE bs.business_id = p_business_id;

  IF NOT FOUND OR v_sub.access_mode <> 'standard' OR v_sub.trial_ends_at IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('emitted', 'none', 'notificationId', NULL);
  END IF;

  IF v_sub.status NOT IN ('trialing', 'expired') THEN
    RETURN pg_catalog.jsonb_build_object('emitted', 'none', 'notificationId', NULL);
  END IF;

  IF v_sub.plan_id IS NOT NULL THEN
    SELECT sp.name INTO v_plan_name FROM public.subscription_plans sp WHERE sp.id = v_sub.plan_id;
  END IF;

  v_date_tag := pg_catalog.to_char(v_sub.trial_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  v_seconds_left := EXTRACT(EPOCH FROM (v_sub.trial_ends_at - v_now));

  IF v_seconds_left <= 0 THEN
    -- Also synchronize stored status from trialing -> expired when server clock has passed trial_ends_at
    IF v_sub.status = 'trialing' THEN
      UPDATE public.business_subscriptions
      SET status = 'expired', updated_at = v_now
      WHERE id = v_sub.id AND status = 'trialing';

      INSERT INTO public.subscription_events (
        business_id, actor_user_id, event_type, from_status, to_status, metadata
      )
      VALUES (
        p_business_id, v_user_id, 'trial_expired_noticed', 'trialing', 'expired',
        pg_catalog.jsonb_build_object('trialEndsAt', v_sub.trial_ends_at)
      );
    END IF;

    v_notif_id := private.emit_notification(
      p_business_id,
      v_user_id,
      'subscription_expired',
      'subscription',
      'owner_only',
      'Período de prueba finalizado',
      'Tu período de prueba ha finalizado. Activa una suscripción para continuar utilizando Cuadralo. Todos los datos de tu negocio están seguros.',
      NULL,
      'subscription',
      v_sub.id,
      true,
      'trial_expired:' || v_sub.id::text || ':' || v_date_tag,
      pg_catalog.jsonb_build_object(
        'kind', 'trial_expired',
        'planName', v_plan_name,
        'trialEndsAt', v_sub.trial_ends_at
      )
    );
    v_emitted := CASE WHEN v_notif_id IS NOT NULL THEN 'trial_expired' ELSE 'already_notified' END;

  ELSIF v_seconds_left <= 86400 THEN
    v_notif_id := private.emit_notification(
      p_business_id,
      v_user_id,
      'subscription_renewal_upcoming',
      'subscription',
      'owner_only',
      'Tu prueba gratuita termina mañana',
      'Queda 1 día de tu prueba gratuita del plan ' || COALESCE(v_plan_name, 'Cuadralo') || '. Todos los datos de tu negocio se conservarán al finalizar.',
      NULL,
      'subscription',
      v_sub.id,
      false,
      'trial_ending_1d:' || v_sub.id::text || ':' || v_date_tag,
      pg_catalog.jsonb_build_object(
        'kind', 'trial_ending_1d',
        'daysRemaining', 1,
        'planName', v_plan_name,
        'trialEndsAt', v_sub.trial_ends_at
      )
    );
    v_emitted := CASE WHEN v_notif_id IS NOT NULL THEN 'trial_ending_1d' ELSE 'already_notified' END;

  ELSIF v_seconds_left <= 259200 THEN
    v_notif_id := private.emit_notification(
      p_business_id,
      v_user_id,
      'subscription_renewal_upcoming',
      'subscription',
      'owner_only',
      'Tu prueba gratuita termina en 3 días',
      'Quedan pocos días de tu prueba gratuita del plan ' || COALESCE(v_plan_name, 'Cuadralo') || '. Revisa tu plan en Configuración → Suscripción.',
      NULL,
      'subscription',
      v_sub.id,
      false,
      'trial_ending_3d:' || v_sub.id::text || ':' || v_date_tag,
      pg_catalog.jsonb_build_object(
        'kind', 'trial_ending_3d',
        'daysRemaining', GREATEST(2, pg_catalog.ceil(v_seconds_left / 86400.0)::integer),
        'planName', v_plan_name,
        'trialEndsAt', v_sub.trial_ends_at
      )
    );
    v_emitted := CASE WHEN v_notif_id IS NOT NULL THEN 'trial_ending_3d' ELSE 'already_notified' END;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'emitted', v_emitted,
    'notificationId', v_notif_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_trial_notifications(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_trial_notifications(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. private.storage_path_belongs_to_manager(object_name text) & Storage RLS
--    - Confirm USAGE on schema private for authenticated.
--    - Revoke EXECUTE on helper from PUBLIC and anon; grant to authenticated.
--    - Restrict expense-receipts (all ops) & product-images (write/delete ops)
--      to managers (owner/admin), keep product-images SELECT for all members,
--      and preserve ai-attachments behavior for all members.
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.storage_path_belongs_to_manager(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_folders text[];
  v_prefix text;
  v_business_id uuid;
BEGIN
  IF auth.uid() IS NULL OR object_name IS NULL THEN
    RETURN false;
  END IF;

  v_folders := storage.foldername(object_name);
  IF v_folders IS NULL OR '..' = ANY(v_folders) THEN
    RETURN false;
  END IF;

  v_prefix := v_folders[1];
  IF v_prefix IS NULL OR v_prefix !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN false;
  END IF;

  v_business_id := v_prefix::uuid;
  RETURN private.can_manage_business(v_business_id);
END;
$$;

REVOKE ALL ON FUNCTION private.storage_path_belongs_to_manager(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.storage_path_belongs_to_manager(text) TO authenticated;

DROP POLICY IF EXISTS cuadralo_storage_select ON storage.objects;
CREATE POLICY cuadralo_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    (
      bucket_id IN ('product-images', 'ai-attachments')
      AND public.storage_path_belongs_to_member(name)
    )
    OR (
      bucket_id = 'expense-receipts'
      AND private.storage_path_belongs_to_manager(name)
    )
  );

DROP POLICY IF EXISTS cuadralo_storage_insert ON storage.objects;
CREATE POLICY cuadralo_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      bucket_id = 'ai-attachments'
      AND public.storage_path_belongs_to_member(name)
    )
    OR (
      bucket_id IN ('product-images', 'expense-receipts')
      AND private.storage_path_belongs_to_manager(name)
    )
  );

DROP POLICY IF EXISTS cuadralo_storage_update ON storage.objects;
CREATE POLICY cuadralo_storage_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    (
      bucket_id = 'ai-attachments'
      AND public.storage_path_belongs_to_member(name)
    )
    OR (
      bucket_id IN ('product-images', 'expense-receipts')
      AND private.storage_path_belongs_to_manager(name)
    )
  )
  WITH CHECK (
    (
      bucket_id = 'ai-attachments'
      AND public.storage_path_belongs_to_member(name)
    )
    OR (
      bucket_id IN ('product-images', 'expense-receipts')
      AND private.storage_path_belongs_to_manager(name)
    )
  );

DROP POLICY IF EXISTS cuadralo_storage_delete ON storage.objects;
CREATE POLICY cuadralo_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    (
      bucket_id = 'ai-attachments'
      AND public.storage_path_belongs_to_member(name)
    )
    OR (
      bucket_id IN ('product-images', 'expense-receipts')
      AND private.storage_path_belongs_to_manager(name)
    )
  );

-- ----------------------------------------------------------------------------
-- 3. public.sync_business_insights(...)
--    Lock search_path to pg_catalog, pg_temp; qualify all function calls
--    (no extension functions are called inside this body; all functions resolve
--    via pg_catalog, auth, or private). Preserve exact signature, grants, and
--    behavior.
-- ----------------------------------------------------------------------------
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
SET search_path = pg_catalog, pg_temp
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
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('business_insights:' || p_business_id::text));

  IF p_insights IS NOT NULL AND pg_catalog.jsonb_typeof(p_insights) = 'array' THEN
    FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_insights)
    LOOP
      v_fingerprints := pg_catalog.array_append(v_fingerprints, v_item->>'fingerprint');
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
        pg_catalog.now(),
        pg_catalog.now() + interval '12 hours',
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
        generated_at = pg_catalog.now(),
        expires_at = pg_catalog.now() + interval '12 hours',
        updated_by = v_uid
      WHERE public.business_insights.status = 'active';
    END LOOP;
  END IF;

  -- Remove stale active insights that are no longer triggered by current business data,
  -- while strictly preserving completed and dismissed history rows.
  DELETE FROM public.business_insights
  WHERE business_id = p_business_id
    AND status = 'active'
    AND (pg_catalog.cardinality(v_fingerprints) = 0 OR NOT (fingerprint = ANY(v_fingerprints)));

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
    NULLIF(pg_catalog.left(pg_catalog.btrim(COALESCE(p_data_signature, '')), 240), ''),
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
