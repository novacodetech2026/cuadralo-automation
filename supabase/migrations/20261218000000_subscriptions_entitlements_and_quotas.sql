-- ============================================================================
-- Cuadralo — FASE S01 & S02: Subscription Architecture, 7-Day Free Trial,
-- Centralized Entitlements, Plan Limits, and Transactional Enforcement
--
-- Scope:
--   - S01: Commercial plan catalog (Starter / Pro / Business in USD cents),
--     feature matrix, business_subscriptions state machine, 7-day no-card
--     server-time trial, trial plan switching without expiry/quota reset,
--     anti-abuse ledger, internal subscription_events audit log, and
--     controlled existing-business legacy transition protection.
--   - S02: Centralized entitlements & quota RPCs, monthly AI query quota
--     with idempotent reservation & failure release, transactional product
--     and team-member limits (advisory-locked), bulk import feature & batch
--     capacity enforcement, expired-trial read-only write blocking, and
--     deduplicated owner-only trial notifications integrated with FASE 3.
--
-- Security & Compatibility:
--   - Zero Stripe keys, zero payment processing, zero fake paid subscriptions.
--   - Preserves all FASE 1-5, FIX 01-10, and P0 security controls.
--   - Never weakens employee financial isolation (even on Business plan).
--   - All new tables have RLS enabled + forced and zero client write grants.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

