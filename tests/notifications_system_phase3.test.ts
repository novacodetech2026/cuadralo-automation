import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getAllowedNotificationCategoriesForRole,
  mapNotificationRow,
} from '../src/repositories/notificationRepository';
import { es } from '../src/i18n/locales/es';
import { en } from '../src/i18n/locales/en';
import { pt } from '../src/i18n/locales/pt';
import { fr } from '../src/i18n/locales/fr';
import { it as itLocale } from '../src/i18n/locales/it';
import { de } from '../src/i18n/locales/de';
import { nl } from '../src/i18n/locales/nl';
import { ht } from '../src/i18n/locales/ht';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A1_ID = '33333333-3333-4333-8333-333333333333';
const EMPLOYEE_A2_ID = '33333333-3333-4333-8333-333333333334';
const NEW_MEMBER_A_ID = '33333333-3333-4333-8333-333333333335';
const OWNER_B_ID = '44444444-4444-4444-8444-444444444444';

function readMigration(filename: string): string {
  return readFileSync(
    resolve(process.cwd(), 'supabase/migrations', filename),
    'utf8'
  );
}

async function asAuthenticated<T>(
  db: PGlite,
  userId: string,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE authenticated;');
    await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true);", [
      userId,
    ]);
    return fn(tx);
  });
}

