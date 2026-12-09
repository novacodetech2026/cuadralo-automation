-- Ensure automatic trial initialization never inserts NULL into
-- public.subscription_trial_ledger.started_at when auth.users.created_at is NULL
-- (e.g. legacy rows or SQL test fixtures that insert auth.users without created_at).
CREATE OR REPLACE FUNCTION private.init_business_subscription_on_create()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_owner uuid := NEW.created_by;
  v_start timestamptz;
  v_plan uuid;
  v_limit integer;
  v_count integer;
BEGIN
  IF v_owner IS NULL THEN RAISE EXCEPTION 'TRIAL_OWNER_REQUIRED'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cuadralo_trial_owner:' || v_owner::text));
  SELECT COALESCE(created_at, pg_catalog.now()) INTO STRICT v_start FROM auth.users WHERE id = v_owner;
  SELECT id INTO STRICT v_plan FROM public.subscription_plans WHERE code = 'pro' AND is_active;
  SELECT max_trials_per_owner INTO STRICT v_limit FROM public.subscription_rollout_config WHERE id = 1;
  SELECT count(*) INTO v_count FROM public.subscription_trial_ledger WHERE owner_user_id = v_owner;
  IF v_count >= v_limit THEN
    INSERT INTO public.business_subscriptions(business_id, status, access_mode, trial_used)
    VALUES(NEW.id, 'expired', 'standard', true) ON CONFLICT(business_id) DO NOTHING;
    RETURN NEW;
  END IF;
  INSERT INTO public.business_subscriptions(
    business_id,
    plan_id,
    status,
    access_mode,
    billing_interval,
    trial_started_at,
    trial_ends_at,
    trial_used,
    trial_started_by,
    current_period_start,
    current_period_end
  )
  VALUES(
    NEW.id,
    v_plan,
    CASE WHEN v_start + interval '168 hours' > pg_catalog.now() THEN 'trialing' ELSE 'expired' END,
    'standard',
    'monthly',
    v_start,
    v_start + interval '168 hours',
    true,
    v_owner,
    v_start,
    v_start + interval '168 hours'
  )
  ON CONFLICT(business_id) DO NOTHING;
  IF FOUND THEN
    INSERT INTO public.subscription_trial_ledger(owner_user_id, business_id, plan_code, billing_interval, started_at)
    VALUES(v_owner, NEW.id, 'pro', 'monthly', v_start);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.init_business_subscription_on_create() FROM PUBLIC, anon, authenticated;
