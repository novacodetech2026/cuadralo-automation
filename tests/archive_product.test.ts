import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { de } from '../src/i18n/locales/de';
import { en } from '../src/i18n/locales/en';
import { es } from '../src/i18n/locales/es';
import { fr } from '../src/i18n/locales/fr';
import { ht } from '../src/i18n/locales/ht';
import { it as itLocale } from '../src/i18n/locales/it';
import { nl } from '../src/i18n/locales/nl';
import { pt } from '../src/i18n/locales/pt';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A_ID = '33333333-3333-4333-8333-333333333333';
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

async function asServiceRole<T>(
  db: PGlite,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE service_role;');
    return fn(tx);
  });
}

describe('Product Soft-Delete (Archive) & Owner Security PIN — Real PostgreSQL (PGlite)', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;
  let prodNoSalesId: string;
  let prodWithSalesId: string;
  let prodActiveControlId: string;
  let prodBizBId: string;
  let historicalSaleId: string;

  beforeAll(async () => {
    db = new PGlite();

    // Bootstrap Supabase-compatible auth, storage, extensions (pgcrypto test shim), and roles
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS extensions;
      GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

      -- Test-only deterministic salted hash shim matching pgcrypto's gen_salt/crypt API
      -- (Supabase production uses real pgcrypto bcrypt)
      CREATE OR REPLACE FUNCTION extensions.gen_salt(algorithm text, iter integer DEFAULT 10)
      RETURNS text
      LANGUAGE sql
      AS $$
        SELECT '$test$' || md5(random()::text || clock_timestamp()::text);
      $$;

      CREATE OR REPLACE FUNCTION extensions.crypt(password text, salt text)
      RETURNS text
      LANGUAGE plpgsql
      IMMUTABLE
      AS $$
      DECLARE
        v_salt_part text;
      BEGIN
        v_salt_part := split_part(salt, ':', 1);
        RETURN v_salt_part || ':' || encode(pg_catalog.sha256((v_salt_part || '::' || password)::bytea), 'hex');
      END;
      $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        email_confirmed_at timestamptz DEFAULT pg_catalog.now(),
        created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
      );

      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE OR REPLACE FUNCTION auth.jwt()
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      AS $$
        SELECT COALESCE(
          NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb,
          '{}'::jsonb
        );
      $$;

      CREATE OR REPLACE FUNCTION extensions.digest(data text, algo text)
      RETURNS bytea
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT pg_catalog.sha256(data::bytea);
      $$;

      CREATE OR REPLACE FUNCTION extensions.digest(data bytea, algo text)
      RETURNS bytea
      LANGUAGE sql
      IMMUTABLE
      AS $$
        SELECT pg_catalog.sha256(data);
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

      -- Minimal Supabase realtime publication stub
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
          CREATE PUBLICATION supabase_realtime;
        END IF;
      END;
      $$;
    `);

    const preAiMigrations = [
      '20261202_0001_cuadralo_core_schema_and_rls.sql',
      '20261202_0002_cuadralo_rpcs_storage_and_realtime.sql',
      '20261202_0003_cuadralo_onboarding_and_business_prefs.sql',
      '20261203212547_account_preferences_and_help.sql',
      '20261203213910_expanded_languages.sql',
      '20261204000000_account_i18n_invitations_rbac.sql',
    ];
    const postAiMigrations = readdirSync(
      resolve(process.cwd(), 'supabase/migrations')
    )
      .filter(
        (f) =>
          f.endsWith('.sql') &&
          !preAiMigrations.includes(f) &&
          f !== '20261207000000_archive_products_and_owner_security_pin.sql'
      )
      .sort();

    const runMigrationFile = async (file: string) => {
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
      const sql = readMigration(file)
        .replace(
          /CREATE EXTENSION IF NOT EXISTS pgcrypto(?:\s+WITH\s+SCHEMA\s+\w+)?;/gi,
          '-- pgcrypto shimmed in PGlite'
        )
        .replace(
          /ALTER PUBLICATION supabase_realtime ADD TABLE[^;]*;/gi,
          '-- publication skipped in PGlite'
        );
      try {
        await db.exec(sql);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Migration failed (${file}): ${msg}`);
      }
    };

    for (const file of preAiMigrations) {
      await runMigrationFile(file);
    }

    // Mirror Supabase production private RBAC helpers and AI tables present before 2026120403*
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS private;
      CREATE OR REPLACE FUNCTION private.set_updated_at()
      RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
      BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END;
      $$;
      CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid()
        );
      $$;
      CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid()
            AND bm.role IN ('owner', 'admin')
        );
      $$;
      CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid()
            AND bm.role = 'owner'
        );
      $$;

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

    const postAiBase = [
      '20261205000000_ai_conversational_ux_and_security.sql',
      '20261206000000_sales_management_audit_and_ai_pricing.sql',
    ];
    const preArchivePatches = postAiMigrations.filter(
      (f) => !postAiBase.includes(f) && f < '20261207000000'
    );
    const postArchivePatches = postAiMigrations.filter(
      (f) => !postAiBase.includes(f) && f > '20261207000000'
    );

    for (const file of [
      ...postAiBase,
      ...preArchivePatches,
      '20261207000000_archive_products_and_owner_security_pin.sql',
      // Re-apply the archive migration a second time to verify idempotency
      '20261207000000_archive_products_and_owner_security_pin.sql',
      ...postArchivePatches,
    ]) {
      await runMigrationFile(file);
    }

    // Seed auth users
    await db.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ($1, 'owner-a@cuadralo.test', '{"full_name": "Owner A"}'::jsonb),
        ($2, 'admin-a@cuadralo.test', '{"full_name": "Admin A"}'::jsonb),
        ($3, 'emp-a@cuadralo.test', '{"full_name": "Employee A"}'::jsonb),
        ($4, 'owner-b@cuadralo.test', '{"full_name": "Owner B"}'::jsonb);`,
      [OWNER_A_ID, ADMIN_A_ID, EMPLOYEE_A_ID, OWNER_B_ID]
    );

    // Create Business A and Business B using hardened onboarding RPC
    bizAId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.upsert_onboarding_business(NULL, 'Ferretería A', 'otro', 'República Dominicana', 'DOP', 'America/Santo_Domingo') -> 'business' ->> 'id')::uuid AS id;`
      );
      return res.rows[0].id;
    });

    bizBId = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `SELECT (public.upsert_onboarding_business(NULL, 'Tienda B', 'otro', 'República Dominicana', 'DOP', 'America/Santo_Domingo') -> 'business' ->> 'id')::uuid AS id;`
      );
      return res.rows[0].id;
    });

    // Upgrade Business A test fixture to Business trial plan so 3 team members (owner + admin + employee) are allowed
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.change_trial_plan($1, 'business', 'monthly');`, [bizAId])
    );

    // Add Admin A and Employee A to Business A
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ($1, $2, 'admin'),
        ($1, $3, 'employee');`,
      [bizAId, ADMIN_A_ID, EMPLOYEE_A_ID]
    );

    // Create 3 products in Business A and 1 in Business B
    prodNoSalesId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.create_product_with_initial_stock($1, 'Destornillador Plano', 150, 12, 3, 'und', 'Herramientas', NULL, NULL, 'BAR-001', 80)).id AS id;`,
        [bizAId]
      );
      return r.rows[0].id;
    });

    prodWithSalesId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.create_product_with_initial_stock($1, 'Martillo Pro', 350, 20, 5, 'und', 'Herramientas', NULL, NULL, 'BAR-002', 200)).id AS id;`,
        [bizAId]
      );
      return r.rows[0].id;
    });

    prodActiveControlId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.create_product_with_initial_stock($1, 'Cemento Gris', 500, 4, 5, 'saco', 'Construcción', NULL, NULL, 'BAR-003', 350)).id AS id;`,
        [bizAId]
      );
      return r.rows[0].id;
    });

    prodBizBId = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.create_product_with_initial_stock($1, 'Camisa B', 800, 10, 2, 'und', 'Ropa', NULL, NULL, 'BAR-B1', 400)).id AS id;`,
        [bizBId]
      );
      return r.rows[0].id;
    });

    // Record a historical sale for prodWithSalesId (quantity 3 -> total 1050, stock becomes 17)
    historicalSaleId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.complete_manual_sale(
          $1,
          'Efectivo',
          jsonb_build_array(jsonb_build_object('productId', $2::text, 'quantity', 3)),
          0,
          NULL,
          'seed-sale-martillo-1',
          'fixed'
        ) ->> 'id')::uuid AS id;`,
        [bizAId, prodWithSalesId]
      );
      return r.rows[0].id;
    });
  });

  afterAll(async () => {
    await db.close();
  });

  it('1. Blocks admin, employee, and other-business users from PIN & archive RPCs', async () => {
    // Admin blocked
    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query('SELECT public.get_owner_pin_status($1);', [bizAId])
      )
    ).rejects.toThrow(/FORBIDDEN_OWNER_ONLY/);

    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query("SELECT public.set_owner_security_pin($1, '1234', NULL);", [bizAId])
      )
    ).rejects.toThrow(/FORBIDDEN_OWNER_ONLY/);

    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query("SELECT public.archive_product($1, $2, '1234', NULL);", [
          bizAId,
          prodNoSalesId,
        ])
      )
    ).rejects.toThrow(/FORBIDDEN_OWNER_ONLY/);

    // Employee blocked
    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query("SELECT public.archive_product($1, $2, '1234', NULL);", [
          bizAId,
          prodNoSalesId,
        ])
      )
    ).rejects.toThrow(/FORBIDDEN_OWNER_ONLY/);

    // Cross-tenant Owner B blocked on Business A
    await expect(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query("SELECT public.archive_product($1, $2, '1234', NULL);", [
          bizAId,
          prodNoSalesId,
        ])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // Authenticated role cannot directly query private.business_owner_pins
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query('SELECT * FROM private.business_owner_pins;')
      )
    ).rejects.toThrow(/permission denied/i);
  });

  it('2. Requires PIN configuration first, validates format, hashes PIN securely, and enforces lockout on wrong PIN', async () => {
    // Initially no PIN configured
    const initialStatus = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ status: { hasPin: boolean; isLocked: boolean } }>(
        'SELECT public.get_owner_pin_status($1) AS status;',
        [bizAId]
      );
      return r.rows[0].status;
    });
    expect(initialStatus.hasPin).toBe(false);
    expect(initialStatus.isLocked).toBe(false);

    // Attempting archive before PIN setup returns PIN_NOT_CONFIGURED
    const notConfigured = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; code?: string } }>(
        "SELECT public.archive_product($1, $2, '1234', NULL) AS res;",
        [bizAId, prodNoSalesId]
      );
      return r.rows[0].res;
    });
    expect(notConfigured.ok).toBe(false);
    expect(notConfigured.code).toBe('PIN_NOT_CONFIGURED');

    // Invalid PIN format rejected
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query("SELECT public.set_owner_security_pin($1, '12a', NULL);", [bizAId])
      )
    ).rejects.toThrow(/INVALID_PIN_FORMAT/);

    // Owner configures PIN '4829'
    const setRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; hasPin: boolean } }>(
        "SELECT public.set_owner_security_pin($1, '4829', NULL) AS res;",
        [bizAId]
      );
      return r.rows[0].res;
    });
    expect(setRes.ok).toBe(true);
    expect(setRes.hasPin).toBe(true);

    // Verify stored hash is NOT plaintext
    const storedRow = await db.query<{ pin_hash: string }>(
      'SELECT pin_hash FROM private.business_owner_pins WHERE business_id = $1 AND user_id = $2;',
      [bizAId, OWNER_A_ID]
    );
    expect(storedRow.rows.length).toBe(1);
    expect(storedRow.rows[0].pin_hash).not.toContain('4829');

    // 4 wrong PIN attempts return INVALID_PIN with decrementing remainingAttempts; 5th locks durably
    for (let attempt = 1; attempt <= 5; attempt++) {
      const wrong = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
        const r = await tx.query<{
          res: {
            ok: boolean;
            code?: string;
            remainingAttempts?: number;
            retryAfterSeconds?: number;
          };
        }>("SELECT public.archive_product($1, $2, '9999', NULL) AS res;", [
          bizAId,
          prodNoSalesId,
        ]);
        return r.rows[0].res;
      });
      expect(wrong.ok).toBe(false);
      if (attempt < 5) {
        expect(wrong.code).toBe('INVALID_PIN');
        expect(wrong.remainingAttempts).toBe(5 - attempt);
      } else {
        expect(wrong.code).toBe('PIN_LOCKED');
        expect((wrong.retryAfterSeconds ?? 0) > 0).toBe(true);
      }
    }

    // Even with the CORRECT PIN, locked state persists durably across transactions
    const lockedAttempt = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; code?: string } }>(
        "SELECT public.archive_product($1, $2, '4829', NULL) AS res;",
        [bizAId, prodNoSalesId]
      );
      return r.rows[0].res;
    });
    expect(lockedAttempt.ok).toBe(false);
    expect(lockedAttempt.code).toBe('PIN_LOCKED');

    // Reset lockout timestamp for subsequent tests (simulating 15 min expiry)
    await db.query(
      'UPDATE private.business_owner_pins SET failed_attempts = 0, locked_until = NULL WHERE business_id = $1;',
      [bizAId]
    );
  });

  it('3. Archives product without sales cleanly, records audit log, and is idempotent on concurrent/duplicate retries', async () => {
    const res1 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{
        res: { ok: boolean; productId: string; alreadyArchived: boolean; archivedAt: string };
      }>("SELECT public.archive_product($1, $2, '4829', 'Descontinuado') AS res;", [
        bizAId,
        prodNoSalesId,
      ]);
      return r.rows[0].res;
    });
    expect(res1.ok).toBe(true);
    expect(res1.alreadyArchived).toBe(false);
    expect(res1.productId).toBe(prodNoSalesId);
    expect(Boolean(res1.archivedAt)).toBe(true);

    // Second duplicate/concurrent archive call returns idempotently
    const res2 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{
        res: { ok: boolean; alreadyArchived: boolean };
      }>("SELECT public.archive_product($1, $2, '4829', 'Reintento') AS res;", [
        bizAId,
        prodNoSalesId,
      ]);
      return r.rows[0].res;
    });
    expect(res2.ok).toBe(true);
    expect(res2.alreadyArchived).toBe(true);

    // Product is hidden from active catalog via RLS
    const visibleProducts = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        'SELECT id FROM public.products WHERE business_id = $1;',
        [bizAId]
      );
      return r.rows.map((row) => row.id);
    });
    expect(visibleProducts).not.toContain(prodNoSalesId);
    expect(visibleProducts).toContain(prodWithSalesId);
    expect(visibleProducts).toContain(prodActiveControlId);

    // Exactly ONE audit log entry exists for this product archive
    const logs = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ action_type: string; reason: string | null }>(
        'SELECT action_type, reason FROM public.product_audit_logs WHERE product_id = $1;',
        [prodNoSalesId]
      );
      return r.rows;
    });
    expect(logs.length).toBe(1);
    expect(logs[0].action_type).toBe('archived');
    expect(logs[0].reason).toBe('Descontinuado');
  });

  it('4. Blocks physical DELETE and direct archived_at tampering at database/RLS level', async () => {
    // Physical DELETE by authenticated owner blocked
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query('DELETE FROM public.products WHERE id = $1;', [prodActiveControlId])
      )
    ).rejects.toThrow(/permission denied|PRODUCT_PHYSICAL_DELETE_FORBIDDEN/i);

    // Physical DELETE even by superuser/direct SQL blocked by trigger
    await expect(
      db.query('DELETE FROM public.products WHERE id = $1;', [prodActiveControlId])
    ).rejects.toThrow(/PRODUCT_PHYSICAL_DELETE_FORBIDDEN/);

    // Direct tampering with archived_at outside archive_product blocked
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          'UPDATE public.products SET archived_at = now() WHERE id = $1;',
          [prodActiveControlId]
        )
      )
    ).rejects.toThrow(/FORBIDDEN_ARCHIVE_MUTATION|row-level security|permission denied/i);

    // Un-archiving directly blocked by trigger
    await expect(
      db.query('UPDATE public.products SET archived_at = NULL WHERE id = $1;', [
        prodNoSalesId,
      ])
    ).rejects.toThrow(/PRODUCT_ARCHIVE_IMMUTABLE/);

    // Updating fields of archived product blocked by trigger
    await expect(
      db.query("UPDATE public.products SET name = 'Hack' WHERE id = $1;", [
        prodNoSalesId,
      ])
    ).rejects.toThrow(/PRODUCT_ARCHIVED:/);
  });

  it('5. Archives product WITH historical sales, preserves sales/reports/movements, blocks selling/adjusting, and updates metrics & alerts', async () => {
    const archiveRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; alreadyArchived: boolean } }>(
        "SELECT public.archive_product($1, $2, '4829', NULL) AS res;",
        [bizAId, prodWithSalesId]
      );
      return r.rows[0].res;
    });
    expect(archiveRes.ok).toBe(true);
    expect(archiveRes.alreadyArchived).toBe(false);

    // Historical sale and sale_items remain completely intact
    const saleCheck = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const s = await tx.query<{ total: string; status: string }>(
        'SELECT total::text, status FROM public.sales WHERE id = $1;',
        [historicalSaleId]
      );
      const items = await tx.query<{ product_name: string; quantity: number; line_total: string }>(
        'SELECT product_name, quantity, line_total::text FROM public.sale_items WHERE sale_id = $1;',
        [historicalSaleId]
      );
      return { sale: s.rows[0], items: items.rows };
    });
    expect(Number(saleCheck.sale.total)).toBe(1050);
    expect(saleCheck.sale.status).toBe('completed');
    expect(saleCheck.items.length).toBe(1);
    expect(saleCheck.items[0].product_name).toBe('Martillo Pro');
    expect(Number(saleCheck.items[0].quantity)).toBe(3);
    expect(Number(saleCheck.items[0].line_total)).toBe(1050);

    // Historical inventory movements remain intact
    const moves = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        'SELECT id FROM public.inventory_movements WHERE product_id = $1;',
        [prodWithSalesId]
      );
      return r.rows;
    });
    expect(moves.length).toBeGreaterThanOrEqual(2); // initial stock + sale

    // Selling the archived product is rejected with PRODUCT_ARCHIVED
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `SELECT public.complete_manual_sale(
            $1,
            'Efectivo',
            jsonb_build_array(jsonb_build_object('productId', $2::text, 'quantity', 1)),
            0,
            NULL,
            'blocked-archived-sale-1',
            'fixed'
          );`,
          [bizAId, prodWithSalesId]
        )
      )
    ).rejects.toThrow(/PRODUCT_ARCHIVED:Martillo Pro/);

    // Adjusting inventory of archived product is rejected with PRODUCT_ARCHIVED
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          "SELECT public.adjust_inventory($1, $2, 'add', 5, 'Restock');",
          [bizAId, prodWithSalesId]
        )
      )
    ).rejects.toThrow(/PRODUCT_ARCHIVED:Martillo Pro/);

    // ai_business_metrics preserves historical revenue (1050) & gross_profit (1050 - 3*200 = 450)
    // while active inventory metrics ONLY count prodActiveControlId (Cemento Gris: stock=4, min=5, price=500 -> value=2000)
    const metrics = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{
        m: {
          sales_count: number;
          revenue: number;
          gross_profit: number;
          estimated_gross_profit_at_current_cost: number;
          inventory: { products: number; units: number; retail_value: number; low_stock: number };
        };
      }>(
        "SELECT public.ai_business_metrics($1, (CURRENT_DATE - 7)::date, (CURRENT_DATE + 1)::date) AS m;",
        [bizAId]
      );
      return r.rows[0].m;
    });
    expect(Number(metrics.revenue)).toBe(1050);
    expect(Number(metrics.sales_count)).toBe(1);
    expect(Number(metrics.gross_profit)).toBe(450);
    expect(Number(metrics.estimated_gross_profit_at_current_cost)).toBe(450);
    expect(Number(metrics.inventory.products)).toBe(1);
    expect(Number(metrics.inventory.units)).toBe(4);
    expect(Number(metrics.inventory.retail_value)).toBe(2000);
    expect(Number(metrics.inventory.low_stock)).toBe(1);

    // ai_inventory_alerts only includes active low-stock product (Cemento Gris)
    const alerts = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string; name: string; stock: number; min_stock: number }>(
        'SELECT * FROM public.ai_inventory_alerts($1);',
        [bizAId]
      );
      return r.rows;
    });
    expect(alerts.length).toBe(1);
    expect(alerts.map((p) => p.id)).toEqual([prodActiveControlId]);

    // stage_inventory_import treats archived product name as NEW, never matching archived row
    const convRes = await db.query<{ id: string }>(
      'INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;',
      [bizAId, OWNER_A_ID]
    );
    const convId = convRes.rows[0].id;
    const stagedJobId = await asServiceRole(db, async (tx) => {
      const r = await tx.query<{ job_id: string }>(
        `SELECT public.stage_inventory_import(
          $1,
          $2,
          $3,
          'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          'upsert_catalog',
          jsonb_build_array(jsonb_build_object('name', 'Martillo Pro', 'quantity', 10, 'price', 360))
        ) AS job_id;`,
        [bizAId, OWNER_A_ID, convId]
      );
      return r.rows[0].job_id;
    });
    const stagedRow = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const rows = await tx.query<{
        name: string;
        matched_product_id: string | null;
        errors: unknown[];
      }>(
        'SELECT name, matched_product_id, errors FROM public.ai_import_rows WHERE job_id = $1;',
        [stagedJobId]
      );
      return rows.rows[0];
    });
    expect(stagedRow.name).toBe('Martillo Pro');
    expect(stagedRow.matched_product_id).toBeNull();
    expect(stagedRow.errors).toEqual([]);
  });

  it('6. Voiding a historical sale containing an archived product succeeds WITHOUT reactivating the archived product', async () => {
    const voidRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { status: string } }>(
        "SELECT public.void_sale($1, $2, 'Devolución cliente') AS res;",
        [bizAId, historicalSaleId]
      );
      return r.rows[0].res;
    });
    expect(voidRes.status).toBe('voided');

    // Archived product MUST remain archived (archived_at IS NOT NULL) and hidden from active catalog
    const dbProduct = await db.query<{ archived_at: string | null; stock: number }>(
      'SELECT archived_at::text, stock FROM public.products WHERE id = $1;',
      [prodWithSalesId]
    );
    expect(dbProduct.rows[0].archived_at).not.toBeNull();
    expect(Number(dbProduct.rows[0].stock)).toBe(20); // 17 + 3 restored cleanly

    const visibleAfterVoid = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        'SELECT id FROM public.products WHERE business_id = $1;',
        [bizAId]
      );
      return r.rows.map((row) => row.id);
    });
    expect(visibleAfterVoid).not.toContain(prodWithSalesId);
    expect(visibleAfterVoid).toEqual([prodActiveControlId]);

    // Business B remains completely unaffected (multi-tenant isolation)
    const bizBVisible = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        'SELECT id FROM public.products WHERE business_id = $1;',
        [bizBId]
      );
      return r.rows.map((row) => row.id);
    });
    expect(bizBVisible).toEqual([prodBizBId]);
  });

  it('7. Owner can update PIN only when providing valid current PIN', async () => {
    const badUpdate = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; code?: string } }>(
        "SELECT public.set_owner_security_pin($1, '5555', '0000') AS res;",
        [bizAId]
      );
      return r.rows[0].res;
    });
    expect(badUpdate.ok).toBe(false);
    expect(badUpdate.code).toBe('INVALID_PIN');

    const goodUpdate = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; hasPin: boolean } }>(
        "SELECT public.set_owner_security_pin($1, '5555', '4829') AS res;",
        [bizAId]
      );
      return r.rows[0].res;
    });
    expect(goodUpdate.ok).toBe(true);
    expect(goodUpdate.hasPin).toBe(true);
  });
});

describe('Product Archive — UI, Edge Function & 8-Language i18n Invariants', () => {
  it('All 8 locales contain complete non-empty deleteProduct and owner PIN translations', () => {
    const locales = { es, en, pt, fr, it: itLocale, de, nl, ht };
    const collectKeys = (obj: Record<string, unknown>, prefix = ''): string[] =>
      Object.entries(obj)
        .flatMap(([k, v]) => {
          const path = prefix ? `${prefix}.${k}` : k;
          if (v && typeof v === 'object' && !Array.isArray(v)) {
            return collectKeys(v as Record<string, unknown>, path);
          }
          expect(typeof v).toBe('string');
          expect((v as string).trim().length).toBeGreaterThan(0);
          return [path];
        })
        .sort();

    const baseDeleteKeys = collectKeys(
      es.inventory.deleteProduct as unknown as Record<string, unknown>
    );
    expect(baseDeleteKeys.length).toBeGreaterThanOrEqual(25);

    for (const [lang, dict] of Object.entries(locales)) {
      const deleteKeys = collectKeys(
        dict.inventory.deleteProduct as unknown as Record<string, unknown>
      );
      expect(deleteKeys, `deleteProduct key parity failed for ${lang}`).toEqual(
        baseDeleteKeys
      );
      expect(dict.account.securitySection.pinTitle.length).toBeGreaterThan(0);
      expect(dict.account.securitySection.pinSavedSuccess.length).toBeGreaterThan(0);
    }
  });

  it('ProductDetailScreen & DeleteProductModal enforce owner-only UI, no alert/confirm, and submit lock', () => {
    const detailSrc = readFileSync(
      resolve(process.cwd(), 'src/screens/ProductDetailScreen.tsx'),
      'utf8'
    );
    const modalSrc = readFileSync(
      resolve(process.cwd(), 'src/components/inventory/DeleteProductModal.tsx'),
      'utf8'
    );

    expect(detailSrc).toContain("businessMembership?.role === 'owner'");
    expect(detailSrc).toContain('Trash2');
    expect(detailSrc).toContain('DeleteProductModal');
    expect(detailSrc).not.toMatch(/\b(?:window\.)?(?:alert|confirm)\s*\(/);

    expect(modalSrc).toContain('ProductImage');
    expect(modalSrc).toContain('submitLockRef');
    expect(modalSrc).toContain('disabled={isSubmitting');
    expect(modalSrc).toContain('archiveProduct(');
    expect(modalSrc).not.toMatch(/\b(?:window\.)?(?:alert|confirm)\s*\(/);
  });

  it('Edge Function cuadralo-ai filters archived_at IS NULL on all active product queries', () => {
    const aiSrc = readFileSync(
      resolve(process.cwd(), 'supabase/functions/cuadralo-ai/index.ts'),
      'utf8'
    );
    const matches = aiSrc.match(/\.is\('archived_at',\s*null\)/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(4);
  });
});