-- ----------------------------------------------------------------------------
-- 1. Commercial Plans Catalog (`public.subscription_plans`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code IN ('starter', 'pro', 'business')),
  name text NOT NULL,
  description text NOT NULL,
  monthly_price_cents integer NOT NULL CHECK (monthly_price_cents > 0),
  annual_price_cents integer NOT NULL CHECK (annual_price_cents > 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  annual_discount_percentage integer NOT NULL DEFAULT 20 CHECK (annual_discount_percentage BETWEEN 0 AND 100),
  trial_days integer NOT NULL DEFAULT 7 CHECK (trial_days >= 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 1,
  stripe_monthly_price_id text NULL,
  stripe_annual_price_id text NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

-- Idempotent seed of official commercial catalog (Single Source of Truth)
-- Annual = round(monthly * 12 * 0.80, 2):
--   starter:  $9.99/mo  -> $95.90/yr  (eq. $7.99/mo)
--   pro:      $19.99/mo -> $191.90/yr (eq. $15.99/mo)
--   business: $39.99/mo -> $383.90/yr (eq. $31.99/mo)
INSERT INTO public.subscription_plans (
  code,
  name,
  description,
  monthly_price_cents,
  annual_price_cents,
  currency,
  annual_discount_percentage,
  trial_days,
  is_active,
  sort_order
)
VALUES
  (
    'starter',
    'Starter',
    'Para negocios pequeños que inician el control digital de sus ventas e inventario.',
    999,
    9590,
    'USD',
    20,
    7,
    true,
    1
  ),
  (
    'pro',
    'Pro',
    'Para negocios en crecimiento que necesitan reportes avanzados, importación masiva y más capacidad.',
    1999,
    19190,
    'USD',
    20,
    7,
    true,
    2
  ),
  (
    'business',
    'Business',
    'Para operaciones con inventario ilimitado, equipo ampliado, mayor uso de IA y soporte prioritario.',
    3999,
    38390,
    'USD',
    20,
    7,
    true,
    3
  )
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  monthly_price_cents = EXCLUDED.monthly_price_cents,
  annual_price_cents = EXCLUDED.annual_price_cents,
  currency = EXCLUDED.currency,
  annual_discount_percentage = EXCLUDED.annual_discount_percentage,
  trial_days = EXCLUDED.trial_days,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order,
  updated_at = pg_catalog.now();

-- ----------------------------------------------------------------------------
-- 2. Plan Features & Limits Matrix (`public.subscription_plan_features`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plan_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE CASCADE,
  feature_key text NOT NULL CHECK (
    feature_key IN (
      'products',
      'team_members',
      'ai_queries',
      'sales',
      'expenses',
      'inventory',
      'basic_reports',
      'advanced_reports',
      'bulk_import',
      'advanced_export',
      'priority_support'
    )
  ),
  is_enabled boolean NOT NULL DEFAULT true,
  is_unlimited boolean NOT NULL DEFAULT false,
  limit_value integer NULL,
  reset_period text NOT NULL DEFAULT 'none' CHECK (reset_period IN ('none', 'monthly', 'daily')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_subscription_plan_features_plan_key UNIQUE (plan_id, feature_key),
  CONSTRAINT chk_subscription_plan_features_limit_consistency CHECK (
    (is_unlimited = true AND limit_value IS NULL)
    OR (is_unlimited = false AND (limit_value IS NULL OR limit_value >= 0))
  )
);

CREATE INDEX IF NOT EXISTS idx_subscription_plan_features_plan
  ON public.subscription_plan_features (plan_id, feature_key);

-- Seed exact feature matrix idempotently
WITH feature_matrix(plan_code, feature_key, is_enabled, is_unlimited, limit_value, reset_period) AS (
  VALUES
    -- Starter
    ('starter',  'products',         true,  false, 100,  'none'),
    ('starter',  'team_members',     true,  false, 1,    'none'),
    ('starter',  'ai_queries',       true,  false, 100,  'monthly'),
    ('starter',  'sales',            true,  true,  NULL, 'none'),
    ('starter',  'expenses',         true,  true,  NULL, 'none'),
    ('starter',  'inventory',        true,  true,  NULL, 'none'),
    ('starter',  'basic_reports',    true,  true,  NULL, 'none'),
    ('starter',  'advanced_reports', false, false, NULL, 'none'),
    ('starter',  'bulk_import',      false, false, NULL, 'none'),
    ('starter',  'advanced_export',  false, false, NULL, 'none'),
    ('starter',  'priority_support', false, false, NULL, 'none'),
    -- Pro
    ('pro',      'products',         true,  false, 1000, 'none'),
    ('pro',      'team_members',     true,  false, 2,    'none'),
    ('pro',      'ai_queries',       true,  false, 500,  'monthly'),
    ('pro',      'sales',            true,  true,  NULL, 'none'),
    ('pro',      'expenses',         true,  true,  NULL, 'none'),
    ('pro',      'inventory',        true,  true,  NULL, 'none'),
    ('pro',      'basic_reports',    true,  true,  NULL, 'none'),
    ('pro',      'advanced_reports', true,  true,  NULL, 'none'),
    ('pro',      'bulk_import',      true,  true,  NULL, 'none'),
    ('pro',      'advanced_export',  true,  true,  NULL, 'none'),
    ('pro',      'priority_support', false, false, NULL, 'none'),
    -- Business
    ('business', 'products',         true,  true,  NULL, 'none'),
    ('business', 'team_members',     true,  false, 5,    'none'),
    ('business', 'ai_queries',       true,  false, 2000, 'monthly'),
    ('business', 'sales',            true,  true,  NULL, 'none'),
    ('business', 'expenses',         true,  true,  NULL, 'none'),
    ('business', 'inventory',        true,  true,  NULL, 'none'),
    ('business', 'basic_reports',    true,  true,  NULL, 'none'),
    ('business', 'advanced_reports', true,  true,  NULL, 'none'),
    ('business', 'bulk_import',      true,  true,  NULL, 'none'),
    ('business', 'advanced_export',  true,  true,  NULL, 'none'),
    ('business', 'priority_support', true,  true,  NULL, 'none')
)
INSERT INTO public.subscription_plan_features (
  plan_id,
  feature_key,
  is_enabled,
  is_unlimited,
  limit_value,
  reset_period
)
SELECT
  sp.id,
  fm.feature_key,
  fm.is_enabled,
  fm.is_unlimited,
  fm.limit_value,
  fm.reset_period
FROM feature_matrix fm
JOIN public.subscription_plans sp ON sp.code = fm.plan_code
ON CONFLICT (plan_id, feature_key) DO UPDATE
SET
  is_enabled = EXCLUDED.is_enabled,
  is_unlimited = EXCLUDED.is_unlimited,
  limit_value = EXCLUDED.limit_value,
  reset_period = EXCLUDED.reset_period,
  updated_at = pg_catalog.now();

-- ----------------------------------------------------------------------------
-- 3. Controlled Rollout & Existing-Business Transition Config
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_rollout_config (
  id integer PRIMARY KEY CHECK (id = 1),
  enforce_for_new_businesses boolean NOT NULL DEFAULT false,
  max_trials_per_owner integer NOT NULL DEFAULT 3 CHECK (max_trials_per_owner >= 1),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

INSERT INTO public.subscription_rollout_config (id, enforce_for_new_businesses, max_trials_per_owner)
VALUES (1, false, 3)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Business Subscriptions (`public.business_subscriptions`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  plan_id uuid NULL REFERENCES public.subscription_plans(id),
  status text NOT NULL DEFAULT 'inactive' CHECK (
    status IN (
      'inactive',
      'trialing',
      'active',
      'past_due',
      'expired',
      'canceled',
      'suspended'
    )
  ),
  access_mode text NOT NULL DEFAULT 'standard' CHECK (
    access_mode IN ('standard', 'legacy_migration')
  ),
  billing_interval text NOT NULL DEFAULT 'monthly' CHECK (
    billing_interval IN ('monthly', 'annual')
  ),
  trial_started_at timestamptz NULL,
  trial_ends_at timestamptz NULL,
  trial_used boolean NOT NULL DEFAULT false,
  trial_started_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  trial_idempotency_key text NULL,
  current_period_start timestamptz NULL,
  current_period_end timestamptz NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz NULL,
  stripe_customer_id text NULL,
  stripe_subscription_id text NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_business_subscriptions_status_trial
  ON public.business_subscriptions (status, trial_ends_at);

CREATE INDEX IF NOT EXISTS idx_business_subscriptions_stripe_customer
  ON public.business_subscriptions (stripe_customer_id)
  WHERE stripe_customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_business_subscriptions_stripe_subscription
  ON public.business_subscriptions (stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;

-- Anti-abuse ledger: survives business deletion to prevent infinite free-trial farming
CREATE TABLE IF NOT EXISTS public.subscription_trial_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id uuid NULL REFERENCES public.businesses(id) ON DELETE SET NULL,
  plan_code text NOT NULL CHECK (plan_code IN ('starter', 'pro', 'business')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'annual')),
  started_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_trial_ledger_owner
  ON public.subscription_trial_ledger (owner_user_id, started_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Monthly Quota Usage & Idempotent Reservations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  feature_key text NOT NULL CHECK (feature_key IN ('ai_queries')),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_subscription_usage_business_feature_period
    UNIQUE (business_id, feature_key, period_start),
  CONSTRAINT chk_subscription_usage_period_order
    CHECK (period_end > period_start)
);

CREATE INDEX IF NOT EXISTS idx_subscription_usage_lookup
  ON public.subscription_usage (business_id, feature_key, period_start DESC);

CREATE TABLE IF NOT EXISTS public.subscription_usage_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  feature_key text NOT NULL CHECK (feature_key IN ('ai_queries')),
  request_id text NOT NULL,
  period_start timestamptz NOT NULL,
  amount integer NOT NULL DEFAULT 1 CHECK (amount > 0),
  status text NOT NULL DEFAULT 'consumed' CHECK (status IN ('consumed', 'released')),
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  released_at timestamptz NULL,
  CONSTRAINT uq_subscription_usage_reservations_req
    UNIQUE (business_id, feature_key, request_id)
);

CREATE INDEX IF NOT EXISTS idx_subscription_usage_reservations_lookup
  ON public.subscription_usage_reservations (business_id, feature_key, period_start DESC);

-- ----------------------------------------------------------------------------
-- 6. Internal Audit Log (`public.subscription_events`) — NEVER exposed to clients
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'legacy_backfilled',
      'subscription_initialized',
      'trial_started',
      'trial_plan_changed',
      'trial_expired_noticed',
      'status_changed',
      'quota_limit_hit',
      'feature_blocked'
    )
  ),
  from_plan_code text NULL,
  to_plan_code text NULL,
  from_status text NULL,
  to_status text NULL,
  billing_interval text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_events_business_created
  ON public.subscription_events (business_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. Strict RLS + Least-Privilege Grants on All Subscription Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_plan_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plan_features FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_rollout_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_rollout_config FORCE ROW LEVEL SECURITY;

ALTER TABLE public.business_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_trial_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_trial_ledger FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_usage FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_usage_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_usage_reservations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_plans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_plan_features FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_rollout_config FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.business_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_trial_ledger FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_usage FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_usage_reservations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_events FROM PUBLIC, anon, authenticated;

-- Authenticated clients may read active commercial catalog rows (read-only);
-- all business subscription, quota, and audit reads/writes occur strictly via hardened RPCs.
GRANT SELECT ON TABLE public.subscription_plans TO authenticated;
GRANT SELECT ON TABLE public.subscription_plan_features TO authenticated;

DROP POLICY IF EXISTS subscription_plans_select_active ON public.subscription_plans;
CREATE POLICY subscription_plans_select_active
  ON public.subscription_plans
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS subscription_plan_features_select_active ON public.subscription_plan_features;
CREATE POLICY subscription_plan_features_select_active
  ON public.subscription_plan_features
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subscription_plans sp
      WHERE sp.id = subscription_plan_features.plan_id
        AND sp.is_active = true
    )
  );

-- ----------------------------------------------------------------------------
-- 8. Existing Businesses Transition Backfill (Section 19)
--    Explicitly marks pre-existing businesses with `legacy_migration` access:
--    NOT a fake active paid subscription and NOT an auto-expiring trial.
-- ----------------------------------------------------------------------------
INSERT INTO public.business_subscriptions (
  business_id,
  plan_id,
  status,
  access_mode,
  billing_interval,
  trial_used
)
SELECT
  b.id,
  NULL,
  'inactive',
  'legacy_migration',
  'monthly',
  false
FROM public.businesses b
WHERE NOT EXISTS (
  SELECT 1
  FROM public.business_subscriptions bs
  WHERE bs.business_id = b.id
)
ON CONFLICT (business_id) DO NOTHING;

-- Trigger for newly created businesses: initializes subscription row based on rollout config
CREATE OR REPLACE FUNCTION private.init_business_subscription_on_create()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_enforce boolean := false;
  v_mode text;
BEGIN
  SELECT COALESCE(c.enforce_for_new_businesses, false)
  INTO v_enforce
  FROM public.subscription_rollout_config c
  WHERE c.id = 1;

  v_mode := CASE WHEN v_enforce THEN 'standard' ELSE 'legacy_migration' END;

  INSERT INTO public.business_subscriptions (
    business_id,
    plan_id,
    status,
    access_mode,
    billing_interval,
    trial_used
  )
  VALUES (
    NEW.id,
    NULL,
    'inactive',
    v_mode,
    'monthly',
    false
  )
  ON CONFLICT (business_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.init_business_subscription_on_create() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_init_business_subscription_on_create ON public.businesses;
CREATE TRIGGER trg_init_business_subscription_on_create
  AFTER INSERT ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION private.init_business_subscription_on_create();

-- ----------------------------------------------------------------------------
-- 9. Private Core Helpers: Period Calculation, Effective State Machine & Usage
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.current_ai_quota_period(
  p_now timestamptz DEFAULT pg_catalog.now()
)
RETURNS TABLE (
  period_start timestamptz,
  period_end timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT
    (pg_catalog.date_trunc('month', p_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS period_start,
    ((pg_catalog.date_trunc('month', p_now AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC') AS period_end;
$$;

REVOKE ALL ON FUNCTION private.current_ai_quota_period(timestamptz) FROM PUBLIC, anon, authenticated;

-- Centralized server-time state machine: ALWAYS evaluates live timestamps (`now()`),
-- never trusts stale `status` column alone.
CREATE OR REPLACE FUNCTION private.resolve_subscription_state(
  p_business_id uuid
)
RETURNS TABLE (
  subscription_id uuid,
  plan_id uuid,
  plan_code text,
  plan_name text,
  stored_status text,
  effective_status text,
  access_mode text,
  is_legacy_migration boolean,
  is_write_allowed boolean,
  is_read_only boolean,
  billing_interval text,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  trial_used boolean,
  trial_days_remaining integer,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean,
  canceled_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
  v_sub public.business_subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_enforce boolean := false;
  v_effective text;
  v_write boolean;
  v_days integer := 0;
BEGIN
  SELECT *
  INTO v_sub
  FROM public.business_subscriptions bs
  WHERE bs.business_id = p_business_id;

  IF NOT FOUND THEN
    SELECT COALESCE(c.enforce_for_new_businesses, false)
    INTO v_enforce
    FROM public.subscription_rollout_config c
    WHERE c.id = 1;

    IF NOT v_enforce THEN
      RETURN QUERY SELECT
        NULL::uuid, NULL::uuid, NULL::text, NULL::text,
        'inactive'::text, 'legacy_migration'::text, 'legacy_migration'::text,
        true, true, false,
        'monthly'::text, NULL::timestamptz, NULL::timestamptz, false, 0,
        NULL::timestamptz, NULL::timestamptz, false, NULL::timestamptz;
      RETURN;
    ELSE
      RETURN QUERY SELECT
        NULL::uuid, NULL::uuid, NULL::text, NULL::text,
        'inactive'::text, 'inactive'::text, 'standard'::text,
        false, false, true,
        'monthly'::text, NULL::timestamptz, NULL::timestamptz, false, 0,
        NULL::timestamptz, NULL::timestamptz, false, NULL::timestamptz;
      RETURN;
    END IF;
  END IF;

  IF v_sub.plan_id IS NOT NULL THEN
    SELECT *
    INTO v_plan
    FROM public.subscription_plans sp
    WHERE sp.id = v_sub.plan_id;
  END IF;

  IF v_sub.access_mode = 'legacy_migration' THEN
    RETURN QUERY SELECT
      v_sub.id,
      v_sub.plan_id,
      v_plan.code,
      v_plan.name,
      v_sub.status,
      'legacy_migration'::text,
      v_sub.access_mode,
      true,
      true,
      false,
      v_sub.billing_interval,
      v_sub.trial_started_at,
      v_sub.trial_ends_at,
      v_sub.trial_used,
      0,
      v_sub.current_period_start,
      v_sub.current_period_end,
      v_sub.cancel_at_period_end,
      v_sub.canceled_at;
    RETURN;
  END IF;

  IF v_sub.status = 'trialing' THEN
    IF v_sub.trial_ends_at IS NOT NULL AND v_sub.trial_ends_at > v_now THEN
      v_effective := 'trialing';
      v_write := true;
      v_days := GREATEST(1, pg_catalog.ceil(EXTRACT(EPOCH FROM (v_sub.trial_ends_at - v_now)) / 86400.0)::integer);
    ELSE
      v_effective := 'expired';
      v_write := false;
      v_days := 0;
    END IF;
  ELSIF v_sub.status = 'active' THEN
    IF v_sub.current_period_end IS NULL OR v_sub.current_period_end > v_now THEN
      v_effective := 'active';
      v_write := true;
    ELSE
      v_effective := 'expired';
      v_write := false;
    END IF;
  ELSIF v_sub.status = 'canceled' THEN
    IF v_sub.cancel_at_period_end = true
       AND v_sub.current_period_end IS NOT NULL
       AND v_sub.current_period_end > v_now THEN
      v_effective := 'canceled';
      v_write := true;
    ELSE
      v_effective := 'expired';
      v_write := false;
    END IF;
  ELSE
    -- inactive, expired, past_due, suspended => read-only
    v_effective := v_sub.status;
    v_write := false;
  END IF;

  RETURN QUERY SELECT
    v_sub.id,
    v_sub.plan_id,
    v_plan.code,
    v_plan.name,
    v_sub.status,
    v_effective,
    v_sub.access_mode,
    false,
    v_write,
    NOT v_write,
    v_sub.billing_interval,
    v_sub.trial_started_at,
    v_sub.trial_ends_at,
    v_sub.trial_used,
    v_days,
    v_sub.current_period_start,
    v_sub.current_period_end,
    v_sub.cancel_at_period_end,
    v_sub.canceled_at;
END;
$$;

REVOKE ALL ON FUNCTION private.resolve_subscription_state(uuid) FROM PUBLIC, anon, authenticated;

-- Active non-archived product counter
CREATE OR REPLACE FUNCTION private.count_active_products(p_business_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.count(*)::integer
  FROM public.products p
  WHERE p.business_id = p_business_id
    AND p.archived_at IS NULL;
$$;

REVOKE ALL ON FUNCTION private.count_active_products(uuid) FROM PUBLIC, anon, authenticated;

-- Occupied team seats: active business_members + valid non-expired pending invitations
CREATE OR REPLACE FUNCTION private.count_team_seats(
  p_business_id uuid,
  p_exclude_invitation_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (
    (
      SELECT pg_catalog.count(*)::integer
      FROM public.business_members bm
      WHERE bm.business_id = p_business_id
    )
    +
    (
      SELECT pg_catalog.count(*)::integer
      FROM public.business_invitations bi
      WHERE bi.business_id = p_business_id
        AND bi.status = 'pending'
        AND bi.expires_at > pg_catalog.now()
        AND (p_exclude_invitation_id IS NULL OR bi.id <> p_exclude_invitation_id)
    )
  )::integer;
$$;

REVOKE ALL ON FUNCTION private.count_team_seats(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Current monthly AI query usage
CREATE OR REPLACE FUNCTION private.count_ai_queries_current_period(p_business_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_start timestamptz;
  v_used integer := 0;
BEGIN
  SELECT p.period_start INTO v_start
  FROM private.current_ai_quota_period(pg_catalog.now()) p;

  SELECT COALESCE(su.used_count, 0)
  INTO v_used
  FROM public.subscription_usage su
  WHERE su.business_id = p_business_id
    AND su.feature_key = 'ai_queries'
    AND su.period_start = v_start;

  RETURN COALESCE(v_used, 0);
END;
$$;

REVOKE ALL ON FUNCTION private.count_ai_queries_current_period(uuid) FROM PUBLIC, anon, authenticated;

-- Assert commercial write is permitted for this business
CREATE OR REPLACE FUNCTION private.assert_subscription_write_allowed(p_business_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_state record;
BEGIN
  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_state
  FROM private.resolve_subscription_state(p_business_id);

  IF NOT COALESCE(v_state.is_write_allowed, false) THEN
    IF v_state.effective_status = 'expired' THEN
      RAISE EXCEPTION 'TRIAL_EXPIRED' USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY:%', COALESCE(v_state.effective_status, 'inactive')
        USING ERRCODE = '42501';
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_subscription_write_allowed(uuid) FROM PUBLIC, anon, authenticated;

-- Assert a specific feature flag is enabled on the business's active/trial plan
CREATE OR REPLACE FUNCTION private.assert_subscription_feature_enabled(
  p_business_id uuid,
  p_feature_key text
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
BEGIN
  SELECT *
  INTO v_state
  FROM private.resolve_subscription_state(p_business_id);

  IF COALESCE(v_state.is_legacy_migration, false) THEN
    RETURN;
  END IF;

  IF NOT COALESCE(v_state.is_write_allowed, false) THEN
    IF v_state.effective_status = 'expired' THEN
      RAISE EXCEPTION 'TRIAL_EXPIRED' USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY:%', COALESCE(v_state.effective_status, 'inactive')
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_state.plan_id IS NULL THEN
    RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN:%', p_feature_key USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_feat
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_state.plan_id
    AND spf.feature_key = p_feature_key;

  IF NOT FOUND OR NOT v_feat.is_enabled THEN
    RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN:%', p_feature_key USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_subscription_feature_enabled(uuid, text) FROM PUBLIC, anon, authenticated;

-- Assert numeric capacity for a resource (`products`, `team_members`) with advisory lock
CREATE OR REPLACE FUNCTION private.assert_plan_capacity(
  p_business_id uuid,
  p_feature_key text,
  p_increment integer DEFAULT 1,
  p_exclude_invitation_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
  v_used integer := 0;
  v_remaining integer := 0;
  v_inc integer := GREATEST(COALESCE(p_increment, 1), 0);
BEGIN
  IF v_inc = 0 THEN
    RETURN;
  END IF;

  SELECT *
  INTO v_state
  FROM private.resolve_subscription_state(p_business_id);

  IF COALESCE(v_state.is_legacy_migration, false) THEN
    RETURN;
  END IF;

  IF NOT COALESCE(v_state.is_write_allowed, false) THEN
    IF v_state.effective_status = 'expired' THEN
      RAISE EXCEPTION 'TRIAL_EXPIRED' USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY:%', COALESCE(v_state.effective_status, 'inactive')
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_state.plan_id IS NULL THEN
    RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY:inactive' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_feat
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_state.plan_id
    AND spf.feature_key = p_feature_key;

  IF NOT FOUND OR NOT v_feat.is_enabled THEN
    RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN:%', p_feature_key USING ERRCODE = '42501';
  END IF;

  IF v_feat.is_unlimited OR v_feat.limit_value IS NULL THEN
    RETURN;
  END IF;

  -- Serialize concurrent capacity mutations per (business, feature) within this transaction
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_sub_cap:' || p_feature_key || ':' || p_business_id::text)
  );

  IF p_feature_key = 'products' THEN
    v_used := private.count_active_products(p_business_id);
    IF v_used + v_inc > v_feat.limit_value THEN
      v_remaining := GREATEST(0, v_feat.limit_value - v_used);
      RAISE EXCEPTION 'PRODUCT_LIMIT_EXCEEDED:%:%:%', v_remaining, v_inc, v_feat.limit_value
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_feature_key = 'team_members' THEN
    v_used := private.count_team_seats(p_business_id, p_exclude_invitation_id);
    IF v_used + v_inc > v_feat.limit_value THEN
      v_remaining := GREATEST(0, v_feat.limit_value - v_used);
      RAISE EXCEPTION 'TEAM_MEMBER_LIMIT_EXCEEDED:%:%:%', v_remaining, v_inc, v_feat.limit_value
        USING ERRCODE = '42501';
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_plan_capacity(uuid, text, integer, uuid) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. Public Hardened Subscription & Entitlements RPCs
-- ----------------------------------------------------------------------------

-- 10.1 get_subscription_plans(): single source of truth for Onboarding & Settings
CREATE OR REPLACE FUNCTION public.get_subscription_plans()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_plans jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', sp.id,
        'code', sp.code,
        'name', sp.name,
        'description', sp.description,
        'monthlyPriceCents', sp.monthly_price_cents,
        'annualPriceCents', sp.annual_price_cents,
        'annualMonthlyEquivalentCents', pg_catalog.round(sp.annual_price_cents::numeric / 12.0)::integer,
        'currency', sp.currency,
        'annualDiscountPercentage', sp.annual_discount_percentage,
        'trialDays', sp.trial_days,
        'sortOrder', sp.sort_order,
        'features', COALESCE(
          (
            SELECT pg_catalog.jsonb_object_agg(
              spf.feature_key,
              pg_catalog.jsonb_build_object(
                'enabled', spf.is_enabled,
                'unlimited', spf.is_unlimited,
                'limit', spf.limit_value,
                'resetPeriod', spf.reset_period
              )
            )
            FROM public.subscription_plan_features spf
            WHERE spf.plan_id = sp.id
          ),
          '{}'::jsonb
        )
      )
      ORDER BY sp.sort_order ASC
    ),
    '[]'::jsonb
  )
  INTO v_plans
  FROM public.subscription_plans sp
  WHERE sp.is_active = true;

  RETURN v_plans;
END;
$$;

-- 10.2 get_business_subscription(p_business_id): role-aware subscription snapshot
CREATE OR REPLACE FUNCTION public.get_business_subscription(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_state record;
  v_plan public.subscription_plans%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_state
  FROM private.resolve_subscription_state(p_business_id);

  IF v_state.plan_id IS NOT NULL THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_state.plan_id;
  END IF;

  -- Employees receive strictly minimal non-billing operational status
  IF v_role = 'employee' THEN
    RETURN pg_catalog.jsonb_build_object(
      'businessId', p_business_id,
      'planCode', v_state.plan_code,
      'planName', v_state.plan_name,
      'status', v_state.effective_status,
      'isLegacyMigration', v_state.is_legacy_migration,
      'isWriteAllowed', v_state.is_write_allowed,
      'isReadOnly', v_state.is_read_only,
      'canManageSubscription', false
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_state.subscription_id,
    'businessId', p_business_id,
    'planId', v_state.plan_id,
    'planCode', v_state.plan_code,
    'planName', v_state.plan_name,
    'monthlyPriceCents', CASE WHEN v_role = 'owner' THEN v_plan.monthly_price_cents ELSE NULL END,
    'annualPriceCents', CASE WHEN v_role = 'owner' THEN v_plan.annual_price_cents ELSE NULL END,
    'currency', COALESCE(v_plan.currency, 'USD'),
    'storedStatus', v_state.stored_status,
    'status', v_state.effective_status,
    'accessMode', v_state.access_mode,
    'isLegacyMigration', v_state.is_legacy_migration,
    'isWriteAllowed', v_state.is_write_allowed,
    'isReadOnly', v_state.is_read_only,
    'billingInterval', v_state.billing_interval,
    'trialStartedAt', v_state.trial_started_at,
    'trialEndsAt', v_state.trial_ends_at,
    'trialUsed', v_state.trial_used,
    'trialDaysRemaining', v_state.trial_days_remaining,
    'currentPeriodStart', v_state.current_period_start,
    'currentPeriodEnd', v_state.current_period_end,
    'cancelAtPeriodEnd', v_state.cancel_at_period_end,
    'canceledAt', v_state.canceled_at,
    'canManageSubscription', (v_role = 'owner')
  );
END;
$$;

-- 10.3 get_subscription_usage(p_business_id): live resource usage & limits
CREATE OR REPLACE FUNCTION public.get_subscription_usage(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_state record;
  v_products_used integer := 0;
  v_members_active integer := 0;
  v_invites_pending integer := 0;
  v_seats_used integer := 0;
  v_ai_used integer := 0;
  v_ai_period_start timestamptz;
  v_ai_period_end timestamptz;
  v_prod_feat public.subscription_plan_features%ROWTYPE;
  v_team_feat public.subscription_plan_features%ROWTYPE;
  v_ai_feat public.subscription_plan_features%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(p_business_id);
  SELECT p.period_start, p.period_end
  INTO v_ai_period_start, v_ai_period_end
  FROM private.current_ai_quota_period(pg_catalog.now()) p;

  v_products_used := private.count_active_products(p_business_id);

  SELECT pg_catalog.count(*)::integer
  INTO v_members_active
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id;

  SELECT pg_catalog.count(*)::integer
  INTO v_invites_pending
  FROM public.business_invitations bi
  WHERE bi.business_id = p_business_id
    AND bi.status = 'pending'
    AND bi.expires_at > pg_catalog.now();

  v_seats_used := v_members_active + v_invites_pending;
  v_ai_used := private.count_ai_queries_current_period(p_business_id);

  IF v_state.plan_id IS NOT NULL THEN
    SELECT * INTO v_prod_feat FROM public.subscription_plan_features WHERE plan_id = v_state.plan_id AND feature_key = 'products';
    SELECT * INTO v_team_feat FROM public.subscription_plan_features WHERE plan_id = v_state.plan_id AND feature_key = 'team_members';
    SELECT * INTO v_ai_feat FROM public.subscription_plan_features WHERE plan_id = v_state.plan_id AND feature_key = 'ai_queries';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'businessId', p_business_id,
    'products', pg_catalog.jsonb_build_object(
      'used', v_products_used,
      'limit', CASE WHEN v_state.is_legacy_migration OR v_prod_feat.is_unlimited THEN NULL ELSE v_prod_feat.limit_value END,
      'unlimited', (v_state.is_legacy_migration OR COALESCE(v_prod_feat.is_unlimited, false)),
      'remaining', CASE
        WHEN v_state.is_legacy_migration OR v_prod_feat.is_unlimited OR v_prod_feat.limit_value IS NULL THEN NULL
        ELSE GREATEST(0, v_prod_feat.limit_value - v_products_used)
      END,
      'overLimit', (
        NOT v_state.is_legacy_migration
        AND NOT COALESCE(v_prod_feat.is_unlimited, false)
        AND v_prod_feat.limit_value IS NOT NULL
        AND v_products_used > v_prod_feat.limit_value
      )
    ),
    'teamMembers', pg_catalog.jsonb_build_object(
      'used', v_seats_used,
      'activeMembers', v_members_active,
      'pendingInvitations', v_invites_pending,
      'limit', CASE WHEN v_state.is_legacy_migration OR v_team_feat.is_unlimited THEN NULL ELSE v_team_feat.limit_value END,
      'unlimited', (v_state.is_legacy_migration OR COALESCE(v_team_feat.is_unlimited, false)),
      'remaining', CASE
        WHEN v_state.is_legacy_migration OR v_team_feat.is_unlimited OR v_team_feat.limit_value IS NULL THEN NULL
        ELSE GREATEST(0, v_team_feat.limit_value - v_seats_used)
      END,
      'overLimit', (
        NOT v_state.is_legacy_migration
        AND NOT COALESCE(v_team_feat.is_unlimited, false)
        AND v_team_feat.limit_value IS NOT NULL
        AND v_seats_used > v_team_feat.limit_value
      )
    ),
    'aiQueries', pg_catalog.jsonb_build_object(
      'used', v_ai_used,
      'limit', CASE WHEN v_state.is_legacy_migration OR v_ai_feat.is_unlimited THEN NULL ELSE v_ai_feat.limit_value END,
      'unlimited', (v_state.is_legacy_migration OR COALESCE(v_ai_feat.is_unlimited, false)),
      'remaining', CASE
        WHEN v_state.is_legacy_migration OR v_ai_feat.is_unlimited OR v_ai_feat.limit_value IS NULL THEN NULL
        ELSE GREATEST(0, v_ai_feat.limit_value - v_ai_used)
      END,
      'periodStart', v_ai_period_start,
      'periodEnd', v_ai_period_end,
      'overLimit', (
        NOT v_state.is_legacy_migration
        AND NOT COALESCE(v_ai_feat.is_unlimited, false)
        AND v_ai_feat.limit_value IS NOT NULL
        AND v_ai_used >= v_ai_feat.limit_value
      )
    )
  );
END;
$$;

-- 10.4 get_business_entitlements(p_business_id): complete unified entitlements contract
CREATE OR REPLACE FUNCTION public.get_business_entitlements(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_state record;
  v_features jsonb;
  v_sub jsonb;
  v_usage jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(p_business_id);
  v_sub := public.get_business_subscription(p_business_id);
  v_usage := public.get_subscription_usage(p_business_id);

  IF v_state.is_legacy_migration THEN
    v_features := pg_catalog.jsonb_build_object(
      'products',         pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'team_members',     pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'ai_queries',       pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'monthly'),
      'sales',            pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'expenses',         pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'inventory',        pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'basic_reports',    pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'advanced_reports', pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'bulk_import',      pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'advanced_export',  pg_catalog.jsonb_build_object('enabled', true, 'unlimited', true, 'limit', NULL, 'resetPeriod', 'none'),
      'priority_support', pg_catalog.jsonb_build_object('enabled', false, 'unlimited', false, 'limit', NULL, 'resetPeriod', 'none')
    );
  ELSIF v_state.plan_id IS NOT NULL THEN
    SELECT COALESCE(
      pg_catalog.jsonb_object_agg(
        spf.feature_key,
        pg_catalog.jsonb_build_object(
          'enabled', (spf.is_enabled AND v_state.is_write_allowed),
          'planEnabled', spf.is_enabled,
          'unlimited', spf.is_unlimited,
          'limit', spf.limit_value,
          'resetPeriod', spf.reset_period
        )
      ),
      '{}'::jsonb
    )
    INTO v_features
    FROM public.subscription_plan_features spf
    WHERE spf.plan_id = v_state.plan_id;
  ELSE
    v_features := '{}'::jsonb;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'businessId', p_business_id,
    'role', v_role,
    'canManageSubscription', (v_role = 'owner'),
    'subscription', v_sub,
    'usage', v_usage,
    'features', v_features,
    'isWriteAllowed', v_state.is_write_allowed,
    'isReadOnly', v_state.is_read_only,
    'isLegacyMigration', v_state.is_legacy_migration,
    'requiresPlanSelection', (NOT v_state.is_legacy_migration AND v_state.effective_status = 'inactive' AND NOT v_state.trial_used)
  );
END;
$$;

-- 10.5 check_feature_access(p_business_id, p_feature_key)
CREATE OR REPLACE FUNCTION public.check_feature_access(
  p_business_id uuid,
  p_feature_key text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  -- Role RBAC is NEVER bypassed by subscription plan (Business never grants employee financial access)
  IF v_role = 'employee' AND p_feature_key IN ('expenses', 'basic_reports', 'advanced_reports', 'bulk_import', 'advanced_export') THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'reason', 'ROLE_RESTRICTED',
      'featureKey', p_feature_key
    );
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(p_business_id);

  IF v_state.is_legacy_migration THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', (p_feature_key <> 'priority_support'),
      'reason', CASE WHEN p_feature_key = 'priority_support' THEN 'FEATURE_NOT_IN_PLAN' ELSE 'LEGACY_MIGRATION' END,
      'featureKey', p_feature_key,
      'isLegacyMigration', true
    );
  END IF;

  IF NOT v_state.is_write_allowed THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'reason', CASE WHEN v_state.effective_status = 'expired' THEN 'TRIAL_EXPIRED' ELSE 'SUBSCRIPTION_INACTIVE' END,
      'status', v_state.effective_status,
      'featureKey', p_feature_key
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
      'reason', 'FEATURE_NOT_IN_PLAN',
      'planCode', v_state.plan_code,
      'featureKey', p_feature_key
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'allowed', true,
    'reason', 'OK',
    'planCode', v_state.plan_code,
    'featureKey', p_feature_key,
    'unlimited', v_feat.is_unlimited,
    'limit', v_feat.limit_value
  );
END;
$$;

-- 10.6 check_plan_limit(p_business_id, p_feature_key, p_increment)
CREATE OR REPLACE FUNCTION public.check_plan_limit(
  p_business_id uuid,
  p_feature_key text,
  p_increment integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
  v_used integer := 0;
  v_inc integer := GREATEST(COALESCE(p_increment, 1), 0);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(p_business_id);

  IF p_feature_key = 'products' THEN
    v_used := private.count_active_products(p_business_id);
  ELSIF p_feature_key = 'team_members' THEN
    v_used := private.count_team_seats(p_business_id);
  ELSIF p_feature_key = 'ai_queries' THEN
    v_used := private.count_ai_queries_current_period(p_business_id);
  END IF;

  IF v_state.is_legacy_migration THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', true,
      'unlimited', true,
      'used', v_used,
      'limit', NULL,
      'remaining', NULL,
      'reason', 'LEGACY_MIGRATION'
    );
  END IF;

  IF NOT v_state.is_write_allowed THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'unlimited', false,
      'used', v_used,
      'limit', NULL,
      'remaining', 0,
      'reason', CASE WHEN v_state.effective_status = 'expired' THEN 'TRIAL_EXPIRED' ELSE 'SUBSCRIPTION_INACTIVE' END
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
      'unlimited', false,
      'used', v_used,
      'limit', 0,
      'remaining', 0,
      'reason', 'FEATURE_NOT_IN_PLAN'
    );
  END IF;

  IF v_feat.is_unlimited OR v_feat.limit_value IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', true,
      'unlimited', true,
      'used', v_used,
      'limit', NULL,
      'remaining', NULL,
      'reason', 'OK'
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'allowed', (v_used + v_inc <= v_feat.limit_value),
    'unlimited', false,
    'used', v_used,
    'limit', v_feat.limit_value,
    'remaining', GREATEST(0, v_feat.limit_value - v_used),
    'reason', CASE WHEN v_used + v_inc <= v_feat.limit_value THEN 'OK' ELSE 'LIMIT_EXCEEDED' END
  );
END;
$$;

-- 10.7 start_business_trial(...): owner-only, 7-day no-card server-time trial,
--      idempotent, single trial per business + anti-abuse owner limit.
CREATE OR REPLACE FUNCTION public.start_business_trial(
  p_business_id uuid,
  p_plan_code text,
  p_billing_interval text DEFAULT 'monthly',
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_plan text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_plan_code, '')));
  v_clean_interval text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_billing_interval, 'monthly')));
  v_clean_idem text := NULLIF(pg_catalog.btrim(COALESCE(p_idempotency_key, '')), '');
  v_plan public.subscription_plans%ROWTYPE;
  v_sub public.business_subscriptions%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
  v_trial_ends timestamptz;
  v_max_trials integer := 3;
  v_owner_trials integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_clean_plan NOT IN ('starter', 'pro', 'business') THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE' USING ERRCODE = '22023';
  END IF;

  IF v_clean_interval NOT IN ('monthly', 'annual') THEN
    RAISE EXCEPTION 'INVALID_BILLING_INTERVAL' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_plan
  FROM public.subscription_plans sp
  WHERE sp.code = v_clean_plan
    AND sp.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE' USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent trial activations for this business and owner
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_trial_biz:' || p_business_id::text)
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_trial_owner:' || v_user_id::text)
  );

  SELECT *
  INTO v_sub
  FROM public.business_subscriptions bs
  WHERE bs.business_id = p_business_id
  FOR UPDATE;

  IF FOUND THEN
    -- Strict idempotency when retried with same idempotency key OR while trial already active on same plan
    IF v_sub.trial_used = true THEN
      IF (
        v_clean_idem IS NOT NULL
        AND v_sub.trial_idempotency_key IS NOT NULL
        AND v_sub.trial_idempotency_key = v_clean_idem
      ) OR (
        v_sub.status = 'trialing'
        AND v_sub.trial_ends_at IS NOT NULL
        AND v_sub.trial_ends_at > v_now
        AND v_sub.plan_id = v_plan.id
        AND v_sub.billing_interval = v_clean_interval
      ) THEN
        RETURN public.get_business_entitlements(p_business_id);
      END IF;

      RAISE EXCEPTION 'TRIAL_ALREADY_USED' USING ERRCODE = '42501';
    END IF;

    IF v_sub.status = 'active' THEN
      RAISE EXCEPTION 'SUBSCRIPTION_ALREADY_ACTIVE' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Reasonable anti-abuse guard per owner account across repeatedly created businesses
  SELECT COALESCE(c.max_trials_per_owner, 3)
  INTO v_max_trials
  FROM public.subscription_rollout_config c
  WHERE c.id = 1;

  SELECT pg_catalog.count(*)::integer
  INTO v_owner_trials
  FROM public.subscription_trial_ledger l
  WHERE l.owner_user_id = v_user_id;

  IF v_owner_trials >= v_max_trials THEN
    RAISE EXCEPTION 'OWNER_TRIAL_LIMIT_REACHED' USING ERRCODE = '42501';
  END IF;

  -- Exact 7-day server-time trial (never client clock)
  v_trial_ends := v_now + pg_catalog.make_interval(days => COALESCE(v_plan.trial_days, 7));

  INSERT INTO public.business_subscriptions (
    business_id,
    plan_id,
    status,
    access_mode,
    billing_interval,
    trial_started_at,
    trial_ends_at,
    trial_used,
    trial_started_by,
    trial_idempotency_key,
    current_period_start,
    current_period_end,
    cancel_at_period_end,
    canceled_at,
    updated_at
  )
  VALUES (
    p_business_id,
    v_plan.id,
    'trialing',
    'standard',
    v_clean_interval,
    v_now,
    v_trial_ends,
    true,
    v_user_id,
    v_clean_idem,
    v_now,
    v_trial_ends,
    false,
    NULL,
    v_now
  )
  ON CONFLICT (business_id) DO UPDATE
  SET
    plan_id = EXCLUDED.plan_id,
    status = 'trialing',
    access_mode = 'standard',
    billing_interval = EXCLUDED.billing_interval,
    trial_started_at = EXCLUDED.trial_started_at,
    trial_ends_at = EXCLUDED.trial_ends_at,
    trial_used = true,
    trial_started_by = EXCLUDED.trial_started_by,
    trial_idempotency_key = EXCLUDED.trial_idempotency_key,
    current_period_start = EXCLUDED.current_period_start,
    current_period_end = EXCLUDED.current_period_end,
    cancel_at_period_end = false,
    canceled_at = NULL,
    updated_at = v_now;

  INSERT INTO public.subscription_trial_ledger (
    owner_user_id,
    business_id,
    plan_code,
    billing_interval,
    started_at
  )
  VALUES (
    v_user_id,
    p_business_id,
    v_plan.code,
    v_clean_interval,
    v_now
  );

  INSERT INTO public.subscription_events (
    business_id,
    actor_user_id,
    event_type,
    from_plan_code,
    to_plan_code,
    from_status,
    to_status,
    billing_interval,
    metadata
  )
  VALUES (
    p_business_id,
    v_user_id,
    'trial_started',
    NULL,
    v_plan.code,
    COALESCE(v_sub.status, 'inactive'),
    'trialing',
    v_clean_interval,
    pg_catalog.jsonb_build_object(
      'trialDays', v_plan.trial_days,
      'trialEndsAt', v_trial_ends
    )
  );

  RETURN public.get_business_entitlements(p_business_id);
END;
$$;

-- 10.8 change_trial_plan(...): owner-only plan switch during active trial.
--      NEVER extends trial_ends_at and NEVER resets consumed monthly quota.
CREATE OR REPLACE FUNCTION public.change_trial_plan(
  p_business_id uuid,
  p_plan_code text,
  p_billing_interval text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_plan text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_plan_code, '')));
  v_clean_interval text := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_billing_interval, ''))), '');
  v_now timestamptz := pg_catalog.now();
  v_sub public.business_subscriptions%ROWTYPE;
  v_old_plan public.subscription_plans%ROWTYPE;
  v_new_plan public.subscription_plans%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_clean_plan NOT IN ('starter', 'pro', 'business') THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE' USING ERRCODE = '22023';
  END IF;

  IF v_clean_interval IS NOT NULL AND v_clean_interval NOT IN ('monthly', 'annual') THEN
    RAISE EXCEPTION 'INVALID_BILLING_INTERVAL' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_new_plan
  FROM public.subscription_plans sp
  WHERE sp.code = v_clean_plan
    AND sp.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_sub
  FROM public.business_subscriptions bs
  WHERE bs.business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND OR v_sub.access_mode <> 'standard' OR v_sub.status <> 'trialing' THEN
    RAISE EXCEPTION 'TRIAL_NOT_ACTIVE' USING ERRCODE = '42501';
  END IF;

  IF v_sub.trial_ends_at IS NULL OR v_sub.trial_ends_at <= v_now THEN
    RAISE EXCEPTION 'TRIAL_EXPIRED' USING ERRCODE = '42501';
  END IF;

  IF v_sub.plan_id IS NOT NULL THEN
    SELECT * INTO v_old_plan FROM public.subscription_plans WHERE id = v_sub.plan_id;
  END IF;

  -- Preserve original trial_started_at, trial_ends_at, and all subscription_usage rows untouched!
  UPDATE public.business_subscriptions
  SET
    plan_id = v_new_plan.id,
    billing_interval = COALESCE(v_clean_interval, billing_interval),
    updated_at = v_now
  WHERE id = v_sub.id;

  IF v_old_plan.code IS DISTINCT FROM v_new_plan.code
     OR (v_clean_interval IS NOT NULL AND v_clean_interval IS DISTINCT FROM v_sub.billing_interval) THEN
    INSERT INTO public.subscription_events (
      business_id,
      actor_user_id,
      event_type,
      from_plan_code,
      to_plan_code,
      from_status,
      to_status,
      billing_interval,
      metadata
    )
    VALUES (
      p_business_id,
      v_user_id,
      'trial_plan_changed',
      v_old_plan.code,
      v_new_plan.code,
      v_sub.status,
      v_sub.status,
      COALESCE(v_clean_interval, v_sub.billing_interval),
      pg_catalog.jsonb_build_object(
        'preservedTrialEndsAt', v_sub.trial_ends_at
      )
    );

    PERFORM private.emit_notification(
      p_business_id,
      v_user_id,
      'subscription_plan_changed',
      'subscription',
      'owner_only',
      'Plan de prueba actualizado',
      'Tu negocio ahora está evaluando el plan ' || v_new_plan.name || '. La fecha de finalización de la prueba y el uso acumulado se mantienen.',
      NULL,
      'subscription',
      v_sub.id,
      false,
      NULL,
      pg_catalog.jsonb_build_object(
        'fromPlan', v_old_plan.code,
        'toPlan', v_new_plan.code,
        'trialEndsAt', v_sub.trial_ends_at
      )
    );
  END IF;

  RETURN public.get_business_entitlements(p_business_id);
