import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeAnnualMonthlyEquivalentCents,
  computeAnnualPriceCents,
  formatUsdCents,
  getUsagePercentage,
  getUsageTone,
  hasFeatureEntitlement,
  isReadOnlySubscription,
} from '../src/utils/subscriptionEntitlements';
import { translateSupabaseError } from '../src/services/supabaseErrors';
import { es } from '../src/i18n/locales/es';
import { en } from '../src/i18n/locales/en';
import { pt } from '../src/i18n/locales/pt';
import { fr } from '../src/i18n/locales/fr';
import { it as itLocale } from '../src/i18n/locales/it';
import { de } from '../src/i18n/locales/de';
import { nl } from '../src/i18n/locales/nl';
import { ht } from '../src/i18n/locales/ht';

const OWNER_LEGACY_ID = '11111111-1111-4111-8111-111111111101';
const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A_ID = '33333333-3333-4333-8333-333333333333';
const INVITED_USER_1_ID = '33333333-3333-4333-8333-333333333341';
const INVITED_USER_2_ID = '33333333-3333-4333-8333-333333333342';
const OWNER_B_ID = '44444444-4444-4444-8444-444444444444';
const OWNER_ABUSE_ID = '55555555-5555-4555-8555-555555555555';

function readMigration(filename: string): string {
  return readFileSync(
    resolve(process.cwd(), 'supabase/migrations', filename),
    'utf8'
  );
}

async function asAuthenticated<T>(
  db: PGlite,
  userId: string,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>,
  email?: string
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE authenticated;');
    await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true);", [
      userId,
    ]);
    if (email) {
      await tx.query("SELECT set_config('request.jwt.claim.email', $1, true);", [
        email,
      ]);
    }
    return fn(tx);
  });
}

async function asServiceRole<T>(
  db: PGlite,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE service_role;');
    return fn(tx);
  });
}

async function expectSqlFailure(
  promise: Promise<unknown>,
  expectedPattern: RegExp
): Promise<void> {
  let caught: unknown = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).not.toBeNull();
  const message =
    caught instanceof Error ? caught.message : String(caught ?? '');
  expect(message).toMatch(expectedPattern);
}

function collectKeyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeyPaths(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

describe('FASE S01 & S02 — Subscriptions, 7-Day Free Trial, Entitlements, Quotas & Security (Real PostgreSQL)', () => {
  let db: PGlite;
  let legacyBizId: string;
  let bizAId: string;
  let bizBId: string;

  beforeAll(async () => {
    db = new PGlite();

    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

      CREATE PUBLICATION supabase_realtime;

      CREATE SCHEMA IF NOT EXISTS auth;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
      );

      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE OR REPLACE FUNCTION auth.jwt()
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      AS $$
        SELECT jsonb_build_object(
          'sub', NULLIF(current_setting('request.jwt.claim.sub', true), ''),
          'email', NULLIF(current_setting('request.jwt.claim.email', true), '')
        );
      $$;

      CREATE SCHEMA IF NOT EXISTS storage;
      GRANT USAGE ON SCHEMA storage TO public, anon, authenticated, service_role;
      CREATE TABLE storage.buckets (
        id text PRIMARY KEY,
        name text NOT NULL,
        public boolean NOT NULL DEFAULT false,
        file_size_limit bigint NULL,
        allowed_mime_types text[] NULL
      );
      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL,
        name text NOT NULL,
        owner uuid NULL
      );
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

      CREATE OR REPLACE FUNCTION storage.foldername(name text)
      RETURNS text[]
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT string_to_array(name, '/');
      $$;

      CREATE SCHEMA IF NOT EXISTS extensions;
      GRANT USAGE ON SCHEMA extensions TO public, anon, authenticated, service_role;
      CREATE OR REPLACE FUNCTION extensions.gen_salt(type text, iter integer DEFAULT 10)
      RETURNS text
      LANGUAGE sql
      AS $$ SELECT 'mock_salt_' || iter::text; $$;
      CREATE OR REPLACE FUNCTION extensions.crypt(password text, salt text)
      RETURNS text
      LANGUAGE sql
      AS $$ SELECT split_part(salt, '$', 1) || '$' || encode(sha256(convert_to(password || ':' || split_part(salt, '$', 1), 'UTF8')), 'hex'); $$;
      CREATE OR REPLACE FUNCTION extensions.unaccent(val text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT translate(val, 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÑáàâãäéèêëíìîïóòôõöúùûüñ', 'AAAAAEEEEIIIIOOOOOUUUUNaaaaaeeeeiiiiooooouuuun');
      $$;
      CREATE OR REPLACE FUNCTION public.unaccent(val text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT extensions.unaccent(val);
      $$;
    `);

    const orderedMigrations = [
      '20261202_0001_cuadralo_core_schema_and_rls.sql',
      '20261202_0002_cuadralo_rpcs_storage_and_realtime.sql',
      '20261202_0003_cuadralo_onboarding_and_business_prefs.sql',
      '20261203212547_account_preferences_and_help.sql',
      '20261203213910_expanded_languages.sql',
      '20261204000000_account_i18n_invitations_rbac.sql',
      '20261204031143_optional_manual_sale_tax_settings.sql',
      '20261204032343_manual_sale_tax_discount_calculation.sql',
      '20261205000000_ai_conversational_ux_and_security.sql',
      '20261206000000_sales_management_audit_and_ai_pricing.sql',
      '20261204041712_ai_security_and_sale_integrity.sql',
      '20261204042321_ai_import_staging.sql',
      '20261204042413_stage_inventory_import.sql',
      '20261204042513_confirm_inventory_import.sql',
      '20261204042522_stage_import_internal_permissions.sql',
      '20261204042604_revise_inventory_import.sql',
      '20261204043417_ai_inventory_alerts.sql',
      '20261204043940_ai_query_performance_indexes.sql',
      '20261204044247_audit_product_and_pending_action_permissions.sql',
      '20261204044654_p0_product_write_and_dangerous_grants.sql',
      '20261204044755_p0_revoke_remaining_truncate.sql',
      '20261204045010_p0_adjust_inventory_authorization.sql',
      '20261204045114_p0_rpc_finite_values_and_stock_role.sql',
      '20261204045448_p0_sale_request_fingerprint.sql',
      '20261204045614_p0_sale_edit_tax_snapshot.sql',
      '20261204045800_p0_legacy_idempotency_explicit_conflict.sql',
      '20261207000000_archive_products_and_owner_security_pin.sql',
      '20261208000000_restore_profile_preferences.sql',
      '20261209000000_ai_memory_search_restore_and_rbac.sql',
      '20261210000000_ai_stabilization_security_and_idempotency.sql',
      '20261211000000_ai_audio_attachment_mime_types.sql',
      '20261212000000_ai_inventory_summary_rpc.sql',
      '20261213000000_p0_notifications_rls_per_user_reads.sql',
      '20261205192523_reconcile_production_schema.sql',
      '20261214000000_p0_employee_financial_isolation_and_rbac.sql',
      '20261215000000_notifications_v2_categories_dedup_preferences.sql',
      '20261216000000_ai_conversational_intelligence_memory_and_tools.sql',
      '20261217000000_performance_indexes_telemetry_and_guardrails.sql',
    ];

    for (const file of orderedMigrations) {
      if (file === '20261205000000_ai_conversational_ux_and_security.sql') {
        await db.exec(`
          CREATE SCHEMA IF NOT EXISTS private;
          CREATE OR REPLACE FUNCTION private.set_updated_at()
          RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
          AS $$ BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END; $$;
          CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid)
          RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
          AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid()); $$;
          CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid)
          RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
          AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid() AND bm.role IN ('owner', 'admin')); $$;
          CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
          RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
          AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid() AND bm.role = 'owner'); $$;

          CREATE TABLE IF NOT EXISTS public.ai_conversations (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
          );
          CREATE TABLE IF NOT EXISTS public.ai_messages (
            id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
            conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
            role text NOT NULL CHECK (role IN ('user', 'assistant')),
            content text NOT NULL DEFAULT '',
            metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
            created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
          );
          CREATE TABLE IF NOT EXISTS public.ai_actions (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
            conversation_id uuid NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
            kind text NOT NULL,
            payload jsonb NOT NULL DEFAULT '{}'::jsonb,
            status text NOT NULL DEFAULT 'pending',
            result jsonb NULL,
            executed_at timestamptz NULL,
            created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
            updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
          );
        `);
      }
      if (file === '20261204044247_audit_product_and_pending_action_permissions.sql') {
        await db.exec(
          'DROP FUNCTION IF EXISTS public.create_product_with_initial_stock(uuid, text, numeric, integer, integer, text, text, text, text, text, numeric);'
        );
      }
      if (file === '20261204045010_p0_adjust_inventory_authorization.sql') {
        await db.exec(
          'DROP FUNCTION IF EXISTS public.adjust_inventory(uuid, uuid, text, integer, text);'
        );
      }
      let sql = readMigration(file);
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS\s+pgcrypto[^;]*;/gi, '');
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS\s+unaccent[^;]*;/gi, '');
      await db.exec(sql);
    }

    // Seed users BEFORE S01/S02 migration to test legacy business transition!
    await db.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${OWNER_LEGACY_ID}', 'legacy@cuadralo.test', '{"full_name":"Owner Legacy"}'::jsonb),
        ('${OWNER_A_ID}', 'owner.a@cuadralo.test', '{"full_name":"Owner A"}'::jsonb),
        ('${ADMIN_A_ID}', 'admin.a@cuadralo.test', '{"full_name":"Admin A"}'::jsonb),
        ('${EMPLOYEE_A_ID}', 'emp.a@cuadralo.test', '{"full_name":"Employee A"}'::jsonb),
        ('${INVITED_USER_1_ID}', 'invite1@cuadralo.test', '{"full_name":"Invite 1"}'::jsonb),
        ('${INVITED_USER_2_ID}', 'invite2@cuadralo.test', '{"full_name":"Invite 2"}'::jsonb),
        ('${OWNER_B_ID}', 'owner.b@cuadralo.test', '{"full_name":"Owner B"}'::jsonb),
        ('${OWNER_ABUSE_ID}', 'abuse@cuadralo.test', '{"full_name":"Abuse Owner"}'::jsonb);
    `);

    // Create a pre-existing legacy business BEFORE applying S01/S02 migration
    legacyBizId = await asAuthenticated(db, OWNER_LEGACY_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Negocio Legacy', 'DOP', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });

    // Apply S01/S02 migration AND re-apply to verify 100% idempotency
    const s01s02Sql = readMigration(
      '20261219000000_subscriptions_entitlements_and_quotas.sql'
    );
    await db.exec(s01s02Sql);
    await db.exec(s01s02Sql);

    // Enable strict enforcement for newly created businesses (production rollout flag)
    await db.exec(
      `UPDATE public.subscription_rollout_config SET enforce_for_new_businesses = true WHERE id = 1;`
    );

    // Create Business A & Business B AFTER rollout enabled -> must start inactive!
    bizAId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Tienda Alfa', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });

    bizBId = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Tienda Beta', 'USD', 'America/Santo_Domingo', 'US') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });
  });

  afterAll(async () => {
    await db.close();
  });

  it('1. Seeds exclusively Starter, Pro, and Business plans in USD cents with 20% annual discount and 7-day trial (no free plan)', async () => {
    const plans = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ get_subscription_plans: Array<Record<string, unknown>> }>(
        `SELECT public.get_subscription_plans()`
      );
      return res.rows[0].get_subscription_plans;
    });

    expect(plans.length).toBe(3);
    expect(plans.map((p) => p.code)).toEqual(['starter', 'pro', 'business']);

    const starter = plans[0];
    const pro = plans[1];
    const business = plans[2];

    expect(starter.monthlyPriceCents).toBe(999);
    expect(starter.annualPriceCents).toBe(9590);
    expect(starter.annualDiscountPercentage).toBe(20);
    expect(starter.trialDays).toBe(7);
    expect(starter.currency).toBe('USD');

    expect(pro.monthlyPriceCents).toBe(1999);
    expect(pro.annualPriceCents).toBe(19190);
    expect(pro.annualDiscountPercentage).toBe(20);
    expect(pro.trialDays).toBe(7);

    expect(business.monthlyPriceCents).toBe(3999);
    expect(business.annualPriceCents).toBe(38390);
    expect(business.annualDiscountPercentage).toBe(20);
    expect(business.trialDays).toBe(7);

    const starterF = starter.features as Record<string, { enabled: boolean; unlimited: boolean; limit: number | null; resetPeriod: string }>;
    const proF = pro.features as Record<string, { enabled: boolean; unlimited: boolean; limit: number | null; resetPeriod: string }>;
    const bizF = business.features as Record<string, { enabled: boolean; unlimited: boolean; limit: number | null; resetPeriod: string }>;

    expect(starterF.products).toMatchObject({ enabled: true, unlimited: false, limit: 100 });
    expect(starterF.team_members).toMatchObject({ enabled: true, unlimited: false, limit: 1 });
    expect(starterF.ai_queries).toMatchObject({ enabled: true, unlimited: false, limit: 100, resetPeriod: 'monthly' });
    expect(starterF.advanced_reports.enabled).toBe(false);
    expect(starterF.bulk_import.enabled).toBe(false);
    expect(starterF.advanced_export.enabled).toBe(false);
    expect(starterF.priority_support.enabled).toBe(false);

    expect(proF.products).toMatchObject({ enabled: true, unlimited: false, limit: 1000 });
    expect(proF.team_members).toMatchObject({ enabled: true, unlimited: false, limit: 2 });
    expect(proF.ai_queries).toMatchObject({ enabled: true, unlimited: false, limit: 500, resetPeriod: 'monthly' });
    expect(proF.advanced_reports.enabled).toBe(true);
    expect(proF.bulk_import.enabled).toBe(true);
    expect(proF.advanced_export.enabled).toBe(true);
    expect(proF.priority_support.enabled).toBe(false);

    expect(bizF.products).toMatchObject({ enabled: true, unlimited: true, limit: null });
    expect(bizF.team_members).toMatchObject({ enabled: true, unlimited: false, limit: 5 });
    expect(bizF.ai_queries).toMatchObject({ enabled: true, unlimited: false, limit: 2000, resetPeriod: 'monthly' });
    expect(bizF.priority_support.enabled).toBe(true);
  });

  it('2. Protects pre-existing legacy businesses via access_mode=legacy_migration without faking paid status', async () => {
    const legacyEnt = await asAuthenticated(db, OWNER_LEGACY_ID, async (tx) => {
      const res = await tx.query<{ get_business_entitlements: Record<string, unknown> }>(
        `SELECT public.get_business_entitlements($1)`,
        [legacyBizId]
      );
      return res.rows[0].get_business_entitlements;
    });

    const legacySub = legacyEnt.subscription as Record<string, unknown>;
    expect(legacySub.accessMode).toBe('legacy_migration');
    expect(legacyEnt.isLegacyMigration).toBe(true);
    expect(legacySub.storedStatus).toBe('inactive');
    expect(legacyEnt.isReadOnly).toBe(false);
    expect(legacyEnt.isWriteAllowed).toBe(true);

    // Legacy business can still operate smoothly without interruption
    const created = await asAuthenticated(db, OWNER_LEGACY_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Café Legacy', 120, 10, 2, 'Bebidas', 'unidad', NULL, NULL, NULL, 60)`,
        [legacyBizId]
      );
      return res.rows[0].id;
    });
    expect(created).toBeTruthy();
  });

  it('3. New business starts inactive with writes blocked until owner selects plan and activates 7-day trial without card', async () => {
    const beforeEnt = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ get_business_entitlements: Record<string, unknown> }>(
        `SELECT public.get_business_entitlements($1)`,
        [bizAId]
      );
      return res.rows[0].get_business_entitlements;
    });

    const beforeSub = beforeEnt.subscription as Record<string, unknown>;
    expect(beforeSub.status).toBe('inactive');
    expect(beforeEnt.isWriteAllowed).toBe(false);
    expect(beforeEnt.isReadOnly).toBe(true);

    // Commercial write rejected before activating trial
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT * FROM public.create_product_with_initial_stock($1, 'Camisa Bloqueada', 50, 5, 1, 'Ropa', 'unidad', NULL, NULL, NULL, 25)`,
          [bizAId]
        )
      ),
      /SUBSCRIPTION_READ_ONLY/
    );

    // Activate 7-day trial on Starter Monthly (idempotent with key)
    const trial1 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ start_business_trial: Record<string, unknown> }>(
        `SELECT public.start_business_trial($1, 'starter', 'monthly', 'idem-start-a-1')`,
        [bizAId]
      );
      return res.rows[0].start_business_trial;
    });
    const trial1Sub = trial1.subscription as Record<string, unknown>;
    expect(trial1Sub.status).toBe('trialing');
    expect(trial1Sub.planCode).toBe('starter');
    expect(trial1Sub.billingInterval).toBe('monthly');
    expect(trial1Sub.trialUsed).toBe(true);

    // Verify exact 7-day server interval (604800 seconds)
    const diffRes = await db.query<{ diff_seconds: number }>(
      `SELECT EXTRACT(EPOCH FROM (trial_ends_at - trial_started_at))::int AS diff_seconds
         FROM public.business_subscriptions WHERE business_id = $1`,
      [bizAId]
    );
    expect(diffRes.rows[0].diff_seconds).toBe(7 * 86400);

    // Retry with same idempotency_key succeeds idempotently without error or extending trial
    const trialReplay = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ start_business_trial: Record<string, unknown> }>(
        `SELECT public.start_business_trial($1, 'starter', 'monthly', 'idem-start-a-1')`,
        [bizAId]
      );
      return res.rows[0].start_business_trial;
    });
    const trialReplaySub = trialReplay.subscription as Record<string, unknown>;
    expect(trialReplaySub.trialEndsAt).toBe(trial1Sub.trialEndsAt);

    // Attempting to start a second trial with a new key is rejected (TRIAL_ALREADY_USED)
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.start_business_trial($1, 'pro', 'annual', 'idem-start-a-2')`, [
          bizAId,
        ])
      ),
      /TRIAL_ALREADY_USED/
    );
  });

  it('4. Starter plan enforces 100-product cap, edit/archive/restore semantics, 1 team seat, and blocks Pro features', async () => {
    // Check feature access on Starter
    const bulkAccess = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ check_feature_access: Record<string, unknown> }>(
        `SELECT public.check_feature_access($1, 'bulk_import')`,
        [bizAId]
      );
      return res.rows[0].check_feature_access;
    });
    expect(bulkAccess.allowed).toBe(false);
    expect(bulkAccess.reason).toBe('FEATURE_NOT_IN_PLAN');

    const advReportsAccess = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ check_feature_access: Record<string, unknown> }>(
        `SELECT public.check_feature_access($1, 'advanced_reports')`,
        [bizAId]
      );
      return res.rows[0].check_feature_access;
    });
    expect(advReportsAccess.allowed).toBe(false);

    // Starter allows 1 team member (owner only) -> inviting fails with TEAM_MEMBER_LIMIT_EXCEEDED
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT * FROM public.invite_business_member($1, 'emp.a@cuadralo.test', 'employee')`, [
          bizAId,
        ])
      ),
      /TEAM_MEMBER_LIMIT_EXCEEDED/
    );

    // Insert 100 active products on Starter (bulk seed as owner via RPC / direct insert in same biz)
    const firstProdId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Producto 1', 20, 50, 5, 'General', 'unidad', NULL, NULL, NULL, 10)`,
        [bizAId]
      );
      return res.rows[0].id;
    });

    // Seed remaining 99 active products directly as superuser to reach exact Starter limit of 100 fast
    await db.query(
      `INSERT INTO public.products (business_id, name, price, stock, min_stock, unit)
       SELECT $1, 'Starter Item ' || g::text, 15, 10, 2, 'unidad'
       FROM generate_series(2, 100) g`,
      [bizAId]
    );

    // Verify check_plan_limit reports exact 100/100 capacity
    const limitCheck = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ check_plan_limit: Record<string, unknown> }>(
        `SELECT public.check_plan_limit($1, 'products', 1)`,
        [bizAId]
      );
      return res.rows[0].check_plan_limit;
    });
    expect(limitCheck.allowed).toBe(false);
    expect(limitCheck.used).toBe(100);
    expect(limitCheck.limit).toBe(100);
    expect(limitCheck.remaining).toBe(0);

    // 101st product MUST fail with PRODUCT_LIMIT_EXCEEDED
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT * FROM public.create_product_with_initial_stock($1, 'Producto 101', 25, 10, 2, 'General', 'unidad', NULL, NULL, NULL, 12)`,
          [bizAId]
        )
      ),
      /PRODUCT_LIMIT_EXCEEDED/
    );

    // Editing an existing active product MUST NOT consume extra quota and MUST succeed at 100/100!
    const updatedName = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ name: string }>(
        `SELECT (public.update_business_product($1, $2, '{"name":"Producto 1 Editado","price":22}'::jsonb) ->> 'name') AS name`,
        [bizAId, firstProdId]
      );
      return res.rows[0].name;
    });
    expect(updatedName).toBe('Producto 1 Editado');

    // Selling & expenses remain UNLIMITED even at 100/100 products!
    const saleRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.complete_sale($1, 'Efectivo', $2::jsonb, 0, NULL, 'sale-starter-1') ->> 'id') AS id`,
        [bizAId, JSON.stringify([{ productId: firstProdId, quantity: 2 }])]
      );
      return res.rows[0].id;
    });
    expect(saleRes).toBeTruthy();

    const expRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO public.expenses (business_id, description, category, amount, date)
         VALUES ($1, 'Luz local', 'servicios', 45, CURRENT_DATE)
         RETURNING id`,
        [bizAId]
      );
      return res.rows[0].id;
    });
    expect(expRes).toBeTruthy();

    // Set Owner PIN, archive Producto 1 -> frees capacity -> creating Producto 101 succeeds -> restoring Producto 1 fails at 100/100!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.set_owner_security_pin($1, '1234', NULL)`, [bizAId])
    );

    const archRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ archive_product: { ok: boolean } }>(
        `SELECT public.archive_product($1, $2, '1234', 'Liberar cupo')`,
        [bizAId, firstProdId]
      );
      return res.rows[0].archive_product;
    });
    expect(archRes.ok).toBe(true);

    // Now 99/100 -> creating 100th product succeeds!
    const created100th = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Producto 100 Nuevo', 25, 10, 2, 'General', 'unidad', NULL, NULL, NULL, 12)`,
        [bizAId]
      );
      return res.rows[0].id;
    });
    expect(created100th).toBeTruthy();

    // Now at 100/100 again -> restoring archived product MUST fail with PRODUCT_LIMIT_EXCEEDED!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.restore_archived_product($1, $2, '1234', 'Restaurar')`, [
          bizAId,
          firstProdId,
        ])
      ),
      /PRODUCT_LIMIT_EXCEEDED/
    );

    // Bulk import staging blocked on Starter!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT public.stage_inventory_import_for_user($1, NULL, $2, 'create_only', '[{"name":"Nuevo Import","price":10,"quantity":5}]'::jsonb)`,
          [bizAId, '1'.repeat(64)]
        )
      ),
      /FEATURE_NOT_IN_PLAN:bulk_import/
    );
  });

  it('5. Switching trial plan (Starter -> Pro) preserves trial_ends_at AND does NOT reset consumed AI queries', async () => {
    // Consume 3 AI queries on Starter first (including idempotent retry + failure rollback)
    const r1 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ consume_subscription_quota: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-ai-1', 1)`,
        [bizAId]
      );
      return res.rows[0].consume_subscription_quota;
    });
    expect(r1.allowed).toBe(true);
    expect(r1.used).toBe(1);

    // Retry same request_id -> idempotent, used stays 1!
    const r1Retry = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ consume_subscription_quota: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-ai-1', 1)`,
        [bizAId]
      );
      return res.rows[0].consume_subscription_quota;
    });
    expect(r1Retry.idempotent).toBe(true);
    expect(r1Retry.used).toBe(1);

    // Consume req-ai-2, then release it (simulating OpenAI timeout failure) -> used stays 1!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-ai-2', 1)`, [bizAId])
    );
    const rel = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ release_subscription_quota: boolean }>(
        `SELECT public.release_subscription_quota($1, 'ai_queries', 'req-ai-2')`,
        [bizAId]
      );
      return res.rows[0].release_subscription_quota;
    });
    expect(rel).toBe(true);

    // Consume 2 more real queries -> total 3
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-ai-3', 1)`, [bizAId])
    );
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-ai-4', 1)`, [bizAId])
    );

    const beforeEnds = (
      await db.query<{ trial_ends_at: string }>(
        `SELECT trial_ends_at::text FROM public.business_subscriptions WHERE business_id = $1`,
        [bizAId]
      )
    ).rows[0].trial_ends_at;

    // Switch trial plan Starter -> Pro Annual
    const switched = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ change_trial_plan: Record<string, unknown> }>(
        `SELECT public.change_trial_plan($1, 'pro', 'annual')`,
        [bizAId]
      );
      return res.rows[0].change_trial_plan;
    });
    const switchedSub = switched.subscription as Record<string, unknown>;
    expect(switchedSub.planCode).toBe('pro');
    expect(switchedSub.billingInterval).toBe('annual');

    const afterEnds = (
      await db.query<{ trial_ends_at: string }>(
        `SELECT trial_ends_at::text FROM public.business_subscriptions WHERE business_id = $1`,
        [bizAId]
      )
    ).rows[0].trial_ends_at;
    expect(afterEnds).toBe(beforeEnds);

    // Consumed AI queries remain 3 (never reset on plan switch), limit is now 500
    const usageAfter = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ get_subscription_usage: { aiQueries: { used: number; limit: number } } }>(
        `SELECT public.get_subscription_usage($1)`,
        [bizAId]
      );
      return res.rows[0].get_subscription_usage;
    });
    expect(usageAfter.aiQueries.used).toBe(3);
    expect(usageAfter.aiQueries.limit).toBe(500);
  });

  it('6. Team invitations consume seats, cancelled/expired invitations free seats, and Pro enforces 2-member cap', async () => {
    // On Pro (limit 2): owner (1) + 1 invite -> succeeds!
    const invite1 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.invite_business_member($1, 'invite1@cuadralo.test', 'employee') ->> 'id') AS id`,
        [bizAId]
      );
      return res.rows[0].id;
    });
    expect(invite1).toBeTruthy();

    // 2nd pending invite (would be seat 3 > 2) -> rejected!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT public.invite_business_member($1, 'invite2@cuadralo.test', 'employee')`,
          [bizAId]
        )
      ),
      /TEAM_MEMBER_LIMIT_EXCEEDED/
    );

    // Cancel invite 1 -> frees seat -> inviting invite2 succeeds!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.cancel_business_invitation($1)`, [invite1])
    );

    const invite2 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.invite_business_member($1, 'invite2@cuadralo.test', 'employee') ->> 'id') AS id`,
        [bizAId]
      );
      return res.rows[0].id;
    });
    expect(invite2).toBeTruthy();

    // Expire invite2 in DB -> expired invitation MUST NOT consume seat -> inviting emp.a succeeds!
    await db.query(
      `UPDATE public.business_invitations SET expires_at = pg_catalog.now() - interval '1 hour' WHERE id = $1`,
      [invite2]
    );

    const inviteEmp = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.invite_business_member($1, 'emp.a@cuadralo.test', 'employee') ->> 'id') AS id`,
        [bizAId]
      );
      return res.rows[0].id;
    });
    expect(inviteEmp).toBeTruthy();

    // Employee accepts invitation -> joins Business A as employee (2/2 seats)
    const acceptedRes = await asAuthenticated(
      db,
      EMPLOYEE_A_ID,
      async (tx) => {
        const res = await tx.query<{ accept_pending_invitations: { acceptedCount: number } }>(
          `SELECT public.accept_pending_invitations()`
        );
        return res.rows[0].accept_pending_invitations;
      },
      'emp.a@cuadralo.test'
    );
    expect(acceptedRes.acceptedCount).toBe(1);
  });

  it('7. Bulk import on Pro rejects ENTIRE batch atomically with zero partial inserts if new products exceed remaining slots', async () => {
    // Business A is on Pro (limit 1000) and currently has 100 active products.
    // Fill to 998 active products so only 2 slots remain!
    await db.query(
      `INSERT INTO public.products (business_id, name, price, stock, min_stock, unit)
       SELECT $1, 'Pro Fill ' || g::text, 20, 5, 1, 'unidad'
       FROM generate_series(101, 998) g`,
      [bizAId]
    );

    // 1. Staging 3 brand-new products when only 2 slots remain is rejected atomically at staging time!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT public.stage_inventory_import_for_user($1, NULL, $2, 'create_only', $3::jsonb) AS id`,
          [
            bizAId,
            'a'.repeat(64),
            JSON.stringify([
              { name: 'Batch New A', price: 10, quantity: 5 },
              { name: 'Batch New B', price: 12, quantity: 5 },
              { name: 'Batch New C', price: 14, quantity: 5 },
            ]),
          ]
        )
      ),
      /PRODUCT_LIMIT_EXCEEDED:2:3:1000/
    );

    // 2. Stage a valid 2-product batch when 2 slots remain -> succeeds cleanly!
    const okJobId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT public.stage_inventory_import_for_user($1, NULL, $2, 'create_only', $3::jsonb) AS id`,
        [
          bizAId,
          'b'.repeat(64),
          JSON.stringify([
            { name: 'Batch OK 1', price: 10, quantity: 5 },
            { name: 'Batch OK 2', price: 12, quantity: 5 },
          ]),
        ]
      );
      return res.rows[0].id;
    });

    // 3. Race condition simulation: insert 1 extra product before confirmation (only 1 slot left for a 2-product batch!)
    const raceProdId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Race Temp Product', 10, 5, 1, 'General', 'unidad', NULL, NULL, NULL, 5)`,
        [bizAId]
      );
      return res.rows[0].id;
    });

    // Confirming MUST reject the ENTIRE 2-product batch atomically with remaining=1, requested=2, limit=1000!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.confirm_inventory_import($1)`, [okJobId])
      ),
      /PRODUCT_LIMIT_EXCEEDED:1:2:1000/
    );

    // Verify ZERO partial products from that batch were inserted!
    const batchCount = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.products WHERE business_id = $1 AND name LIKE 'Batch OK %'`,
      [bizAId]
    );
    expect(batchCount.rows[0].cnt).toBe(0);

    // Archive the temp race product -> 2 slots open again -> confirming the exact same batch succeeds cleanly to 1000/1000!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.archive_product($1, $2, '1234', 'Liberar para import')`, [
        bizAId,
        raceProdId,
      ])
    );

    const confirmed = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ confirm_inventory_import: { status: string; rows: number } }>(
        `SELECT public.confirm_inventory_import($1)`,
        [okJobId]
      );
      return res.rows[0].confirm_inventory_import;
    });
    expect(confirmed.status).toBe('executed');
    expect(confirmed.rows).toBe(2);
  });

  it('8. Downgrade preview detects over-limit products & team seats; downgrading preserves data and blocks only new creations/invites', async () => {
    const preview = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ plan_downgrade_preview: Record<string, unknown> }>(
        `SELECT public.plan_downgrade_preview($1, 'starter')`,
        [bizAId]
      );
      return res.rows[0].plan_downgrade_preview;
    });

    expect(preview.productsExceedLimit).toBe(true);
    expect(preview.productsUsed).toBe(1000);
    expect(preview.productsExcessCount).toBe(900);
    expect(preview.membersExceedLimit).toBe(true);
    expect(preview.occupiedSeats).toBe(2);
    expect(preview.requiresMemberSelection).toBe(true);
    expect(preview.disabledFeatures as string[]).toContain('bulk_import');

    // Execute downgrade Pro -> Starter during trial
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.change_trial_plan($1, 'starter', 'monthly')`, [bizAId])
    );

    // All 1000 products and 2 members remain intact (NEVER deleted automatically!)
    const counts = await db.query<{ prods: number; members: number }>(
      `SELECT
        (SELECT count(*)::int FROM public.products WHERE business_id = $1 AND archived_at IS NULL) AS prods,
        (SELECT count(*)::int FROM public.business_members WHERE business_id = $1) AS members`,
      [bizAId]
    );
    expect(counts.rows[0].prods).toBe(1000);
    expect(counts.rows[0].members).toBe(2);

    // Creating a new product is blocked, but editing and selling existing products remain allowed!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT * FROM public.create_product_with_initial_stock($1, 'Blocked Over Limit', 10, 5, 1, 'General', 'unidad', NULL, NULL, NULL, 5)`,
          [bizAId]
        )
      ),
      /PRODUCT_LIMIT_EXCEEDED/
    );

    const anyProductId = (
      await db.query<{ id: string }>(
        `SELECT id FROM public.products WHERE business_id = $1 AND archived_at IS NULL LIMIT 1`,
        [bizAId]
      )
    ).rows[0].id;

    const editOk = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ name: string }>(
        `SELECT (public.update_business_product($1, $2, '{"name":"Over-Limit Edited OK","price":30}'::jsonb) ->> 'name') AS name`,
        [bizAId, anyProductId]
      );
      return res.rows[0].name;
    });
    expect(editOk).toBe('Over-Limit Edited OK');
  });

  it('9. Business plan unlocks unlimited products, 5 team seats, 2000 AI queries, AND NEVER bypasses employee RBAC', async () => {
    // Switch Business A to Business plan during trial
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.change_trial_plan($1, 'business', 'annual')`, [bizAId])
    );

    // 1001st product now succeeds seamlessly on Business (unlimited)!
    const prod1001 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Business Unlimited #1001', 99, 10, 2, 'VIP', 'unidad', NULL, NULL, NULL, 40)`,
        [bizAId]
      );
      return res.rows[0].id;
    });
    expect(prod1001).toBeTruthy();

    // Employee on Business plan STILL cannot access advanced_reports / advanced_export / expenses / billing management!
    const empAdvReports = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const res = await tx.query<{ check_feature_access: Record<string, unknown> }>(
        `SELECT public.check_feature_access($1, 'advanced_reports')`,
        [bizAId]
      );
      return res.rows[0].check_feature_access;
    });
    expect(empAdvReports.allowed).toBe(false);
    expect(empAdvReports.reason).toBe('ROLE_RESTRICTED');

    // Employee CANNOT switch or start plans
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(`SELECT public.change_trial_plan($1, 'starter', 'monthly')`, [bizAId])
      ),
      /FORBIDDEN_OWNER_ONLY/
    );

    // Employee reading get_business_subscription receives minimal non-billing view (no prices, no Stripe fields)
    const empSub = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const res = await tx.query<{ get_business_subscription: Record<string, unknown> }>(
        `SELECT public.get_business_subscription($1)`,
        [bizAId]
      );
      return res.rows[0].get_business_subscription;
    });
    expect(empSub.planCode).toBe('business');
    expect(empSub.canManageSubscription).toBe(false);
    expect(empSub.stripeCustomerId).toBeUndefined();
    expect(empSub.billingInterval).toBeUndefined();

    // Employee STILL cannot read expenses even on Business plan (FASE 2 RBAC preserved!)
    const empExpenses = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const res = await tx.query(`SELECT id FROM public.expenses WHERE business_id = $1`, [bizAId]);
      return res.rows;
    });
    expect(empExpenses.length).toBe(0);
  });

  it('10. Monthly AI quota enforces cap strictly and resets cleanly in a new UTC month (even on annual billing)', async () => {
    // Activate Starter Annual on Business B (100 monthly AI queries even though billing_interval = 'annual')
    await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query(`SELECT public.start_business_trial($1, 'starter', 'annual', 'idem-b-1')`, [bizBId])
    );

    // Seed 99 consumed queries in current month
    await db.query(
      `INSERT INTO public.subscription_usage (business_id, feature_key, period_start, period_end, used_count)
       VALUES ($1, 'ai_queries', date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
               (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC', 99)
       ON CONFLICT (business_id, feature_key, period_start) DO UPDATE SET used_count = 99`,
      [bizBId]
    );

    // 100th query allowed
    const q100 = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const res = await tx.query<{ consume_subscription_quota: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'b-q-100', 1)`,
        [bizBId]
      );
      return res.rows[0].consume_subscription_quota;
    });
    expect(q100.allowed).toBe(true);
    expect(q100.used).toBe(100);
    expect(q100.remaining).toBe(0);

    // 101st query blocked!
    const q101 = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const res = await tx.query<{ consume_subscription_quota: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'b-q-101', 1)`,
        [bizBId]
      );
      return res.rows[0].consume_subscription_quota;
    });
    expect(q101.allowed).toBe(false);
    expect(q101.reason).toBe('AI_QUOTA_EXCEEDED');

    // Simulate month rollover: move usage row to previous month -> current month resets to 0/100!
    await db.query(
      `UPDATE public.subscription_usage
          SET period_start = period_start - interval '1 month',
              period_end = period_end - interval '1 month'
        WHERE business_id = $1 AND feature_key = 'ai_queries'`,
      [bizBId]
    );

    const qNextMonth = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const res = await tx.query<{ consume_subscription_quota: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'b-q-new-month-1', 1)`,
        [bizBId]
      );
      return res.rows[0].consume_subscription_quota;
    });
    expect(qNextMonth.allowed).toBe(true);
    expect(qNextMonth.used).toBe(1);
    expect(qNextMonth.remaining).toBe(99);
  });

  it('11. Deduplicated owner-only trial warning notifications (3d, 1d, expired) are invisible to employees', async () => {
    // Set Business A trial to expire in 2.5 days -> emits 3d warning once (deduped on repeat)
    await db.query(
      `UPDATE public.business_subscriptions
          SET trial_ends_at = pg_catalog.now() + interval '2 days 12 hours'
        WHERE business_id = $1`,
      [bizAId]
    );

    const sync3d1 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ sync_trial_notifications: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1)`,
        [bizAId]
      );
      return res.rows[0].sync_trial_notifications;
    });
    expect(sync3d1.emitted).toBe('trial_ending_3d');
    expect(sync3d1.notificationId).toBeTruthy();

    // Repeating sync MUST emit 0 duplicates
    const sync3d2 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ sync_trial_notifications: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1)`,
        [bizAId]
      );
      return res.rows[0].sync_trial_notifications;
    });
    expect(sync3d2.emitted).toBe('already_notified');
    expect(sync3d2.notificationId).toBeNull();

    // Move to 12 hours remaining -> emits 1d warning once
    await db.query(
      `UPDATE public.business_subscriptions
          SET trial_ends_at = pg_catalog.now() + interval '12 hours'
        WHERE business_id = $1`,
      [bizAId]
    );
    const sync1d = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ sync_trial_notifications: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1)`,
        [bizAId]
      );
      return res.rows[0].sync_trial_notifications;
    });
    expect(sync1d.emitted).toBe('trial_ending_1d');
    expect(sync1d.notificationId).toBeTruthy();

    // Owner sees subscription notifications; employee sees ZERO subscription notifications!
    const ownerSubNotifs = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ type: string }>(
        `SELECT type FROM public.get_user_notifications($1, 50, 0, 'subscription', false)`,
        [bizAId]
      );
      return res.rows;
    });
    expect(ownerSubNotifs.length).toBeGreaterThanOrEqual(2);

    const empSubNotifs = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const res = await tx.query<{ type: string }>(
        `SELECT type FROM public.get_user_notifications($1, 50, 0, 'subscription', false)`,
        [bizAId]
      );
      return res.rows;
    });
    expect(empSubNotifs.length).toBe(0);
  });

  it('12. Server-time trial expiration immediately triggers read-only mode WITHOUT cron, blocks all writes, preserves data & account deletion access', async () => {
    // Expire Business A trial strictly by moving trial_ends_at to the past (leaving stored status = 'trialing')
    await db.query(
      `UPDATE public.business_subscriptions
          SET trial_ends_at = pg_catalog.now() - interval '5 minutes'
        WHERE business_id = $1`,
      [bizAId]
    );

    // Effective status immediately becomes 'expired' and read-only without any cron job!
    const entExpired = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ get_business_entitlements: Record<string, unknown> }>(
        `SELECT public.get_business_entitlements($1)`,
        [bizAId]
      );
      return res.rows[0].get_business_entitlements;
    });
    const expiredSub = entExpired.subscription as Record<string, unknown>;
    expect(expiredSub.status).toBe('expired');
    expect(entExpired.isReadOnly).toBe(true);
    expect(entExpired.isWriteAllowed).toBe(false);

    // Reading existing products remains 100% intact!
    const readableProds = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.products WHERE business_id = $1`,
        [bizAId]
      );
      return res.rows[0].cnt;
    });
    expect(readableProds).toBeGreaterThan(100);

    // All commercial writes are blocked: create product, complete sale, adjust inventory, insert expense, invite member, AI quota!
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT * FROM public.create_product_with_initial_stock($1, 'Blocked Exp', 10, 5, 1, 'General', 'unidad', NULL, NULL, NULL, 5)`,
          [bizAId]
        )
      ),
      /TRIAL_EXPIRED/
    );

    const anyProductId = (
      await db.query<{ id: string }>(
        `SELECT id FROM public.products WHERE business_id = $1 AND archived_at IS NULL LIMIT 1`,
        [bizAId]
      )
    ).rows[0].id;

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb, 0, NULL, 'sale-expired-1')`,
          [bizAId, JSON.stringify([{ productId: anyProductId, quantity: 1 }])]
        )
      ),
      /TRIAL_EXPIRED/
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT * FROM public.adjust_inventory($1, $2, 'add', 5, 'Blocked adjustment')`,
          [bizAId, anyProductId]
        )
      ),
      /TRIAL_EXPIRED/
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `INSERT INTO public.expenses (business_id, description, category, amount, date)
           VALUES ($1, 'Gasto Bloqueado', 'otros', 15, CURRENT_DATE)`,
          [bizAId]
        )
      ),
      /TRIAL_EXPIRED/
    );

    const aiBlocked = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ consume_subscription_quota: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-expired-ai', 1)`,
        [bizAId]
      );
      return res.rows[0].consume_subscription_quota;
    });
    expect(aiBlocked.allowed).toBe(false);
    expect(aiBlocked.reason).toBe('TRIAL_EXPIRED');

    // Account deletion eligibility remains accessible even when trial is expired!
    const delElig = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ get_account_deletion_eligibility: Record<string, unknown> }>(
        `SELECT public.get_account_deletion_eligibility()`
      );
      return res.rows[0].get_account_deletion_eligibility;
    });
    expect(delElig).toBeDefined();

    // Syncing trial notifications emits the expired notification once and persists status='expired'
    const syncExp = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ sync_trial_notifications: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1)`,
        [bizAId]
      );
      return res.rows[0].sync_trial_notifications;
    });
    expect(syncExp.emitted).toBe('trial_expired');
    expect(syncExp.notificationId).toBeTruthy();

    const persistedStatus = (
      await db.query<{ status: string }>(
        `SELECT status FROM public.business_subscriptions WHERE business_id = $1`,
        [bizAId]
      )
    ).rows[0].status;
    expect(persistedStatus).toBe('expired');
  });

  it('13. Anti-abuse ledger blocks repeated free trial farming across multiple businesses even after deleting a business', async () => {
    const createdIds: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const id = await asAuthenticated(db, OWNER_ABUSE_ID, async (tx) => {
        const res = await tx.query<{ id: string }>(
          `SELECT (public.create_business_with_owner($1, 'USD', 'UTC', 'US') -> 'business' ->> 'id') AS id`,
          [`Farm Biz ${i}`]
        );
        return res.rows[0].id;
      });
      createdIds.push(id);
      await asAuthenticated(db, OWNER_ABUSE_ID, (tx) =>
        tx.query(`SELECT public.start_business_trial($1, 'starter', 'monthly', $2)`, [
          id,
          `farm-trial-${i}`,
        ])
      );
    }

    // Delete business #1 — ledger entry survives with business_id = NULL!
    await db.query(`DELETE FROM public.businesses WHERE id = $1`, [createdIds[0]]);

    // Create 4th business and try to farm another free trial -> OWNER_TRIAL_LIMIT_REACHED!
    const biz4Id = await asAuthenticated(db, OWNER_ABUSE_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Farm Biz 4', 'USD', 'UTC', 'US') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });

    await expectSqlFailure(
      asAuthenticated(db, OWNER_ABUSE_ID, (tx) =>
        tx.query(`SELECT public.start_business_trial($1, 'business', 'monthly', 'farm-trial-4')`, [
          biz4Id,
        ])
      ),
      /OWNER_TRIAL_LIMIT_REACHED/
    );
  });

  it('14. Security hardening: direct client tampering rejected (42501) and strict multi-tenant isolation enforced', async () => {
    // Authenticated client CANNOT mutate subscription_plans, business_subscriptions, subscription_usage, or subscription_events directly
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`UPDATE public.subscription_plans SET monthly_price_cents = 0 WHERE code = 'business'`)
      ),
      /permission denied/i
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `UPDATE public.business_subscriptions SET status = 'active', trial_ends_at = now() + interval '365 days' WHERE business_id = $1`,
          [bizAId]
        )
      ),
      /permission denied/i
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`DELETE FROM public.subscription_usage WHERE business_id = $1`, [bizAId])
      ),
      /permission denied/i
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT * FROM public.subscription_events`)
      ),
      /permission denied/i
    );

    // Multi-tenant isolation: Owner A CANNOT read or mutate Business B subscription/entitlements/quotas
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.get_business_entitlements($1)`, [bizBId])
      ),
      /FORBIDDEN_BUSINESS/
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.change_trial_plan($1, 'business', 'annual')`, [bizBId])
      ),
      /FORBIDDEN_BUSINESS|FORBIDDEN_OWNER_ONLY/
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.consume_subscription_quota($1, 'ai_queries', 'cross-tenant', 1)`, [bizBId])
      ),
      /FORBIDDEN_BUSINESS/
    );
  });

  it('15. Frontend utilities, error translations, and 8-language subscription i18n parity pass cleanly', () => {
    expect(computeAnnualPriceCents(999, 20)).toBe(9590);
    expect(computeAnnualPriceCents(1999, 20)).toBe(19190);
    expect(computeAnnualPriceCents(3999, 20)).toBe(38390);
    expect(computeAnnualMonthlyEquivalentCents(9590)).toBe(799);
    expect(formatUsdCents(999, 'en-US')).toContain('9.99');

    expect(
      getUsagePercentage({
        used: 500,
        limit: null,
        unlimited: true,
        remaining: null,
        overLimit: false,
      })
    ).toBeNull();
    expect(
      getUsageTone({
        used: 85,
        limit: 100,
        unlimited: false,
        remaining: 15,
        overLimit: false,
      })
    ).toBe('warning');
    expect(
      getUsageTone({
        used: 100,
        limit: 100,
        unlimited: false,
        remaining: 0,
        overLimit: false,
      })
    ).toBe('danger');

    expect(isReadOnlySubscription(null)).toBe(false);
    expect(
      hasFeatureEntitlement(
        {
          businessId: bizAId,
          role: 'owner',
          canManageSubscription: true,
          isWriteAllowed: true,
          isReadOnly: false,
          isLegacyMigration: false,
          requiresPlanSelection: false,
          subscription: {
            businessId: bizAId,
            planId: 'p1',
            planCode: 'starter',
            planName: 'Starter',
            status: 'trialing',
            storedStatus: 'trialing',
            accessMode: 'standard',
            isLegacyMigration: false,
            isWriteAllowed: true,
            isReadOnly: false,
            billingInterval: 'monthly',
            monthlyPriceCents: 999,
            annualPriceCents: 9590,
            currency: 'USD',
            trialStartedAt: null,
            trialEndsAt: null,
            trialUsed: true,
            trialDaysRemaining: 7,
            currentPeriodStart: null,
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
            canManageSubscription: true,
          },
          usage: {
            businessId: bizAId,
            products: { used: 0, limit: 100, unlimited: false, remaining: 100, overLimit: false },
            teamMembers: { used: 1, limit: 1, unlimited: false, remaining: 0, overLimit: false },
            aiQueries: { used: 0, limit: 100, unlimited: false, remaining: 100, overLimit: false },
          },
          features: {
            bulk_import: { enabled: false, unlimited: false, limit: null, resetPeriod: 'none' },
            basic_reports: { enabled: true, unlimited: true, limit: null, resetPeriod: 'none' },
          },
        },
        'bulk_import'
      )
    ).toBe(false);
    expect(
      isReadOnlySubscription({
        businessId: bizAId,
        role: 'owner',
        canManageSubscription: true,
        isWriteAllowed: false,
        isReadOnly: true,
        isLegacyMigration: false,
        requiresPlanSelection: false,
        subscription: {
          businessId: bizAId,
          planId: 'p1',
          planCode: 'starter',
          planName: 'Starter',
          status: 'expired',
          storedStatus: 'expired',
          accessMode: 'standard',
          isLegacyMigration: false,
          isWriteAllowed: false,
          isReadOnly: true,
          trialStartedAt: null,
          trialEndsAt: null,
          trialUsed: true,
          trialDaysRemaining: 0,
          currentPeriodStart: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          canManageSubscription: true,
        },
        usage: {
          businessId: bizAId,
          products: { used: 0, limit: 100, unlimited: false, remaining: 100, overLimit: false },
          teamMembers: { used: 1, limit: 1, unlimited: false, remaining: 0, overLimit: false },
          aiQueries: { used: 0, limit: 100, unlimited: false, remaining: 100, overLimit: false },
        },
        features: {},
      })
    ).toBe(true);

    const batchErr = translateSupabaseError(
      { message: 'PRODUCT_LIMIT_EXCEEDED:2:5:100' },
      'fallback'
    );
    expect(batchErr).toContain('2');
    expect(batchErr).toContain('5');
    expect(batchErr).toContain('100');

    const trialErr = translateSupabaseError({ message: 'TRIAL_EXPIRED' }, 'fallback');
    expect(trialErr.length).toBeGreaterThan(20);

    // 8-language leaf-key parity for subscription namespace
    const baseKeys = collectKeyPaths(es.subscription as unknown as Record<string, unknown>);
    expect(baseKeys.length).toBeGreaterThan(50);

    const locales = { en, pt, fr, it: itLocale, de, nl, ht };
    for (const [, dict] of Object.entries(locales)) {
      expect(
        collectKeyPaths(dict.subscription as unknown as Record<string, unknown>)
      ).toEqual(baseKeys);
    }
  });
});
