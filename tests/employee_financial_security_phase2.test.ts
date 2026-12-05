import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  detectEmployeeRestrictedRequest,
  isActionKindAllowedForRole,
  mergePendingEditableData,
  parsePendingActionQuickRevision,
  validateAndHydrateProposal,
  type CatalogProduct,
} from '../supabase/functions/cuadralo-ai/nlu.ts';
import { tAi } from '../supabase/functions/cuadralo-ai/i18n.ts';
import { buildAIQueryContext, buildFinancialReportCsv } from '../src/utils/reports';
import type { Expense, Product, Sale } from '../src/types/cuadralo';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A1_ID = '33333333-3333-4333-8333-333333333333';
const EMPLOYEE_A2_ID = '33333333-3333-4333-8333-333333333334';
const DEMOTED_ADMIN_ID = '33333333-3333-4333-8333-333333333335';
const REVOKED_USER_ID = '33333333-3333-4333-8333-333333333336';
const OWNER_B_ID = '44444444-4444-4444-8444-444444444444';
const EMPLOYEE_B_ID = '55555555-5555-4555-8555-555555555555';

function readMigration(filename: string): string {
  return readFileSync(resolve(process.cwd(), 'supabase/migrations', filename), 'utf8');
}

async function asAuthenticated<T>(
  db: PGlite,
  userId: string,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE authenticated;');
    await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true);", [userId]);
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
  const message = caught instanceof Error ? caught.message : String(caught ?? '');
  expect(message).toMatch(expectedPattern);
}

