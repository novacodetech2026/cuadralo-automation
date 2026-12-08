import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_B_ID = '44444444-4444-4444-8444-444444444444';
const BIZ_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BIZ_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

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

describe('Recurring Expenses — 42501 Permission Fix & RBAC Isolation (Real PostgreSQL)', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();

    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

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

      CREATE OR REPLACE FUNCTION auth.jwt()
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      AS $$
        SELECT jsonb_build_object(
          'sub', NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), ''),
          'email', NULLIF(pg_catalog.current_setting('request.jwt.claim.email', true), '')
        );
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

    const sql0001 = readMigration('20261202_0001_cuadralo_core_schema_and_rls.sql').replace(
      'CREATE EXTENSION IF NOT EXISTS pgcrypto;',
      '-- pgcrypto skipped in PGlite'
    );
    await db.exec(sql0001);
    await db.exec(readMigration('20261202_0002_cuadralo_rpcs_storage_and_realtime.sql'));
    await db.exec(readMigration('20261202_0003_cuadralo_onboarding_and_business_prefs.sql'));
    await db.exec(readMigration('20261203212547_account_preferences_and_help.sql'));
    await db.exec(readMigration('20261203213910_expanded_languages.sql'));
    await db.exec(readMigration('20261204000000_account_i18n_invitations_rbac.sql'));
    await db.exec(readMigration('20261205192523_reconcile_production_schema.sql'));
    await db.exec(readMigration('20261216010000_recurring_expenses.sql'));
    await db.exec(readMigration('20261216020000_recurring_expenses_updated_at.sql'));
    await db.exec(readMigration('20261216030000_recurring_expense_schedule_edits.sql'));
    await db.exec(readMigration('20261216040000_recurring_expense_end_dates.sql'));
    await db.exec(readMigration('20261216050000_recurring_expense_creator_cleanup.sql'));

    // Seed users, businesses, and memberships
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES
        ('${OWNER_A_ID}', 'owner-a@example.com'),
        ('${ADMIN_A_ID}', 'admin-a@example.com'),
        ('${EMPLOYEE_A_ID}', 'employee-a@example.com'),
        ('${OWNER_B_ID}', 'owner-b@example.com');

      INSERT INTO public.businesses (id, name, created_by) VALUES
        ('${BIZ_A_ID}', 'Negocio A', '${OWNER_A_ID}'),
        ('${BIZ_B_ID}', 'Negocio B', '${OWNER_B_ID}');

      INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ('${BIZ_A_ID}', '${OWNER_A_ID}', 'owner'),
        ('${BIZ_A_ID}', '${ADMIN_A_ID}', 'admin'),
        ('${BIZ_A_ID}', '${EMPLOYEE_A_ID}', 'employee'),
        ('${BIZ_B_ID}', '${OWNER_B_ID}', 'owner');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('reproduces 42501 before the grant migration and resolves it idempotently after applying 20261219030000', async () => {
    // 1. Before migration: owner gets 42501 permission denied for table recurring_expenses
    let preError: { code?: string } | null = null;
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) => {
        await tx.query('SELECT id FROM public.recurring_expenses WHERE business_id = $1', [BIZ_A_ID]);
      });
    } catch (err) {
      preError = err as { code?: string };
    }
    expect(preError?.code).toBe('42501');

    // 2. Apply our fix migration twice (proves idempotency)
    const fixSql = readMigration('20261219030000_recurring_expenses_grants_and_rls.sql');
    await db.exec(fixSql);
    await db.exec(fixSql);

    // 3. Owner A can insert, select, update recurring expenses
    const insertedId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO public.recurring_expenses (
           business_id, description, amount, category, frequency, start_date, next_run_date
         ) VALUES ($1, 'Alquiler local', 1500, 'alquiler', 'monthly', '2099-01-01', '2099-01-01')
         RETURNING id`,
        [BIZ_A_ID]
      );
      return res.rows[0]?.id;
    });
    expect(insertedId).toBeTruthy();

    const ownerRows = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const res = await tx.query<{ id: string }>(
        'SELECT id FROM public.recurring_expenses WHERE business_id = $1',
        [BIZ_A_ID]
      );
      return res.rows;
    });
    expect(ownerRows).toHaveLength(1);

    // 4. Admin A can also read & pause
    const adminUpdated = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const res = await tx.query<{ status: string }>(
        `UPDATE public.recurring_expenses SET status = 'paused' WHERE id = $1 RETURNING status`,
        [insertedId]
      );
      return res.rows[0]?.status;
    });
    expect(adminUpdated).toBe('paused');

    // 5. Employee A sees 0 rows and cannot insert
    const employeeRows = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const res = await tx.query(
        'SELECT id FROM public.recurring_expenses WHERE business_id = $1',
        [BIZ_A_ID]
      );
      return res.rows;
    });
    expect(employeeRows).toHaveLength(0);

    let empInsertErr: { code?: string } | null = null;
    try {
      await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
        await tx.query(
          `INSERT INTO public.recurring_expenses (
             business_id, description, amount, category, frequency, start_date, next_run_date
           ) VALUES ($1, 'Intento empleado', 100, 'otros', 'monthly', '2099-01-01', '2099-01-01')`,
          [BIZ_A_ID]
        );
      });
    } catch (err) {
      empInsertErr = err as { code?: string };
    }
    expect(empInsertErr?.code).toBe('42501');

    // 6. Cross-tenant Owner B sees 0 rows of Business A
    const crossTenantRows = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const res = await tx.query(
        'SELECT id FROM public.recurring_expenses WHERE business_id = $1',
        [BIZ_A_ID]
      );
      return res.rows;
    });
    expect(crossTenantRows).toHaveLength(0);

    // 7. Anon is strictly denied (42501)
    let anonErr: { code?: string } | null = null;
    try {
      await asAnon(db, async (tx) => {
        await tx.query('SELECT id FROM public.recurring_expenses');
      });
    } catch (err) {
      anonErr = err as { code?: string };
    }
    expect(anonErr?.code).toBe('42501');

    // 8. TRUNCATE is denied for authenticated
    let truncateErr: { code?: string } | null = null;
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) => {
        await tx.exec('TRUNCATE public.recurring_expenses;');
      });
    } catch (err) {
      truncateErr = err as { code?: string };
    }
    expect(truncateErr?.code).toBe('42501');
  });
});
