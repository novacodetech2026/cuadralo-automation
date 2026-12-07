import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeAnnualMonthlyEquivalentCents,
  computeAnnualSavingsCents,
  computeTrialProgress,
  formatUsdCents,
  getUsagePercentage,
  getUsageTone,
} from '../src/utils/subscriptionEntitlements';
import { es } from '../src/i18n/locales/es';
import { en } from '../src/i18n/locales/en';
import { pt } from '../src/i18n/locales/pt';
import { fr } from '../src/i18n/locales/fr';
import { it as itLocale } from '../src/i18n/locales/it';
import { de } from '../src/i18n/locales/de';
import { nl } from '../src/i18n/locales/nl';
import { ht } from '../src/i18n/locales/ht';

const OWNER_ROLLOUT_FALSE_ID = '61111111-1111-4111-8111-111111111101';
const OWNER_QUOTA_ID = '61111111-1111-4111-8111-111111111102';
const EMPLOYEE_QUOTA_ID = '61111111-1111-4111-8111-111111111103';
const OWNER_TRIAL_LIMIT_ID = '61111111-1111-4111-8111-111111111104';
const OWNER_NOTIFY_3D_ID = '61111111-1111-4111-8111-111111111105';
const OWNER_NOTIFY_1D_ID = '61111111-1111-4111-8111-111111111106';
const OWNER_NOTIFY_EXP_ID = '61111111-1111-4111-8111-111111111107';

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

