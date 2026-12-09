import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import {
  hasFeatureEntitlement,
  isFeatureInPlan,
  isReadOnlySubscription,
  isValidBusinessEntitlements,
} from '../src/utils/subscriptionEntitlements';
import { subscriptionRepository } from '../src/repositories/subscriptionRepository';
import { supabase } from '../src/lib/supabaseClient';
import type { BusinessEntitlements } from '../src/types/cuadralo';

describe('Phase 1 Stabilization — Dashboard Error & Entitlement Guards', () => {
  it('treats empty array [] and malformed get_business_entitlements responses as null (never expired read-only)', async () => {
    expect(isValidBusinessEntitlements(null)).toBe(false);
    expect(isValidBusinessEntitlements(undefined)).toBe(false);
    expect(isValidBusinessEntitlements([])).toBe(false);
    expect(isValidBusinessEntitlements({})).toBe(false);
    expect(isReadOnlySubscription([] as unknown as BusinessEntitlements)).toBe(false);
    expect(isReadOnlySubscription({} as unknown as BusinessEntitlements)).toBe(false);
    expect(hasFeatureEntitlement([] as unknown as BusinessEntitlements, 'basic_reports')).toBe(true);
    expect(isFeatureInPlan([] as unknown as BusinessEntitlements, 'basic_reports')).toBe(true);

    if (!supabase) {
      throw new Error('Supabase test client must be initialized');
    }
    const originalRpc = supabase.rpc.bind(supabase);
    try {
      (supabase as unknown as { rpc: unknown }).rpc = async () => ({
        data: [],
        error: null,
      });
      const result = await subscriptionRepository.getBusinessEntitlements(
        '22222222-2222-4222-8222-222222222222'
      );
      expect(result).toBeNull();
    } finally {
      (supabase as unknown as { rpc: unknown }).rpc = originalRpc;
    }
  });

  it('suppresses HomeScreen performance metrics and chart whenever dataLoadError is active', () => {
    const homeSource = readFileSync(resolve(process.cwd(), 'src/screens/HomeScreen.tsx'), 'utf8');
    expect(homeSource).toContain('dataLoadError,');
    expect(homeSource).toContain('{dataLoadError ? null : isLoading ? (');
    expect(homeSource).toContain('{canViewFinancials && !isLoading && !dataLoadError && (');
  });

  it('keeps Cuadralo CI configured with ffmpeg and isolated Supabase test fixture matching Cuadralo quality', () => {
    const ciYml = readFileSync(resolve(process.cwd(), '.github/workflows/ci.yml'), 'utf8');
    expect(ciYml).toContain('ffmpeg');
    expect(ciYml).toContain('VITE_SUPABASE_URL=https://xtumewhjfajrwgadzysi.supabase.co');
    expect(ciYml).toContain('VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_test_fixture');
  });
});

