-- ============================================================================
-- Cuadralo — FASE S03 (V04 & V06):
--   - V04: AI Quota Reservation Finalization & Abandoned Reservation Recovery
--   - V06: Scheduled Batch Trial Notification Processor (service_role only,
--          inactive in production until explicitly scheduled)
-- Strictly additive & idempotent. Preserves all S01/S02 and FASE 1-5 rules.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. V04 — Reservation lifecycle columns & partial index for stale recovery
-- ----------------------------------------------------------------------------
ALTER TABLE public.subscription_usage_reservations
  ADD COLUMN IF NOT EXISTS finalized_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS stale_after timestamptz NULL,
  ADD COLUMN IF NOT EXISTS release_reason text NULL;

CREATE INDEX IF NOT EXISTS idx_subscription_usage_reservations_stale
  ON public.subscription_usage_reservations (stale_after)
  WHERE status = 'consumed' AND finalized_at IS NULL AND stale_after IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. V04 — Update consume_subscription_quota to set stale_after (10 min TTL)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_subscription_quota(
  p_business_id uuid,
  p_feature_key text,
  p_request_id text,
  p_amount integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_req text := NULLIF(pg_catalog.btrim(COALESCE(p_request_id, '')), '');
  v_amount integer := GREATEST(1, COALESCE(p_amount, 1));
  v_now timestamptz := pg_catalog.now();
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_stale_after timestamptz := v_now + interval '10 minutes';
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
  v_existing_res public.subscription_usage_reservations%ROWTYPE;
  v_used integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_feature_key IS NULL OR p_feature_key <> 'ai_queries' THEN
    RAISE EXCEPTION 'INVALID_QUOTA_FEATURE' USING ERRCODE = '22023';
  END IF;

  IF v_clean_req IS NULL OR pg_catalog.char_length(v_clean_req) > 128 THEN
    RAISE EXCEPTION 'INVALID_REQUEST_ID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(p_business_id);
  SELECT p.period_start, p.period_end
  INTO v_period_start, v_period_end
  FROM private.current_ai_quota_period(v_now) p;

  IF v_state.is_legacy_migration THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', true,
      'consumed', false,
      'idempotent', false,
      'used', private.count_ai_queries_current_period(p_business_id),
      'limit', NULL,
      'remaining', NULL,
      'periodStart', v_period_start,
      'periodEnd', v_period_end,
      'reason', 'LEGACY_MIGRATION'
    );
  END IF;

  IF NOT v_state.is_write_allowed THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'idempotent', false,
      'used', private.count_ai_queries_current_period(p_business_id),
      'limit', NULL,
      'remaining', 0,
      'periodStart', v_period_start,
      'periodEnd', v_period_end,
      'reason', CASE WHEN v_state.effective_status = 'expired' THEN 'TRIAL_EXPIRED' ELSE 'SUBSCRIPTION_INACTIVE' END,
      'status', v_state.effective_status
    );
  END IF;

  SELECT *
  INTO v_feat
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_state.plan_id
    AND spf.feature_key = p_feature_key;

  IF NOT FOUND OR NOT v_feat.is_enabled THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'idempotent', false,
      'used', 0,
      'limit', 0,
      'remaining', 0,
      'reason', 'FEATURE_NOT_IN_PLAN'
    );
  END IF;

  -- Serialize concurrent quota reservations per business & feature
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_sub_quota:' || p_feature_key || ':' || p_business_id::text)
  );

  -- Idempotency check BEFORE reading or incrementing counter
  SELECT *
  INTO v_existing_res
  FROM public.subscription_usage_reservations r
  WHERE r.business_id = p_business_id
    AND r.feature_key = p_feature_key
    AND r.request_id = v_clean_req
  FOR UPDATE;

  INSERT INTO public.subscription_usage (
    business_id, feature_key, period_start, period_end, used_count
  )
  VALUES (
    p_business_id, p_feature_key, v_period_start, v_period_end, 0
  )
  ON CONFLICT (business_id, feature_key, period_start) DO NOTHING;

  SELECT u.used_count
  INTO v_used
  FROM public.subscription_usage u
  WHERE u.business_id = p_business_id
    AND u.feature_key = p_feature_key
    AND u.period_start = v_period_start
  FOR UPDATE;

  IF v_existing_res.id IS NOT NULL AND v_existing_res.status = 'consumed' THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', true,
      'consumed', false,
      'idempotent', true,
      'used', v_used,
      'limit', v_feat.limit_value,
      'remaining', CASE WHEN v_feat.is_unlimited OR v_feat.limit_value IS NULL THEN NULL ELSE GREATEST(0, v_feat.limit_value - v_used) END,
      'periodStart', v_period_start,
      'periodEnd', v_period_end,
      'reason', 'IDEMPOTENT_REPLAY'
    );
  END IF;

  IF NOT v_feat.is_unlimited AND v_feat.limit_value IS NOT NULL AND (v_used + v_amount) > v_feat.limit_value THEN
    INSERT INTO public.subscription_events (
      business_id, actor_user_id, event_type, metadata
    )
    VALUES (
      p_business_id,
      v_user_id,
      'quota_limit_hit',
      pg_catalog.jsonb_build_object(
        'feature', p_feature_key,
        'used', v_used,
        'limit', v_feat.limit_value,
        'requested', v_amount
      )
    );

    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'idempotent', false,
      'used', v_used,
      'limit', v_feat.limit_value,
      'remaining', GREATEST(0, v_feat.limit_value - v_used),
      'periodStart', v_period_start,
      'periodEnd', v_period_end,
      'reason', 'AI_QUOTA_EXCEEDED'
    );
  END IF;

  UPDATE public.subscription_usage
  SET
    used_count = used_count + v_amount,
    updated_at = v_now
  WHERE business_id = p_business_id
    AND feature_key = p_feature_key
    AND period_start = v_period_start
  RETURNING used_count INTO v_used;

  IF v_existing_res.id IS NOT NULL THEN
    UPDATE public.subscription_usage_reservations
    SET
      status = 'consumed',
      period_start = v_period_start,
      amount = v_amount,
      released_at = NULL,
      release_reason = NULL,
      finalized_at = NULL,
      stale_after = v_stale_after
    WHERE id = v_existing_res.id;
  ELSE
    INSERT INTO public.subscription_usage_reservations (
      business_id,
      feature_key,
      request_id,
      period_start,
      amount,
      status,
      created_by,
      stale_after
    )
    VALUES (
      p_business_id,
      p_feature_key,
      v_clean_req,
      v_period_start,
      v_amount,
      'consumed',
      v_user_id,
      v_stale_after
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'allowed', true,
    'consumed', true,
    'idempotent', false,
    'used', v_used,
    'limit', v_feat.limit_value,
    'remaining', CASE WHEN v_feat.is_unlimited OR v_feat.limit_value IS NULL THEN NULL ELSE GREATEST(0, v_feat.limit_value - v_used) END,
    'periodStart', v_period_start,
    'periodEnd', v_period_end,
    'reason', 'OK'
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. V04 — Finalize reservation on successful AI response (prevents stale sweep)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_subscription_quota(
  p_business_id uuid,
  p_feature_key text,
  p_request_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_req text := NULLIF(pg_catalog.btrim(COALESCE(p_request_id, '')), '');
  v_res public.subscription_usage_reservations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_clean_req IS NULL THEN
    RETURN false;
  END IF;

  SELECT *
  INTO v_res
  FROM public.subscription_usage_reservations r
  WHERE r.business_id = p_business_id
    AND r.feature_key = p_feature_key
    AND r.request_id = v_clean_req
  FOR UPDATE;

  IF NOT FOUND OR v_res.status <> 'consumed' THEN
    RETURN false;
  END IF;

  IF v_res.created_by IS DISTINCT FROM v_user_id AND NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  UPDATE public.subscription_usage_reservations
  SET
    finalized_at = COALESCE(finalized_at, pg_catalog.now()),
    stale_after = NULL
  WHERE id = v_res.id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_subscription_quota(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_subscription_quota(uuid, text, text) TO authenticated, service_role;

-- Update release_subscription_quota to record release_reason & clear stale_after
CREATE OR REPLACE FUNCTION public.release_subscription_quota(
  p_business_id uuid,
  p_feature_key text,
  p_request_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_req text := NULLIF(pg_catalog.btrim(COALESCE(p_request_id, '')), '');
  v_res public.subscription_usage_reservations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_clean_req IS NULL THEN
    RETURN false;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_sub_quota:' || p_feature_key || ':' || p_business_id::text)
  );

  SELECT *
  INTO v_res
  FROM public.subscription_usage_reservations r
  WHERE r.business_id = p_business_id
    AND r.feature_key = p_feature_key
    AND r.request_id = v_clean_req
  FOR UPDATE;

  IF NOT FOUND OR v_res.status <> 'consumed' THEN
    RETURN false;
  END IF;

  IF v_res.created_by IS DISTINCT FROM v_user_id AND NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  UPDATE public.subscription_usage_reservations
  SET
    status = 'released',
    released_at = pg_catalog.now(),
    release_reason = 'explicit_release',
    stale_after = NULL
  WHERE id = v_res.id;

  UPDATE public.subscription_usage
  SET
    used_count = GREATEST(0, used_count - v_res.amount),
    updated_at = pg_catalog.now()
  WHERE business_id = p_business_id
    AND feature_key = p_feature_key
    AND period_start = v_res.period_start;

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. V04 — Recover abandoned un-finalized reservations (service_role ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recover_abandoned_subscription_quota_reservations(
  p_stale_after_seconds integer DEFAULT 600,
  p_batch_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
  v_cutoff timestamptz := v_now - pg_catalog.make_interval(secs => GREATEST(60, COALESCE(p_stale_after_seconds, 600)));
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_batch_limit, 500), 2000));
  v_row RECORD;
  v_recovered_count integer := 0;
  v_units_released integer := 0;
BEGIN
  FOR v_row IN
    SELECT r.id, r.business_id, r.feature_key, r.period_start, r.amount
    FROM public.subscription_usage_reservations r
    WHERE r.status = 'consumed'
      AND r.finalized_at IS NULL
      AND (
        (r.stale_after IS NOT NULL AND r.stale_after <= v_now)
        OR (r.stale_after IS NULL AND r.created_at <= v_cutoff)
      )
    ORDER BY r.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext('cuadralo_sub_quota:' || v_row.feature_key || ':' || v_row.business_id::text)
    );

    UPDATE public.subscription_usage_reservations
    SET
      status = 'released',
      released_at = v_now,
      release_reason = 'abandoned_timeout',
      stale_after = NULL
    WHERE id = v_row.id
      AND status = 'consumed'
      AND finalized_at IS NULL;

    IF FOUND THEN
      UPDATE public.subscription_usage
      SET
        used_count = GREATEST(0, used_count - v_row.amount),
        updated_at = v_now
      WHERE business_id = v_row.business_id
        AND feature_key = v_row.feature_key
        AND period_start = v_row.period_start;

      v_recovered_count := v_recovered_count + 1;
      v_units_released := v_units_released + v_row.amount;
    END IF;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'recoveredCount', v_recovered_count,
    'totalUnitsReleased', v_units_released,
    'executedAt', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.recover_abandoned_subscription_quota_reservations(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_abandoned_subscription_quota_reservations(integer, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. V06 — Scheduled Batch Trial Notifications Processor (service_role ONLY)
--    Emits deduplicated owner-only 3d / 1d / expired alerts WITHOUT requiring
--    the owner to open the application. Shares exact dedup_key format with
--    public.sync_trial_notifications so zero duplicates ever occur.
--
--    NOTE: Do NOT activate pg_cron automatically in production during S03.
--    When ready in staging/production, schedule via Supabase Cron / pg_cron:
--      SELECT cron.schedule(
--        'cuadralo-trial-notifications-hourly',
--        '0 * * * *',
--        $$SELECT public.process_scheduled_trial_notifications(200);$$
--      );
--      SELECT cron.schedule(
--        'cuadralo-recover-abandoned-ai-quotas',
--        '*/15 * * * *',
--        $$SELECT public.recover_abandoned_subscription_quota_reservations(600, 500);$$
--      );
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_scheduled_trial_notifications(
  p_batch_limit integer DEFAULT 200
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_batch_limit, 200), 1000));
  v_row RECORD;
  v_plan_name text;
  v_seconds_left double precision;
  v_date_tag text;
  v_notif_id uuid;
  v_processed integer := 0;
  v_expired_count integer := 0;
  v_1d_count integer := 0;
  v_3d_count integer := 0;
BEGIN
  FOR v_row IN
    SELECT bs.*
    FROM public.business_subscriptions bs
    WHERE bs.access_mode = 'standard'
      AND bs.status = 'trialing'
      AND bs.trial_ends_at IS NOT NULL
      AND bs.trial_ends_at <= v_now + interval '3 days'
    ORDER BY bs.trial_ends_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    v_processed := v_processed + 1;
    v_plan_name := 'Cuadralo';

    IF v_row.plan_id IS NOT NULL THEN
      SELECT sp.name INTO v_plan_name FROM public.subscription_plans sp WHERE sp.id = v_row.plan_id;
    END IF;

    v_date_tag := pg_catalog.to_char(v_row.trial_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
    v_seconds_left := EXTRACT(EPOCH FROM (v_row.trial_ends_at - v_now));

    IF v_seconds_left <= 0 THEN
      UPDATE public.business_subscriptions
      SET status = 'expired', updated_at = v_now
      WHERE id = v_row.id AND status = 'trialing';

      INSERT INTO public.subscription_events (
        business_id, actor_user_id, event_type, from_status, to_status, metadata
      )
      VALUES (
        v_row.business_id, NULL, 'trial_expired_noticed', 'trialing', 'expired',
        pg_catalog.jsonb_build_object('trialEndsAt', v_row.trial_ends_at, 'source', 'scheduled_batch')
      );

      v_notif_id := private.emit_notification(
        v_row.business_id,
        NULL,
        'subscription_expired',
        'subscription',
        'owner_only',
        'Período de prueba finalizado',
        'Tu período de prueba ha finalizado. Activa una suscripción para continuar utilizando Cuadralo. Todos los datos de tu negocio están seguros.',
        NULL,
        'subscription',
        v_row.id,
        true,
        'trial_expired:' || v_row.id::text || ':' || v_date_tag,
        pg_catalog.jsonb_build_object(
          'kind', 'trial_expired',
          'planName', v_plan_name,
          'trialEndsAt', v_row.trial_ends_at,
          'source', 'scheduled_batch'
        )
      );
      IF v_notif_id IS NOT NULL THEN
        v_expired_count := v_expired_count + 1;
      END IF;

    ELSIF v_seconds_left <= 86400 THEN
      v_notif_id := private.emit_notification(
        v_row.business_id,
        NULL,
        'subscription_renewal_upcoming',
        'subscription',
        'owner_only',
        'Tu prueba gratuita termina mañana',
        'Queda 1 día de tu prueba gratuita del plan ' || COALESCE(v_plan_name, 'Cuadralo') || '. Todos los datos de tu negocio se conservarán al finalizar.',
        NULL,
        'subscription',
        v_row.id,
        false,
        'trial_ending_1d:' || v_row.id::text || ':' || v_date_tag,
        pg_catalog.jsonb_build_object(
          'kind', 'trial_ending_1d',
          'daysRemaining', 1,
          'planName', v_plan_name,
          'trialEndsAt', v_row.trial_ends_at,
          'source', 'scheduled_batch'
        )
      );
      IF v_notif_id IS NOT NULL THEN
        v_1d_count := v_1d_count + 1;
      END IF;

    ELSIF v_seconds_left <= 259200 THEN
      v_notif_id := private.emit_notification(
        v_row.business_id,
        NULL,
        'subscription_renewal_upcoming',
        'subscription',
        'owner_only',
        'Tu prueba gratuita termina en 3 días',
        'Quedan pocos días de tu prueba gratuita del plan ' || COALESCE(v_plan_name, 'Cuadralo') || '. Revisa tu plan en Configuración → Suscripción.',
        NULL,
        'subscription',
        v_row.id,
        false,
        'trial_ending_3d:' || v_row.id::text || ':' || v_date_tag,
        pg_catalog.jsonb_build_object(
          'kind', 'trial_ending_3d',
          'daysRemaining', 3,
          'planName', v_plan_name,
          'trialEndsAt', v_row.trial_ends_at,
          'source', 'scheduled_batch'
        )
      );
      IF v_notif_id IS NOT NULL THEN
        v_3d_count := v_3d_count + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'processed', v_processed,
    'emittedExpired', v_expired_count,
    'emitted1d', v_1d_count,
    'emitted3d', v_3d_count,
    'executedAt', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_scheduled_trial_notifications(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_scheduled_trial_notifications(integer) TO service_role;
