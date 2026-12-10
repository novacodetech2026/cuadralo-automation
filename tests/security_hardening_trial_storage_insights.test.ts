import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const OWNER_A = '10000000-0000-4000-8000-000000000001';
const ADMIN_A = '10000000-0000-4000-8000-000000000002';
const EMPLOYEE_A = '10000000-0000-4000-8000-000000000003';
const OWNER_B = '20000000-0000-4000-8000-000000000001';
const ADMIN_B = '20000000-0000-4000-8000-000000000002';
const EMPLOYEE_B = '20000000-0000-4000-8000-000000000003';

const BIZ_A = 'a0000000-0000-4000-8000-000000000001';
const BIZ_B = 'b0000000-0000-4000-8000-000000000002';

type Tx = Parameters<Parameters<PGlite['transaction']>[0]>[0];

async function asAuthenticated<T>(
  db: PGlite,
  userId: string,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE authenticated;`);
    await tx.query(`SELECT pg_catalog.set_config('request.jwt.claim.sub', $1, true);`, [userId]);
    return fn(tx);
  });
}

async function asAnon<T>(db: PGlite, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE anon;`);
    await tx.query(`SELECT pg_catalog.set_config('request.jwt.claim.sub', '', true);`);
    return fn(tx);
  });
}

describe('Real PostgreSQL (PGlite) — Migration 20261223000000: Trial Notifications, Storage RBAC & Insights search_path', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();

    // Bootstrap minimal Supabase-compatible schemas, roles, tables, and helpers
    // matching production so the real migration runs verbatim against PostgreSQL.
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE SCHEMA IF NOT EXISTS storage;
      CREATE SCHEMA IF NOT EXISTS private;
      CREATE SCHEMA IF NOT EXISTS extensions;

      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;

      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;

      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      -- Supabase storage.foldername(name) returns all folder path segments before the filename
      CREATE OR REPLACE FUNCTION storage.foldername(name text)
      RETURNS text[]
      LANGUAGE plpgsql
      IMMUTABLE
      AS $$
      DECLARE
        _parts text[];
      BEGIN
        IF name IS NULL OR pg_catalog.strpos(name, '/') = 0 THEN
          RETURN ARRAY[]::text[];
        END IF;
        SELECT pg_catalog.string_to_array(name, '/') INTO _parts;
        RETURN _parts[1 : pg_catalog.array_length(_parts, 1) - 1];
      END;
      $$;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        email_confirmed_at timestamptz DEFAULT pg_catalog.now(),
        created_at timestamptz DEFAULT pg_catalog.now()
      );

      CREATE TABLE public.businesses (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        created_by uuid NOT NULL REFERENCES auth.users(id)
      );

      CREATE TABLE public.business_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('owner', 'admin', 'employee')),
        UNIQUE (business_id, user_id)
      );

      CREATE TABLE public.subscription_plans (
        id uuid PRIMARY KEY,
        code text UNIQUE NOT NULL,
        name text NOT NULL,
        is_active boolean NOT NULL DEFAULT true
      );

      CREATE TABLE public.business_subscriptions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid UNIQUE NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        plan_id uuid REFERENCES public.subscription_plans(id),
        status text NOT NULL,
        access_mode text NOT NULL DEFAULT 'standard',
        trial_started_at timestamptz,
        trial_ends_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
      );

      CREATE TABLE public.subscription_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        actor_user_id uuid,
        event_type text NOT NULL,
        from_status text,
        to_status text,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
      );

      CREATE TABLE public.notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        actor_user_id uuid,
        type text NOT NULL,
        category text NOT NULL,
        audience text NOT NULL,
        title text NOT NULL,
        message text NOT NULL,
        dedup_key text,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
        UNIQUE (business_id, dedup_key)
      );

      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL,
        name text NOT NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        UNIQUE (bucket_id, name)
      );

      REVOKE ALL ON TABLE storage.objects FROM PUBLIC, anon, authenticated;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE storage.objects TO authenticated;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

      -- Existing private membership helpers (from prior migrations)
      CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT EXISTS(
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = target_business_id AND bm.user_id = (SELECT auth.uid())
        );
      $$;

      CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT EXISTS(
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = target_business_id
            AND bm.user_id = (SELECT auth.uid())
            AND bm.role IN ('owner', 'admin')
        );
      $$;

      CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT EXISTS(
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = target_business_id
            AND bm.user_id = (SELECT auth.uid())
            AND bm.role = 'owner'
        );
      $$;

      CREATE OR REPLACE FUNCTION public.is_business_member(target_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT private.is_business_member(target_business_id);
      $$;

      CREATE OR REPLACE FUNCTION public.storage_path_belongs_to_member(object_name text)
      RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      DECLARE
        v_prefix text;
        v_business_id uuid;
      BEGIN
        IF auth.uid() IS NULL OR object_name IS NULL THEN
          RETURN false;
        END IF;
        v_prefix := (storage.foldername(object_name))[1];
        IF v_prefix IS NULL OR v_prefix !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
          RETURN false;
        END IF;
        v_business_id := v_prefix::uuid;
        RETURN public.is_business_member(v_business_id);
      END;
      $$;

      REVOKE ALL ON FUNCTION public.storage_path_belongs_to_member(text) FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.storage_path_belongs_to_member(text) TO authenticated;

      -- Minimal private.emit_notification matching production signature and dedup behavior
      CREATE OR REPLACE FUNCTION private.emit_notification(
        p_business_id uuid,
        p_actor_user_id uuid,
        p_type text,
        p_category text,
        p_audience text,
        p_title text,
        p_message text,
        p_action_url text,
        p_entity_type text,
        p_entity_id uuid,
        p_is_important boolean,
        p_dedup_key text,
        p_metadata jsonb
      )
      RETURNS uuid
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp
      AS $$
      DECLARE
        v_id uuid;
      BEGIN
        INSERT INTO public.notifications (
          business_id, actor_user_id, type, category, audience, title, message, dedup_key, metadata
        )
        VALUES (
          p_business_id, p_actor_user_id, p_type, p_category, p_audience, p_title, p_message, p_dedup_key, COALESCE(p_metadata, '{}'::jsonb)
        )
        ON CONFLICT (business_id, dedup_key) DO NOTHING
        RETURNING id INTO v_id;
        RETURN v_id;
      END;
      $$;

      REVOKE ALL ON FUNCTION private.emit_notification(uuid, uuid, text, text, text, text, text, text, text, uuid, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
      REVOKE ALL ON FUNCTION private.is_business_member(uuid) FROM PUBLIC, anon;
      REVOKE ALL ON FUNCTION private.can_manage_business(uuid) FROM PUBLIC, anon;
      REVOKE ALL ON FUNCTION private.is_business_owner(uuid) FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION private.is_business_member(uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION private.can_manage_business(uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;
    `);

    // Apply existing insights migration first, then our consolidated security hardening migration
    const insightsMigration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261221000000_cuadralo_insights.sql'),
      'utf8'
    );
    await db.exec(insightsMigration);

    const hardeningMigration = readFileSync(
      resolve(
        process.cwd(),
        'supabase/migrations/20261223000000_security_hardening_trial_storage_insights.sql'
      ),
      'utf8'
    );
    await db.exec(hardeningMigration);

    // Seed Business A and Business B with Owner, Admin, Employee
    await db.exec(`
      INSERT INTO auth.users(id, email) VALUES
        ('${OWNER_A}', 'owner-a@cuadralo.test'),
        ('${ADMIN_A}', 'admin-a@cuadralo.test'),
        ('${EMPLOYEE_A}', 'employee-a@cuadralo.test'),
        ('${OWNER_B}', 'owner-b@cuadralo.test'),
        ('${ADMIN_B}', 'admin-b@cuadralo.test'),
        ('${EMPLOYEE_B}', 'employee-b@cuadralo.test');

      INSERT INTO public.businesses(id, name, created_by) VALUES
        ('${BIZ_A}', 'Negocio A', '${OWNER_A}'),
        ('${BIZ_B}', 'Negocio B', '${OWNER_B}');

      INSERT INTO public.business_members(business_id, user_id, role) VALUES
        ('${BIZ_A}', '${OWNER_A}', 'owner'),
        ('${BIZ_A}', '${ADMIN_A}', 'admin'),
        ('${BIZ_A}', '${EMPLOYEE_A}', 'employee'),
        ('${BIZ_B}', '${OWNER_B}', 'owner'),
        ('${BIZ_B}', '${ADMIN_B}', 'admin'),
        ('${BIZ_B}', '${EMPLOYEE_B}', 'employee');

      INSERT INTO public.subscription_plans(id, code, name, is_active) VALUES
        ('30000000-0000-4000-8000-000000000001', 'pro', 'Pro', true);

      -- Business A: expired trial (still marked trialing so sync_trial_notifications would transition it if allowed)
      INSERT INTO public.business_subscriptions(business_id, plan_id, status, access_mode, trial_started_at, trial_ends_at) VALUES
        ('${BIZ_A}', '30000000-0000-4000-8000-000000000001', 'trialing', 'standard', pg_catalog.now() - interval '8 days', pg_catalog.now() - interval '1 hour'),
        ('${BIZ_B}', '30000000-0000-4000-8000-000000000001', 'trialing', 'standard', pg_catalog.now() - interval '5 days', pg_catalog.now() + interval '12 hours');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('1. Verifies schema USAGE & function EXECUTE grants for private.storage_path_belongs_to_manager, sync_trial_notifications, and sync_business_insights', async () => {
    const privs = await db.query<{
      auth_private_usage: boolean;
      auth_mgr_exec: boolean;
      anon_mgr_exec: boolean;
      public_mgr_exec: boolean;
      auth_trial_exec: boolean;
      anon_trial_exec: boolean;
      auth_insights_exec: boolean;
      anon_insights_exec: boolean;
      insights_search_path: string[];
    }>(`
      SELECT
        pg_catalog.has_schema_privilege('authenticated', 'private', 'USAGE') AS auth_private_usage,
        pg_catalog.has_function_privilege('authenticated', 'private.storage_path_belongs_to_manager(text)', 'EXECUTE') AS auth_mgr_exec,
        pg_catalog.has_function_privilege('anon', 'private.storage_path_belongs_to_manager(text)', 'EXECUTE') AS anon_mgr_exec,
        pg_catalog.has_function_privilege('public', 'private.storage_path_belongs_to_manager(text)', 'EXECUTE') AS public_mgr_exec,
        pg_catalog.has_function_privilege('authenticated', 'public.sync_trial_notifications(uuid)', 'EXECUTE') AS auth_trial_exec,
        pg_catalog.has_function_privilege('anon', 'public.sync_trial_notifications(uuid)', 'EXECUTE') AS anon_trial_exec,
        pg_catalog.has_function_privilege('authenticated', 'public.sync_business_insights(uuid, jsonb, text, text, text, boolean, text, integer)', 'EXECUTE') AS auth_insights_exec,
        pg_catalog.has_function_privilege('anon', 'public.sync_business_insights(uuid, jsonb, text, text, text, boolean, text, integer)', 'EXECUTE') AS anon_insights_exec,
        (SELECT proconfig FROM pg_catalog.pg_proc WHERE oid = 'public.sync_business_insights(uuid, jsonb, text, text, text, boolean, text, integer)'::regprocedure) AS insights_search_path;
    `);

    const row = privs.rows[0];
    expect(row.auth_private_usage).toBe(true);
    expect(row.auth_mgr_exec).toBe(true);
    expect(row.anon_mgr_exec).toBe(false);
    expect(row.public_mgr_exec).toBe(false);
    expect(row.auth_trial_exec).toBe(true);
    expect(row.anon_trial_exec).toBe(false);
    expect(row.auth_insights_exec).toBe(true);
    expect(row.anon_insights_exec).toBe(false);
    expect(row.insights_search_path).toEqual(['search_path=pg_catalog, pg_temp']);
  });

  it('2. sync_trial_notifications: employee & admin return silent no-op (no error, no DB mutation), outsider & anon blocked, owner works normally', async () => {
    // Employee A -> returns { emitted: 'none', notificationId: null } without error or DB change
    const empRes = await asAuthenticated(db, EMPLOYEE_A, async (tx) => {
      const r = await tx.query<{ out: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1) AS out`,
        [BIZ_A]
      );
      return r.rows[0].out;
    });
    expect(empRes).toEqual({ emitted: 'none', notificationId: null });

    // Admin A -> also silent no-op (not owner)
    const adminRes = await asAuthenticated(db, ADMIN_A, async (tx) => {
      const r = await tx.query<{ out: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1) AS out`,
        [BIZ_A]
      );
      return r.rows[0].out;
    });
    expect(adminRes).toEqual({ emitted: 'none', notificationId: null });

    // Confirm Business A subscription was NOT mutated and ZERO notifications/events were written
    const stateBeforeOwner = await db.query<{ status: string; events: string; notifs: string }>(`
      SELECT
        (SELECT status FROM public.business_subscriptions WHERE business_id = '${BIZ_A}') AS status,
        (SELECT count(*)::text FROM public.subscription_events WHERE business_id = '${BIZ_A}') AS events,
        (SELECT count(*)::text FROM public.notifications WHERE business_id = '${BIZ_A}') AS notifs;
    `);
    expect(stateBeforeOwner.rows[0]).toEqual({ status: 'trialing', events: '0', notifs: '0' });

    // Cross-tenant (Owner B calling for Business A) -> rejected with 42501
    await expect(
      asAuthenticated(db, OWNER_B, async (tx) =>
        tx.query(`SELECT public.sync_trial_notifications($1)`, [BIZ_A])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // Anon -> rejected (permission denied)
    await expect(
      asAnon(db, async (tx) => tx.query(`SELECT public.sync_trial_notifications($1)`, [BIZ_A]))
    ).rejects.toThrow();

    // Owner A -> works normally, transitions status to expired and emits trial_expired once
    const ownerRes1 = await asAuthenticated(db, OWNER_A, async (tx) => {
      const r = await tx.query<{ out: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1) AS out`,
        [BIZ_A]
      );
      return r.rows[0].out;
    });
    expect(ownerRes1.emitted).toBe('trial_expired');
    expect(ownerRes1.notificationId).toBeTruthy();

    // Repeat by Owner A -> deduplicated cleanly
    const ownerRes2 = await asAuthenticated(db, OWNER_A, async (tx) => {
      const r = await tx.query<{ out: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1) AS out`,
        [BIZ_A]
      );
      return r.rows[0].out;
    });
    expect(ownerRes2.emitted).toBe('already_notified');
    expect(ownerRes2.notificationId).toBeNull();

    // Owner B -> Business B (12h left) emits trial_ending_1d
    const ownerBRes = await asAuthenticated(db, OWNER_B, async (tx) => {
      const r = await tx.query<{ out: { emitted: string; notificationId: string | null } }>(
        `SELECT public.sync_trial_notifications($1) AS out`,
        [BIZ_B]
      );
      return r.rows[0].out;
    });
    expect(ownerBRes.emitted).toBe('trial_ending_1d');
    expect(ownerBRes.notificationId).toBeTruthy();
  });

  it('3. Storage expense-receipts: owner & admin can upload/view/update/delete; employee, Business B & anon are completely blocked', async () => {
    const receiptA1 = `${BIZ_A}/expenses/receipt-owner.jpg`;
    const receiptA2 = `${BIZ_A}/expenses/receipt-admin.jpg`;
    const receiptB1 = `${BIZ_B}/expenses/receipt-b.jpg`;

    // Owner A uploads, views, updates
    await asAuthenticated(db, OWNER_A, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('expense-receipts', $1)`, [receiptA1]);
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'expense-receipts' AND name = $1`, [receiptA1]);
      expect(sel.rows.length).toBe(1);
      await tx.query(`UPDATE storage.objects SET metadata = '{"ok":true}'::jsonb WHERE bucket_id = 'expense-receipts' AND name = $1`, [receiptA1]);
    });

    // Admin A uploads, views both receipts of Business A, updates, and deletes receiptA2
    await asAuthenticated(db, ADMIN_A, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('expense-receipts', $1)`, [receiptA2]);
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'expense-receipts' ORDER BY name`);
      expect(sel.rows.map((r) => (r as { name: string }).name)).toEqual([receiptA2, receiptA1]);
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'expense-receipts' AND name = $1 RETURNING name`, [receiptA2]);
      expect(del.rows.length).toBe(1);
    });

    // Owner B uploads Business B receipt
    await asAuthenticated(db, OWNER_B, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('expense-receipts', $1)`, [receiptB1]);
    });

    // Employee A: CANNOT view, upload, update, or delete expense-receipts
    await asAuthenticated(db, EMPLOYEE_A, async (tx) => {
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'expense-receipts'`);
      expect(sel.rows.length).toBe(0);
      const upd = await tx.query(`UPDATE storage.objects SET metadata = '{"bad":1}'::jsonb WHERE bucket_id = 'expense-receipts' AND name = $1 RETURNING name`, [receiptA1]);
      expect(upd.rows.length).toBe(0);
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'expense-receipts' AND name = $1 RETURNING name`, [receiptA1]);
      expect(del.rows.length).toBe(0);
    });
    await expect(
      asAuthenticated(db, EMPLOYEE_A, async (tx) =>
        tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('expense-receipts', $1)`, [`${BIZ_A}/expenses/emp.jpg`])
      )
    ).rejects.toThrow(/row-level security/);

    // Cross-tenant isolation: Owner B & Admin B cannot see/upload/delete Business A receipts
    await asAuthenticated(db, OWNER_B, async (tx) => {
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'expense-receipts'`);
      expect(sel.rows.map((r) => (r as { name: string }).name)).toEqual([receiptB1]);
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'expense-receipts' AND name = $1 RETURNING name`, [receiptA1]);
      expect(del.rows.length).toBe(0);
    });
    await expect(
      asAuthenticated(db, OWNER_B, async (tx) =>
        tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('expense-receipts', $1)`, [`${BIZ_A}/expenses/cross.jpg`])
      )
    ).rejects.toThrow(/row-level security/);

    // Path traversal segment rejected even by Owner A
    await expect(
      asAuthenticated(db, OWNER_A, async (tx) =>
        tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('expense-receipts', $1)`, [`${BIZ_A}/../${BIZ_B}/expenses/escape.jpg`])
      )
    ).rejects.toThrow(/row-level security/);

    // Anon: completely blocked on storage.objects
    await expect(
      asAnon(db, async (tx) => tx.query(`SELECT * FROM storage.objects WHERE bucket_id = 'expense-receipts'`))
    ).rejects.toThrow();

    // Owner A deletes receiptA1 cleanly
    await asAuthenticated(db, OWNER_A, async (tx) => {
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'expense-receipts' AND name = $1 RETURNING name`, [receiptA1]);
      expect(del.rows.length).toBe(1);
    });
  });

  it('4. Storage product-images: owner & admin upload/view/update/delete; employee can view ONLY (no upload/update/delete); Business B & anon blocked', async () => {
    const prodA1 = `${BIZ_A}/products/cafe-owner.jpg`;
    const prodA2 = `${BIZ_A}/products/cafe-admin.jpg`;
    const prodB1 = `${BIZ_B}/products/pan-b.jpg`;

    // Owner A & Admin A upload, view, update
    await asAuthenticated(db, OWNER_A, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('product-images', $1)`, [prodA1]);
    });
    await asAuthenticated(db, ADMIN_A, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('product-images', $1)`, [prodA2]);
      await tx.query(`UPDATE storage.objects SET metadata = '{"v":2}'::jsonb WHERE bucket_id = 'product-images' AND name = $1`, [prodA1]);
    });
    await asAuthenticated(db, OWNER_B, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('product-images', $1)`, [prodB1]);
    });

    // Employee A CAN view Business A product images (and NOT Business B)
    await asAuthenticated(db, EMPLOYEE_A, async (tx) => {
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'product-images' ORDER BY name`);
      expect(sel.rows.map((r) => (r as { name: string }).name)).toEqual([prodA2, prodA1]);
      // Employee A CANNOT update or delete Business A product images
      const upd = await tx.query(`UPDATE storage.objects SET metadata = '{"bad":1}'::jsonb WHERE bucket_id = 'product-images' AND name = $1 RETURNING name`, [prodA1]);
      expect(upd.rows.length).toBe(0);
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'product-images' AND name = $1 RETURNING name`, [prodA1]);
      expect(del.rows.length).toBe(0);
    });

    // Employee A CANNOT upload product images
    await expect(
      asAuthenticated(db, EMPLOYEE_A, async (tx) =>
        tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('product-images', $1)`, [`${BIZ_A}/products/emp-upload.jpg`])
      )
    ).rejects.toThrow(/row-level security/);

    // Business B Employee CANNOT view Business A product images
    await asAuthenticated(db, EMPLOYEE_B, async (tx) => {
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'product-images'`);
      expect(sel.rows.map((r) => (r as { name: string }).name)).toEqual([prodB1]);
    });

    // Owner A & Admin A can delete product images
    await asAuthenticated(db, ADMIN_A, async (tx) => {
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'product-images' AND name = $1 RETURNING name`, [prodA2]);
      expect(del.rows.length).toBe(1);
    });
    await asAuthenticated(db, OWNER_A, async (tx) => {
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'product-images' AND name = $1 RETURNING name`, [prodA1]);
      expect(del.rows.length).toBe(1);
    });

    // Anon blocked
    await expect(
      asAnon(db, async (tx) => tx.query(`SELECT * FROM storage.objects WHERE bucket_id = 'product-images'`))
    ).rejects.toThrow();
  });

  it('5. Storage ai-attachments: continues working identically for owner, admin, and employee of same business while blocking cross-tenant & anon', async () => {
    const aiEmp = `${BIZ_A}/ai/audio-emp.webm`;
    const aiOwner = `${BIZ_A}/ai/invoice-owner.png`;

    // Employee A can upload, view, update, delete AI attachments in Business A
    await asAuthenticated(db, EMPLOYEE_A, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('ai-attachments', $1)`, [aiEmp]);
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'ai-attachments' AND name = $1`, [aiEmp]);
      expect(sel.rows.length).toBe(1);
      await tx.query(`UPDATE storage.objects SET metadata = '{"dur":4}'::jsonb WHERE bucket_id = 'ai-attachments' AND name = $1`, [aiEmp]);
    });

    // Owner A can view employee's AI attachment and upload their own
    await asAuthenticated(db, OWNER_A, async (tx) => {
      await tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('ai-attachments', $1)`, [aiOwner]);
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'ai-attachments' ORDER BY name`);
      expect(sel.rows.map((r) => (r as { name: string }).name)).toEqual([aiEmp, aiOwner]);
    });

    // Business B cannot view or upload to Business A's ai-attachments
    await asAuthenticated(db, OWNER_B, async (tx) => {
      const sel = await tx.query(`SELECT name FROM storage.objects WHERE bucket_id = 'ai-attachments'`);
      expect(sel.rows.length).toBe(0);
    });
    await expect(
      asAuthenticated(db, EMPLOYEE_B, async (tx) =>
        tx.query(`INSERT INTO storage.objects(bucket_id, name) VALUES ('ai-attachments', $1)`, [`${BIZ_A}/ai/leak.txt`])
      )
    ).rejects.toThrow(/row-level security/);

    // Employee A can clean up temporary AI attachment
    await asAuthenticated(db, EMPLOYEE_A, async (tx) => {
      const del = await tx.query(`DELETE FROM storage.objects WHERE bucket_id = 'ai-attachments' AND name = $1 RETURNING name`, [aiEmp]);
      expect(del.rows.length).toBe(1);
    });
  });

  it('6. sync_business_insights with hardened search_path works for owner & admin (including upsert/dedup), blocks employee, cross-tenant, and anon', async () => {
    const payload = JSON.stringify([
      {
        fingerprint: 'sales_growth:2026-12:top',
        category: 'sales',
        insight_type: 'sales_growth',
        priority: 'high',
        title: 'Impulsar producto estrella',
        finding: 'Las ventas de café crecieron 18% frente al período anterior.',
        strategy: 'Destacar combos de desayuno en horas pico de la mañana.',
        period_label: 'Últimos 30 días',
        period_start: '2026-11-10',
        period_end: '2026-12-09',
        impact_amount: 4500.5,
        impact_label: '+RD$ 4,500.50 estimados',
        currency: 'DOP',
        metrics: { growthPct: 18 },
        ai_context_prompt: 'Explorar estrategia de combos de desayuno para aumentar el ticket promedio.',
        ai_enriched: true,
      },
    ]);

    // Owner A syncs insights successfully under locked search_path = pg_catalog, pg_temp
    const ownerRows = await asAuthenticated(db, OWNER_A, async (tx) => {
      const res = await tx.query<{ fingerprint: string; status: string }>(
        `SELECT fingerprint, status FROM public.sync_business_insights($1::uuid, $2::jsonb, 'es', 'manual', 'sufficient', true, 'sig-a-1', 120)`,
        [BIZ_A, payload]
      );
      return res.rows;
    });
    expect(ownerRows).toEqual([{ fingerprint: 'sales_growth:2026-12:top', status: 'active' }]);

    // Admin A can re-sync / update active insights cleanly (triggers ON CONFLICT DO UPDATE)
    const adminRows = await asAuthenticated(db, ADMIN_A, async (tx) => {
      const res = await tx.query<{ fingerprint: string; status: string }>(
        `SELECT fingerprint, status FROM public.sync_business_insights($1::uuid, $2::jsonb, 'es', 'auto', 'sufficient', false, 'sig-a-2', 0)`,
        [BIZ_A, payload]
      );
      return res.rows;
    });
    expect(adminRows).toEqual([{ fingerprint: 'sales_growth:2026-12:top', status: 'active' }]);

    // Employee A -> rejected (42501)
    await expect(
      asAuthenticated(db, EMPLOYEE_A, async (tx) =>
        tx.query(`SELECT * FROM public.sync_business_insights($1::uuid, $2::jsonb)`, [BIZ_A, payload])
      )
    ).rejects.toThrow(/Forbidden: manager role required/);

    // Cross-tenant Owner B -> rejected (42501)
    await expect(
      asAuthenticated(db, OWNER_B, async (tx) =>
        tx.query(`SELECT * FROM public.sync_business_insights($1::uuid, $2::jsonb)`, [BIZ_A, payload])
      )
    ).rejects.toThrow(/Forbidden: manager role required/);

    // Anon -> rejected
    await expect(
      asAnon(db, async (tx) =>
        tx.query(`SELECT * FROM public.sync_business_insights($1::uuid, $2::jsonb)`, [BIZ_A, payload])
      )
    ).rejects.toThrow();
  });
});
