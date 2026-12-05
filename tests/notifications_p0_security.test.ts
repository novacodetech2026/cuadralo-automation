import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mapNotificationRow } from '../src/repositories/notificationRepository';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A1_ID = '33333333-3333-4333-8333-333333333333';
const EMPLOYEE_A2_ID = '33333333-3333-4333-8333-333333333334';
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
  const message =
    caught instanceof Error ? caught.message : String(caught ?? '');
  expect(message).toMatch(expectedPattern);
}

describe('FASE 1 (P0) — Notifications Security, Per-User Reads, Exact Unread Counter & Realtime Isolation (Real PostgreSQL)', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;

  // Seeded historical notification IDs in Business A
  let legacyReadSaleNotifId: string;
  let legacyReadLowStockNotifId: string;
  let unreadSaleNotifId: string;
  let unreadSystemNotifId: string;
  let unreadLowStockNotifId: string;
  let unreadOutOfStockNotifId: string;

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
    await db.exec(readMigration('20261202_0003_cuadralo_onboarding_and_business_prefs.sql'));

    // Seed auth users
    for (const [id, email, name] of [
      [OWNER_A_ID, 'ownera@cuadralo.test', 'Owner A'],
      [ADMIN_A_ID, 'admina@cuadralo.test', 'Admin A'],
      [EMPLOYEE_A1_ID, 'empa1@cuadralo.test', 'Employee A1'],
      [EMPLOYEE_A2_ID, 'empa2@cuadralo.test', 'Employee A2'],
      [OWNER_B_ID, 'ownerb@cuadralo.test', 'Owner B'],
      [EMPLOYEE_B_ID, 'empb@cuadralo.test', 'Employee B'],
    ]) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name })]
      );
    }

    // Create Business A & Business B
    const bizARes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Colmado A', 'DOP', 'America/Santo_Domingo') AS payload;`
      )
    );
    bizAId = bizARes.rows[0].payload.business.id;

    const bizBRes = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Tienda B', 'DOP', 'America/Santo_Domingo') AS payload;`
      )
    );
    bizBId = bizBRes.rows[0].payload.business.id;

    // Assign members
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ($1, $2, 'admin'),
        ($1, $3, 'employee'),
        ($1, $4, 'employee'),
        ($5, $6, 'employee');`,
      [bizAId, ADMIN_A_ID, EMPLOYEE_A1_ID, EMPLOYEE_A2_ID, bizBId, EMPLOYEE_B_ID]
    );

    // Seed legacy notifications BEFORE applying FASE 1 migration (to test historical preservation + backfill)
    const seeded = await db.query<{ id: string; tag: string }>(
      `
      WITH ins AS (
        INSERT INTO public.notifications (business_id, user_id, type, title, message, read, created_at)
        VALUES
          ($1, $2, 'sale_completed', 'Venta histórica leída', 'Venta #1 de RD$5,400.00', true, now() - interval '6 hours'),
          ($1, $2, 'low_stock', 'Stock bajo histórico leído', 'Arroz 5lb tiene 2 unidades.', true, now() - interval '5 hours'),
          ($1, $2, 'sale_completed', 'Venta registrada', 'Venta #2 de RD$12,850.00 registrada correctamente.', false, now() - interval '4 hours'),
          ($1, $2, 'system', 'Resumen financiero diario', 'Ingresos del día: RD$48,200.00 | Margen: 34%.', false, now() - interval '3 hours'),
          ($1, $3, 'low_stock', 'Stock bajo', 'Aceite Crisol tiene 3 unidades.', false, now() - interval '2 hours'),
          ($1, $3, 'out_of_stock', 'Producto agotado', 'Leche Evaporada quedó sin existencias.', false, now() - interval '1 hour')
        RETURNING id, title
      )
      SELECT id, title AS tag FROM ins;
      `,
      [bizAId, OWNER_A_ID, EMPLOYEE_A1_ID]
    );

    const byTag = new Map(seeded.rows.map((r) => [r.tag, r.id]));
    legacyReadSaleNotifId = byTag.get('Venta histórica leída')!;
    legacyReadLowStockNotifId = byTag.get('Stock bajo histórico leído')!;
    unreadSaleNotifId = byTag.get('Venta registrada')!;
    unreadSystemNotifId = byTag.get('Resumen financiero diario')!;
    unreadLowStockNotifId = byTag.get('Stock bajo')!;
    unreadOutOfStockNotifId = byTag.get('Producto agotado')!;

    // Apply FASE 1 migration TWICE to guarantee idempotency
    const fase1Sql = readMigration(
      '20261213000000_p0_notifications_rls_per_user_reads.sql'
    );
    await db.exec(fase1Sql);
    await db.exec(fase1Sql);
  });

  afterAll(async () => {
    await db.close();
  });

  it('preserves historical notifications and backfills legacy read=true only for authorized roles', async () => {
    const totalRes = await db.query<{ count: string }>(
      `SELECT count(*) FROM public.notifications WHERE business_id = $1;`,
      [bizAId]
    );
    expect(Number(totalRes.rows[0].count)).toBe(6);

    // Owner sees legacy read=true notifications as read, and 4 unread notifications
    const ownerList = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ id: string; type: string; read: boolean }>(
        `SELECT id, type, read FROM public.get_user_notifications($1, 100, 0);`,
        [bizAId]
      )
    );
    expect(ownerList.rows).toHaveLength(6);
    expect(ownerList.rows.find((r) => r.id === legacyReadSaleNotifId)?.read).toBe(true);
    expect(ownerList.rows.find((r) => r.id === legacyReadLowStockNotifId)?.read).toBe(true);
    expect(ownerList.rows.find((r) => r.id === unreadSaleNotifId)?.read).toBe(false);
    expect(ownerList.rows.find((r) => r.id === unreadSystemNotifId)?.read).toBe(false);

    // Employee A1 got backfill ONLY for legacy low_stock, NEVER for legacy sale_completed
    const empReads = await db.query<{ notification_id: string }>(
      `SELECT notification_id FROM public.notification_reads WHERE user_id = $1;`,
      [EMPLOYEE_A1_ID]
    );
    expect(empReads.rows.map((r) => r.notification_id)).toEqual([
      legacyReadLowStockNotifId,
    ]);
  });

  it('blocks employees from querying financial or system notifications via PostgREST SELECT and RPC', async () => {
    // 1. Direct PostgREST-equivalent SELECT on public.notifications as employee
    const directSelect = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ id: string; type: string; message: string }>(
        `SELECT id, type, message FROM public.notifications WHERE business_id = $1;`,
        [bizAId]
      )
    );
    const directTypes = directSelect.rows.map((r) => r.type);
    expect(directTypes).not.toContain('sale_completed');
    expect(directTypes).not.toContain('system');
    expect(directSelect.rows).toHaveLength(3); // legacy low_stock + unread low_stock + unread out_of_stock
    expect(directSelect.rows.some((r) => r.message.includes('RD$'))).toBe(false);

    // 2. Filtered direct SELECT explicitly requesting sale_completed returns 0 rows
    const financialProbe = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.notifications WHERE business_id = $1 AND type IN ('sale_completed', 'system');`,
        [bizAId]
      )
    );
    expect(financialProbe.rows).toHaveLength(0);

    // 3. RPC get_user_notifications as employee returns ONLY operational notifications
    const rpcList = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ id: string; type: string; read: boolean }>(
        `SELECT id, type, read FROM public.get_user_notifications($1, 100, 0);`,
        [bizAId]
      )
    );
    expect(rpcList.rows).toHaveLength(3);
    expect(rpcList.rows.every((r) => r.type === 'low_stock' || r.type === 'out_of_stock')).toBe(
      true
    );

    // 4. Owner and Admin CAN read financial and system notifications
    const adminList = await asAuthenticated(db, ADMIN_A_ID, (tx) =>
      tx.query<{ type: string }>(
        `SELECT type FROM public.get_user_notifications($1, 100, 0);`,
        [bizAId]
      )
    );
    expect(adminList.rows.map((r) => r.type)).toContain('sale_completed');
    expect(adminList.rows.map((r) => r.type)).toContain('system');

    // 5. Unauthenticated anon role is completely blocked
    await expectSqlFailure(
      asAnon(db, (tx) => tx.query(`SELECT * FROM public.notifications;`)),
      /permission denied/i
    );
    await expectSqlFailure(
      asAnon(db, (tx) =>
        tx.query(`SELECT * FROM public.get_user_notifications($1, 10, 0);`, [bizAId])
      ),
      /permission denied/i
    );
  });

  it('prevents employees (and direct table mutations) from altering notifications or other users read states', async () => {
    // Direct UPDATE on public.notifications is revoked (no global read tampering or message forging!)
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`UPDATE public.notifications SET read = true WHERE business_id = $1;`, [
          bizAId,
        ])
      ),
      /permission denied/i
    );

    // Even owner cannot mutate public.notifications directly via PostgREST
    await expectSqlFailure(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`UPDATE public.notifications SET read = true WHERE id = $1;`, [
          unreadSaleNotifId,
        ])
      ),
      /permission denied/i
    );

    // Direct DELETE / INSERT on public.notifications is revoked
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`DELETE FROM public.notifications WHERE id = $1;`, [unreadLowStockNotifId])
      ),
      /permission denied/i
    );

    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(
          `INSERT INTO public.notifications (business_id, type, title, message) VALUES ($1, 'system', 'Fake', 'Injected');`,
          [bizAId]
        )
      ),
      /permission denied/i
    );

    // Direct INSERT/UPDATE/DELETE on public.notification_reads is revoked
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(
          `INSERT INTO public.notification_reads (notification_id, business_id, user_id) VALUES ($1, $2, $3);`,
          [unreadLowStockNotifId, bizAId, OWNER_A_ID]
        )
      ),
      /permission denied/i
    );

    // Employee trying to call mark_notification_read on a financial notification ID is rejected
    await expectSqlFailure(
      asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
        tx.query(`SELECT public.mark_notification_read($1, $2);`, [
          bizAId,
          unreadSaleNotifId,
        ])
      ),
      /NOTIFICATION_NOT_FOUND_OR_FORBIDDEN/i
    );

    // Employee SELECT on public.notification_reads only exposes their own rows, never owner's
    const visibleReads = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ user_id: string }>(`SELECT user_id FROM public.notification_reads;`)
    );
    expect(visibleReads.rows.every((r) => r.user_id === EMPLOYEE_A1_ID)).toBe(true);
  });

  it('maintains 100% independent read states across multiple users in the same business', async () => {
    const getCount = async (userId: string) => {
      const res = await asAuthenticated(db, userId, (tx) =>
        tx.query<{ count: number }>(
          `SELECT public.get_unread_notifications_count($1) AS count;`,
          [bizAId]
        )
      );
      return Number(res.rows[0].count);
    };

    // Baseline unread counts:
    // Owner A & Admin A: 4 unread (sale, system, low_stock, out_of_stock)
    // Employee A1 & Employee A2: 2 unread (low_stock, out_of_stock)
    expect(await getCount(OWNER_A_ID)).toBe(4);
    expect(await getCount(ADMIN_A_ID)).toBe(4);
    expect(await getCount(EMPLOYEE_A1_ID)).toBe(2);
    expect(await getCount(EMPLOYEE_A2_ID)).toBe(2);

    // Employee A1 marks ONE operational notification as read
    await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query(`SELECT public.mark_notification_read($1, $2);`, [
        bizAId,
        unreadLowStockNotifId,
      ])
    );

    // Only Employee A1's count decreases; Owner A, Admin A, and Employee A2 are completely unaffected!
    expect(await getCount(EMPLOYEE_A1_ID)).toBe(1);
    expect(await getCount(EMPLOYEE_A2_ID)).toBe(2);
    expect(await getCount(OWNER_A_ID)).toBe(4);
    expect(await getCount(ADMIN_A_ID)).toBe(4);

    // Employee A1 marks ALL visible notifications as read
    const empMarked = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ marked: number }>(
        `SELECT public.mark_all_notifications_read($1) AS marked;`,
        [bizAId]
      )
    );
    expect(Number(empMarked.rows[0].marked)).toBe(1); // only out_of_stock remained unread
    expect(await getCount(EMPLOYEE_A1_ID)).toBe(0);
    expect(await getCount(EMPLOYEE_A2_ID)).toBe(2);
    expect(await getCount(OWNER_A_ID)).toBe(4);
    expect(await getCount(ADMIN_A_ID)).toBe(4);

    // Owner A marks ALL visible notifications as read -> Admin A & Employee A2 STILL keep their own unread states!
    const ownerMarked = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ marked: number }>(
        `SELECT public.mark_all_notifications_read($1) AS marked;`,
        [bizAId]
      )
    );
    expect(Number(ownerMarked.rows[0].marked)).toBe(4);
    expect(await getCount(OWNER_A_ID)).toBe(0);
    expect(await getCount(ADMIN_A_ID)).toBe(4);
    expect(await getCount(EMPLOYEE_A2_ID)).toBe(2);
  });

  it('enforces strict multi-tenant isolation across businesses (RLS, RPC, and composite FK)', async () => {
    // Owner B cannot SELECT Business A notifications or notification_reads
    const crossNotifs = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query(`SELECT id FROM public.notifications WHERE business_id = $1;`, [bizAId])
    );
    expect(crossNotifs.rows).toHaveLength(0);

    const crossReads = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query(`SELECT notification_id FROM public.notification_reads WHERE business_id = $1;`, [
        bizAId,
      ])
    );
    expect(crossReads.rows).toHaveLength(0);

    // All 4 RPCs reject cross-tenant business_id with FORBIDDEN_BUSINESS
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT * FROM public.get_user_notifications($1, 50, 0);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.get_unread_notifications_count($1);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.mark_notification_read($1, $2);`, [
          bizAId,
          unreadLowStockNotifId,
        ])
      ),
      /FORBIDDEN_BUSINESS/i
    );
    await expectSqlFailure(
      asAuthenticated(db, OWNER_B_ID, (tx) =>
        tx.query(`SELECT public.mark_all_notifications_read($1);`, [bizAId])
      ),
      /FORBIDDEN_BUSINESS/i
    );

    // Even at schema level, composite FK prevents mismatched (notification_id, business_id)
    await expectSqlFailure(
      db.query(
        `INSERT INTO public.notification_reads (notification_id, business_id, user_id) VALUES ($1, $2, $3);`,
        [unreadLowStockNotifId, bizBId, OWNER_B_ID]
      ),
      /foreign key constraint|notification_reads_notification_tenant_fkey/i
    );
  });

  it('computes exact server-side unread count accurately with >100 notifications (no 100-row cap)', async () => {
    // Seed 135 operational + 25 financial notifications into Business B = 160 total
    await db.query(
      `
      INSERT INTO public.notifications (business_id, user_id, type, title, message, read, created_at)
      SELECT
        $1,
        $2,
        'low_stock',
        'Alerta stock #' || gs,
        'Producto #' || gs || ' bajo mínimo.',
        false,
        now() - (gs || ' seconds')::interval
      FROM generate_series(1, 135) AS gs;
      `,
      [bizBId, OWNER_B_ID]
    );

    await db.query(
      `
      INSERT INTO public.notifications (business_id, user_id, type, title, message, read, created_at)
      SELECT
        $1,
        $2,
        'sale_completed',
        'Venta #' || gs,
        'Venta por RD$' || (gs * 500) || '.00',
        false,
        now() - (gs || ' minutes')::interval
      FROM generate_series(1, 25) AS gs;
      `,
      [bizBId, OWNER_B_ID]
    );

    // Page size 100 returns 100 rows, while server unread counter returns EXACT 160 (owner) and 135 (employee)
    const ownerPage1 = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_user_notifications($1, 100, 0);`,
        [bizBId]
      )
    );
    expect(ownerPage1.rows).toHaveLength(100);

    const ownerCountRes = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ count: number }>(
        `SELECT public.get_unread_notifications_count($1) AS count;`,
        [bizBId]
      )
    );
    expect(Number(ownerCountRes.rows[0].count)).toBe(160);

    const empCountRes = await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query<{ count: number }>(
        `SELECT public.get_unread_notifications_count($1) AS count;`,
        [bizBId]
      )
    );
    expect(Number(empCountRes.rows[0].count)).toBe(135);

    // Mark 1 operational notification read as Employee B -> count becomes 134, Owner B remains 160
    const empPage1 = await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_user_notifications($1, 100, 0);`,
        [bizBId]
      )
    );
    expect(empPage1.rows).toHaveLength(100);

    await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query(`SELECT public.mark_notification_read($1, $2);`, [
        bizBId,
        empPage1.rows[0].id,
      ])
    );

    const empCountAfterOne = await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query<{ count: number }>(
        `SELECT public.get_unread_notifications_count($1) AS count;`,
        [bizBId]
      )
    );
    expect(Number(empCountAfterOne.rows[0].count)).toBe(134);

    // Mark all read as Employee B -> marks remaining 134 (including the 35 beyond page 1!)
    const empMarkAll = await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query<{ marked: number }>(
        `SELECT public.mark_all_notifications_read($1) AS marked;`,
        [bizBId]
      )
    );
    expect(Number(empMarkAll.rows[0].marked)).toBe(134);

    const empCountFinal = await asAuthenticated(db, EMPLOYEE_B_ID, (tx) =>
      tx.query<{ count: number }>(
        `SELECT public.get_unread_notifications_count($1) AS count;`,
        [bizBId]
      )
    );
    expect(Number(empCountFinal.rows[0].count)).toBe(0);

    // Owner B STILL has exact 160 unread notifications!
    const ownerCountStill160 = await asAuthenticated(db, OWNER_B_ID, (tx) =>
      tx.query<{ count: number }>(
        `SELECT public.get_unread_notifications_count($1) AS count;`,
        [bizBId]
      )
    );
    expect(Number(ownerCountStill160.rows[0].count)).toBe(160);
  });

  it('is strictly idempotent on repeated mark_notification_read and mark_all_notifications_read calls without duplicates', async () => {
    // Employee A2 has 2 unread notifications in Business A
    for (let i = 0; i < 3; i += 1) {
      const res = await asAuthenticated(db, EMPLOYEE_A2_ID, (tx) =>
        tx.query<{ ok: boolean }>(
          `SELECT public.mark_notification_read($1, $2) AS ok;`,
          [bizAId, unreadLowStockNotifId]
        )
      );
      expect(res.rows[0].ok).toBe(true);
    }

    const dupCheck = await db.query<{ count: string }>(
      `SELECT count(*) FROM public.notification_reads WHERE notification_id = $1 AND user_id = $2;`,
      [unreadLowStockNotifId, EMPLOYEE_A2_ID]
    );
    expect(Number(dupCheck.rows[0].count)).toBe(1);

    const firstMarkAll = await asAuthenticated(db, EMPLOYEE_A2_ID, (tx) =>
      tx.query<{ marked: number }>(
        `SELECT public.mark_all_notifications_read($1) AS marked;`,
        [bizAId]
      )
    );
    expect(Number(firstMarkAll.rows[0].marked)).toBe(1);

    const secondMarkAll = await asAuthenticated(db, EMPLOYEE_A2_ID, (tx) =>
      tx.query<{ marked: number }>(
        `SELECT public.mark_all_notifications_read($1) AS marked;`,
        [bizAId]
      )
    );
    expect(Number(secondMarkAll.rows[0].marked)).toBe(0);
  });

  it('guarantees Realtime publication & RLS policies prevent leaking unauthorized notifications or read states', async () => {
    const pubTables = await db.query<{ tablename: string }>(
      `
      SELECT tablename
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename IN ('notifications', 'notification_reads')
      ORDER BY tablename;
      `
    );
    expect(pubTables.rows.map((r) => r.tablename)).toEqual([
      'notification_reads',
      'notifications',
    ]);

    // Confirm exact active policies on both tables (no legacy permissive policies remain!)
    const policies = await db.query<{
      tablename: string;
      policyname: string;
      cmd: string;
    }>(
      `
      SELECT tablename, policyname, cmd
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('notifications', 'notification_reads')
      ORDER BY tablename, policyname;
      `
    );
    expect(policies.rows).toEqual([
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
  });

  it('preserves full sales and inventory RPC workflows with zero regressions', async () => {
    // 1. Owner creates a product with stock = 3, min_stock = 2
    const prodRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ cafe_id: string; sugar_stock: number }>(
        `SELECT
           (public.create_product_with_initial_stock($1, 'Café Santo Domingo', 350, 3, 2, 'paquete', 'Abarrotes', NULL, NULL, NULL, NULL) -> 'product' ->> 'id') AS cafe_id,
           (public.create_product_with_initial_stock($1, 'Azúcar Crema', 120, 5, 2, 'lb', 'Abarrotes', NULL, NULL, NULL, NULL) -> 'product' ->> 'stock')::integer AS sugar_stock;`,
        [bizAId]
      )
    );
    const cafeId = prodRes.rows[0].cafe_id;
    expect(cafeId).toBeTruthy();
    expect(prodRes.rows[0].sugar_stock).toBe(5);

    // 2. Employee A1 completes sales for Café -> stock drops 3 -> 1 (low_stock) -> 0 (out_of_stock) + sale_completed
    const sale1Res = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ sale_id: string; total: string }>(
        `SELECT
           (res ->> 'id') AS sale_id,
           (res ->> 'total') AS total
         FROM (
           SELECT public.complete_sale($1, 'Efectivo', $2::jsonb) AS res
         ) t;`,
        [bizAId, JSON.stringify([{ productId: cafeId, quantity: 2 }])]
      )
    );
    expect(sale1Res.rows[0].sale_id).toBeTruthy();
    expect(Number(sale1Res.rows[0].total)).toBe(700);

    const sale2Res = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ sale_id: string; total: string }>(
        `SELECT
           (res ->> 'id') AS sale_id,
           (res ->> 'total') AS total
         FROM (
           SELECT public.complete_sale($1, 'Efectivo', $2::jsonb) AS res
         ) t;`,
        [bizAId, JSON.stringify([{ productId: cafeId, quantity: 1 }])]
      )
    );
    expect(sale2Res.rows[0].sale_id).toBeTruthy();
    expect(Number(sale2Res.rows[0].total)).toBe(350);

    // Verify stock deducted to 0
    const stockCheck = await db.query<{ stock: number }>(
      `SELECT stock FROM public.products WHERE id = $1;`,
      [cafeId]
    );
    expect(stockCheck.rows[0].stock).toBe(0);

    // Employee A1 sees the new low_stock & out_of_stock alerts, NOT the sale_completed financial alerts!
    const empNotifs = await asAuthenticated(db, EMPLOYEE_A1_ID, (tx) =>
      tx.query<{ type: string; title: string; read: boolean }>(
        `SELECT type, title, read FROM public.get_user_notifications($1, 20, 0);`,
        [bizAId]
      )
    );
    const empUnreadTypes = empNotifs.rows.filter((r) => !r.read).map((r) => r.type);
    expect(empUnreadTypes).toContain('low_stock');
    expect(empUnreadTypes).toContain('out_of_stock');
    expect(empUnreadTypes).not.toContain('sale_completed');

    // Owner A DOES see the new sale_completed + low_stock + out_of_stock alerts!
    const ownerNotifs = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ type: string; read: boolean }>(
        `SELECT type, read FROM public.get_user_notifications($1, 20, 0);`,
        [bizAId]
      )
    );
    const ownerUnreadTypes = ownerNotifs.rows.filter((r) => !r.read).map((r) => r.type);
    expect(ownerUnreadTypes).toContain('sale_completed');
    expect(ownerUnreadTypes).toContain('out_of_stock');

    // 3. Owner adjusts inventory back up via adjust_inventory RPC
    const adjRes = await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query<{ new_stock: number }>(
        `SELECT (public.adjust_inventory($1, $2, 'add', 10, 'Reposición') -> 'product' ->> 'stock')::integer AS new_stock;`,
        [bizAId, cafeId]
      )
    );
    expect(adjRes.rows[0].new_stock).toBe(10);
  });

  it('verifies notificationRepository uses secure RPCs and user-scoped Realtime without direct table updates', () => {
    const mapped = mapNotificationRow({
      id: 'notif-1',
      business_id: bizAId,
      user_id: OWNER_A_ID,
      type: 'low_stock',
      title: 'Stock bajo',
      message: 'Quedan 2 unidades.',
      read: true,
      read_at: '2026-12-05T10:00:00.000Z',
      created_at: '2026-12-05T09:00:00.000Z',
    });
    expect(mapped).toMatchObject({
      id: 'notif-1',
      businessId: bizAId,
      userId: OWNER_A_ID,
      type: 'low_stock',
      title: 'Stock bajo',
      description: 'Quedan 2 unidades.',
      read: true,
      readAt: '2026-12-05T10:00:00.000Z',
      createdAt: '2026-12-05T09:00:00.000Z',
    });

    const repoSource = readFileSync(
      resolve(process.cwd(), 'src/repositories/notificationRepository.ts'),
      'utf8'
    );
    expect(repoSource).toContain("rpc('get_user_notifications'");
    expect(repoSource).toContain("rpc('get_unread_notifications_count'");
    expect(repoSource).toContain("rpc('mark_notification_read'");
    expect(repoSource).toContain("rpc('mark_all_notifications_read'");
    expect(repoSource).toContain("table: 'notification_reads'");
    expect(repoSource).not.toMatch(/\.from\(\s*['"]notifications['"]\s*\)/);
  });

  it('audits all FASE 1 SECURITY DEFINER functions for pinned search_path and zero anon/PUBLIC execute', async () => {
    const res = await db.query<{
      schema_name: string;
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      anon_can_exec: boolean;
      public_can_exec: boolean;
      auth_can_exec: boolean;
    }>(`
      SELECT
        n.nspname AS schema_name,
        p.proname,
        p.prosecdef,
        p.proconfig,
        pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
        pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_exec,
        pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE (
        n.nspname = 'public'
        AND p.proname IN (
          'get_user_notifications',
          'get_unread_notifications_count',
          'mark_notification_read',
          'mark_all_notifications_read'
        )
      ) OR (
        n.nspname = 'private'
        AND p.proname = 'can_view_notification'
      )
      ORDER BY n.nspname, p.proname;
    `);

    expect(res.rows).toHaveLength(5);
    for (const fn of res.rows) {
      expect(fn.prosecdef).toBe(true);
      expect(fn.proconfig).toContain('search_path=pg_catalog, pg_temp');
      expect(fn.anon_can_exec).toBe(false);
      expect(fn.public_can_exec).toBe(false);
      expect(fn.auth_can_exec).toBe(true);
    }
  });
});