describe('Phase 1 Stabilization — Real PostgreSQL (PGlite) Trial Ledger Trigger & Concurrency Fixture', () => {
  it('handles both NULL and non-NULL auth.users.created_at in private.init_business_subscription_on_create without violating NOT NULL on started_at', async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE SCHEMA IF NOT EXISTS private;
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        email_confirmed_at timestamptz,
        created_at timestamptz
      );

      CREATE TABLE public.businesses (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        created_by uuid NOT NULL REFERENCES auth.users(id)
      );

      CREATE TABLE public.subscription_plans (
        id uuid PRIMARY KEY,
        code text UNIQUE NOT NULL,
        is_active boolean NOT NULL DEFAULT true
      );

      CREATE TABLE public.subscription_rollout_config (
        id integer PRIMARY KEY,
        max_trials_per_owner integer NOT NULL,
        enforce_for_new_businesses boolean NOT NULL DEFAULT true
      );

      CREATE TABLE public.business_subscriptions (
        business_id uuid PRIMARY KEY REFERENCES public.businesses(id),
        plan_id uuid REFERENCES public.subscription_plans(id),
        status text NOT NULL,
        access_mode text NOT NULL,
        billing_interval text,
        trial_started_at timestamptz,
        trial_ends_at timestamptz,
        trial_used boolean NOT NULL DEFAULT false,
        trial_started_by uuid,
        current_period_start timestamptz,
        current_period_end timestamptz
      );

      CREATE TABLE public.subscription_trial_ledger (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_user_id uuid NOT NULL REFERENCES auth.users(id),
        business_id uuid NOT NULL REFERENCES public.businesses(id),
        plan_code text NOT NULL,
        billing_interval text NOT NULL,
        started_at timestamptz NOT NULL
      );

      INSERT INTO public.subscription_plans(id, code, is_active)
      VALUES ('10000000-0000-4000-8000-000000000001', 'pro', true);

      INSERT INTO public.subscription_rollout_config(id, max_trials_per_owner, enforce_for_new_businesses)
      VALUES (1, 1, true);
    `);

    const migrationSql = readFileSync(
      resolve(
        process.cwd(),
        'supabase/migrations/20261222000000_fix_trial_ledger_started_at_null_guard.sql'
      ),
      'utf8'
    );
    await db.exec(migrationSql);

    await db.exec(`
      CREATE TRIGGER trg_init_business_subscription_on_create
      AFTER INSERT ON public.businesses
      FOR EACH ROW
      EXECUTE FUNCTION private.init_business_subscription_on_create();
    `);

    // Case 1: auth.users row with NULL created_at (reproduces concurrent-sales.py & legacy SQL fixtures)
    const nullUserId = 'a0000000-0000-4000-8000-000000000101';
    const nullBizId = 'b0000000-0000-4000-8000-000000000101';
    await db.exec(`
      INSERT INTO auth.users(id, email) VALUES ('${nullUserId}', 'null-created@example.invalid');
      INSERT INTO public.businesses(id, name, created_by) VALUES ('${nullBizId}', 'Null Created Biz', '${nullUserId}');
    `);

    const nullLedger = await db.query<{ started_at: string | null }>(
      `SELECT started_at FROM public.subscription_trial_ledger WHERE business_id = $1`,
      [nullBizId]
    );
    expect(nullLedger.rows.length).toBe(1);
    expect(nullLedger.rows[0].started_at).not.toBeNull();

    const nullSub = await db.query<{ status: string; trial_started_at: string | null }>(
      `SELECT status, trial_started_at FROM public.business_subscriptions WHERE business_id = $1`,
      [nullBizId]
    );
    expect(nullSub.rows[0].status).toBe('trialing');
    expect(nullSub.rows[0].trial_started_at).not.toBeNull();

    // Case 2: auth.users row with explicit past created_at (> 7 days ago -> expired trial preserved accurately)
    const oldUserId = 'a0000000-0000-4000-8000-000000000102';
    const oldBizId = 'b0000000-0000-4000-8000-000000000102';
    await db.exec(`
      INSERT INTO auth.users(id, email, email_confirmed_at, created_at)
      VALUES ('${oldUserId}', 'old-user@example.invalid', now() - interval '10 days', now() - interval '10 days');
      INSERT INTO public.businesses(id, name, created_by)
      VALUES ('${oldBizId}', 'Old User Biz', '${oldUserId}');
    `);

    const oldSub = await db.query<{ status: string }>(
      `SELECT status FROM public.business_subscriptions WHERE business_id = $1`,
      [oldBizId]
    );
    expect(oldSub.rows[0].status).toBe('expired');

    await db.close();
  });

  it('seeds created_at/email_confirmed_at and compares numeric(14,3) stock safely in tests/concurrent-sales.py', () => {
    const py = readFileSync(resolve(process.cwd(), 'tests/concurrent-sales.py'), 'utf8');
    expect(py).toContain('insert into auth.users(id,email,email_confirmed_at,created_at)');
    expect(py).toContain('Decimal(');
    expect(py).toContain("Decimal('0')");
  });
});