END;
$$;

-- 10.9 consume_subscription_quota(...): atomic, concurrency-safe, idempotent AI quota reservation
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
  v_amount integer := GREATEST(COALESCE(p_amount, 1), 1);
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_existing_res public.subscription_usage_reservations%ROWTYPE;
  v_used integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_feature_key <> 'ai_queries' THEN
    RAISE EXCEPTION 'INVALID_QUOTA_FEATURE' USING ERRCODE = '22023';
  END IF;

  IF v_clean_req IS NULL OR pg_catalog.char_length(v_clean_req) > 128 THEN
    RAISE EXCEPTION 'INVALID_REQUEST_ID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(p_business_id);
  SELECT p.period_start, p.period_end
  INTO v_period_start, v_period_end
  FROM private.current_ai_quota_period(pg_catalog.now()) p;

  IF v_state.is_legacy_migration THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', true,
      'consumed', false,
      'idempotent', false,
      'used', private.count_ai_queries_current_period(p_business_id),
      'limit', NULL,
      'remaining', NULL,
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

  -- Strict idempotency check by request_id
  SELECT *
  INTO v_existing_res
  FROM public.subscription_usage_reservations r
  WHERE r.business_id = p_business_id
    AND r.feature_key = p_feature_key
    AND r.request_id = v_clean_req
  FOR UPDATE;

  IF FOUND AND v_existing_res.status = 'consumed' THEN
    v_used := private.count_ai_queries_current_period(p_business_id);
    RETURN pg_catalog.jsonb_build_object(
      'allowed', true,
      'consumed', false,
      'idempotent', true,
      'used', v_used,
      'limit', v_feat.limit_value,
      'remaining', CASE WHEN v_feat.is_unlimited OR v_feat.limit_value IS NULL THEN NULL ELSE GREATEST(0, v_feat.limit_value - v_used) END,
      'reason', 'IDEMPOTENT_REPLAY'
    );
  END IF;

  INSERT INTO public.subscription_usage (
    business_id,
    feature_key,
    period_start,
    period_end,
    used_count
  )
  VALUES (
    p_business_id,
    p_feature_key,
    v_period_start,
    v_period_end,
    0
  )
  ON CONFLICT (business_id, feature_key, period_start) DO NOTHING;

  SELECT su.used_count
  INTO v_used
  FROM public.subscription_usage su
  WHERE su.business_id = p_business_id
    AND su.feature_key = p_feature_key
    AND su.period_start = v_period_start
  FOR UPDATE;

  IF NOT v_feat.is_unlimited
     AND v_feat.limit_value IS NOT NULL
     AND (v_used + v_amount) > v_feat.limit_value THEN
    RETURN pg_catalog.jsonb_build_object(
      'allowed', false,
      'consumed', false,
      'idempotent', false,
      'used', v_used,
      'limit', v_feat.limit_value,
      'remaining', GREATEST(0, v_feat.limit_value - v_used),
      'periodEnd', v_period_end,
      'reason', 'AI_QUOTA_EXCEEDED'
    );
  END IF;

  UPDATE public.subscription_usage
  SET
    used_count = used_count + v_amount,
    updated_at = pg_catalog.now()
  WHERE business_id = p_business_id
    AND feature_key = p_feature_key
    AND period_start = v_period_start
  RETURNING used_count INTO v_used;

  IF FOUND AND v_existing_res.id IS NOT NULL THEN
    UPDATE public.subscription_usage_reservations
    SET
      status = 'consumed',
      period_start = v_period_start,
      amount = v_amount,
      released_at = NULL
    WHERE id = v_existing_res.id;
  ELSE
    INSERT INTO public.subscription_usage_reservations (
      business_id,
      feature_key,
      request_id,
      period_start,
      amount,
      status,
      created_by
    )
    VALUES (
      p_business_id,
      p_feature_key,
      v_clean_req,
      v_period_start,
      v_amount,
      'consumed',
      v_user_id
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

-- 10.10 release_subscription_quota(...): rolls back consumed AI quota on LLM/processing failure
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

  -- Only the user who created the reservation (or business owner) may release it
  IF v_res.created_by IS DISTINCT FROM v_user_id AND NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  UPDATE public.subscription_usage_reservations
  SET
    status = 'released',
    released_at = pg_catalog.now()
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

-- 10.11 plan_downgrade_preview(...): prepares future downgrade impact without deleting data
CREATE OR REPLACE FUNCTION public.plan_downgrade_preview(
  p_business_id uuid,
  p_target_plan_code text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_plan text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_target_plan_code, '')));
  v_plan public.subscription_plans%ROWTYPE;
  v_products_used integer;
  v_members_active integer;
  v_seats_used integer;
  v_prod_limit integer;
  v_prod_unlimited boolean := false;
  v_team_limit integer;
  v_disabled_features jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_plan
  FROM public.subscription_plans sp
  WHERE sp.code = v_clean_plan
    AND sp.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE' USING ERRCODE = '22023';
  END IF;

  v_products_used := private.count_active_products(p_business_id);
  SELECT pg_catalog.count(*)::integer INTO v_members_active FROM public.business_members WHERE business_id = p_business_id;
  v_seats_used := private.count_team_seats(p_business_id);

  SELECT spf.is_unlimited, spf.limit_value
  INTO v_prod_unlimited, v_prod_limit
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_plan.id AND spf.feature_key = 'products';

  SELECT spf.limit_value
  INTO v_team_limit
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_plan.id AND spf.feature_key = 'team_members';

  SELECT COALESCE(pg_catalog.jsonb_agg(spf.feature_key ORDER BY spf.feature_key), '[]'::jsonb)
  INTO v_disabled_features
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_plan.id
    AND spf.is_enabled = false;

  RETURN pg_catalog.jsonb_build_object(
    'targetPlanCode', v_plan.code,
    'targetPlanName', v_plan.name,
    'productsUsed', v_products_used,
    'productsLimit', CASE WHEN v_prod_unlimited THEN NULL ELSE v_prod_limit END,
    'productsExceedLimit', (NOT COALESCE(v_prod_unlimited, false) AND v_prod_limit IS NOT NULL AND v_products_used > v_prod_limit),
    'productsExcessCount', CASE WHEN NOT COALESCE(v_prod_unlimited, false) AND v_prod_limit IS NOT NULL THEN GREATEST(0, v_products_used - v_prod_limit) ELSE 0 END,
    'activeMembers', v_members_active,
    'occupiedSeats', v_seats_used,
    'teamMembersLimit', v_team_limit,
    'membersExceedLimit', (v_team_limit IS NOT NULL AND v_members_active > v_team_limit),
    'membersToSelectCount', CASE WHEN v_team_limit IS NOT NULL THEN GREATEST(0, v_members_active - v_team_limit) ELSE 0 END,
    'requiresMemberSelection', (v_team_limit IS NOT NULL AND v_members_active > v_team_limit),
    'disabledFeatures', v_disabled_features
  );