describe('CUADRALO — S03 & V01–V06 Verification (Real PostgreSQL PGlite + UI Logic + 8-Language i18n)', () => {
  let db: PGlite;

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

    await db.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${OWNER_ROLLOUT_FALSE_ID}', 'rollout@cuadralo.test', '{"full_name":"Rollout Owner"}'::jsonb),
        ('${OWNER_QUOTA_ID}', 'quota@cuadralo.test', '{"full_name":"Quota Owner"}'::jsonb),
        ('${EMPLOYEE_QUOTA_ID}', 'emp.quota@cuadralo.test', '{"full_name":"Quota Emp"}'::jsonb),
        ('${OWNER_TRIAL_LIMIT_ID}', 'triallimit@cuadralo.test', '{"full_name":"Trial Limit Owner"}'::jsonb),
        ('${OWNER_NOTIFY_3D_ID}', 'notify3d@cuadralo.test', '{"full_name":"Notify 3D"}'::jsonb),
        ('${OWNER_NOTIFY_1D_ID}', 'notify1d@cuadralo.test', '{"full_name":"Notify 1D"}'::jsonb),
        ('${OWNER_NOTIFY_EXP_ID}', 'notifyexp@cuadralo.test', '{"full_name":"Notify Exp"}'::jsonb);
    `);

    // Apply V01 renamed migration + V04/V06 migration, each TWICE for idempotency verification
    const s01s02Sql = readMigration(
      '20261219000000_subscriptions_entitlements_and_quotas.sql'
    );
    const v04v06Sql = readMigration(
      '20261219010000_subscriptions_v04_v06_quota_recovery_and_scheduled_alerts.sql'
    );
    await db.exec(s01s02Sql);
    await db.exec(s01s02Sql);
    await db.exec(v04v06Sql);
    await db.exec(v04v06Sql);
  });

  afterAll(async () => {
    await db.close();
  });

  it('V01: Subscription migrations have unique timestamps (20261219000000 & 20261219010000) with zero 20261218 collision', () => {
    const files = readdirSync(resolve(process.cwd(), 'supabase/migrations')).filter(
      (f) => f.endsWith('.sql')
    );
    expect(files).toContain('20261219000000_subscriptions_entitlements_and_quotas.sql');
    expect(files).toContain(
      '20261219010000_subscriptions_v04_v06_quota_recovery_and_scheduled_alerts.sql'
    );
    expect(files.some((f) => f.startsWith('20261218000000'))).toBe(false);

    // Subscription migration timestamp prefixes must be strictly unique
    const subPrefixes = ['20261219000000', '20261219010000'];
    for (const prefix of subPrefixes) {
      expect(files.filter((f) => f.startsWith(prefix)).length).toBe(1);
    }
  });

  it('V03: Rollout flag defaults to false (unblocked) and enforces inactive->trial when enabled without breaking legacy businesses', async () => {
    const configRow = await db.query<{ enforce_for_new_businesses: boolean }>(
      'SELECT enforce_for_new_businesses FROM public.subscription_rollout_config WHERE id = 1;'
    );
    expect(configRow.rows[0].enforce_for_new_businesses).toBe(false);

    // Business created while enforce_for_new_businesses = false stays unblocked (legacy_migration)
    const softBizId = await asAuthenticated(db, OWNER_ROLLOUT_FALSE_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Soft Rollout Shop', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });

    const softEnt = await asAuthenticated(db, OWNER_ROLLOUT_FALSE_ID, async (tx) => {
      const res = await tx.query<{ ent: Record<string, unknown> }>(
        'SELECT public.get_business_entitlements($1) AS ent;',
        [softBizId]
      );
      return res.rows[0].ent;
    });
    expect(softEnt.isLegacyMigration).toBe(true);
    expect(softEnt.isWriteAllowed).toBe(true);

    // Toggle rollout ON
    await db.exec(
      'UPDATE public.subscription_rollout_config SET enforce_for_new_businesses = true WHERE id = 1;'
    );

    // Newly created business now starts inactive (requires trial selection)
    const strictBizId = await asAuthenticated(db, OWNER_ROLLOUT_FALSE_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Strict Rollout Shop', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });

    const strictEnt = await asAuthenticated(db, OWNER_ROLLOUT_FALSE_ID, async (tx) => {
      const res = await tx.query<{ ent: Record<string, unknown> }>(
        'SELECT public.get_business_entitlements($1) AS ent;',
        [strictBizId]
      );
      return res.rows[0].ent;
    });
    expect(strictEnt.isLegacyMigration).toBe(false);
    expect(strictEnt.isWriteAllowed).toBe(false);
    expect(strictEnt.requiresPlanSelection).toBe(true);

    // Earlier soft-rollout business remains untouched
    const softEntAfter = await asAuthenticated(db, OWNER_ROLLOUT_FALSE_ID, async (tx) => {
      const res = await tx.query<{ ent: Record<string, unknown> }>(
        'SELECT public.get_business_entitlements($1) AS ent;',
        [softBizId]
      );
      return res.rows[0].ent;
    });
    expect(softEntAfter.isLegacyMigration).toBe(true);
    expect(softEntAfter.isWriteAllowed).toBe(true);
  });

  it('V04: Atomic AI quota reservation, finalization protection, explicit release, and service_role-only stale crash recovery', async () => {
    const bizId = await asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Quota Hardening Lab', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      const id = res.rows[0].id;
      await tx.query(`SELECT public.start_business_trial($1, 'starter', 'monthly');`, [id]);
      return id;
    });

    // Reserve #1 (finalized — must NEVER be recovered even if aged)
    const r1 = await asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
      const res = await tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-finalized-1', 1) AS res;`,
        [bizId]
      );
      return res.rows[0].res;
    });
    expect(r1.allowed).toBe(true);
    expect(r1.used).toBe(1);

    // Finalize #1
    const fin1 = await asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
      const res = await tx.query<{ res: boolean }>(
        `SELECT public.finalize_subscription_quota($1, 'ai_queries', 'req-finalized-1') AS res;`,
        [bizId]
      );
      return res.rows[0].res;
    });
    expect(fin1).toBe(true);

    // Idempotent duplicate reservation key does not double-count
    const r1Dup = await asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
      const res = await tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-finalized-1', 1) AS res;`,
        [bizId]
      );
      return res.rows[0].res;
    });
    expect(r1Dup.idempotent).toBe(true);
    expect(r1Dup.used).toBe(1);

    // Reserve #2 (simulates a crashed Edge Function that never finalized or released)
    const r2 = await asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
      const res = await tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-abandoned-crash-2', 1) AS res;`,
        [bizId]
      );
      return res.rows[0].res;
    });
    expect(r2.allowed).toBe(true);
    expect(r2.used).toBe(2);

    // Reserve #3 and explicitly release it
    await asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
      await tx.query(
        `SELECT public.consume_subscription_quota($1, 'ai_queries', 'req-explicit-rel-3', 1);`,
        [bizId]
      );
      const rel = await tx.query<{ res: boolean }>(
        `SELECT public.release_subscription_quota($1, 'ai_queries', 'req-explicit-rel-3') AS res;`,
        [bizId]
      );
      expect(rel.rows[0].res).toBe(true);
    });

    // Security check: authenticated user MUST NOT be able to invoke recovery job
    await expectSqlFailure(
      asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
        await tx.query(
          'SELECT public.recover_abandoned_subscription_quota_reservations(600, 50);'
        );
      }),
      /permission denied/i
    );

    // Age both req-finalized-1 and req-abandoned-crash-2 past stale_after
    await db.exec(`
      UPDATE public.subscription_usage_reservations
      SET created_at = pg_catalog.now() - interval '30 minutes',
          stale_after = pg_catalog.now() - interval '20 minutes'
      WHERE business_id = '${bizId}'
        AND request_id IN ('req-finalized-1', 'req-abandoned-crash-2');
    `);

    // Run recovery as service_role: ONLY req-abandoned-crash-2 should be released!
    const recovery = await asServiceRole(db, async (tx) => {
      const res = await tx.query<{ rec: Record<string, unknown> }>(
        'SELECT public.recover_abandoned_subscription_quota_reservations(600, 50) AS rec;'
      );
      return res.rows[0].rec;
    });
    expect(recovery.recoveredCount).toBe(1);
    expect(recovery.totalUnitsReleased).toBe(1);

    // Finalized reservation remains intact (used_count is back to 1)
    const usageRow = await db.query<{ used_count: number }>(
      `SELECT used_count FROM public.subscription_usage WHERE business_id = $1 AND feature_key = 'ai_queries';`,
      [bizId]
    );
    expect(usageRow.rows[0].used_count).toBe(1);

    // Final slot concurrency test: bring usage to 99/100, fire two competing requests
    await db.query(
      `UPDATE public.subscription_usage SET used_count = 99 WHERE business_id = $1 AND feature_key = 'ai_queries';`,
      [bizId]
    );

    const [slotA, slotB] = await Promise.all([
      asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
        const res = await tx.query<{ res: Record<string, unknown> }>(
          `SELECT public.consume_subscription_quota($1, 'ai_queries', 'race-slot-a', 1) AS res;`,
          [bizId]
        );
        return res.rows[0].res;
      }),
      asAuthenticated(db, OWNER_QUOTA_ID, async (tx) => {
        const res = await tx.query<{ res: Record<string, unknown> }>(
          `SELECT public.consume_subscription_quota($1, 'ai_queries', 'race-slot-b', 1) AS res;`,
          [bizId]
        );
        return res.rows[0].res;
      }),
    ]);

    const allowedCount = [slotA, slotB].filter((r) => r.allowed === true).length;
    const deniedCount = [slotA, slotB].filter((r) => r.allowed === false).length;
    expect(allowedCount).toBe(1);
    expect(deniedCount).toBe(1);
  });

  it('V05: max_trials_per_owner is dynamically read from DB config while enforcing 1 trial per business', async () => {
    // Configure max_trials_per_owner = 1 dynamically
    await db.exec(
      'UPDATE public.subscription_rollout_config SET max_trials_per_owner = 1 WHERE id = 1;'
    );

    const biz1 = await asAuthenticated(db, OWNER_TRIAL_LIMIT_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Trial Biz 1', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      await tx.query(`SELECT public.start_business_trial($1, 'pro', 'monthly');`, [
        res.rows[0].id,
      ]);
      return res.rows[0].id;
    });

    // Same business cannot start a 2nd trial
    await expectSqlFailure(
      asAuthenticated(db, OWNER_TRIAL_LIMIT_ID, async (tx) => {
        await tx.query(`SELECT public.start_business_trial($1, 'business', 'monthly');`, [
          biz1,
        ]);
      }),
      /TRIAL_ALREADY_USED/
    );

    // 2nd business is blocked when max_trials_per_owner = 1
    const biz2 = await asAuthenticated(db, OWNER_TRIAL_LIMIT_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Trial Biz 2', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
      );
      return res.rows[0].id;
    });

    await expectSqlFailure(
      asAuthenticated(db, OWNER_TRIAL_LIMIT_ID, async (tx) => {
        await tx.query(`SELECT public.start_business_trial($1, 'starter', 'monthly');`, [
          biz2,
        ]);
      }),
      /OWNER_TRIAL_LIMIT_REACHED/
    );

    // Raise config dynamically to 2 -> 2nd business immediately succeeds without code changes!
    await db.exec(
      'UPDATE public.subscription_rollout_config SET max_trials_per_owner = 2 WHERE id = 1;'
    );

    const started2 = await asAuthenticated(db, OWNER_TRIAL_LIMIT_ID, async (tx) => {
      const res = await tx.query<{ sub: { subscription: { status: string } } }>(
        `SELECT public.start_business_trial($1, 'starter', 'annual') AS sub;`,
        [biz2]
      );
      return res.rows[0].sub;
    });
    expect(started2.subscription.status).toBe('trialing');

    // Restore provisional default 3
    await db.exec(
      'UPDATE public.subscription_rollout_config SET max_trials_per_owner = 3 WHERE id = 1;'
    );
  });

  it('V06: Scheduled server-side process_scheduled_trial_notifications emits deduplicated owner_only 3d/1d/expired alerts without user login', async () => {
    // Create 3 businesses in 3d, 1d, and expired states + add an employee to the 3d business
    const [biz3d, biz1d, bizExp] = await Promise.all([
      asAuthenticated(db, OWNER_NOTIFY_3D_ID, async (tx) => {
        const res = await tx.query<{ id: string }>(
          `SELECT (public.create_business_with_owner('Notify 3D Biz', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
        );
        await tx.query(`SELECT public.start_business_trial($1, 'pro', 'monthly');`, [
          res.rows[0].id,
        ]);
        return res.rows[0].id;
      }),
      asAuthenticated(db, OWNER_NOTIFY_1D_ID, async (tx) => {
        const res = await tx.query<{ id: string }>(
          `SELECT (public.create_business_with_owner('Notify 1D Biz', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
        );
        await tx.query(`SELECT public.start_business_trial($1, 'pro', 'monthly');`, [
          res.rows[0].id,
        ]);
        return res.rows[0].id;
      }),
      asAuthenticated(db, OWNER_NOTIFY_EXP_ID, async (tx) => {
        const res = await tx.query<{ id: string }>(
          `SELECT (public.create_business_with_owner('Notify Exp Biz', 'USD', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id`
        );
        await tx.query(`SELECT public.start_business_trial($1, 'starter', 'monthly');`, [
          res.rows[0].id,
        ]);
        return res.rows[0].id;
      }),
    ]);

    // Add employee to biz3d to verify employee isolation
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'employee');`,
      [biz3d, EMPLOYEE_QUOTA_ID]
    );

    // Move trial_ends_at windows: 2.5 days left (3d bucket), 12 hours left (1d bucket), -2 hours (expired)
    await db.exec(`
      UPDATE public.business_subscriptions
      SET trial_ends_at = pg_catalog.now() + interval '60 hours'
      WHERE business_id = '${biz3d}';
      UPDATE public.business_subscriptions
      SET trial_ends_at = pg_catalog.now() + interval '12 hours'
      WHERE business_id = '${biz1d}';
      UPDATE public.business_subscriptions
      SET trial_ends_at = pg_catalog.now() - interval '2 hours'
      WHERE business_id = '${bizExp}';
    `);

    // Security check: authenticated user MUST NOT invoke scheduled batch processor
    await expectSqlFailure(
      asAuthenticated(db, OWNER_NOTIFY_3D_ID, async (tx) => {
        await tx.query('SELECT public.process_scheduled_trial_notifications(100);');
      }),
      /permission denied/i
    );

    // Execute scheduled processor as service_role (no owner has opened the app!)
    const run1 = await asServiceRole(db, async (tx) => {
      const res = await tx.query<{ out: Record<string, unknown> }>(
        'SELECT public.process_scheduled_trial_notifications(100) AS out;'
      );
      return res.rows[0].out;
    });
    expect(Number(run1.emitted3d)).toBeGreaterThanOrEqual(1);
    expect(Number(run1.emitted1d)).toBeGreaterThanOrEqual(1);
    expect(Number(run1.emittedExpired)).toBeGreaterThanOrEqual(1);

    // Verify expired subscription status was transitioned to 'expired' in DB
    const expRow = await db.query<{ status: string }>(
      `SELECT status FROM public.business_subscriptions WHERE business_id = $1;`,
      [bizExp]
    );
    expect(expRow.rows[0].status).toBe('expired');

    // Run scheduled processor a SECOND time + call sync_trial_notifications -> ZERO duplicates!
    const run2 = await asServiceRole(db, async (tx) => {
      const res = await tx.query<{ out: Record<string, unknown> }>(
        'SELECT public.process_scheduled_trial_notifications(100) AS out;'
      );
      return res.rows[0].out;
    });
    expect(run2.emitted3d).toBe(0);
    expect(run2.emitted1d).toBe(0);
    expect(run2.emittedExpired).toBe(0);

    await asAuthenticated(db, OWNER_NOTIFY_3D_ID, async (tx) => {
      const res = await tx.query<{ out: Record<string, unknown> }>(
        'SELECT public.sync_trial_notifications($1) AS out;',
        [biz3d]
      );
      expect(res.rows[0].out.emitted).toBe('already_notified');
    });

    // Verify owner sees the notification and employee sees ZERO subscription notifications
    const ownerNotifs = await asAuthenticated(db, OWNER_NOTIFY_3D_ID, async (tx) => {
      const res = await tx.query<{ dedup_key: string; audience: string }>(
        `SELECT dedup_key, audience FROM public.notifications WHERE business_id = $1 AND type = 'subscription_renewal_upcoming' AND dedup_key LIKE 'trial_ending_3d:%';`,
        [biz3d]
      );
      return res.rows;
    });
    expect(ownerNotifs.length).toBe(1);
    expect(ownerNotifs[0].audience).toBe('owner_only');

    const empNotifs = await asAuthenticated(db, EMPLOYEE_QUOTA_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM public.notifications WHERE business_id = $1 AND type LIKE 'subscription_%';`,
        [biz3d]
      );
      return res.rows;
    });
    expect(empNotifs.length).toBe(0);
  });

  it('S03.05: Dynamic annual savings & monthly equivalents match commercial model exactly', () => {
    // Starter: $9.99/mo -> $95.90/yr -> $7.99/mo equiv -> $23.98 savings
    expect(computeAnnualMonthlyEquivalentCents(9590)).toBe(799);
    expect(computeAnnualSavingsCents(999, 9590)).toBe(2398);
    expect(formatUsdCents(2398, 'en-US')).toBe('$23.98');

    // Pro: $19.99/mo -> $191.90/yr -> $15.99/mo equiv -> $47.98 savings
    expect(computeAnnualMonthlyEquivalentCents(19190)).toBe(1599);
    expect(computeAnnualSavingsCents(1999, 19190)).toBe(4798);
    expect(formatUsdCents(4798, 'en-US')).toBe('$47.98');

    // Business: $39.99/mo -> $383.90/yr -> $31.99/mo equiv -> $95.98 savings
    expect(computeAnnualMonthlyEquivalentCents(38390)).toBe(3199);
    expect(computeAnnualSavingsCents(3999, 38390)).toBe(9598);
    expect(formatUsdCents(9598, 'en-US')).toBe('$95.98');
  });

  it('S03.03 & S03.02: 4-tier usage tones (<80%, 80–94%, 95–99%, >=100%, unlimited) and trial progress math', () => {
    // Unlimited never returns a percentage
    const unlimitedMetric = {
      used: 450,
      limit: null,
      unlimited: true,
      remaining: null,
      overLimit: false,
    };
    expect(getUsagePercentage(unlimitedMetric)).toBeNull();
    expect(getUsageTone(unlimitedMetric)).toBe('unlimited');

    // < 80% -> normal
    expect(
      getUsageTone({
        used: 79,
        limit: 100,
        unlimited: false,
        remaining: 21,
        overLimit: false,
      })
    ).toBe('normal');

    // 80% - 94% -> warning
    expect(
      getUsageTone({
        used: 80,
        limit: 100,
        unlimited: false,
        remaining: 20,
        overLimit: false,
      })
    ).toBe('warning');
    expect(
      getUsageTone({
        used: 94,
        limit: 100,
        unlimited: false,
        remaining: 6,
        overLimit: false,
      })
    ).toBe('warning');

    // 95% - 99% -> near_limit
    expect(
      getUsageTone({
        used: 95,
        limit: 100,
        unlimited: false,
        remaining: 5,
        overLimit: false,
      })
    ).toBe('near_limit');
    expect(
      getUsageTone({
        used: 99,
        limit: 100,
        unlimited: false,
        remaining: 1,
        overLimit: false,
      })
    ).toBe('near_limit');

    // >= 100% or overLimit -> danger
    expect(
      getUsageTone({
        used: 100,
        limit: 100,
        unlimited: false,
        remaining: 0,
        overLimit: false,
      })
    ).toBe('danger');
    expect(
      getUsageTone({
        used: 120,
        limit: 100,
        unlimited: false,
        remaining: 0,
        overLimit: true,
      })
    ).toBe('danger');

    // Trial progress calculation
    const start = '2026-12-01T00:00:00.000Z';
    const end = '2026-12-08T00:00:00.000Z';
    const midNow = new Date('2026-12-04T12:00:00.000Z').getTime();
    const mid = computeTrialProgress(start, end, 7, midNow);
    expect(mid.totalDays).toBe(7);
    expect(mid.daysRemaining).toBe(4);
    expect(mid.elapsedDays).toBe(3);
    expect(mid.percentElapsed).toBe(50);

    const expiredNow = new Date('2026-12-10T00:00:00.000Z').getTime();
    const expired = computeTrialProgress(start, end, 7, expiredNow);
    expect(expired.daysRemaining).toBe(0);
    expect(expired.percentElapsed).toBe(100);
  });

  it('S03.14 & S03.15: 8-language leaf-key parity, all 8 FAQs, all 7 statuses + legacy_migration, and exact copy compliance', () => {
    const esKeys = collectKeyPaths(es.subscription as unknown as Record<string, unknown>);
    const locales = { en, pt, fr, it: itLocale, de, nl, ht };

    for (const [lang, dict] of Object.entries(locales)) {
      const keys = collectKeyPaths(
        dict.subscription as unknown as Record<string, unknown>
      );
      expect(keys, `Subscription i18n key mismatch in locale "${lang}"`).toEqual(esKeys);
    }

    // Verify all 8 FAQs present in every locale
    const expectedFaqs = [
      'noCard',
      'noAutoCharge',
      'expiredData',
      'switchDuringTrial',
      'downgradeImpact',
      'aiReset',
      'annualSavings',
      'usdPricing',
    ];
    expect(Object.keys(es.subscription.faq.items).sort()).toEqual(
      expectedFaqs.sort()
    );

    // Verify all 7 statuses + legacy_migration present
    const expectedStatuses = [
      'active',
      'canceled',
      'expired',
      'inactive',
      'legacy_migration',
      'past_due',
      'suspended',
      'trialing',
    ];
    expect(Object.keys(es.subscription.status).sort()).toEqual(expectedStatuses);
    expect(Object.keys(es.subscription.statusMessages).sort()).toEqual(
      expectedStatuses
    );

    // Verify exact required S03 Spanish phrases
    expect(es.subscription.onboarding.title).toBe('Elige cómo quieres comenzar');
    expect(es.subscription.expiredBannerTitle).toBe('Tu prueba gratuita ha finalizado');
    expect(es.subscription.limitDialog.employeeMessage).toBe(
      'Tu negocio ha alcanzado el límite de esta funcionalidad. Contacta al propietario.'
    );
    expect(es.subscription.comparison.toggleTitle).toBe('Comparar todos los planes');
  });

  it('S03 Static Guardrails: zero "Más popular", zero hardcoded prices, zero Stripe checkout/keys in subscription UI', () => {
    const subDir = resolve(process.cwd(), 'src/components/subscription');
    const files = readdirSync(subDir).filter((f) => f.endsWith('.tsx'));
    const allContents = [
      ...files.map((f) => ({
        name: `src/components/subscription/${f}`,
        content: readFileSync(resolve(subDir, f), 'utf8'),
      })),
      {
        name: 'src/components/ui/SubscriptionGate.tsx',
        content: readFileSync(
          resolve(process.cwd(), 'src/components/ui/SubscriptionGate.tsx'),
          'utf8'
        ),
      },
    ];

    for (const file of allContents) {
      expect(file.content, `${file.name} must not use "Más popular"`).not.toMatch(
        /m[aá]s popular/i
      );
      expect(file.content, `${file.name} must not hardcode plan dollar prices`).not.toMatch(
        /\$9\.99|\$19\.99|\$39\.99|\$95\.90|\$191\.90|\$383\.90/
      );
      expect(file.content, `${file.name} must not include Stripe keys or Checkout`).not.toMatch(
        /pk_live_|pk_test_|sk_live_|sk_test_|@stripe\/stripe-js|stripeCheckout/i
      );
      expect(file.content, `${file.name} must not use window.alert/window.open`).not.toMatch(
        /window\.(alert|open)\(/
      );
    }
  });
});