async function asAnon<T>(
  db: PGlite,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE anon;');
    await tx.exec("SELECT set_config('request.jwt.claim.sub', '', true);");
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

describe('FASE 3 — Integral Notification System (Real PostgreSQL, Deduplication, Role/Recipient Isolation, Preferences & Events)', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;
  let stockProductId: string;
  let normalProductId: string;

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
      AS $$ SELECT 'mock_hash:' || encode(sha256(convert_to(password || ':' || salt, 'UTF8')), 'hex'); $$;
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
        await db.exec('DROP FUNCTION IF EXISTS public.adjust_inventory(uuid, uuid, text, integer, text);');
      }
      let sql = readMigration(file);
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS\s+pgcrypto[^;]*;/gi, '');
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS\s+unaccent[^;]*;/gi, '');
      await db.exec(sql);
    }

    // Prove FASE 3 migration is 100% idempotent when re-executed
    const fase3Sql = readMigration(
      '20261215000000_notifications_v2_categories_dedup_preferences.sql'
    );
    await db.exec(fase3Sql);

    // Seed users
    await db.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${OWNER_A_ID}', 'owner.a@cuadralo.test', '{"full_name":"Propietario A"}'),
        ('${ADMIN_A_ID}', 'admin.a@cuadralo.test', '{"full_name":"Admin A"}'),
        ('${EMPLOYEE_A1_ID}', 'emp1.a@cuadralo.test', '{"full_name":"Empleado Uno"}'),
        ('${EMPLOYEE_A2_ID}', 'emp2.a@cuadralo.test', '{"full_name":"Empleado Dos"}'),
        ('${NEW_MEMBER_A_ID}', 'nuevo.a@cuadralo.test', '{"full_name":"Carlos Nuevo"}'),
        ('${OWNER_B_ID}', 'owner.b@cuadralo.test', '{"full_name":"Propietario B"}');
    `);

    // Create businesses via real RPC
    const bizARes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Colmado Fase 3', 'DOP', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id;`
      )
    );
    bizAId = bizARes.rows[0].id;

    const bizBRes = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.create_business_with_owner('Tienda Rival B', 'DOP', 'America/Santo_Domingo', 'DO') -> 'business' ->> 'id') AS id;`
      )
    );
    bizBId = bizBRes.rows[0].id;

    // Add Admin A, Employee A1, Employee A2
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ($1, $2, 'admin'),
        ($1, $3, 'employee'),
        ($1, $4, 'employee');`,
      [bizAId, ADMIN_A_ID, EMPLOYEE_A1_ID, EMPLOYEE_A2_ID]
    );

    // Clear bootstrap team_joined notifications so tests start cleanly
    await db.query(`DELETE FROM public.notifications WHERE business_id = $1;`, [
      bizAId,
    ]);

    // Create test products
    const prod1 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.create_product_with_initial_stock(
          $1, 'Leche Entera', 150, 6, 5, 'litro', 'Lácteos', NULL, NULL, '746000111222', 95
        )).id AS id;`,
        [bizAId]
      )
    );
    stockProductId = prod1.rows[0].id;

    const prod2 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.create_product_with_initial_stock(
          $1, 'Arroz Premium', 80, 50, 5, 'lb', 'Granos', NULL, NULL, '746000333444', 50
        )).id AS id;`,
        [bizAId]
      )
    );
    normalProductId = prod2.rows[0].id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('enforces exact stateful stock alert transitions: 6->4 emits low_stock, 4->3 does NOT repeat, 3->0 emits out_of_stock, 0->20 resets, 20->4 emits new low_stock', async () => {
    const countStockNotifs = async (type: 'low_stock' | 'out_of_stock') => {
      const res = await db.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.notifications
         WHERE business_id = $1 AND entity_id = $2 AND type = $3;`,
        [bizAId, stockProductId, type]
      );
      return res.rows[0].cnt;
    };

    // Initial state: stock = 6, min_stock = 5 -> ok, 0 alerts
    expect(await countStockNotifs('low_stock')).toBe(0);
    expect(await countStockNotifs('out_of_stock')).toBe(0);

    // Step 1: 6 -> 4 (sell 2) => ok -> low_stock => emits 1 low_stock
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.complete_sale($1, 'Efectivo', $2::jsonb);`, [
        bizAId,
        JSON.stringify([{ productId: stockProductId, quantity: 2 }]),
      ])
    );
    expect(await countStockNotifs('low_stock')).toBe(1);
    expect(await countStockNotifs('out_of_stock')).toBe(0);

    // Step 2: 4 -> 3 (sell 1) => low_stock -> low_stock => MUST NOT repeat!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.complete_sale($1, 'Efectivo', $2::jsonb);`, [
        bizAId,
        JSON.stringify([{ productId: stockProductId, quantity: 1 }]),
      ])
    );
    expect(await countStockNotifs('low_stock')).toBe(1);
    expect(await countStockNotifs('out_of_stock')).toBe(0);

    // Step 3: 3 -> 0 (sell 3) => low_stock -> out_of_stock => emits 1 out_of_stock
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.complete_sale($1, 'Efectivo', $2::jsonb);`, [
        bizAId,
        JSON.stringify([{ productId: stockProductId, quantity: 3 }]),
      ])
    );
    expect(await countStockNotifs('low_stock')).toBe(1);
    expect(await countStockNotifs('out_of_stock')).toBe(1);

    // Step 4: 0 -> 20 (restock via adjust_inventory) => out_of_stock -> ok => resets state, NO stock alert
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.adjust_inventory($1, $2, 'add', 20, 'Compra / Reposición');`,
        [bizAId, stockProductId]
      )
    );
    expect(await countStockNotifs('low_stock')).toBe(1);
    expect(await countStockNotifs('out_of_stock')).toBe(1);

    // Also verifies inventory_adjusted notification was emitted for managers!
    const adjNotif = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND entity_id = $2 AND type = 'inventory_adjusted' AND audience = 'managers';`,
      [bizAId, stockProductId]
    );
    expect(adjNotif.rows[0].cnt).toBe(1);

    // Step 5: 20 -> 4 (sell 16) => ok -> low_stock => emits NEW low_stock (total 2)
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.complete_sale($1, 'Efectivo', $2::jsonb);`, [
        bizAId,
        JSON.stringify([{ productId: stockProductId, quantity: 16 }]),
      ])
    );
    expect(await countStockNotifs('low_stock')).toBe(2);
    expect(await countStockNotifs('out_of_stock')).toBe(1);
  });

  it('prevents duplicate notifications on retried sales and inventory imports (idempotency)', async () => {
    const idemKey = 'idem-sale-phase3-001';
    const payload = JSON.stringify([{ productId: normalProductId, quantity: 2 }]);

    const saleRes1 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.complete_manual_sale($1, 'Efectivo', $2::jsonb, 0, 'Retest', $3, 'fixed') ->> 'id') AS id;`,
        [bizAId, payload, idemKey]
      )
    );
    const saleId = saleRes1.rows[0].id;

    // Retry exact same sale with same idempotency key
    const saleRes2 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.complete_manual_sale($1, 'Efectivo', $2::jsonb, 0, 'Retest', $3, 'fixed') ->> 'id') AS id;`,
        [bizAId, payload, idemKey]
      )
    );
    expect(saleRes2.rows[0].id).toBe(saleId);

    const saleNotifCount = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND entity_id = $2 AND type = 'sale_completed';`,
      [bizAId, saleId]
    );
    expect(saleNotifCount.rows[0].cnt).toBe(1);

    // Stage and confirm an inventory import, then retry confirm_inventory_import
    const jobRes = await db.query<{ id: string }>(
      `INSERT INTO public.ai_import_jobs (business_id, user_id, source_hash, mode, status)
       VALUES ($1, $2, repeat('a', 64), 'update_stock_delta', 'ready')
       RETURNING id;`,
      [bizAId, OWNER_A_ID]
    );
    const jobId = jobRes.rows[0].id;

    await db.query(
      `INSERT INTO public.ai_import_rows (job_id, row_number, name, barcode, price, quantity, matched_product_id, errors)
       VALUES ($1, 1, 'Arroz Premium', '746000333444', 80, 10, $2, '[]'::jsonb);`,
      [jobId, normalProductId]
    );

    const adjBefore = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND type = 'inventory_adjusted';`,
      [bizAId]
    );

    const imp1 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ res: { status: string; already_executed: boolean } }>(
        `SELECT public.confirm_inventory_import($1) AS res;`,
        [jobId]
      )
    );
    expect(imp1.rows[0].res.already_executed).toBe(false);

    // Retry confirm -> already_executed = true, zero duplicate notifications
    const imp2 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ res: { status: string; already_executed: boolean } }>(
        `SELECT public.confirm_inventory_import($1) AS res;`,
        [jobId]
      )
    );
    expect(imp2.rows[0].res.already_executed).toBe(true);

    const impCompletedCount = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND entity_id = $2 AND type = 'inventory_import_completed';`,
      [bizAId, jobId]
    );
    expect(impCompletedCount.rows[0].cnt).toBe(1);

    // Bulk import MUST NOT spam per-row inventory_adjusted alerts
    const adjAfter = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND type = 'inventory_adjusted';`,
      [bizAId]
    );
    expect(adjAfter.rows[0].cnt).toBe(adjBefore.rows[0].cnt);

    // Import failure dedup per jobId
    const failJobRes = await db.query<{ id: string }>(
      `INSERT INTO public.ai_import_jobs (business_id, user_id, source_hash, mode, status)
       VALUES ($1, $2, repeat('b', 64), 'create_only', 'draft')
       RETURNING id;`,
      [bizAId, OWNER_A_ID]
    );
    const failJobId = failJobRes.rows[0].id;

    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.record_inventory_import_failure($1, $2, 'Archivo CSV inválido');`,
        [bizAId, failJobId]
      )
    );
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.record_inventory_import_failure($1, $2, 'Archivo CSV inválido');`,
        [bizAId, failJobId]
      )
    );

    const impFailedCount = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND entity_id = $2 AND type = 'inventory_import_failed';`,
      [bizAId, failJobId]
    );
    expect(impFailedCount.rows[0].cnt).toBe(1);
  });

  it('emits real backend notifications across Sales (updated/voided/employee-own), Finances (expenses), Team, and Security with strict role/recipient isolation', async () => {
    // 1. Employee A1 completes a sale -> manager gets financial sale_completed, Employee A1 gets sanitized recipient_only confirmation, Employee A2 sees NEITHER!
    const empSale = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT (public.complete_manual_sale($1, 'Efectivo', $2::jsonb) ->> 'id') AS id;`,
        [bizAId, JSON.stringify([{ productId: normalProductId, quantity: 3 }])]
      )
    );
    const empSaleId = empSale.rows[0].id;

    // 2. Owner edits and then voids that sale -> sale_updated + sale_voided (managers only)
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.update_sale($1, $2, 'Transferencia', $3::jsonb, 0, 'Ajuste', 'Corrección método pago');`,
        [
          bizAId,
          empSaleId,
          JSON.stringify([{ productId: normalProductId, quantity: 2 }]),
        ]
      )
    );
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.void_sale($1, $2, 'Cliente devolvió');`, [
        bizAId,
        empSaleId,
      ])
    );

    // 3. Finances: create, update, delete expense (triggers expense_created, expense_updated, expense_deleted)
    const expCreate = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.expenses (business_id, description, amount, category, date)
         VALUES ($1, 'Factura Eléctrica', 4500, 'servicios', CURRENT_DATE)
         RETURNING id;`,
        [bizAId]
      )
    );
    const expenseId = expCreate.rows[0].id;

    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `UPDATE public.expenses SET amount = 4800 WHERE id = $1 AND business_id = $2;`,
        [expenseId, bizAId]
      )
    );

    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `DELETE FROM public.expenses WHERE id = $1 AND business_id = $2;`,
        [expenseId, bizAId]
      )
    );

    // 4. Team: new member joins, role changes employee -> admin (triggers team_role_changed + owner-only security_critical_role_change), then removed
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role)
       VALUES ($1, $2, 'employee');`,
      [bizAId, NEW_MEMBER_A_ID]
    );
    await db.query(
      `UPDATE public.business_members SET role = 'admin'
       WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, NEW_MEMBER_A_ID]
    );
    await db.query(
      `DELETE FROM public.business_members
       WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, NEW_MEMBER_A_ID]
    );

    // Also change Employee A1 role briefly and back? Better: verify Employee A1 personal password change + Owner PIN change!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.set_owner_security_pin($1, '1234', NULL);`, [
        bizAId,
      ])
    );
    await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(`SELECT public.record_own_password_changed($1);`, [bizAId])
    );
    // Repeated call in same 60s window deduplicates!
    await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(`SELECT public.record_own_password_changed($1);`, [bizAId])
    );

    // Verify ZERO fabricated subscription notifications exist
    const subCount = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.notifications
       WHERE business_id = $1 AND category = 'subscription';`,
      [bizAId]
    );
    expect(subCount.rows[0].cnt).toBe(0);

    // Seed 1 explicit owner_only subscription notification to verify RBAC enforcement (Admin/Employee MUST NOT see it!)
    await db.query(
      `INSERT INTO public.notifications (business_id, type, category, audience, entity_type, title, message)
       VALUES ($1, 'subscription_renewal_upcoming', 'subscription', 'owner_only', 'subscription', 'Renovación próxima', 'Tu suscripción se renueva en 3 días.');`,
      [bizAId]
    );

    // --- ROLE ISOLATION ASSERTIONS ---
    const ownerNotifs = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{
        type: string;
        category: string;
        audience: string;
        message: string;
      }>(
        `SELECT type, category, audience, message FROM public.get_user_notifications($1, 200, 0);`,
        [bizAId]
      )
    );
    const ownerTypes = new Set(ownerNotifs.rows.map((r) => r.type));
    expect(ownerTypes.has('low_stock')).toBe(true);
    expect(ownerTypes.has('out_of_stock')).toBe(true);
    expect(ownerTypes.has('inventory_adjusted')).toBe(true);
    expect(ownerTypes.has('inventory_import_completed')).toBe(true);
    expect(ownerTypes.has('inventory_import_failed')).toBe(true);
    expect(ownerTypes.has('sale_completed')).toBe(true);
    expect(ownerTypes.has('sale_updated')).toBe(true);
    expect(ownerTypes.has('sale_voided')).toBe(true);
    expect(ownerTypes.has('expense_created')).toBe(true);
    expect(ownerTypes.has('expense_updated')).toBe(true);
    expect(ownerTypes.has('expense_deleted')).toBe(true);
    expect(ownerTypes.has('team_member_joined')).toBe(true);
    expect(ownerTypes.has('team_role_changed')).toBe(true);
    expect(ownerTypes.has('team_member_removed')).toBe(true);
    expect(ownerTypes.has('security_pin_changed')).toBe(true);
    expect(ownerTypes.has('security_critical_role_change')).toBe(true);
    expect(ownerTypes.has('subscription_renewal_upcoming')).toBe(true);
    // Owner MUST NOT see Employee A1's private recipient_only password notification!
    expect(ownerTypes.has('security_password_changed')).toBe(false);

    // Admin A sees managers + all_members, NEVER owner_only (PIN, critical role change, subscription) or Employee A1's private alerts!
    const adminNotifs = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query<{ type: string; category: string; audience: string }>(
        `SELECT type, category, audience FROM public.get_user_notifications($1, 200, 0);`,
        [bizAId]
      )
    );
    const adminTypes = new Set(adminNotifs.rows.map((r) => r.type));
    expect(adminTypes.has('sale_completed')).toBe(true);
    expect(adminTypes.has('expense_created')).toBe(true);
    expect(adminTypes.has('team_member_joined')).toBe(true);
    expect(adminTypes.has('security_pin_changed')).toBe(false);
    expect(adminTypes.has('security_critical_role_change')).toBe(false);
    expect(adminTypes.has('subscription_renewal_upcoming')).toBe(false);
    expect(adminTypes.has('security_password_changed')).toBe(false);

    // Employee A1 sees ONLY low_stock, out_of_stock, THEIR OWN sanitized sale_completed, and THEIR OWN password change!
    const emp1Notifs = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{
        type: string;
        category: string;
        audience: string;
        message: string;
        metadata: Record<string, unknown>;
      }>(
        `SELECT type, category, audience, message, metadata FROM public.get_user_notifications($1, 200, 0);`,
        [bizAId]
      )
    );
    const emp1Types = new Set(emp1Notifs.rows.map((r) => r.type));
    expect(emp1Types.has('low_stock')).toBe(true);
    expect(emp1Types.has('out_of_stock')).toBe(true);
    expect(emp1Types.has('sale_completed')).toBe(true);
    expect(emp1Types.has('security_password_changed')).toBe(true);

    // Deduplication on password changed: exactly 1 notification
    expect(
      emp1Notifs.rows.filter((r) => r.type === 'security_password_changed')
        .length
    ).toBe(1);

    // Employee A1's own sale notification MUST be sanitized (zero RD$ global total, zero cost/margin!)
    const emp1Sales = emp1Notifs.rows.filter(
      (r) => r.type === 'sale_completed'
    );
    expect(emp1Sales.length).toBe(1);
    expect(emp1Sales[0].audience).toBe('recipient_only');
    expect(emp1Sales[0].message).not.toMatch(/RD\$|US\$|costo|margen/i);
    expect(emp1Sales[0].metadata).not.toHaveProperty('total');

    // Employee A1 MUST NEVER see financial, admin, other-user, or owner-only events!
    expect(emp1Types.has('sale_updated')).toBe(false);
    expect(emp1Types.has('sale_voided')).toBe(false);
    expect(emp1Types.has('expense_created')).toBe(false);
    expect(emp1Types.has('expense_updated')).toBe(false);
    expect(emp1Types.has('expense_deleted')).toBe(false);
    expect(emp1Types.has('inventory_adjusted')).toBe(false);
    expect(emp1Types.has('inventory_import_completed')).toBe(false);
    expect(emp1Types.has('inventory_import_failed')).toBe(false);
    expect(emp1Types.has('team_member_joined')).toBe(false);
    expect(emp1Types.has('team_member_removed')).toBe(false);
    expect(emp1Types.has('security_pin_changed')).toBe(false);
    expect(emp1Types.has('security_critical_role_change')).toBe(false);
    expect(emp1Types.has('subscription_renewal_upcoming')).toBe(false);

    // Employee A2 MUST NOT see Employee A1's sale or Employee A1's password change!
    const emp2Notifs = await asAuthenticated(db, EMPLOYEE_A2_ID, (tx) =>
      tx.query<{ type: string; audience: string }>(
        `SELECT type, audience FROM public.get_user_notifications($1, 200, 0);`,
        [bizAId]
      )
    );
    const emp2Types = new Set(emp2Notifs.rows.map((r) => r.type));
    expect(emp2Types.has('low_stock')).toBe(true);
    expect(emp2Types.has('out_of_stock')).toBe(true);
    expect(emp2Types.has('sale_completed')).toBe(false);
    expect(emp2Types.has('security_password_changed')).toBe(false);
    expect(emp2Types.has('expense_created')).toBe(false);
  });

  it('persists role-capped notification preferences and enforces real server-side filtering while preserving mandatory security alerts', async () => {
    // 1. Employee tries to enable finances & subscription -> server strictly forces them to false!
    const empPrefsRes = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ prefs: Record<string, unknown> }>(
        `SELECT public.upsert_notification_preferences($1, true, false, true, true, false, true) AS prefs;`,
        [bizAId]
      )
    );
    const empPrefs = empPrefsRes.rows[0].prefs;
    expect(empPrefs.role).toBe('employee');
    expect(empPrefs.finances).toBe(false);
    expect(empPrefs.subscription).toBe(false);
    expect(empPrefs.sales).toBe(false);
    expect(empPrefs.security).toBe(false);
    expect(empPrefs.allowedCategories).toEqual([
      'inventory',
      'sales',
      'team',
      'security',
    ]);

    // Because Employee A1 disabled `sales`, their own `sale_completed` is filtered out server-side!
    // Because `security_password_changed` is mandatory (`is_mandatory = true`), it REMAINS visible even with `security = false`!
    const empFiltered = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ type: string; is_mandatory: boolean }>(
        `SELECT type, is_mandatory FROM public.get_user_notifications($1, 200, 0);`,
        [bizAId]
      )
    );
    const empFilteredTypes = new Set(empFiltered.rows.map((r) => r.type));
    expect(empFilteredTypes.has('sale_completed')).toBe(false);
    expect(empFilteredTypes.has('low_stock')).toBe(true);
    expect(empFilteredTypes.has('security_password_changed')).toBe(true);

    // PostgREST direct SELECT also honors preferences identically!
    const empDirect = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ type: string }>(
        `SELECT type FROM public.notifications WHERE business_id = $1;`,
        [bizAId]
      )
    );
    expect(empDirect.rows.some((r) => r.type === 'sale_completed')).toBe(false);
    expect(
      empDirect.rows.some((r) => r.type === 'security_password_changed')
    ).toBe(true);

    // 2. Admin tries to enable subscription -> server strictly forces subscription = false!
    const adminPrefsRes = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query<{ prefs: Record<string, unknown> }>(
        `SELECT public.upsert_notification_preferences($1, true, true, false, true, true, true) AS prefs;`,
        [bizAId]
      )
    );
    expect(adminPrefsRes.rows[0].prefs.subscription).toBe(false);
    expect(adminPrefsRes.rows[0].prefs.finances).toBe(false);
    expect(adminPrefsRes.rows[0].prefs.allowedCategories).toEqual([
      'inventory',
      'sales',
      'finances',
      'team',
      'security',
    ]);

    // Admin disabling finances hides expense_* notifications from RPC and unread count!
    const adminFiltered = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query<{ category: string }>(
        `SELECT category FROM public.get_user_notifications($1, 200, 0);`,
        [bizAId]
      )
    );
    expect(adminFiltered.rows.some((r) => r.category === 'finances')).toBe(false);

    // 3. Owner disables security -> mandatory PIN & critical role change alerts STILL appear!
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.upsert_notification_preferences($1, true, true, true, true, false, true);`,
        [bizAId]
      )
    );
    const ownerAfterMuteSec = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ type: string }>(
        `SELECT type FROM public.get_user_notifications($1, 200, 0, 'security', false);`,
        [bizAId]
      )
    );
    const ownerSecTypes = new Set(ownerAfterMuteSec.rows.map((r) => r.type));
    expect(ownerSecTypes.has('security_pin_changed')).toBe(true);
    expect(ownerSecTypes.has('security_critical_role_change')).toBe(true);

    // Re-enable defaults for Owner & Employee A1
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.upsert_notification_preferences($1, true, true, true, true, true, true);`,
        [bizAId]
      )
    );
    await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(
        `SELECT public.upsert_notification_preferences($1, true, true, false, true, true, false);`,
        [bizAId]
      )
    );
  });

  it('supports category filtering, unread-only filtering, pagination, category-scoped mark_all_notifications_read, and strict cross-tenant/DML lockdown', async () => {
    // Category filter returns only matching category
    const financeOnly = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ category: string }>(
        `SELECT category FROM public.get_user_notifications($1, 50, 0, 'finances', false);`,
        [bizAId]
      )
    );
    expect(financeOnly.rows.length).toBeGreaterThanOrEqual(3);
    expect(financeOnly.rows.every((r) => r.category === 'finances')).toBe(true);

    // Pagination returns non-overlapping slices
    const page1 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_user_notifications($1, 5, 0);`,
        [bizAId]
      )
    );
    const page2 = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_user_notifications($1, 5, 5);`,
        [bizAId]
      )
    );
    expect(page1.rows.length).toBe(5);
    expect(page2.rows.length).toBe(5);
    const page1Ids = new Set(page1.rows.map((r) => r.id));
    expect(page2.rows.some((r) => page1Ids.has(r.id))).toBe(false);

    // Category-scoped mark_all_notifications_read marks ONLY finances for Owner A (not sales, not Admin A!)
    const markedFin = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ marked: number }>(
        `SELECT public.mark_all_notifications_read($1, 'finances') AS marked;`,
        [bizAId]
      )
    );
    expect(Number(markedFin.rows[0].marked)).toBeGreaterThanOrEqual(3);

    const ownerUnreadFin = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_user_notifications($1, 50, 0, 'finances', true);`,
        [bizAId]
      )
    );
    expect(ownerUnreadFin.rows.length).toBe(0);

    const ownerUnreadSales = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_user_notifications($1, 50, 0, 'sales', true);`,
        [bizAId]
      )
    );
    expect(ownerUnreadSales.rows.length).toBeGreaterThan(0);

    // Cross-tenant isolation: Owner B rejected from Business A RPCs & sees 0 rows
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.get_notification_preferences($1);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.get_user_notifications($1, 20, 0);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.record_own_password_changed($1);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/
    );
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(
          `SELECT public.record_inventory_import_failure($1, NULL, 'x');`,
          [bizAId]
        )
      ),
      /FORBIDDEN_BUSINESS/
    );

    // Anon blocked
    await expectSqlFailure(
      asAnon(db, (tx) =>
        tx.query(`SELECT public.get_notification_preferences($1);`, [bizAId])
      ),
      /permission denied|UNAUTHENTICATED/i
    );

    // Direct DML on notification_preferences & product_alert_states blocked
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(
          `UPDATE public.notification_preferences SET finances_enabled = true WHERE business_id = $1;`,
          [bizAId]
        )
      ),
      /permission denied/i
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT * FROM public.product_alert_states;`)
      ),
      /permission denied/i
    );

    // Verify exact RLS policy names & Realtime publication tables
    const policies = await db.query<{
      tablename: string;
      policyname: string;
      cmd: string;
    }>(
      `SELECT tablename, policyname, cmd
       FROM pg_catalog.pg_policies
       WHERE schemaname = 'public'
         AND tablename IN ('notifications', 'notification_reads', 'notification_preferences')
       ORDER BY tablename, policyname;`
    );
    expect(policies.rows).toEqual([
      {
        tablename: 'notification_preferences',
        policyname: 'notification_preferences_select_own',
        cmd: 'SELECT',
      },
      {
        tablename: 'notification_reads',
        policyname: 'notification_reads_select_own',
        cmd: 'SELECT',
      },
      {
        tablename: 'notifications',
        policyname: 'notifications_select_authorized',
        cmd: 'SELECT',
      },
    ]);

    const pubTables = await db.query<{ tablename: string }>(
      `SELECT tablename
       FROM pg_catalog.pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename IN ('notifications', 'notification_reads', 'notification_preferences', 'product_alert_states')
       ORDER BY tablename;`
    );
    expect(pubTables.rows.map((r) => r.tablename)).toEqual([
      'notification_preferences',
      'notification_reads',
      'notifications',
    ]);
  });

  it('maintains repository mapping compatibility, role-category helpers, and 8-language i18n key parity', () => {
    expect(getAllowedNotificationCategoriesForRole('owner')).toEqual([
      'inventory',
      'sales',
      'finances',
      'team',
      'security',
      'subscription',
    ]);
    expect(getAllowedNotificationCategoriesForRole('admin')).toEqual([
      'inventory',
      'sales',
      'finances',
      'team',
      'security',
    ]);
    expect(getAllowedNotificationCategoriesForRole('employee')).toEqual([
      'inventory',
      'sales',
      'team',
      'security',
    ]);

    // Backwards-compatible mapping when legacy FASE 1 row lacks category/entity fields
    const mappedLegacy = mapNotificationRow({
      id: '00000000-0000-4000-8000-000000000001',
      business_id: bizAId,
      user_id: null,
      type: 'low_stock',
      title: 'Stock bajo',
      message: 'Café tiene 2 unidades.',
      read: false,
      read_at: null,
      created_at: new Date().toISOString(),
    });
    expect(mappedLegacy.category).toBe('inventory');
    expect(mappedLegacy.isMandatory).toBe(false);

    // 8-language key parity for notifications section
    const baseKeys = collectKeyPaths(
      es.notifications as unknown as Record<string, unknown>
    );
    const locales = { en, pt, fr, it: itLocale, de, nl, ht };
    for (const [, localeObj] of Object.entries(locales)) {
      const keys = collectKeyPaths(
        localeObj.notifications as unknown as Record<string, unknown>
      );
      expect(keys).toEqual(baseKeys);
    }
  });
});