END;
$$;

-- 10.12 sync_trial_notifications(p_business_id): deduplicated owner-only trial alerts
--       Emits alerts at <=3 days left, <=1 day left, and expired, reusing FASE 3 notifications.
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

  SELECT *
  INTO v_sub
  FROM public.business_subscriptions bs
  WHERE bs.business_id = p_business_id;

  IF NOT FOUND OR v_sub.access_mode <> 'standard' OR v_sub.trial_ends_at IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('emitted', 'none');
  END IF;

  IF v_sub.status NOT IN ('trialing', 'expired') THEN
    RETURN pg_catalog.jsonb_build_object('emitted', 'none');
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

-- Lock down EXECUTE grants on all new public RPCs
REVOKE ALL ON FUNCTION public.get_subscription_plans() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_business_subscription(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_subscription_usage(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_business_entitlements(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_feature_access(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_plan_limit(uuid, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.start_business_trial(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.change_trial_plan(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.consume_subscription_quota(uuid, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_subscription_quota(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.plan_downgrade_preview(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sync_trial_notifications(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_subscription_plans() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_business_subscription(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_subscription_usage(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_business_entitlements(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_feature_access(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_plan_limit(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_business_trial(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.change_trial_plan(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_subscription_quota(uuid, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_subscription_quota(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.plan_downgrade_preview(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_trial_notifications(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. Transactional Backend Enforcement Triggers Across All Commercial Tables
--     Guarantees enforcement regardless of entry point (PostgREST, RPC, AI,
--     concurrent transactions) while preserving 100% of FASE 1-5 & FIX 01-10 logic.
-- ----------------------------------------------------------------------------

-- 11.1 Products: active product limit on INSERT / RESTORE; write-allowed on all mutations;
--      editing or archiving existing active products NEVER consumes additional product capacity.
CREATE OR REPLACE FUNCTION private.guard_subscription_products()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM private.assert_subscription_write_allowed(NEW.business_id);

  IF TG_OP = 'INSERT' THEN
    IF NEW.archived_at IS NULL THEN
      PERFORM private.assert_plan_capacity(NEW.business_id, 'products', 1, NULL);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Restoring an archived product back to active consumes 1 product slot
    IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN
      PERFORM private.assert_plan_capacity(NEW.business_id, 'products', 1, NULL);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_products() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_products ON public.products;
CREATE TRIGGER trg_guard_subscription_products
  BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_products();

-- 11.2 Sales: unlimited on active/trialing plans, blocked when read-only/expired
CREATE OR REPLACE FUNCTION private.guard_subscription_sales()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM private.assert_subscription_write_allowed(NEW.business_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_sales() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_sales ON public.sales;
CREATE TRIGGER trg_guard_subscription_sales
  BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_sales();

-- 11.3 Expenses: unlimited on active/trialing plans, blocked when read-only/expired
CREATE OR REPLACE FUNCTION private.guard_subscription_expenses()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM private.assert_subscription_write_allowed(COALESCE(NEW.business_id, OLD.business_id));
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_expenses() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_expenses ON public.expenses;
CREATE TRIGGER trg_guard_subscription_expenses
  BEFORE INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_expenses();

-- 11.4 Inventory movements: blocked when read-only/expired
CREATE OR REPLACE FUNCTION private.guard_subscription_inventory_movements()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM private.assert_subscription_write_allowed(NEW.business_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_inventory_movements() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_inventory_movements ON public.inventory_movements;
CREATE TRIGGER trg_guard_subscription_inventory_movements
  BEFORE INSERT ON public.inventory_movements
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_inventory_movements();

-- 11.5 Team Invitations: enforces `team_members` limit (owner + active members + valid pending invites)
--      Cancelling or expiring an invitation is always allowed and immediately frees capacity.
CREATE OR REPLACE FUNCTION private.guard_subscription_invitations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'pending' AND NEW.expires_at > pg_catalog.now() THEN
      PERFORM private.assert_plan_capacity(NEW.business_id, 'team_members', 1, NULL);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Re-activating an expired invitation back to pending consumes a seat
    IF NEW.status = 'pending'
       AND NEW.expires_at > pg_catalog.now()
       AND (OLD.status <> 'pending' OR OLD.expires_at <= pg_catalog.now()) THEN
      PERFORM private.assert_plan_capacity(NEW.business_id, 'team_members', 1, NEW.id);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_invitations() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_invitations ON public.business_invitations;
CREATE TRIGGER trg_guard_subscription_invitations
  BEFORE INSERT OR UPDATE ON public.business_invitations
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_invitations();

-- 11.6 Team Members: allows initial owner bootstrap (0 existing members), enforces seat limit
--      on every subsequent member insertion (e.g., invitation acceptance / concurrent races).
CREATE OR REPLACE FUNCTION private.guard_subscription_members()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_existing_members integer := 0;
  v_state record;
  v_feat public.subscription_plan_features%ROWTYPE;
BEGIN
  -- Serialize concurrent membership insertions for this business
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_sub_cap:team_members:' || NEW.business_id::text)
  );

  SELECT pg_catalog.count(*)::integer
  INTO v_existing_members
  FROM public.business_members bm
  WHERE bm.business_id = NEW.business_id;

  -- Initial owner bootstrap during business creation is always allowed
  IF v_existing_members = 0 AND NEW.role = 'owner' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_state FROM private.resolve_subscription_state(NEW.business_id);

  IF COALESCE(v_state.is_legacy_migration, false) THEN
    RETURN NEW;
  END IF;

  IF NOT COALESCE(v_state.is_write_allowed, false) THEN
    IF v_state.effective_status = 'expired' THEN
      RAISE EXCEPTION 'TRIAL_EXPIRED' USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY:%', COALESCE(v_state.effective_status, 'inactive')
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT *
  INTO v_feat
  FROM public.subscription_plan_features spf
  WHERE spf.plan_id = v_state.plan_id
    AND spf.feature_key = 'team_members';

  IF NOT FOUND OR NOT v_feat.is_enabled THEN
    RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN:team_members' USING ERRCODE = '42501';
  END IF;

  IF NOT v_feat.is_unlimited
     AND v_feat.limit_value IS NOT NULL
     AND (v_existing_members + 1) > v_feat.limit_value THEN
    RAISE EXCEPTION 'TEAM_MEMBER_LIMIT_EXCEEDED:%:%:%',
      GREATEST(0, v_feat.limit_value - v_existing_members),
      1,
      v_feat.limit_value
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_members() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_members ON public.business_members;
CREATE TRIGGER trg_guard_subscription_members
  BEFORE INSERT ON public.business_members
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_members();

-- 11.7 Bulk Import Feature Gate + Whole-Batch Product Capacity Verification (No Silent Partial Imports)
CREATE OR REPLACE FUNCTION private.guard_subscription_bulk_import_jobs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_new_products integer := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM private.assert_subscription_feature_enabled(NEW.business_id, 'bulk_import');
  ELSIF TG_OP = 'UPDATE' AND NEW.status IN ('ready', 'executed') AND OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM private.assert_subscription_feature_enabled(NEW.business_id, 'bulk_import');

    IF NEW.status = 'ready' AND NEW.mode IN ('create_only', 'upsert_catalog') THEN
      SELECT pg_catalog.count(*)::integer
      INTO v_new_products
      FROM public.ai_import_rows r
      WHERE r.job_id = NEW.id
        AND r.matched_product_id IS NULL
        AND r.errors = '[]'::jsonb;

      IF v_new_products > 0 THEN
        PERFORM private.assert_plan_capacity(NEW.business_id, 'products', v_new_products, NULL);
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_subscription_bulk_import_jobs() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_subscription_bulk_import_jobs ON public.ai_import_jobs;
CREATE TRIGGER trg_guard_subscription_bulk_import_jobs
  BEFORE INSERT OR UPDATE ON public.ai_import_jobs
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_subscription_bulk_import_jobs();

-- Enhance confirm_inventory_import to check total batch capacity BEFORE inserting row 1
-- (Preserves 100% of FASE 3 confirm_inventory_import behavior + atomic whole-batch rejection)
CREATE OR REPLACE FUNCTION public.confirm_inventory_import(p_job uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  j public.ai_import_jobs;
  r public.ai_import_rows;
  prod public.products;
  ids uuid[];
  delta integer;
  n integer := 0;
  v_new_product_count integer := 0;
BEGIN
  SELECT * INTO j FROM public.ai_import_jobs WHERE id = p_job AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT private.can_manage_business(j.business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF j.status = 'executed' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'executed', 'already_executed', true);
  END IF;
  IF j.status <> 'ready' OR j.expires_at <= pg_catalog.now() OR EXISTS (SELECT 1 FROM public.ai_import_rows WHERE job_id = j.id AND errors <> '[]'::jsonb) THEN
    RAISE EXCEPTION 'IMPORT_NOT_READY';
  END IF;

  -- S02: Enforce bulk_import feature access & full batch product capacity atomically BEFORE any insert
  PERFORM private.assert_subscription_feature_enabled(j.business_id, 'bulk_import');

  LOCK TABLE public.products IN SHARE ROW EXCLUSIVE MODE;

  IF j.mode IN ('create_only', 'upsert_catalog') THEN
    SELECT pg_catalog.count(*)::integer
    INTO v_new_product_count
    FROM public.ai_import_rows
    WHERE job_id = j.id
      AND matched_product_id IS NULL;

    IF v_new_product_count > 0 THEN
      PERFORM private.assert_plan_capacity(j.business_id, 'products', v_new_product_count, NULL);
    END IF;
  END IF;

  FOR r IN SELECT * FROM public.ai_import_rows WHERE job_id = j.id ORDER BY row_number LOOP
    SELECT pg_catalog.array_agg(id)
    INTO ids
    FROM public.products
    WHERE business_id = j.business_id
      AND archived_at IS NULL
      AND ((r.barcode IS NOT NULL AND barcode = r.barcode) OR pg_catalog.lower(pg_catalog.btrim(name)) = pg_catalog.lower(pg_catalog.btrim(r.name)));

    IF COALESCE(pg_catalog.cardinality(ids), 0) > 1 OR (CASE WHEN pg_catalog.cardinality(ids) = 1 THEN ids[1] END) IS DISTINCT FROM r.matched_product_id THEN
      RAISE EXCEPTION 'CATALOG_CHANGED';
    END IF;
    IF r.quantity IS NULL THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    IF r.matched_product_id IS NULL THEN
      IF j.mode NOT IN ('create_only','upsert_catalog') OR r.price IS NULL THEN
        RAISE EXCEPTION 'INVALID_NEW_PRODUCT';
      END IF;
      PERFORM public.create_product_with_initial_stock(j.business_id, r.name, r.price, r.quantity, 0, NULL, NULL, NULL, NULL, r.barcode, NULL);
    ELSE
      IF j.mode = 'create_only' THEN
        RAISE EXCEPTION 'EXISTING_PRODUCT';
      END IF;
      SELECT *
      INTO STRICT prod
      FROM public.products
      WHERE id = r.matched_product_id
        AND business_id = j.business_id
        AND archived_at IS NULL
      FOR UPDATE;

      delta := CASE WHEN j.mode = 'update_stock_delta' THEN r.quantity ELSE r.quantity - prod.stock END;
      IF j.mode = 'upsert_catalog' THEN
        IF r.price IS NULL THEN
          RAISE EXCEPTION 'INVALID_PRICE';
        END IF;
        UPDATE public.products
        SET name = r.name, price = r.price, barcode = COALESCE(r.barcode, barcode), updated_at = pg_catalog.now()
        WHERE id = prod.id;
      END IF;
      IF delta <> 0 THEN
        PERFORM public.adjust_inventory(
          j.business_id,
          prod.id,
          CASE WHEN delta > 0 THEN 'add' ELSE 'remove' END,
          pg_catalog.abs(delta),
          'Importación ' || j.id::text
        );
      END IF;
    END IF;
    n := n + 1;
  END LOOP;

  IF n = 0 THEN
    RAISE EXCEPTION 'EMPTY_IMPORT';
  END IF;

  UPDATE public.ai_import_jobs SET status = 'executed' WHERE id = j.id;

  PERFORM private.emit_notification(
    j.business_id,
    auth.uid(),
    'inventory_import_completed',
    'inventory',
    'managers',
    'Importación de inventario completada',
    'Se procesaron ' || n || CASE WHEN n = 1 THEN ' producto correctamente.' ELSE ' productos correctamente.' END,
    NULL,
    'inventory',
    j.id,
    false,
    'import_completed:' || j.id::text,
    pg_catalog.jsonb_build_object(
      'jobId', j.id,
      'rowsCount', n,
      'mode', j.mode
    )
  );

  RETURN pg_catalog.jsonb_build_object('status', 'executed', 'rows', n, 'already_executed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_inventory_import(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_inventory_import(uuid) TO authenticated;
