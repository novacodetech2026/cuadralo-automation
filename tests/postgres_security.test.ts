import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_B_ID = '44444444-4444-4444-8444-444444444444';
const NEW_USER_C_ID = '55555555-5555-4555-8555-555555555555';
const NEW_USER_D_ID = '66666666-6666-4666-8666-666666666666';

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

describe('Real PostgreSQL 19 (PGlite) — Migrations 0001/0002/0003, RLS, Triggers, Functions & Concurrency', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();

    // Bootstrap Supabase-compatible auth, storage, and roles inside real PostgreSQL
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
      '-- pgcrypto skipped in PGlite; gen_random_uuid() is built-in'
    );
    await db.exec(sql0001);
    await db.exec(readMigration('20261202_0002_cuadralo_rpcs_storage_and_realtime.sql'));

    // Inject stale permissive legacy policies BEFORE applying 0003 to verify dynamic policy purge
    await db.exec(`
      CREATE POLICY legacy_allow_all_businesses
        ON public.businesses FOR ALL TO authenticated
        USING (true) WITH CHECK (true);

      CREATE POLICY legacy_allow_all_members
        ON public.business_members FOR ALL TO authenticated
        USING (true) WITH CHECK (true);

      CREATE POLICY legacy_allow_all_profiles
        ON public.profiles FOR ALL TO authenticated
        USING (true) WITH CHECK (true);
    `);

    // Apply 0003 twice to verify idempotency and legacy policy purge
    await db.exec(readMigration('20261202_0003_cuadralo_onboarding_and_business_prefs.sql'));
    await db.exec(readMigration('20261202_0003_cuadralo_onboarding_and_business_prefs.sql'));

    // Seed auth users (handle_new_user trigger auto-creates public.profiles)
    for (const [id, email, name] of [
      [OWNER_A_ID, 'ownera@cuadralo.test', 'Owner A'],
      [ADMIN_A_ID, 'admina@cuadralo.test', 'Admin A'],
      [EMPLOYEE_A_ID, 'empa@cuadralo.test', 'Employee A'],
      [OWNER_B_ID, 'ownerb@cuadralo.test', 'Owner B'],
      [NEW_USER_C_ID, 'userc@cuadralo.test', 'User C'],
      [NEW_USER_D_ID, 'userd@cuadralo.test', 'User D'],
    ]) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name })]
      );
    }
  });

  afterAll(async () => {
    await db.close();
  });

  it('purges all prior permissive policies and leaves only strict hardened policies on profiles, businesses, and business_members', async () => {
    const res = await db.query<{ tablename: string; policyname: string }>(`
      SELECT tablename, policyname
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('profiles', 'businesses', 'business_members')
      ORDER BY tablename, policyname;
    `);

    const names = res.rows.map((r) => `${r.tablename}.${r.policyname}`);
    expect(names).not.toContain('businesses.legacy_allow_all_businesses');
    expect(names).not.toContain('business_members.legacy_allow_all_members');
    expect(names).not.toContain('profiles.legacy_allow_all_profiles');

    expect(names).toEqual([
      'business_members.business_members_delete_manager',
      'business_members.business_members_insert_manager',
      'business_members.business_members_select_member',
      'business_members.business_members_update_manager',
      'businesses.businesses_delete_owner',
      'businesses.businesses_insert_creator',
      'businesses.businesses_select_member',
      'businesses.businesses_update_manager',
      'profiles.profiles_insert_own',
      'profiles.profiles_select_own',
      'profiles.profiles_update_own',
    ]);
  });

  it('verifies on_auth_user_created trigger initializes public.profiles cleanly with onboarding defaults', async () => {
    const profileRes = await db.query<{
      id: string;
      display_name: string;
      onboarding_step: number;
      onboarding_completed: boolean;
    }>(
      `SELECT id, display_name, onboarding_step, onboarding_completed
       FROM public.profiles
       WHERE id = $1;`,
      [NEW_USER_C_ID]
    );

    expect(profileRes.rows.length).toBe(1);
    expect(profileRes.rows[0].display_name).toBe('User C');
    expect(profileRes.rows[0].onboarding_step).toBe(1);
    expect(profileRes.rows[0].onboarding_completed).toBe(false);
  });

  it('audits all SECURITY DEFINER functions in public schema for safe search_path and zero anon EXECUTE privileges', async () => {
    const res = await db.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      anon_can_exec: boolean;
      public_can_exec: boolean;
    }>(`
      SELECT
        p.proname,
        p.prosecdef,
        p.proconfig,
        pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
        pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_exec
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.prosecdef = true
      ORDER BY p.proname;
    `);

    expect(res.rows.length).toBeGreaterThanOrEqual(10);
    for (const fn of res.rows) {
      expect(fn.prosecdef).toBe(true);
      expect(fn.proconfig).toContain('search_path=pg_catalog, pg_temp');
      expect(fn.anon_can_exec).toBe(false);
      expect(fn.public_can_exec).toBe(false);
    }
  });

  it('blocks anon role from accessing tables and calling RPC or helper functions', async () => {
    await expect(
      asAnon(db, (tx) => tx.query('SELECT * FROM public.profiles;'))
    ).rejects.toThrow();
    await expect(
      asAnon(db, (tx) => tx.query('SELECT * FROM public.businesses;'))
    ).rejects.toThrow();
    await expect(
      asAnon(db, (tx) => tx.query('SELECT * FROM public.business_members;'))
    ).rejects.toThrow();
    await expect(
      asAnon(db, (tx) =>
        tx.query("SELECT public.upsert_onboarding_business(NULL, 'Anon Biz');")
      )
    ).rejects.toThrow();
    await expect(
      asAnon(db, (tx) =>
        tx.query("SELECT public.create_business_with_owner('Anon Biz');")
      )
    ).rejects.toThrow();
  });

  it('prevents owner self-demotion, owner self-deletion, admin privilege escalation, and immutable field tampering', async () => {
    // Owner A creates Business A via upsert_onboarding_business
    const bizARes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.upsert_onboarding_business(
          NULL, 'Negocio A', 'colmado', 'República Dominicana', 'DOP', 'America/Santo_Domingo',
          ARRAY['ventas','inventario'], 'Owner A'
        ) AS payload;`
      )
    );
    const bizAId = bizARes.rows[0].payload.business.id;

    // Owner B creates Business B
    const bizBRes = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.upsert_onboarding_business(
          NULL, 'Negocio B', 'ropa', 'República Dominicana', 'DOP', 'America/Santo_Domingo',
          ARRAY['ventas'], 'Owner B'
        ) AS payload;`
      )
    );
    const bizBId = bizBRes.rows[0].payload.business.id;

    // Owner A adds Admin A and Employee A to Business A, and also makes Admin A an admin of Business B (via superuser setup)
    await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      await tx.query(
        `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'employee');`,
        [bizAId, ADMIN_A_ID, EMPLOYEE_A_ID]
      );
    });
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'admin');`,
      [bizBId, ADMIN_A_ID]
    );

    // 1. Direct orphan INSERT into businesses by authenticated user MUST fail
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`INSERT INTO public.businesses (name, created_by) VALUES ('Orphan', $1);`, [
          OWNER_A_ID,
        ])
      )
    ).rejects.toThrow();

    // 2. Owner A CANNOT self-demote to 'admin' or 'employee' (RLS USING hides own owner row -> 0 rows affected; trigger also enforces CANNOT_SELF_DEMOTE_OWNER)
    const selfDemoteRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `UPDATE public.business_members SET role = 'admin' WHERE business_id = $1 AND user_id = $2;`,
        [bizAId, OWNER_A_ID]
      )
    );
    expect(selfDemoteRes.affectedRows ?? 0).toBe(0);

    const selfDemoteEmpRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `UPDATE public.business_members SET role = 'employee' WHERE business_id = $1 AND user_id = $2;`,
        [bizAId, OWNER_A_ID]
      )
    );
    expect(selfDemoteEmpRes.affectedRows ?? 0).toBe(0);

    await expect(
      db.transaction(async (tx) => {
        await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true);", [
          OWNER_A_ID,
        ]);
        return tx.query(
          `UPDATE public.business_members SET role = 'admin' WHERE business_id = $1 AND user_id = $2;`,
          [bizAId, OWNER_A_ID]
        );
      })
    ).rejects.toThrow(/CANNOT_SELF_DEMOTE_OWNER/);

    // Verify Owner A is still 'owner'
    const ownerCheck = await db.query<{ role: string }>(
      `SELECT role FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, OWNER_A_ID]
    );
    expect(ownerCheck.rows[0].role).toBe('owner');

    // 3. Owner A CANNOT self-delete via business_members DELETE (RLS USING -> 0 rows; trigger -> CANNOT_SELF_DELETE_OWNER)
    const selfDeleteRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(
        `DELETE FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
        [bizAId, OWNER_A_ID]
      )
    );
    expect(selfDeleteRes.affectedRows ?? 0).toBe(0);

    await expect(
      db.transaction(async (tx) => {
        await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true);", [
          OWNER_A_ID,
        ]);
        return tx.query(
          `DELETE FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
          [bizAId, OWNER_A_ID]
        );
      })
    ).rejects.toThrow(/CANNOT_SELF_DELETE_OWNER/);

    // 4. Admin A CANNOT promote self or employee to 'owner', nor modify/delete Owner A
    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(
          `UPDATE public.business_members SET role = 'owner' WHERE business_id = $1 AND user_id = $2;`,
          [bizAId, ADMIN_A_ID]
        )
      )
    ).rejects.toThrow();

    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(
          `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'owner');`,
          [bizAId, NEW_USER_C_ID]
        )
      )
    ).rejects.toThrow();

    const adminDeleteOwnerRes = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query(
        `DELETE FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
        [bizAId, OWNER_A_ID]
      )
    );
    expect(adminDeleteOwnerRes.affectedRows ?? 0).toBe(0);

    const ownerStillPresent = await db.query<{ role: string }>(
      `SELECT role FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
      [bizAId, OWNER_A_ID]
    );
    expect(ownerStillPresent.rows.length).toBe(1);
    expect(ownerStillPresent.rows[0].role).toBe('owner');

    // 5. Admin A (even managing BOTH Biz A and Biz B!) CANNOT reassign business_id or user_id on business_members
    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(
          `UPDATE public.business_members SET business_id = $1 WHERE business_id = $2 AND user_id = $3;`,
          [bizBId, bizAId, EMPLOYEE_A_ID]
        )
      )
    ).rejects.toThrow(/IMMUTABLE_MEMBERSHIP_FIELDS|row-level security/);

    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(
          `UPDATE public.business_members SET user_id = $1 WHERE business_id = $2 AND user_id = $3;`,
          [NEW_USER_C_ID, bizAId, EMPLOYEE_A_ID]
        )
      )
    ).rejects.toThrow(/IMMUTABLE_MEMBERSHIP_FIELDS/);

    // 6. Owner A CANNOT tamper with created_by or onboarding_user_id on businesses
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`UPDATE public.businesses SET created_by = $1 WHERE id = $2;`, [
          ADMIN_A_ID,
          bizAId,
        ])
      )
    ).rejects.toThrow(/IMMUTABLE_CREATED_BY/);

    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`UPDATE public.businesses SET onboarding_user_id = NULL WHERE id = $1;`, [
          bizAId,
        ])
      )
    ).rejects.toThrow(/IMMUTABLE_ONBOARDING_OWNER/);
  });

  it('rejects unauthorized business_id with FORBIDDEN_BUSINESS and missing saved business with BUSINESS_NOT_FOUND without creating duplicates', async () => {
    const bizCountBefore = await db.query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM public.businesses;'
    );

    const bizBRes = await db.query<{ id: string }>(
      `SELECT id FROM public.businesses WHERE onboarding_user_id = $1;`,
      [OWNER_B_ID]
    );
    const bizBId = bizBRes.rows[0].id;

    // 1. Employee A (member with 'employee' role in Biz A) cannot hijack Biz A or Biz B via upsert_onboarding_business
    const bizARes = await db.query<{ id: string }>(
      `SELECT id FROM public.businesses WHERE onboarding_user_id = $1;`,
      [OWNER_A_ID]
    );
    const bizAId = bizARes.rows[0].id;

    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(`SELECT public.upsert_onboarding_business($1, 'Hijack A');`, [bizAId])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(`SELECT public.upsert_onboarding_business($1, 'Hijack B');`, [bizBId])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // 2. Spoofed profiles.onboarding_data.businessId pointing to Biz B with p_business_id = NULL -> FORBIDDEN_BUSINESS
    await asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
      tx.query(
        `UPDATE public.profiles SET onboarding_data = jsonb_build_object('businessId', $1::text) WHERE id = $2;`,
        [bizBId, EMPLOYEE_A_ID]
      )
    );
    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(`SELECT public.upsert_onboarding_business(NULL, 'Spoofed Draft');`)
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // 3. Explicit nonexistent business_id -> BUSINESS_NOT_FOUND (never creates replacement)
    const missingUuid = '99999999-9999-4999-8999-999999999999';
    await expect(
      asAuthenticated(db, NEW_USER_C_ID, (tx) =>
        tx.query(`SELECT public.upsert_onboarding_business($1, 'Missing Biz');`, [missingUuid])
      )
    ).rejects.toThrow(/BUSINESS_NOT_FOUND/);

    // 4. Saved onboarding business that gets deleted -> next call with p_business_id = NULL raises BUSINESS_NOT_FOUND instead of creating another!
    const createdC = await asAuthenticated(db, NEW_USER_C_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.upsert_onboarding_business(NULL, 'Negocio Temporal C') AS payload;`
      )
    );
    const bizCId = createdC.rows[0].payload.business.id;

    // Delete Negocio C cleanly via Owner C DELETE on businesses (also verifies cascade trigger works!)
    await asAuthenticated(db, NEW_USER_C_ID, (tx) =>
      tx.query(`DELETE FROM public.businesses WHERE id = $1;`, [bizCId])
    );

    // Now User C's profiles.onboarding_data still holds bizCId, which no longer exists:
    await expect(
      asAuthenticated(db, NEW_USER_C_ID, (tx) =>
        tx.query(`SELECT public.upsert_onboarding_business(NULL, 'No Recrear Otro');`)
      )
    ).rejects.toThrow(/BUSINESS_NOT_FOUND/);

    const bizCountAfter = await db.query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM public.businesses;'
    );
    expect(bizCountAfter.rows[0].cnt).toBe(bizCountBefore.rows[0].cnt);
  });

  it('prevents duplicate onboarding businesses across independent devices/tabs/sessions and enforces DB partial unique index', async () => {
    // Two independent sessions / tabs / devices BOTH call upsert_onboarding_business with p_business_id = NULL
    const [tab1, tab2] = await Promise.all([
      asAuthenticated(db, NEW_USER_D_ID, (tx) =>
        tx.query<{ payload: { business: { id: string; name: string } } }>(
          `SELECT public.upsert_onboarding_business(
            NULL, 'Tienda Dispositivo 1', 'ropa', 'República Dominicana', 'DOP', 'America/Santo_Domingo',
            ARRAY['ventas'], 'User D'
          ) AS payload;`
        )
      ),
      asAuthenticated(db, NEW_USER_D_ID, (tx) =>
        tx.query<{ payload: { business: { id: string; name: string } } }>(
          `SELECT public.upsert_onboarding_business(
            NULL, 'Tienda Dispositivo 2', 'ropa', 'República Dominicana', 'DOP', 'America/Santo_Domingo',
            ARRAY['ventas', 'reportes'], 'User D'
          ) AS payload;`
        )
      ),
    ]);

    expect(tab1.rows[0].payload.business.id).toBe(tab2.rows[0].payload.business.id);

    // Even if a stale tab calls again with p_business_id = NULL after onboarding_completed = true
    await asAuthenticated(db, NEW_USER_D_ID, (tx) =>
      tx.query(`UPDATE public.profiles SET onboarding_completed = true, onboarding_step = 5 WHERE id = $1;`, [
        NEW_USER_D_ID,
      ])
    );

    const staleTab = await asAuthenticated(db, NEW_USER_D_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.upsert_onboarding_business(NULL, 'Pestaña Vieja') AS payload;`
      )
    );
    expect(staleTab.rows[0].payload.business.id).toBe(tab1.rows[0].payload.business.id);

    // Verify User D owns exactly 1 business in PostgreSQL
    const userDBizCount = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.business_members WHERE user_id = $1;`,
      [NEW_USER_D_ID]
    );
    expect(userDBizCount.rows[0].cnt).toBe('1');

    // Verify storage-level unique index idx_businesses_unique_onboarding_user rejects direct duplicate onboarding_user_id insert
    await expect(
      db.query(
        `INSERT INTO public.businesses (name, created_by, onboarding_user_id) VALUES ('Bypass', $1, $1);`,
        [NEW_USER_D_ID]
      )
    ).rejects.toThrow(/idx_businesses_unique_onboarding_user|duplicate key/);

    // Verify post-onboarding multi-business creation via create_business_with_owner (onboarding_user_id = NULL) still works!
    const secondBiz = await asAuthenticated(db, NEW_USER_D_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Sucursal 2', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    expect(secondBiz.rows[0].payload.business.id).not.toBe(
      tab1.rows[0].payload.business.id
    );
  });
});