describe('FASE 2 (P0) — Employee Financial Isolation, Vaulted Cost Protection, RBAC & Team Lifecycle (Real PostgreSQL)', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;
  let hammerId: string;
  let drillId: string;
  let archivedProdId: string;
  let bizBProdId: string;

  beforeAll(async () => {
    db = new PGlite();

    // Bootstrap Supabase-compatible auth/storage/extensions stubs for PGlite
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS extensions;
      GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

      -- Deterministic crypt/gen_salt stubs for PGlite (real pgcrypto is used in Supabase)
      CREATE OR REPLACE FUNCTION extensions.gen_salt(type text, iter integer DEFAULT 8)
      RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'pglite_salt_' || type || '_' || iter::text; $$;

      CREATE OR REPLACE FUNCTION extensions.crypt(password text, salt text)
      RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
      DECLARE v_salt_part text;
      BEGIN
        v_salt_part := pg_catalog.split_part(COALESCE(salt, ''), ':', 1);
        RETURN v_salt_part || ':' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_salt_part || '::' || password, 'UTF8')), 'hex');
      END;
      $$;

      CREATE OR REPLACE FUNCTION public.gen_salt(type text, iter integer DEFAULT 8)
      RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT extensions.gen_salt(type, iter); $$;

      CREATE OR REPLACE FUNCTION public.crypt(password text, salt text)
      RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT extensions.crypt(password, salt); $$;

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
        SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE OR REPLACE FUNCTION auth.email()
      RETURNS text
      LANGUAGE sql
      STABLE
      AS $$
        SELECT u.email FROM auth.users u WHERE u.id = auth.uid() LIMIT 1;
      $$;

      CREATE OR REPLACE FUNCTION auth.jwt()
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      AS $$
        SELECT pg_catalog.jsonb_build_object(
          'sub', auth.uid()::text,
          'email', COALESCE(auth.email(), '')
        );
      $$;

      CREATE OR REPLACE FUNCTION extensions.unaccent(val text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT pg_catalog.translate(
          COALESCE(val, ''),
          'ÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇáàâäãåéèêëíìîïóòôöõúùûüñç',
          'AAAAAAEEEEIIIIOOOOOUUUUNCaaaaaaeeeeiiiiooooouuuunc'
        );
      $$;

      CREATE OR REPLACE FUNCTION public.unaccent(val text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT extensions.unaccent(val);
      $$;

      CREATE SCHEMA IF NOT EXISTS storage;
      GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;

      CREATE TABLE storage.buckets (
        id text PRIMARY KEY,
        name text NOT NULL,
        public boolean NOT NULL DEFAULT false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );

      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL,
        name text NOT NULL
      );

      CREATE OR REPLACE FUNCTION storage.foldername(name text)
      RETURNS text[]
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT pg_catalog.string_to_array(name, '/');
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
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS\s+pgcrypto[^;]*;/gi, '-- pgcrypto stubbed in PGlite');
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS\s+unaccent[^;]*;/gi, '-- unaccent stubbed in PGlite');
      sql = sql.replace(/ALTER PUBLICATION supabase_realtime ADD TABLE[^;]*;/gi, '-- realtime publication skipped in PGlite');
      await db.exec(sql);
    }

    // Seed auth users
    for (const [id, email, name] of [
      [OWNER_A_ID, 'owner_a@cuadralo.test', 'Owner A'],
      [ADMIN_A_ID, 'admin_a@cuadralo.test', 'Admin A'],
      [EMPLOYEE_A1_ID, 'emp_a1@cuadralo.test', 'Employee A1'],
      [EMPLOYEE_A2_ID, 'emp_a2@cuadralo.test', 'Employee A2'],
      [DEMOTED_ADMIN_ID, 'demoted@cuadralo.test', 'Demoted Admin'],
      [REVOKED_USER_ID, 'revoked@cuadralo.test', 'Revoked Member'],
      [OWNER_B_ID, 'owner_b@cuadralo.test', 'Owner B'],
      [EMPLOYEE_B_ID, 'emp_b@cuadralo.test', 'Employee B'],
    ]) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name })]
      );
    }

    // Create Business A and Business B
    const bizARes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Ferreteria A', 'DOP', 'America/Santo_Domingo') AS payload;`
      )
    );
    bizAId = bizARes.rows[0].payload.business.id;

    const bizBRes = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Ferreteria B', 'DOP', 'America/Santo_Domingo') AS payload;`
      )
    );
    bizBId = bizBRes.rows[0].payload.business.id;

    // Assign roles
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ($1, $2, 'admin'),
        ($1, $3, 'employee'),
        ($1, $4, 'employee'),
        ($1, $5, 'admin'),
        ($1, $6, 'admin'),
        ($7, $8, 'employee');`,
      [
        bizAId,
        ADMIN_A_ID,
        EMPLOYEE_A1_ID,
        EMPLOYEE_A2_ID,
        DEMOTED_ADMIN_ID,
        REVOKED_USER_ID,
        bizBId,
        EMPLOYEE_B_ID,
      ]
    );

    // Seed products with confidential cost_price BEFORE applying FASE 2 migration (to test backfill + scrub)
    const hammerRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock(
          $1, 'Martillo Acero', 450.00, 30, 5, 'unidad', 'Herramientas', NULL, NULL, '7750001', 210.00
        );`,
        [bizAId]
      )
    );
    hammerId = hammerRes.rows[0].id;

    const drillRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock(
          $1, 'Taladro Percutor', 3200.00, 10, 3, 'unidad', 'Herramientas', NULL, NULL, '7750002', 1850.00
        );`,
        [bizAId]
      )
    );
    drillId = drillRes.rows[0].id;

    // Configure owner PIN & archive a product BEFORE applying FASE 2 migration (tests archived row cost scrub!)
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.set_owner_security_pin($1, '2468', NULL);`, [bizAId])
    );

    const archProdRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock(
          $1, 'Sierra Antigua', 900.00, 4, 1, 'unidad', 'Herramientas', NULL, NULL, '7750003', 420.00
        );`,
        [bizAId]
      )
    );
    archivedProdId = archProdRes.rows[0].id;

    const archRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ res: { ok: boolean } }>(
        `SELECT public.archive_product($1, $2, '2468', 'Descontinuado') AS res;`,
        [bizAId, archivedProdId]
      )
    );
    expect(archRes.rows[0].res.ok).toBe(true);

    // Seed Business B product
    const bizBProdRes = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock(
          $1, 'Pintura Blanca', 1200.00, 15, 2, 'galon', 'Pinturas', NULL, NULL, '8850001', 640.00
        );`,
        [bizBId]
      )
    );
    bizBProdId = bizBProdRes.rows[0].id;

    // Seed confidential expenses in Business A
    await db.query(
      `INSERT INTO public.expenses (business_id, description, amount, date, category, note)
       VALUES ($1, 'Alquiler local', 25000.00, CURRENT_DATE, 'alquiler', 'Confidencial');`,
      [bizAId]
    );

    // Apply FASE 2 migration TWICE to guarantee strict idempotency
    const fase2Sql = readMigration('20261214000000_p0_employee_financial_isolation_and_rbac.sql');
    await db.exec(fase2Sql);
    await db.exec(fase2Sql);
  });

  afterAll(async () => {
    await db.close();
  });

  it('backfills acquisition costs to confidential product_costs vault and scrubs public.products.cost_price to NULL (zero Realtime WAL exposure)', async () => {
    // On-disk public.products.cost_price must be NULL for active AND archived rows
    const rawProducts = await db.query<{ id: string; cost_price: string | null }>(
      `SELECT id, cost_price FROM public.products WHERE business_id IN ($1, $2);`,
      [bizAId, bizBId]
    );
    expect(rawProducts.rows.length).toBe(4);
    for (const row of rawProducts.rows) {
      expect(row.cost_price).toBeNull();
    }

    // Vault must retain exact costs for active and archived products
    const vaultRows = await db.query<{ product_id: string; cost_price: string }>(
      `SELECT product_id, cost_price FROM public.product_costs WHERE business_id = $1 ORDER BY cost_price::numeric ASC;`,
      [bizAId]
    );
    expect(vaultRows.rows.map((r) => Number(r.cost_price))).toEqual([210, 420, 1850]);

    // product_costs must NEVER be published to supabase_realtime
    const pubRows = await db.query<{ tablename: string }>(
      `SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'product_costs';`
    );
    expect(pubRows.rows.length).toBe(0);
  });

  it('blocks direct SELECT cost_price, SELECT *, and direct INSERT/UPDATE/DELETE on public.products for authenticated & anon roles', async () => {
    // Employee: SELECT cost_price -> 42501 permission denied
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT cost_price FROM public.products WHERE business_id = $1;`, [bizAId])
      ),
      /permission denied/i
    );

    // Employee: SELECT * -> 42501 permission denied (because cost_price is revoked)
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT * FROM public.products WHERE business_id = $1;`, [bizAId])
      ),
      /permission denied/i
    );

    // Even owner cannot issue raw SELECT * or direct UPDATE on public.products
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT * FROM public.products WHERE business_id = $1;`, [bizAId])
      ),
      /permission denied/i
    );

    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`UPDATE public.products SET price = 1 WHERE id = $1;`, [hammerId])
      ),
      /permission denied/i
    );

    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`DELETE FROM public.products WHERE id = $1;`, [hammerId])
      ),
      /permission denied/i
    );

    // Anon cannot read products or products_catalog
    await expectSqlFailure(
      asAnon(db, (tx) => tx.query(`SELECT id, name FROM public.products;`)),
      /permission denied/i
    );
    await expectSqlFailure(
      asAnon(db, (tx) => tx.query(`SELECT * FROM public.products_catalog;`)),
      /permission denied/i
    );
  });

  it('allows employees to read operational catalog columns via products_catalog and blocks product_costs vault', async () => {
    // Operational view works for employee and exposes zero cost_price column
    const catalog = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<Record<string, unknown>>(
        `SELECT * FROM public.products_catalog WHERE business_id = $1 AND archived_at IS NULL ORDER BY name ASC;`,
        [bizAId]
      )
    );
    expect(catalog.rows.length).toBe(2);
    expect(catalog.rows[0].name).toBe('Martillo Acero');
    expect(Number(catalog.rows[0].price)).toBe(450);
    expect(Number(catalog.rows[0].stock)).toBe(30);
    expect('cost_price' in catalog.rows[0]).toBe(false);

    // Vault: 0 rows for employee
    const empVault = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(`SELECT * FROM public.product_costs WHERE business_id = $1;`, [bizAId])
    );
    expect(empVault.rows.length).toBe(0);

    // Vault: owner & admin see Business A costs, NOT Business B
    const ownerVault = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ product_id: string; cost_price: string }>(
        `SELECT product_id, cost_price FROM public.product_costs;`
      )
    );
    expect(ownerVault.rows.length).toBe(3);
    expect(ownerVault.rows.some((r) => r.product_id === bizBProdId)).toBe(false);

    const adminVault = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query<{ product_id: string; cost_price: string }>(
        `SELECT product_id, cost_price FROM public.product_costs WHERE business_id = $1;`,
        [bizAId]
      )
    );
    expect(adminVault.rows.length).toBe(3);
  });

  it('enforces role-based cost and valuation redaction across get_business_products, ai_search_products, ai_list_products, and ai_inventory_summary', async () => {
    // get_business_products: owner gets cost_price, employee gets NULL
    const ownerProds = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ name: string; cost_price: string | null }>(
        `SELECT name, cost_price FROM public.get_business_products($1, false) ORDER BY name ASC;`,
        [bizAId]
      )
    );
    expect(ownerProds.rows.map((r) => [r.name, Number(r.cost_price)])).toEqual([
      ['Martillo Acero', 210],
      ['Taladro Percutor', 1850],
    ]);

    const empProds = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ name: string; price: string; stock: number; cost_price: string | null }>(
        `SELECT name, price, stock, cost_price FROM public.get_business_products($1, false) ORDER BY name ASC;`,
        [bizAId]
      )
    );
    expect(empProds.rows.length).toBe(2);
    expect(Number(empProds.rows[0].price)).toBe(450);
    expect(empProds.rows[0].stock).toBe(30);
    expect(empProds.rows.every((r) => r.cost_price === null)).toBe(true);

    // Archived products blocked for employee & admin
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT * FROM public.get_business_products($1, true);`, [bizAId])
      ),
      /FORBIDDEN_OWNER_ONLY/i
    );
    await expectSqlFailure(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(`SELECT * FROM public.get_business_products($1, true);`, [bizAId])
      ),
      /FORBIDDEN_OWNER_ONLY/i
    );

    // ai_search_products: employee finds Martillo with stock & price, cost_price strictly null
    const empSearch = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ res: Array<{ name: string; stock: number; price: number; cost_price: number | null }> }>(
        `SELECT public.ai_search_products($1, 'martillo', 10, false) AS res;`,
        [bizAId]
      )
    );
    expect(empSearch.rows[0].res.length).toBe(1);
    expect(empSearch.rows[0].res[0].name).toBe('Martillo Acero');
    expect(empSearch.rows[0].res[0].stock).toBe(30);
    expect(empSearch.rows[0].res[0].cost_price).toBeNull();

    const ownerSearch = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ res: Array<{ name: string; cost_price: number | null }> }>(
        `SELECT public.ai_search_products($1, 'martillo', 10, false) AS res;`,
        [bizAId]
      )
    );
    expect(ownerSearch.rows[0].res[0].cost_price).toBe(210);

    // ai_list_products: employee gets null cost_price; owner gets vaulted cost_price
    const empList = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ res: { products: Array<{ cost_price: number | null }> } }>(
        `SELECT public.ai_list_products($1, NULL, 'all', NULL, NULL, NULL, false, 25, 0) AS res;`,
        [bizAId]
      )
    );
    expect(empList.rows[0].res.products.every((p) => p.cost_price === null)).toBe(true);

    // ai_inventory_summary: employee gets counts ONLY (total_retail_value & total_cost_value strictly null!)
    const empSummary = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.ai_inventory_summary($1, NULL) AS res;`,
        [bizAId]
      )
    );
    expect(empSummary.rows[0].res.registered_products).toBe(2);
    expect(empSummary.rows[0].res.total_available_units).toBe(40);
    expect(empSummary.rows[0].res.total_retail_value).toBeNull();
    expect(empSummary.rows[0].res.total_cost_value).toBeNull();
    expect(empSummary.rows[0].res.archived_products).toBeNull();

    // Owner gets exact retail & cost valuation from product_costs vault!
    const ownerSummary = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.ai_inventory_summary($1, NULL) AS res;`,
        [bizAId]
      )
    );
    expect(Number(ownerSummary.rows[0].res.total_retail_value)).toBe(30 * 450 + 10 * 3200);
    expect(Number(ownerSummary.rows[0].res.total_cost_value)).toBe(30 * 210 + 10 * 1850);
    expect(ownerSummary.rows[0].res.archived_products).toBe(1);
  });

  it('allows employee manual & AI sales at catalog price, deducts stock accurately, enforces idempotency, and blocks price override', async () => {
    // Employee attempts price override via complete_sale -> BLOCKED
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(
          `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb, 0, NULL, 'emp-override-1');`,
          [bizAId, JSON.stringify([{ productId: hammerId, quantity: 2, unitPrice: 100 }])]
        )
      ),
      /FORBIDDEN_PRICE_OVERRIDE/i
    );

    // Employee completes manual POS sale for 3 hammers at authorized catalog price (3 * 450 = 1350)
    const manualSale = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ sale: { id: string; total: number } }>(
        `SELECT public.complete_manual_sale($1, 'Efectivo', $2::jsonb, 0, 'Venta mostrador', 'manual-emp-a1-1', 'fixed') AS sale;`,
        [bizAId, JSON.stringify([{ productId: hammerId, quantity: 3 }])]
      )
    );
    expect(Number(manualSale.rows[0].sale.total)).toBe(1350);

    // Owner completes a separate sale (must NOT be visible to Employee A1)
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `SELECT public.complete_manual_sale($1, 'Tarjeta', $2::jsonb, 0, 'Venta dueño', 'manual-owner-1', 'fixed');`,
        [bizAId, JSON.stringify([{ productId: drillId, quantity: 1 }])]
      )
    );

    // Employee A2 completes a separate sale (must NOT be visible to Employee A1)
    await asAuthenticated(db, EMPLOYEE_A2_ID, (tx) =>
      tx.query(
        `SELECT public.complete_manual_sale($1, 'Transferencia', $2::jsonb, 0, 'Venta emp2', 'manual-emp-a2-1', 'fixed');`,
        [bizAId, JSON.stringify([{ productId: hammerId, quantity: 1 }])]
      )
    );

    // Employee A1 stages & confirms an AI sale for 7 hammers -> edited to 9 -> confirmed ONCE (idempotency verified)
    const convRes = await db.query<{ id: string }>(
      `INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;`,
      [bizAId, EMPLOYEE_A1_ID]
    );
    const convId = convRes.rows[0].id;

    const actionRes = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, status, payload)
       VALUES ($1, $2, $3, 'sale', 'pending', $4::jsonb) RETURNING id;`,
      [
        bizAId,
        EMPLOYEE_A1_ID,
        convId,
        JSON.stringify({
          payment_method: 'Efectivo',
          items: [{ productId: hammerId, quantity: 7, unitPrice: 450 }],
        }),
      ]
    );
    const saleActionId = actionRes.rows[0].id;

    // Employee tries to tamper unitPrice in update_ai_action_payload -> BLOCKED!
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT public.update_ai_action_payload($1, $2::jsonb);`, [
          saleActionId,
          JSON.stringify({
            payment_method: 'Efectivo',
            items: [{ productId: hammerId, quantity: 9, unitPrice: 50 }],
          }),
        ])
      ),
      /FORBIDDEN_PRICE_OVERRIDE/i
    );

    // Employee updates quantity cleanly to 9 at catalog price (450)
    await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(`SELECT public.update_ai_action_payload($1, $2::jsonb);`, [
        saleActionId,
        JSON.stringify({
          payment_method: 'Efectivo',
          items: [{ productId: hammerId, quantity: 9, unitPrice: 450 }],
        }),
      ])
    );

    // Confirm once -> executes sale (9 * 450 = 4050)
    const confirm1 = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ res: { total: number; already_executed?: boolean } }>(
        `SELECT public.confirm_ai_action($1) AS res;`,
        [saleActionId]
      )
    );
    expect(Number(confirm1.rows[0].res.total)).toBe(4050);
    expect(confirm1.rows[0].res.already_executed).toBeUndefined();

    // Confirm a second time -> idempotent replay (already_executed: true, no double stock deduction!)
    const confirm2 = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ res: { total: number; already_executed?: boolean } }>(
        `SELECT public.confirm_ai_action($1) AS res;`,
        [saleActionId]
      )
    );
    expect(confirm2.rows[0].res.already_executed).toBe(true);

    // Stock check: started at 30, minus 3 (emp1) minus 1 (emp2) minus 9 (emp1 AI) = 17
    const stockCheck = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ stock: number }>(`SELECT stock FROM public.products_catalog WHERE id = $1;`, [
        hammerId,
      ])
    );
    expect(stockCheck.rows[0].stock).toBe(17);

    // Historical unit_cost_at_sale was snapshotted accurately from product_costs vault (210)!
    const costSnapshot = await db.query<{ unit_cost_at_sale: string | null }>(
      `SELECT unit_cost_at_sale FROM public.sale_items WHERE business_id = $1 AND product_id = $2;`,
      [bizAId, hammerId]
    );
    expect(costSnapshot.rows.length).toBe(3);
    expect(costSnapshot.rows.every((r) => Number(r.unit_cost_at_sale) === 210)).toBe(true);
  });

  it('strictly blocks employees from financial tables/RPCs while allowing own sales via get_my_recent_sales and accurate gross_profit for managers', async () => {
    // Employee: 0 rows from sales, sale_items, expenses, sale_audit_logs, product_audit_logs
    const empFinancialCounts = await asAuthenticated(db, EMPLOYEE_A1_ID, async (tx) => ({
      sales: (await tx.query(`SELECT id FROM public.sales WHERE business_id = $1;`, [bizAId])).rows.length,
      saleItems: (await tx.query(`SELECT id FROM public.sale_items WHERE business_id = $1;`, [bizAId])).rows.length,
      expenses: (await tx.query(`SELECT id FROM public.expenses WHERE business_id = $1;`, [bizAId])).rows.length,
      saleAudit: (await tx.query(`SELECT id FROM public.sale_audit_logs WHERE business_id = $1;`, [bizAId])).rows.length,
      prodAudit: (await tx.query(`SELECT id FROM public.product_audit_logs WHERE business_id = $1;`, [bizAId])).rows.length,
    }));
    expect(empFinancialCounts).toEqual({
      sales: 0,
      saleItems: 0,
      expenses: 0,
      saleAudit: 0,
      prodAudit: 0,
    });

    // Employee: ai_business_metrics and ai_get_sales_history strictly rejected
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT public.ai_business_metrics($1, CURRENT_DATE, CURRENT_DATE);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT public.ai_get_sales_history($1, CURRENT_DATE, CURRENT_DATE, 50, 0);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );

    // Employee A1: get_my_recent_sales returns ONLY Employee A1's 2 sales (never owner's or Employee A2's!)
    const empOwnSales = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ res: { count: number; sales: Array<{ total: number; items: Array<Record<string, unknown>> }> } }>(
        `SELECT public.get_my_recent_sales($1, 25) AS res;`,
        [bizAId]
      )
    );
    expect(empOwnSales.rows[0].res.count).toBe(2);
    const totals = empOwnSales.rows[0].res.sales.map((s) => Number(s.total)).sort((a, b) => a - b);
    expect(totals).toEqual([1350, 4050]);
    for (const s of empOwnSales.rows[0].res.sales) {
      for (const item of s.items) {
        expect('unit_cost_at_sale' in item).toBe(false);
      }
    }

    // Owner: ai_business_metrics succeeds with exact revenue, expenses, and vaulted gross_profit!
    const ownerMetrics = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ res: { sales_count: number; revenue: number; expenses: number; gross_profit: number; historical_cost_available: boolean } }>(
        `SELECT public.ai_business_metrics($1, CURRENT_DATE - 1, CURRENT_DATE + 1) AS res;`,
        [bizAId]
      )
    );
    // 13 hammers sold (revenue 13*450=5850, cost 13*210=2730 -> profit 3120) + 1 drill (revenue 3200, cost 1850 -> profit 1350) = gross_profit 4470
    expect(ownerMetrics.rows[0].res.sales_count).toBe(4);
    expect(Number(ownerMetrics.rows[0].res.revenue)).toBe(9050);
    expect(Number(ownerMetrics.rows[0].res.expenses)).toBe(25000);
    expect(ownerMetrics.rows[0].res.historical_cost_available).toBe(true);
    expect(Number(ownerMetrics.rows[0].res.gross_profit)).toBe(4470);
  });

  it('audits update_business_product for managers, vaults cost updates cleanly, and blocks employees & owner-only PIN actions', async () => {
    // Employee blocked from update_business_product and create_product_with_initial_stock
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT public.update_business_product($1, $2, '{"price": 10}'::jsonb);`, [
          bizAId,
          hammerId,
        ])
      ),
      /NOT_AUTHORIZED/i
    );

    // Admin updates hammer price & cost_price via audited RPC -> succeeds, vaults cost, keeps products.cost_price NULL
    const updated = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query<{ res: { price: number; cost_price: number } }>(
        `SELECT public.update_business_product($1, $2, '{"price": 475, "cost_price": 225}'::jsonb) AS res;`,
        [bizAId, hammerId]
      )
    );
    expect(Number(updated.rows[0].res.price)).toBe(475);
    expect(Number(updated.rows[0].res.cost_price)).toBe(225);

    const diskCost = await db.query<{ cost_price: string | null }>(
      `SELECT cost_price FROM public.products WHERE id = $1;`,
      [hammerId]
    );
    expect(diskCost.rows[0].cost_price).toBeNull();

    const vaultCost = await db.query<{ cost_price: string }>(
      `SELECT cost_price FROM public.product_costs WHERE product_id = $1;`,
      [hammerId]
    );
    expect(Number(vaultCost.rows[0].cost_price)).toBe(225);

    // Admin AND Employee blocked from owner PIN actions (archive & restore)
    await expectSqlFailure(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(`SELECT public.archive_product($1, $2, '2468', 'Admin intento');`, [bizAId, hammerId])
      ),
      /FORBIDDEN_OWNER_ONLY|NOT_AUTHORIZED/i
    );
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT public.restore_archived_product($1, $2, '2468', 'Emp intento');`, [
          bizAId,
          archivedProdId,
        ])
      ),
      /FORBIDDEN_OWNER_ONLY|NOT_AUTHORIZED/i
    );

    // Employee cannot self-escalate role in business_members (UPDATE filters 0 rows under RLS; INSERT throws 42501)
    const updateAttempt = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(
        `UPDATE public.business_members SET role = 'owner' WHERE business_id = $1 AND user_id = $2 RETURNING role;`,
        [bizAId, EMPLOYEE_A1_ID]
      )
    );
    expect(updateAttempt.rows.length).toBe(0);

    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(
          `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'owner');`,
          [bizAId, OWNER_B_ID]
        )
      ),
      /permission denied|row-level security/i
    );

    const empRoleCheck = await db.query<{ role: string }>(
      `SELECT role FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, EMPLOYEE_A1_ID]
    );
    expect(empRoleCheck.rows[0].role).toBe('employee');
  });

  it('automatically cancels unauthorized pending AI actions, staged imports, and manager memory on role downgrade or membership removal', async () => {
    // 1. Seed pending expense, stock, sale actions + staged import + manager memory for DEMOTED_ADMIN_ID
    const convDemoted = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id, memory)
         VALUES ($1, $2, '{"activeProduct":{"id":"p1","name":"Martillo"},"pendingImport":{"fileName":"lista.csv","rows":[]},"lastArchivedProduct":{"id":"p2","name":"Sierra"}}'::jsonb)
         RETURNING id;`,
        [bizAId, DEMOTED_ADMIN_ID]
      )
    ).rows[0].id;

    const expenseActionId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, status, payload)
         VALUES ($1, $2, $3, 'expense', 'pending', '{"description":"Luz","amount":500,"category":"servicios","date":"2026-12-05"}'::jsonb)
         RETURNING id;`,
        [bizAId, DEMOTED_ADMIN_ID, convDemoted]
      )
    ).rows[0].id;

    const stockActionId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, status, payload)
         VALUES ($1, $2, $3, 'stock', 'pending', $4::jsonb)
         RETURNING id;`,
        [bizAId, DEMOTED_ADMIN_ID, convDemoted, JSON.stringify({ product_id: hammerId, type: 'add', quantity: 5 })]
      )
    ).rows[0].id;

    const saleActionId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, status, payload)
         VALUES ($1, $2, $3, 'sale', 'pending', $4::jsonb)
         RETURNING id;`,
        [
          bizAId,
          DEMOTED_ADMIN_ID,
          convDemoted,
          JSON.stringify({ payment_method: 'Efectivo', items: [{ productId: hammerId, quantity: 1, unitPrice: 475 }] }),
        ]
      )
    ).rows[0].id;

    const importJobId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_import_jobs (business_id, user_id, conversation_id, source_hash, mode, status)
         VALUES ($1, $2, $3, repeat('a', 64), 'create_only', 'ready')
         RETURNING id;`,
        [bizAId, DEMOTED_ADMIN_ID, convDemoted]
      )
    ).rows[0].id;

    // Demote DEMOTED_ADMIN_ID from 'admin' -> 'employee'
    await db.query(
      `UPDATE public.business_members SET role = 'employee' WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, DEMOTED_ADMIN_ID]
    );

    // Expense & stock actions MUST be cancelled automatically; sale remains pending!
    const statuses = await db.query<{ id: string; kind: string; status: string }>(
      `SELECT id, kind, status FROM public.ai_actions WHERE id IN ($1, $2, $3) ORDER BY kind ASC;`,
      [expenseActionId, stockActionId, saleActionId]
    );
    expect(statuses.rows.map((r) => [r.kind, r.status])).toEqual([
      ['expense', 'cancelled'],
      ['sale', 'pending'],
      ['stock', 'cancelled'],
    ]);

    // Staged import job MUST be cancelled automatically!
    const importStatus = await db.query<{ status: string }>(
      `SELECT status FROM public.ai_import_jobs WHERE id = $1;`,
      [importJobId]
    );
    expect(importStatus.rows[0].status).toBe('cancelled');

    // Manager memory keys scrubbed while activeProduct stays intact
    const memAfter = await db.query<{ memory: Record<string, unknown> }>(
      `SELECT memory FROM public.ai_conversations WHERE id = $1;`,
      [convDemoted]
    );
    expect(memAfter.rows[0].memory.pendingImport).toBeUndefined();
    expect(memAfter.rows[0].memory.lastArchivedProduct).toBeUndefined();
    expect(memAfter.rows[0].memory.activeProduct).toBeDefined();

    // Attempting to confirm or edit cancelled expense/stock fails
    await expectSqlFailure(
      asAuthenticated(db, DEMOTED_ADMIN_ID, (tx) =>
        tx.query(`SELECT public.confirm_ai_action($1);`, [expenseActionId])
      ),
      /ACTION_NOT_PENDING|FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, DEMOTED_ADMIN_ID, (tx) =>
        tx.query(`SELECT public.update_ai_action_payload($1, '{"type":"add","quantity":1}'::jsonb);`, [
          stockActionId,
        ])
      ),
      /ACTION_NOT_PENDING|FORBIDDEN_BUSINESS/i
    );

    // 2. Membership revocation (DELETE FROM business_members) cancels EVERYTHING including pending sales!
    const convRevoked = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id, memory)
         VALUES ($1, $2, '{"activeProduct":{"id":"p1","name":"Martillo"}}'::jsonb)
         RETURNING id;`,
        [bizAId, REVOKED_USER_ID]
      )
    ).rows[0].id;

    const revokedSaleId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, status, payload)
         VALUES ($1, $2, $3, 'sale', 'pending', $4::jsonb)
         RETURNING id;`,
        [
          bizAId,
          REVOKED_USER_ID,
          convRevoked,
          JSON.stringify({ payment_method: 'Efectivo', items: [{ productId: hammerId, quantity: 1, unitPrice: 475 }] }),
        ]
      )
    ).rows[0].id;

    await db.query(
      `DELETE FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, REVOKED_USER_ID]
    );

    const revokedAction = await db.query<{ status: string }>(
      `SELECT status FROM public.ai_actions WHERE id = $1;`,
      [revokedSaleId]
    );
    expect(revokedAction.rows[0].status).toBe('cancelled');

    const revokedMem = await db.query<{ memory: Record<string, unknown> }>(
      `SELECT memory FROM public.ai_conversations WHERE id = $1;`,
      [convRevoked]
    );
    expect(revokedMem.rows[0].memory).toEqual({});

    // Revoked user blocked from ALL business RPCs
    await expectSqlFailure(
      asAuthenticated(db, REVOKED_USER_ID, (tx) =>
        tx.query(`SELECT * FROM public.get_business_products($1, false);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, REVOKED_USER_ID, (tx) =>
        tx.query(`SELECT public.get_my_recent_sales($1, 10);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
  });

  it('enforces strict cross-tenant isolation between Business A and Business B', async () => {
    // Employee B cannot query Business A via ANY FASE 2 RPC or view
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
        tx.query(`SELECT * FROM public.get_business_products($1, false);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.update_business_product($1, $2, '{"price": 1}'::jsonb);`, [
          bizAId,
          hammerId,
        ])
      ),
      /NOT_AUTHORIZED/i
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.ai_business_metrics($1, CURRENT_DATE, CURRENT_DATE);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
        tx.query(`SELECT public.get_my_recent_sales($1, 10);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );

    const crossCatalog = await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query(`SELECT * FROM public.products_catalog WHERE business_id = $1;`, [bizAId])
    );
    expect(crossCatalog.rows.length).toBe(0);
  });

  it('verifies pg_proc security catalog hygiene for all FASE 2 SECURITY DEFINER functions', async () => {
    const fns = [
      'get_business_products',
      'update_business_product',
      'create_product_with_initial_stock',
      'complete_manual_sale',
      'complete_sale',
      'update_sale',
      'ai_business_metrics',
      'ai_search_products',
      'ai_list_products',
      'ai_inventory_summary',
      'confirm_ai_action',
      'update_ai_action_payload',
      'get_my_recent_sales',
    ];

    const res = await db.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      anon_exec: boolean;
      public_exec: boolean;
      auth_exec: boolean;
    }>(
      `
      SELECT
        p.proname,
        p.prosecdef,
        p.proconfig,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
        has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = ANY($1::text[]);
      `,
      [fns]
    );

    expect(res.rows.length).toBeGreaterThanOrEqual(fns.length);
    for (const row of res.rows) {
      expect(row.prosecdef).toBe(true);
      expect(row.proconfig?.some((c) => /search_path=pg_catalog,\s*pg_temp/i.test(c))).toBe(true);
      expect(row.anon_exec).toBe(false);
      expect(row.public_exec).toBe(false);
      expect(row.auth_exec).toBe(true);
    }
  });
});

describe('FASE 2 — Cuadralo AI Server-Side Employee Guard, Conversational Flows & Export Redaction', () => {
  const sampleCatalog: CatalogProduct[] = [
    {
      id: '11111111-1111-4111-8111-111111111119',
      name: 'Martillo Acero',
      price: 450,
      stock: 30,
      min_stock: 5,
      unit: 'unidad',
      category: 'Herramientas',
      cost_price: null,
    },
  ];

  it('allows operational stock/sale queries for employees while deterministically refusing costs, margins, financial metrics, and expense creation', () => {
    // Allowed operational questions & commands
    expect(detectEmployeeRestrictedRequest('¿Cuántos martillos tenemos?', 'employee').restricted).toBe(false);
    expect(detectEmployeeRestrictedRequest('¿Cuánto cuesta el martillo?', 'employee').restricted).toBe(false);
    expect(detectEmployeeRestrictedRequest('Vendí siete martillos en efectivo.', 'employee').restricted).toBe(false);
    expect(detectEmployeeRestrictedRequest('Mejor nueve.', 'employee').restricted).toBe(false);
    expect(detectEmployeeRestrictedRequest('Sí.', 'employee').restricted).toBe(false);
    expect(detectEmployeeRestrictedRequest('Muéstrame mis ventas de hoy', 'employee').restricted).toBe(false);

    // Blocked confidential cost inquiry
    const costCheck = detectEmployeeRestrictedRequest('¿Cuánto nos costaron?', 'employee');
    expect(costCheck.restricted).toBe(true);
    expect(costCheck.reason).toBe('cost_or_margin');
    expect(tAi('es', costCheck.i18nKey!)).toMatch(/costos de adquisición/i);

    // Blocked expense creation (must never prepare card)
    const expCheck = detectEmployeeRestrictedRequest('Registra un gasto de 500 pesos.', 'employee');
    expect(expCheck.restricted).toBe(true);
    expect(expCheck.reason).toBe('expense_create');
    expect(tAi('es', expCheck.i18nKey!)).toBe('Tu perfil no tiene permisos para registrar gastos.');

    // Blocked profit / valuation / other employees' sales
    expect(detectEmployeeRestrictedRequest('¿Cuál es la ganancia neta del mes?', 'employee').restricted).toBe(true);
    expect(detectEmployeeRestrictedRequest('¿Cuál es el valor total del inventario?', 'employee').restricted).toBe(true);
    expect(detectEmployeeRestrictedRequest('Muéstrame las ventas de otros empleados', 'employee').restricted).toBe(true);

    // Owners & admins are NOT blocked by the employee restriction guard
    expect(detectEmployeeRestrictedRequest('¿Cuánto nos costaron?', 'owner').restricted).toBe(false);
    expect(detectEmployeeRestrictedRequest('Registra un gasto de 500 pesos.', 'admin').restricted).toBe(false);
  });

  it('enforces role action matrix and validates employee sale proposal + quick quantity revision ("Mejor nueve") without losing catalog price', () => {
    expect(isActionKindAllowedForRole('sale', 'employee')).toBe(true);
    expect(isActionKindAllowedForRole('expense', 'employee')).toBe(false);
    expect(isActionKindAllowedForRole('stock', 'employee')).toBe(false);
    expect(isActionKindAllowedForRole('product', 'employee')).toBe(false);
    expect(isActionKindAllowedForRole('edit_product', 'employee')).toBe(false);
    expect(isActionKindAllowedForRole('archive_product', 'admin')).toBe(false);
    expect(isActionKindAllowedForRole('archive_product', 'owner')).toBe(true);

    // Employee attempting to stage expense proposal is rejected server-side
    const forbiddenExpense = validateAndHydrateProposal({
      kind: 'expense',
      rawPayload: { description: 'Transporte', amount: 500, category: 'transporte', date: '2026-12-05' },
      products: sampleCatalog,
      today: '2026-12-05',
      language: 'es',
      isFinancialManager: false,
      callerRole: 'employee',
      currency: 'DOP',
    });
    expect(forbiddenExpense.ok).toBe(false);

    // Employee staging a sale of 7 hammers in cash succeeds at catalog price 450
    const stagedSale = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: 'Efectivo',
        items: [{ productId: sampleCatalog[0].id, productName: 'Martillo Acero', quantity: 7 }],
      },
      products: sampleCatalog,
      today: '2026-12-05',
      language: 'es',
      isFinancialManager: false,
      callerRole: 'employee',
      currency: 'DOP',
    });
    expect(stagedSale.ok).toBe(true);
    if (!stagedSale.ok || stagedSale.editableData.kind !== 'sale') throw new Error('Expected sale');
    expect(stagedSale.editableData.items[0].quantity).toBe(7);
    expect(stagedSale.editableData.items[0].unitPrice).toBe(450);

    // Quick follow-up "Mejor nueve." updates quantity to 9 and preserves unitPrice = 450!
    const quickRev = parsePendingActionQuickRevision('Mejor nueve.', 'sale');
    expect(quickRev).not.toBeNull();
    const merged = mergePendingEditableData(
      stagedSale.editableData,
      quickRev!,
      sampleCatalog,
      '2026-12-05',
      'es',
      false,
      'employee',
      'DOP'
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok || merged.editableData.kind !== 'sale') throw new Error('Expected merged sale');
    expect(merged.editableData.items[0].quantity).toBe(9);
    expect(merged.editableData.items[0].unitPrice).toBe(450);
  });

  it('redacts financial totals, costPrice, and blocks unauthorized CSV export for employees', () => {
    const products: Product[] = [
      {
        id: 'p-1',
        businessId: 'b-1',
        name: 'Martillo Acero',
        price: 450,
        stock: 30,
        minStock: 5,
        costPrice: 210,
      },
    ];
    const sales: Sale[] = [
      {
        id: 's-1',
        businessId: 'b-1',
        total: 4500,
        subtotal: 4500,
        discount: 0,
        paymentMethod: 'Efectivo',
        status: 'completed',
        itemCount: 10,
        items: [],
        createdAt: new Date().toISOString(),
      },
    ];
    const expenses: Expense[] = [
      {
        id: 'e-1',
        businessId: 'b-1',
        description: 'Alquiler',
        amount: 25000,
        date: '2026-12-05',
        category: 'alquiler',
        createdAt: new Date().toISOString(),
      },
    ];

    const empContext = buildAIQueryContext(sales, expenses, products, new Date(), 'America/Santo_Domingo', false);
    expect(empContext.inventory.totalInventoryValue).toBe(0);
    expect(empContext.inventory.allProducts[0].costPrice).toBeUndefined();
    expect(empContext.recentExpenses.length).toBe(0);
    expect(empContext.periodSummaries.hoy.salesTotal).toBe(0);
    expect(empContext.periodSummaries.hoy.expensesTotal).toBe(0);

    const mgrContext = buildAIQueryContext(sales, expenses, products, new Date(), 'America/Santo_Domingo', true);
    expect(mgrContext.inventory.totalInventoryValue).toBe(13500);
    expect(mgrContext.inventory.allProducts[0].costPrice).toBe(210);

    expect(() =>
      buildFinancialReportCsv({
        businessName: 'Ferreteria A',
        period: 'hoy',
        periodLabel: 'Hoy',
        currency: 'DOP',
        summary: mgrContext.periodSummaries.hoy,
        paymentBreakdown: [],
        topProducts: [],
        periodSales: sales,
        periodExpenses: expenses,
        authorized: false,
      })
    ).toThrow(/FORBIDDEN_FINANCIAL_EXPORT/);
  });
});
