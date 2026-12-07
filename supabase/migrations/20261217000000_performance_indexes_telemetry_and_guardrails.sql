-- FASE 5: Performance composite indexes, internal AI cost & token telemetry,
-- per-user/per-business audio retry deduplication cache, configurable DB rate limiting,
-- and safe transient data retention cleanup.
-- Strictly additive, idempotent, preserves all FASE 1-4, FIX 01-10, and P0 invariants.

-- ============================================================================
-- 1. TARGETED COMPOSITE INDEXES (verified via EXPLAIN ANALYZE)
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_sales_business_status_created_at
  ON public.sales (business_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_business_creator_created_at
  ON public.sales (business_id, created_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sale_items_business_sale_product
  ON public.sale_items (business_id, sale_id, product_id);

CREATE INDEX IF NOT EXISTS idx_expenses_business_date_category
  ON public.expenses (business_id, date DESC, category);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_business_created
  ON public.inventory_movements (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_business_category_active
  ON public.products (business_id, pg_catalog.lower(category), name)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_business_cat_created
  ON public.notifications (business_id, category, created_at DESC);

-- ============================================================================
-- 2. INTERNAL AI USAGE & COST TELEMETRY (NO SECRETS, NO PIN, NO MESSAGE BODY)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ai_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  conversation_id uuid NULL REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  request_level smallint NOT NULL CHECK (request_level IN (1, 2, 3)),
  model text NOT NULL,
  prompt_tokens integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  cached_tokens integer NOT NULL DEFAULT 0 CHECK (cached_tokens >= 0),
  tool_calls_count integer NOT NULL DEFAULT 0 CHECK (tool_calls_count >= 0),
  audio_bytes integer NOT NULL DEFAULT 0 CHECK (audio_bytes >= 0),
  audio_duration_ms integer NOT NULL DEFAULT 0 CHECK (audio_duration_ms >= 0),
  audio_cache_hit boolean NOT NULL DEFAULT false,
  retries smallint NOT NULL DEFAULT 0 CHECK (retries >= 0),
  error_code text NULL,
  latency_ms integer NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  estimated_cost_usd numeric(12, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_events_business_created
  ON public.ai_usage_events (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_events_business_user_created
  ON public.ai_usage_events (business_id, user_id, created_at DESC);

ALTER TABLE public.ai_usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ai_usage_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_usage_events TO authenticated;

DROP POLICY IF EXISTS ai_usage_events_select_manager ON public.ai_usage_events;
CREATE POLICY ai_usage_events_select_manager
  ON public.ai_usage_events
  FOR SELECT
  TO authenticated
  USING (private.can_manage_business(business_id));

CREATE OR REPLACE FUNCTION public.record_ai_usage_event(
  p_business uuid,
  p_conversation_id uuid DEFAULT NULL,
  p_request_level smallint DEFAULT 2,
  p_model text DEFAULT 'deterministic',
  p_prompt_tokens integer DEFAULT 0,
  p_completion_tokens integer DEFAULT 0,
  p_cached_tokens integer DEFAULT 0,
  p_tool_calls_count integer DEFAULT 0,
  p_audio_bytes integer DEFAULT 0,
  p_audio_duration_ms integer DEFAULT 0,
  p_audio_cache_hit boolean DEFAULT false,
  p_retries smallint DEFAULT 0,
  p_error_code text DEFAULT NULL,
  p_latency_ms integer DEFAULT 0,
  p_estimated_cost_usd numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_id uuid;
  v_level smallint := LEAST(GREATEST(COALESCE(p_request_level, 2), 1), 3);
  v_model text := pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_model), ''), 'deterministic'), 64);
  v_err text := NULLIF(pg_catalog.left(pg_catalog.btrim(COALESCE(p_error_code, '')), 64), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.ai_usage_events (
    business_id,
    user_id,
    conversation_id,
    request_level,
    model,
    prompt_tokens,
    completion_tokens,
    cached_tokens,
    tool_calls_count,
    audio_bytes,
    audio_duration_ms,
    audio_cache_hit,
    retries,
    error_code,
    latency_ms,
    estimated_cost_usd
  )
  VALUES (
    p_business,
    v_user_id,
    p_conversation_id,
    v_level,
    v_model,
    GREATEST(COALESCE(p_prompt_tokens, 0), 0),
    GREATEST(COALESCE(p_completion_tokens, 0), 0),
    GREATEST(COALESCE(p_cached_tokens, 0), 0),
    GREATEST(COALESCE(p_tool_calls_count, 0), 0),
    GREATEST(COALESCE(p_audio_bytes, 0), 0),
    GREATEST(COALESCE(p_audio_duration_ms, 0), 0),
    COALESCE(p_audio_cache_hit, false),
    GREATEST(COALESCE(p_retries, 0), 0),
    v_err,
    GREATEST(COALESCE(p_latency_ms, 0), 0),
    GREATEST(COALESCE(p_estimated_cost_usd, 0), 0)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_usage_event(uuid, uuid, smallint, text, integer, integer, integer, integer, integer, integer, boolean, smallint, text, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ai_usage_event(uuid, uuid, smallint, text, integer, integer, integer, integer, integer, integer, boolean, smallint, text, integer, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_business_ai_usage_summary(
  p_business uuid,
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_summary jsonb;
  v_by_user jsonb;
  v_by_level jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR (p_end - p_start) > 366 THEN
    RAISE EXCEPTION 'INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'requests_count', pg_catalog.count(*)::integer,
    'prompt_tokens', COALESCE(pg_catalog.sum(prompt_tokens), 0)::bigint,
    'completion_tokens', COALESCE(pg_catalog.sum(completion_tokens), 0)::bigint,
    'cached_tokens', COALESCE(pg_catalog.sum(cached_tokens), 0)::bigint,
    'tool_calls_count', COALESCE(pg_catalog.sum(tool_calls_count), 0)::bigint,
    'audio_requests', pg_catalog.count(*) FILTER (WHERE audio_bytes > 0)::integer,
    'audio_cache_hits', pg_catalog.count(*) FILTER (WHERE audio_cache_hit)::integer,
    'audio_duration_ms', COALESCE(pg_catalog.sum(audio_duration_ms), 0)::bigint,
    'retries_total', COALESCE(pg_catalog.sum(retries), 0)::bigint,
    'errors_count', pg_catalog.count(*) FILTER (WHERE error_code IS NOT NULL)::integer,
    'estimated_cost_usd', COALESCE(pg_catalog.round(pg_catalog.sum(estimated_cost_usd), 6), 0),
    'latency_p50_ms', COALESCE(pg_catalog.round((pg_catalog.percentile_cont(0.50) WITHIN GROUP (ORDER BY latency_ms))::numeric, 1), 0),
    'latency_p95_ms', COALESCE(pg_catalog.round((pg_catalog.percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms))::numeric, 1), 0)
  )
  INTO v_summary
  FROM public.ai_usage_events
  WHERE business_id = p_business
    AND created_at >= p_start::timestamptz
    AND created_at < (p_end + 1)::timestamptz;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'request_level', grp.request_level,
        'requests', grp.req_cnt,
        'prompt_tokens', grp.p_tok,
        'completion_tokens', grp.c_tok,
        'estimated_cost_usd', grp.cost_usd
      )
      ORDER BY grp.request_level
    ),
    '[]'::jsonb
  )
  INTO v_by_level
  FROM (
    SELECT
      request_level,
      pg_catalog.count(*)::integer AS req_cnt,
      COALESCE(pg_catalog.sum(prompt_tokens), 0)::bigint AS p_tok,
      COALESCE(pg_catalog.sum(completion_tokens), 0)::bigint AS c_tok,
      COALESCE(pg_catalog.round(pg_catalog.sum(estimated_cost_usd), 6), 0) AS cost_usd
    FROM public.ai_usage_events
    WHERE business_id = p_business
      AND created_at >= p_start::timestamptz
      AND created_at < (p_end + 1)::timestamptz
    GROUP BY request_level
  ) grp;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'user_id', grp.user_id,
        'requests', grp.req_cnt,
        'prompt_tokens', grp.p_tok,
        'completion_tokens', grp.c_tok,
        'estimated_cost_usd', grp.cost_usd
      )
      ORDER BY grp.cost_usd DESC
    ),
    '[]'::jsonb
  )
  INTO v_by_user
  FROM (
    SELECT
      user_id,
      pg_catalog.count(*)::integer AS req_cnt,
      COALESCE(pg_catalog.sum(prompt_tokens), 0)::bigint AS p_tok,
      COALESCE(pg_catalog.sum(completion_tokens), 0)::bigint AS c_tok,
      COALESCE(pg_catalog.round(pg_catalog.sum(estimated_cost_usd), 6), 0) AS cost_usd
    FROM public.ai_usage_events
    WHERE business_id = p_business
      AND created_at >= p_start::timestamptz
      AND created_at < (p_end + 1)::timestamptz
    GROUP BY user_id
  ) grp;

  RETURN pg_catalog.jsonb_build_object(
    'start_date', p_start,
    'end_date', p_end,
    'totals', v_summary,
    'by_level', v_by_level,
    'by_user', v_by_user
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_business_ai_usage_summary(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_business_ai_usage_summary(uuid, date, date) TO authenticated;

-- ============================================================================
-- 3. AUDIO RETRY DEDUPLICATION CACHE (STRICTLY SCOPED BY BUSINESS + USER + SHA256)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ai_audio_transcription_cache (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  audio_sha256 text NOT NULL CHECK (pg_catalog.char_length(audio_sha256) = 64),
  transcript text NOT NULL,
  audio_bytes integer NOT NULL DEFAULT 0 CHECK (audio_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (business_id, user_id, audio_sha256)
);

CREATE INDEX IF NOT EXISTS idx_ai_audio_cache_expires_at
  ON public.ai_audio_transcription_cache (expires_at);

ALTER TABLE public.ai_audio_transcription_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_audio_transcription_cache FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_audio_transcription_cache FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lookup_ai_audio_transcript(
  p_business uuid,
  p_audio_sha256 text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_transcript text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_audio_sha256 IS NULL OR p_audio_sha256 !~ '^[a-f0-9]{64}$' THEN
    RETURN NULL;
  END IF;

  SELECT c.transcript
  INTO v_transcript
  FROM public.ai_audio_transcription_cache c
  WHERE c.business_id = p_business
    AND c.user_id = v_user_id
    AND c.audio_sha256 = p_audio_sha256
    AND c.expires_at > pg_catalog.now();

  RETURN v_transcript;
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_ai_audio_transcript(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_ai_audio_transcript(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.store_ai_audio_transcript(
  p_business uuid,
  p_audio_sha256 text,
  p_transcript text,
  p_audio_bytes integer DEFAULT 0,
  p_ttl_seconds integer DEFAULT 900
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_ttl integer := LEAST(GREATEST(COALESCE(p_ttl_seconds, 900), 60), 3600);
  v_clean text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_transcript, '')), 4000);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_audio_sha256 IS NULL OR p_audio_sha256 !~ '^[a-f0-9]{64}$' OR v_clean = '' THEN
    RETURN false;
  END IF;

  INSERT INTO public.ai_audio_transcription_cache (
    business_id,
    user_id,
    audio_sha256,
    transcript,
    audio_bytes,
    expires_at
  )
  VALUES (
    p_business,
    v_user_id,
    p_audio_sha256,
    v_clean,
    GREATEST(COALESCE(p_audio_bytes, 0), 0),
    pg_catalog.now() + pg_catalog.make_interval(secs => v_ttl)
  )
  ON CONFLICT (business_id, user_id, audio_sha256) DO UPDATE
    SET transcript = EXCLUDED.transcript,
        audio_bytes = EXCLUDED.audio_bytes,
        expires_at = EXCLUDED.expires_at;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.store_ai_audio_transcript(uuid, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.store_ai_audio_transcript(uuid, text, text, integer, integer) TO authenticated;

-- ============================================================================
-- 4. CONFIGURABLE SLIDING-BUCKET RATE LIMITING (PER USER & PER BUSINESS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ai_rate_limit_windows (
  scope_key text NOT NULL,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  PRIMARY KEY (scope_key, window_start)
);

CREATE INDEX IF NOT EXISTS idx_ai_rate_limit_window_start
  ON public.ai_rate_limit_windows (window_start);

ALTER TABLE public.ai_rate_limit_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_rate_limit_windows FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_rate_limit_windows FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_ai_rate_limit(
  p_business uuid,
  p_window_seconds integer DEFAULT 60,
  p_max_user_requests integer DEFAULT 30,
  p_max_business_requests integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_win_secs integer := LEAST(GREATEST(COALESCE(p_window_seconds, 60), 10), 3600);
  v_max_user integer := LEAST(GREATEST(COALESCE(p_max_user_requests, 30), 1), 1000);
  v_max_biz integer := LEAST(GREATEST(COALESCE(p_max_business_requests, 120), 1), 5000);
  v_now timestamptz := pg_catalog.now();
  v_epoch bigint := pg_catalog.floor(EXTRACT(epoch FROM v_now))::bigint;
  v_bucket_epoch bigint := (v_epoch / v_win_secs) * v_win_secs;
  v_window_start timestamptz := pg_catalog.to_timestamp(v_bucket_epoch);
  v_retry_after integer := GREATEST(1, (v_bucket_epoch + v_win_secs - v_epoch)::integer);
  v_user_scope text;
  v_biz_scope text;
  v_user_count integer := 0;
  v_biz_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  v_user_scope := 'u:' || p_business::text || ':' || v_user_id::text;
  v_biz_scope := 'b:' || p_business::text;

  INSERT INTO public.ai_rate_limit_windows (scope_key, window_start, request_count)
  VALUES (v_user_scope, v_window_start, 1)
  ON CONFLICT (scope_key, window_start) DO UPDATE
    SET request_count = public.ai_rate_limit_windows.request_count + 1
  RETURNING request_count INTO v_user_count;

  INSERT INTO public.ai_rate_limit_windows (scope_key, window_start, request_count)
  VALUES (v_biz_scope, v_window_start, 1)
  ON CONFLICT (scope_key, window_start) DO UPDATE
    SET request_count = public.ai_rate_limit_windows.request_count + 1
  RETURNING request_count INTO v_biz_count;

  IF v_user_count > v_max_user OR v_biz_count > v_max_biz THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'reason', CASE WHEN v_user_count > v_max_user THEN 'USER_RATE_LIMIT' ELSE 'BUSINESS_RATE_LIMIT' END,
      'user_count', v_user_count,
      'business_count', v_biz_count,
      'retry_after_seconds', v_retry_after
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'allowed', true,
    'reason', NULL,
    'user_count', v_user_count,
    'business_count', v_biz_count,
    'retry_after_seconds', 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_ai_rate_limit(uuid, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_ai_rate_limit(uuid, integer, integer, integer) TO authenticated;

-- ============================================================================
-- 5. SAFE RETENTION CLEANUP FOR EXPIRED TRANSIENT DATA ONLY (NEVER COMMERCIAL DATA)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cleanup_expired_ai_transient_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_audio_deleted integer := 0;
  v_rate_deleted integer := 0;
  v_actions_expired integer := 0;
BEGIN
  DELETE FROM public.ai_audio_transcription_cache
  WHERE expires_at < pg_catalog.now();
  GET DIAGNOSTICS v_audio_deleted = ROW_COUNT;

  DELETE FROM public.ai_rate_limit_windows
  WHERE window_start < pg_catalog.now() - interval '1 hour';
  GET DIAGNOSTICS v_rate_deleted = ROW_COUNT;

  UPDATE public.ai_actions
  SET status = 'expired',
      updated_at = pg_catalog.now()
  WHERE status = 'pending'
    AND GREATEST(created_at, COALESCE(updated_at, created_at)) < pg_catalog.now() - interval '15 minutes';
  GET DIAGNOSTICS v_actions_expired = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'audio_cache_deleted', v_audio_deleted,
    'rate_windows_deleted', v_rate_deleted,
    'pending_actions_expired', v_actions_expired
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_ai_transient_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_ai_transient_data() TO service_role;
