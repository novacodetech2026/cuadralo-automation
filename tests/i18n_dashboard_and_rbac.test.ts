import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { changeAppLanguage, languages, resources, type AccountLanguage } from '../src/i18n';
import {
  configureFormatting,
  formatBusinessDate,
  formatCurrency,
  getCurrencyPrefix,
  getTimeGreeting,
} from '../src/utils/format';
import {
  buildFinancialReportCsv,
  buildRecentActivityFeed,
  computeRevenueVsExpensesSeries,
  computeTrendPercentage,
  escapeCsvCell,
  getDashboardPeriodBounds,
} from '../src/utils/reports';
import type { Expense, InventoryMovement, Product, Sale } from '../src/types/cuadralo';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_ID = '33333333-3333-4333-8333-333333333333';
const INVITED_USER_ID = '44444444-4444-4444-8444-444444444444';
const INVITED_ADMIN_ID = '55555555-5555-4555-8555-555555555555';
const SOLE_OWNER_ID = '66666666-6666-4666-8666-666666666666';

const MIGRATION_FILES = [
  '20261202_0001_cuadralo_core_schema_and_rls.sql',
  '20261202_0002_cuadralo_rpcs_storage_and_realtime.sql',
  '20261202_0003_cuadralo_onboarding_and_business_prefs.sql',
  '20261203212547_account_preferences_and_help.sql',
  '20261203213910_expanded_languages.sql',
  '20261204000000_account_i18n_invitations_rbac.sql',
];

function collectLeafKeyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) {
    const paths: string[] = [];
    value.forEach((item, index) => {
      paths.push(...collectLeafKeyPaths(item, `${prefix}[${index}]`));
    });
    return paths;
  }
  if (value && typeof value === 'object') {
    const paths: string[] = [];
    for (const [k, v] of Object.entries(value)) {
      const next = prefix ? `${prefix}.${k}` : k;
      paths.push(...collectLeafKeyPaths(v, next));
    }
    return paths;
  }
  return [prefix];
}

function getValueAtPath(obj: unknown, path: string): unknown {
  const segments = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let cursor: unknown = obj;
  for (const seg of segments) {
    if (cursor === null || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[seg];
  }
  return cursor;
}

async function asUser<T>(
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

describe('i18n Completeness Across 8 Languages', () => {
  it('ensures all 8 dictionaries share 100% key parity with non-empty strings', () => {
    const expectedCodes: AccountLanguage[] = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];
    expect(languages.map((l) => l.code)).toEqual(expectedCodes);

    const referencePaths = collectLeafKeyPaths(resources.es.translation).sort();
    expect(referencePaths.length).toBeGreaterThan(200);

    for (const code of expectedCodes) {
      const dict = resources[code].translation;
      const paths = collectLeafKeyPaths(dict).sort();
      expect(paths).toEqual(referencePaths);

      for (const path of paths) {
        const val = getValueAtPath(dict, path);
        expect(typeof val).toBe('string');
        expect((val as string).trim().length).toBeGreaterThan(0);
      }

      expect(dict.dashboard.tabAnalytics.trim().length).toBeGreaterThan(0);
      expect(dict.dashboard.tabAi).toBe('Cuadralo AI');
      expect(dict.dashboard.showMore.trim().length).toBeGreaterThan(0);
      expect(dict.dashboard.showLess.trim().length).toBeGreaterThan(0);
      expect(dict.ai.thinking.trim().length).toBeGreaterThan(0);
    }
  });

  it('implements mobile-first Home segmented tabs, 2x2 KPI grid, non-truncated quick actions, and native mobile AI chat without altering desktop layout', () => {
    const homeSource = readFileSync(
      resolve(process.cwd(), 'src/screens/HomeScreen.tsx'),
      'utf8'
    );
    const aiCardSource = readFileSync(
      resolve(process.cwd(), 'src/components/ui/AIInsightCard.tsx'),
      'utf8'
    );
    const quickActionSource = readFileSync(
      resolve(process.cwd(), 'src/components/ui/QuickAction.tsx'),
      'utf8'
    );

    expect(homeSource).toContain("t('dashboard.tabAnalytics')");
    expect(homeSource).toContain("t('dashboard.tabAi')");
    // Performance Bar: strict 2x2 unified card across mobile and desktop (never 4 horizontal columns).
    const perfBarSource = readFileSync(
      resolve(process.cwd(), 'src/components/dashboard/PerformanceBar.tsx'),
      'utf8'
    );
    expect(homeSource).toContain('<PerformanceBar');
    expect(perfBarSource).toContain('@container/perf');
    expect(perfBarSource).toContain('grid grid-cols-2');
    expect(perfBarSource).not.toContain('grid-cols-4');
    expect(perfBarSource).toContain('grid-rows-subgrid');
    expect(homeSource).toContain("canViewFinancials ? 'grid-cols-3' : 'grid-cols-2'");
    expect(homeSource).toContain('order-4 lg:order-5');
    expect(homeSource).toContain('order-5 lg:order-4');
    expect(homeSource).toContain('mobileFullHeight={isAiMobile}');
    expect(aiCardSource).toContain('overscroll-contain');
    expect(aiCardSource).toContain("t('ai.thinking')");
    expect(quickActionSource).toContain('mobileTile');
  });
});

describe('Currency, Timezone & Executive Dashboard Metrics Invariants', () => {
  it('changes locale formatting across languages without altering or converting business currency', async () => {
    configureFormatting({
      currency: 'USD',
      timezone: 'America/New_York',
      showCurrencyCode: false,
    });

    await changeAppLanguage('en');
    expect(formatCurrency(1250.5, 'USD', 'en', false)).toBe('$1,250.50');
    expect(getCurrencyPrefix('USD', false)).toBe('$');
    expect(getCurrencyPrefix('USD', true)).toBe('USD');
    expect(formatCurrency(1250.5, 'USD', 'en', true)).toBe('USD 1,250.50');

    await changeAppLanguage('es');
    expect(formatCurrency(1250.5, 'USD', 'es', false)).toContain('$');
    expect(formatCurrency(1250.5, 'USD', 'es', false)).not.toContain('RD$');
    expect(formatCurrency(1250.5, 'DOP', 'en', false)).toContain('RD$');
    expect(formatCurrency(1250.5, 'EUR', 'fr', false)).toContain('€');

    const morningDate = new Date('2026-12-03T14:00:00Z'); // 09:00 AM in America/New_York
    await changeAppLanguage('en');
    expect(getTimeGreeting(morningDate, 'America/New_York')).toBe('Good morning');
    await changeAppLanguage('fr');
    expect(getTimeGreeting(morningDate, 'America/New_York')).toBe('Bonjour');
    expect(formatBusinessDate(morningDate, 'America/New_York', 'fr').toLowerCase()).toContain(
      'décembre'
    );
    // Sentence case in Spanish: only the weekday's first letter is capitalised.
    const dec8 = new Date('2026-12-08T17:00:00Z');
    expect(formatBusinessDate(dec8, 'America/New_York', 'es')).toBe('Martes, 8 de diciembre de 2026');
    expect(formatBusinessDate(dec8, 'America/New_York', 'de')).toBe('Dienstag, 8. Dezember 2026');

    await changeAppLanguage('es');
  });

  it('computes honest percentage trends (null when prior <= 0) and period bounds accurately', () => {
    expect(computeTrendPercentage(500, 0)).toBeNull();
    expect(computeTrendPercentage(500, -100)).toBeNull();
    expect(computeTrendPercentage(150, 100)).toBe(50);
    expect(computeTrendPercentage(75, 100)).toBe(-25);

    const ref = new Date('2026-12-03T16:00:00Z');
    const todayBounds = getDashboardPeriodBounds('hoy', undefined, ref, 'America/Santo_Domingo');
    expect(todayBounds.current).toEqual({ startKey: '2026-12-03', endKey: '2026-12-03' });
    expect(todayBounds.previous).toEqual({ startKey: '2026-12-02', endKey: '2026-12-02' });

    const sevenDayBounds = getDashboardPeriodBounds('7d', undefined, ref, 'America/Santo_Domingo');
    expect(sevenDayBounds.current).toEqual({ startKey: '2026-12-03'.replace('03', '27').replace('12', '11'), endKey: '2026-12-03' });

    const customBounds = getDashboardPeriodBounds(
      'custom',
      { startDate: '2026-12-05', endDate: '2026-12-01' }, // reversed order normalized
      ref,
      'America/Santo_Domingo'
    );
    expect(customBounds.current).toEqual({ startKey: '2026-12-01', endKey: '2026-12-05' });
    expect(customBounds.previous).toEqual({ startKey: '2026-11-26', endKey: '2026-11-30' });
  });

  it('builds revenue/expenses series and hides financial items from employee activity feed', () => {
    const sales: Sale[] = [
      {
        id: 's1',
        total: 300,
        paymentMethod: 'Efectivo',
        itemCount: 2,
        items: [{ productId: 'p1', productName: 'Café', unitPrice: 150, quantity: 2, lineTotal: 300 }],
        createdAt: '2026-12-03T15:00:00Z',
      },
    ];
    const expenses: Expense[] = [
      {
        id: 'e1',
        amount: 120,
        description: 'Hielo',
        category: 'compras',
        date: '2026-12-03',
        createdAt: '2026-12-03T16:00:00Z',
        updatedAt: '2026-12-03T16:00:00Z',
      },
    ];
    const products: Product[] = [
      { id: 'p1', name: 'Café', price: 150, stock: 10, minStock: 3, createdAt: '2026-12-03T12:00:00Z' },
    ];
    const movements: InventoryMovement[] = [
      {
        id: 'm1',
        productId: 'p1',
        type: 'add',
        quantity: 10,
        previousStock: 0,
        newStock: 10,
        reason: 'Compra / Reposición',
        source: 'adjustment',
        createdAt: '2026-12-03T12:30:00Z',
      },
    ];

    const series = computeRevenueVsExpensesSeries(
      sales,
      expenses,
      { startKey: '2026-12-01', endKey: '2026-12-03' },
      '7d',
      'America/Santo_Domingo'
    );
    expect(series).toHaveLength(3);
    expect(series[2].revenue).toBe(300);
    expect(series[2].expenses).toBe(120);

    const managerFeed = buildRecentActivityFeed({
      sales,
      expenses,
      products,
      movements,
      includeFinancials: true,
    });
    expect(managerFeed.some((item) => item.kind === 'sale')).toBe(true);
    expect(managerFeed.some((item) => item.kind === 'expense')).toBe(true);

    const employeeFeed = buildRecentActivityFeed({
      sales,
      expenses,
      products,
      movements,
      includeFinancials: false,
    });
    expect(employeeFeed.some((item) => item.kind === 'sale')).toBe(false);
    expect(employeeFeed.some((item) => item.kind === 'expense')).toBe(false);
    expect(employeeFeed.some((item) => item.kind === 'stock_add')).toBe(true);
  });
});

describe('Real PostgreSQL (PGlite) — Migration 20261204000000: Invitations, RBAC, Per-User i18n, Ownership Transfer & Account Deletion', () => {
  let db: PGlite;
  let sharedBizId: string;
  let soleBizId: string;
  let employeeProdId: string;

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
        SELECT pg_catalog.jsonb_build_object(
          'sub', pg_catalog.current_setting('request.jwt.claim.sub', true),
          'email', COALESCE(
            (SELECT u.email FROM auth.users u WHERE u.id = NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid),
            ''
          )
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

    for (const file of MIGRATION_FILES) {
      let sql = readFileSync(resolve(process.cwd(), 'supabase/migrations', file), 'utf8');
      sql = sql.replace(
        'CREATE EXTENSION IF NOT EXISTS pgcrypto;',
        '-- pgcrypto skipped in PGlite'
      );
      await db.exec(sql);
    }

    // Re-run latest migration to confirm idempotency
    await db.exec(
      readFileSync(
        resolve(process.cwd(), 'supabase/migrations', MIGRATION_FILES[MIGRATION_FILES.length - 1]),
        'utf8'
      )
    );

    const seedUsers: Array<[string, string, string, string]> = [
      [OWNER_ID, 'owner@cuadralo.test', 'Laura Owner', 'es'],
      [ADMIN_ID, 'admin@cuadralo.test', 'Carlos Admin', 'en'],
      [EMPLOYEE_ID, 'emp@cuadralo.test', 'Maria Emp', 'fr'],
      [INVITED_USER_ID, 'newemp@cuadralo.test', 'Pedro Invited', 'ht'],
      [INVITED_ADMIN_ID, 'newadmin@cuadralo.test', 'Sofia Invited', 'pt'],
      [SOLE_OWNER_ID, 'sole@cuadralo.test', 'Sole Owner', 'de'],
    ];

    for (const [id, email, name, lang] of seedUsers) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name, language: lang })]
      );
    }

    // Create shared business via OWNER_ID
    const createdShared = await asUser(db, OWNER_ID, async (tx) => {
      const res = await tx.query<{ upsert_onboarding_business: { business: { id: string } } }>(
        `SELECT public.upsert_onboarding_business(NULL, 'Colmado Central', 'colmado', 'República Dominicana', 'DOP', 'America/Santo_Domingo', ARRAY['ventas'], 'Laura Owner');`
      );
      return res.rows[0].upsert_onboarding_business.business.id;
    });
    sharedBizId = createdShared;

    // Create sole-owner business via SOLE_OWNER_ID
    soleBizId = await asUser(db, SOLE_OWNER_ID, async (tx) => {
      const res = await tx.query<{ upsert_onboarding_business: { business: { id: string } } }>(
        `SELECT public.upsert_onboarding_business(NULL, 'Solo Store', 'otro', 'Alemania', 'EUR', 'Europe/Berlin', ARRAY['ventas'], 'Sole Owner');`
      );
      return res.rows[0].upsert_onboarding_business.business.id;
    });

    // Owner adds ADMIN_ID as admin and EMPLOYEE_ID as employee
    await asUser(db, OWNER_ID, async (tx) => {
      await tx.query(
        `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'employee');`,
        [sharedBizId, ADMIN_ID, EMPLOYEE_ID]
      );
    });

    // Owner creates a product and records a sale + expense
    employeeProdId = await asUser(db, OWNER_ID, async (tx) => {
      const prodRes = await tx.query<{ create_product_with_initial_stock: { product: { id: string } } }>(
        `SELECT public.create_product_with_initial_stock($1, 'Café Molido', 250, 20, 5, 'Unidad', 'Bebidas', NULL, NULL, NULL, NULL);`,
        [sharedBizId]
      );
      const pid = prodRes.rows[0].create_product_with_initial_stock.product.id;

      await tx.query(
        `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb);`,
        [sharedBizId, JSON.stringify([{ productId: pid, quantity: 2 }])]
      );

      await tx.query(
        `INSERT INTO public.expenses (business_id, amount, description, category, date) VALUES ($1, 400, 'Compra azúcar', 'compras', '2026-12-03');`,
        [sharedBizId]
      );
      return pid;
    });
  });

  afterAll(async () => {
    await db.close();
  });

  it('persists individual per-user language, notification, and display preferences cleanly', async () => {
    const ownerProfile = await asUser(db, OWNER_ID, async (tx) => {
      await tx.query(
        `UPDATE public.profiles SET language = 'nl', notification_preference = false, display_preferences = '{"compactMode":true,"showCurrencyCode":true}'::jsonb WHERE id = $1;`,
        [OWNER_ID]
      );
      const r = await tx.query<{
        language: string;
        notification_preference: boolean;
        display_preferences: Record<string, boolean>;
      }>(`SELECT language, notification_preference, display_preferences FROM public.profiles WHERE id = $1;`, [OWNER_ID]);
      return r.rows[0];
    });

    expect(ownerProfile.language).toBe('nl');
    expect(ownerProfile.notification_preference).toBe(false);
    expect(ownerProfile.display_preferences).toEqual({
      compactMode: true,
      showCurrencyCode: true,
    });

    // Employee language remains 'fr' completely unaffected by owner preference change
    const empProfile = await asUser(db, EMPLOYEE_ID, async (tx) => {
      const r = await tx.query<{ language: string }>(
        `SELECT language FROM public.profiles WHERE id = $1;`,
        [EMPLOYEE_ID]
      );
      return r.rows[0];
    });
    expect(empProfile.language).toBe('fr');

    // Reset owner language to 'es'
    await asUser(db, OWNER_ID, async (tx) => {
      await tx.query(`UPDATE public.profiles SET language = 'es' WHERE id = $1;`, [OWNER_ID]);
    });
  });

  it('enforces role separation on email invitations, resend, cancel, accept, and team directory', async () => {
    // Employee cannot view team directory or invite anyone
    await expect(
      asUser(db, EMPLOYEE_ID, (tx) =>
        tx.query(`SELECT public.list_business_team($1);`, [sharedBizId])
      )
    ).rejects.toThrow('FORBIDDEN_BUSINESS');

    await expect(
      asUser(db, EMPLOYEE_ID, (tx) =>
        tx.query(`SELECT public.invite_business_member($1, 'x@test.com', 'employee');`, [sharedBizId])
      )
    ).rejects.toThrow('FORBIDDEN_BUSINESS');

    // Admin CANNOT invite another admin (OWNER_REQUIRED_FOR_ADMIN)
    await expect(
      asUser(db, ADMIN_ID, (tx) =>
        tx.query(`SELECT public.invite_business_member($1, 'newadmin@cuadralo.test', 'admin');`, [sharedBizId])
      )
    ).rejects.toThrow('OWNER_REQUIRED_FOR_ADMIN');

    // Admin CAN invite an employee
    const empInvite = await asUser(db, ADMIN_ID, async (tx) => {
      const r = await tx.query<{ invite_business_member: { id: string; email: string; role: string } }>(
        `SELECT public.invite_business_member($1, 'NEWEMP@CUADRALO.TEST', 'employee');`,
        [sharedBizId]
      );
      return r.rows[0].invite_business_member;
    });
    expect(empInvite.email).toBe('newemp@cuadralo.test');
    expect(empInvite.role).toBe('employee');

    // Owner invites an admin
    const adminInvite = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{ invite_business_member: { id: string; role: string } }>(
        `SELECT public.invite_business_member($1, 'newadmin@cuadralo.test', 'admin');`,
        [sharedBizId]
      );
      return r.rows[0].invite_business_member;
    });
    expect(adminInvite.role).toBe('admin');

    // Admin cannot resend or cancel an owner's admin invitation
    await expect(
      asUser(db, ADMIN_ID, (tx) =>
        tx.query(`SELECT public.resend_business_invitation($1);`, [adminInvite.id])
      )
    ).rejects.toThrow('OWNER_REQUIRED_FOR_ADMIN');

    await expect(
      asUser(db, ADMIN_ID, (tx) =>
        tx.query(`SELECT public.cancel_business_invitation($1);`, [adminInvite.id])
      )
    ).rejects.toThrow('OWNER_REQUIRED_FOR_ADMIN');

    // Owner cancels adminInvite
    const cancelled = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{ cancel_business_invitation: { status: string } }>(
        `SELECT public.cancel_business_invitation($1);`,
        [adminInvite.id]
      );
      return r.rows[0].cancel_business_invitation;
    });
    expect(cancelled.status).toBe('cancelled');

    // Invited user logs in and calls accept_pending_invitations -> auto-joins as employee
    const accepted = await asUser(db, INVITED_USER_ID, async (tx) => {
      const r = await tx.query<{ accept_pending_invitations: { acceptedCount: number } }>(
        `SELECT public.accept_pending_invitations();`
      );
      return r.rows[0].accept_pending_invitations;
    });
    expect(accepted.acceptedCount).toBe(1);

    // list_business_team returns member metadata including newly joined INVITED_USER_ID
    const teamPayload = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{
        list_business_team: {
          members: Array<{ userId: string; email: string; role: string }>;
          invitations: unknown[];
        };
      }>(`SELECT public.list_business_team($1);`, [sharedBizId]);
      return r.rows[0].list_business_team;
    });
    expect(teamPayload.members.some((m) => m.userId === INVITED_USER_ID && m.role === 'employee')).toBe(
      true
    );
    expect(teamPayload.invitations).toHaveLength(0);
  });

  it('enforces RLS blocking employees from reading sales, sale_items, and expenses while allowing POS checkout', async () => {
    const empFinancialCheck = await asUser(db, EMPLOYEE_ID, async (tx) => {
      const salesRows = await tx.query(`SELECT id FROM public.sales WHERE business_id = $1;`, [
        sharedBizId,
      ]);
      const saleItemRows = await tx.query(`SELECT id FROM public.sale_items;`);
      const expenseRows = await tx.query(`SELECT id FROM public.expenses WHERE business_id = $1;`, [
        sharedBizId,
      ]);
      // Employee can view products and ring up a sale at POS
      const prodRows = await tx.query(`SELECT id FROM public.products WHERE business_id = $1;`, [
        sharedBizId,
      ]);
      const posSale = await tx.query(
        `SELECT public.complete_sale($1, 'Tarjeta', $2::jsonb);`,
        [sharedBizId, JSON.stringify([{ productId: employeeProdId, quantity: 1 }])]
      );
      return {
        salesCount: salesRows.rows.length,
        saleItemsCount: saleItemRows.rows.length,
        expensesCount: expenseRows.rows.length,
        productsCount: prodRows.rows.length,
        posSaleOk: posSale.rows.length === 1,
      };
    });

    expect(empFinancialCheck.salesCount).toBe(0);
    expect(empFinancialCheck.saleItemsCount).toBe(0);
    expect(empFinancialCheck.expensesCount).toBe(0);
    expect(empFinancialCheck.productsCount).toBeGreaterThan(0);
    expect(empFinancialCheck.posSaleOk).toBe(true);

    // Employee cannot insert expenses
    await expect(
      asUser(db, EMPLOYEE_ID, (tx) =>
        tx.query(
          `INSERT INTO public.expenses (business_id, amount, description, category, date) VALUES ($1, 100, 'Hack', 'otros', '2026-12-03');`,
          [sharedBizId]
        )
      )
    ).rejects.toThrow();

    // Admin CAN read sales and expenses
    const adminSalesCount = await asUser(db, ADMIN_ID, async (tx) => {
      const res = await tx.query(`SELECT id FROM public.sales WHERE business_id = $1;`, [
        sharedBizId,
      ]);
      return res.rows.length;
    });
    expect(adminSalesCount).toBe(2);
  });

  it('transfers business ownership atomically and checks account deletion safeguards', async () => {
    // Owner of shared business is blocked from deleting account while other members remain
    const ownerEligibility = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{
        get_account_deletion_eligibility: {
          canDelete: boolean;
          blockingBusinesses: Array<{ id: string; otherMembersCount: number }>;
        };
      }>(`SELECT public.get_account_deletion_eligibility();`);
      return r.rows[0].get_account_deletion_eligibility;
    });
    expect(ownerEligibility.canDelete).toBe(false);
    expect(ownerEligibility.blockingBusinesses[0].id).toBe(sharedBizId);
    expect(ownerEligibility.blockingBusinesses[0].otherMembersCount).toBeGreaterThan(0);

    // Privileged deletion guard also throws OWNER_HAS_OTHER_MEMBERS
    await expect(
      db.query(`SELECT private.prepare_account_deletion($1);`, [OWNER_ID])
    ).rejects.toThrow('OWNER_HAS_OTHER_MEMBERS');

    // Find ADMIN_ID membership id and transfer ownership from OWNER_ID -> ADMIN_ID
    const adminMembershipId = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT id FROM public.business_members WHERE business_id = $1 AND user_id = $2;`,
        [sharedBizId, ADMIN_ID]
      );
      return r.rows[0].id;
    });

    // Non-owner cannot transfer ownership
    await expect(
      asUser(db, EMPLOYEE_ID, (tx) =>
        tx.query(`SELECT public.transfer_business_ownership($1, $2);`, [
          sharedBizId,
          adminMembershipId,
        ])
      )
    ).rejects.toThrow('OWNER_REQUIRED');

    const transferRes = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{
        transfer_business_ownership: { ok: boolean; newOwnerUserId: string };
      }>(`SELECT public.transfer_business_ownership($1, $2);`, [
        sharedBizId,
        adminMembershipId,
      ]);
      return r.rows[0].transfer_business_ownership;
    });
    expect(transferRes.ok).toBe(true);
    expect(transferRes.newOwnerUserId).toBe(ADMIN_ID);

    // Now former OWNER_ID is an admin, so OWNER_ID IS eligible to delete their own account without destroying sharedBizId
    const postTransferEligibility = await asUser(db, OWNER_ID, async (tx) => {
      const r = await tx.query<{ get_account_deletion_eligibility: { canDelete: boolean } }>(
        `SELECT public.get_account_deletion_eligibility();`
      );
      return r.rows[0].get_account_deletion_eligibility;
    });
    expect(postTransferEligibility.canDelete).toBe(true);

    // Sole owner CAN delete account; cascade deletes soleBizId cleanly
    const soleEligibility = await asUser(db, SOLE_OWNER_ID, async (tx) => {
      const r = await tx.query<{ get_account_deletion_eligibility: { canDelete: boolean } }>(
        `SELECT public.get_account_deletion_eligibility();`
      );
      return r.rows[0].get_account_deletion_eligibility;
    });
    expect(soleEligibility.canDelete).toBe(true);

    const soleDeleteRes = await db.query<{
      prepare_account_deletion: { ok: boolean; deletedBusinessIds: string[] };
    }>(`SELECT private.prepare_account_deletion($1);`, [SOLE_OWNER_ID]);
    expect(soleDeleteRes.rows[0].prepare_account_deletion.ok).toBe(true);
    expect(soleDeleteRes.rows[0].prepare_account_deletion.deletedBusinessIds).toContain(soleBizId);

    const remainingSoleBiz = await db.query(`SELECT id FROM public.businesses WHERE id = $1;`, [
      soleBizId,
    ]);
    expect(remainingSoleBiz.rows).toHaveLength(0);
  });
});

describe('Financial Report CSV Export', () => {
  it('neutralizes CSV formula injection and properly quotes special characters', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(125.5)).toBe('125.5');
    expect(escapeCsvCell(-40)).toBe('-40');
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('+CMD|calc')).toBe("'+CMD|calc");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('\tmalicious')).toBe("'\tmalicious");
    expect(escapeCsvCell('Café, "Especial"')).toBe('"Café, ""Especial"""');
    expect(escapeCsvCell('Línea 1\nLínea 2')).toBe('"Línea 1\nLínea 2"');
  });

  it('builds structured financial CSV across non-empty and empty periods and verifies 8-locale export keys', async () => {
    const expectedCodes: AccountLanguage[] = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];
    for (const code of expectedCodes) {
      const rep = resources[code].translation.reports;
      expect(rep.exportBtn.trim().length).toBeGreaterThan(0);
      expect(rep.exportSectionHeader.trim().length).toBeGreaterThan(0);
      expect(rep.exportMetricHeader.trim().length).toBeGreaterThan(0);
      expect(rep.exportDetailHeader.trim().length).toBeGreaterThan(0);
      expect(rep.exportAmountHeader.trim().length).toBeGreaterThan(0);
      expect(rep.exportPeriodLabel.trim().length).toBeGreaterThan(0);
      expect(rep.exportBusinessLabel.trim().length).toBeGreaterThan(0);
      expect(rep.exportDateHeader.trim().length).toBeGreaterThan(0);
      expect(rep.exportCategoryHeader.trim().length).toBeGreaterThan(0);
      expect(rep.exportNoteHeader.trim().length).toBeGreaterThan(0);
    }

    await changeAppLanguage('es');
    const csv = buildFinancialReportCsv({
      businessName: 'Colmado, "La Esquina"',
      period: 'hoy',
      periodLabel: 'Hoy',
      currency: 'DOP',
      summary: {
        period: 'hoy',
        salesTotal: 500,
        expensesTotal: 150,
        estimatedResult: 350,
        salesCount: 1,
        expensesCount: 1,
        averageTicket: 500,
      },
      paymentBreakdown: [
        { method: 'Efectivo', total: 500, count: 1, percentage: 100 },
        { method: 'Transferencia', total: 0, count: 0, percentage: 0 },
        { method: 'Tarjeta', total: 0, count: 0, percentage: 0 },
      ],
      topProducts: [
        { productId: 'p1', productName: 'Café Molido', unitsSold: 2, revenue: 500 },
      ],
      periodSales: [
        {
          id: 's1',
          subtotal: 500,
          total: 500,
          paymentMethod: 'Efectivo',
          itemCount: 2,
          items: [
            { productId: 'p1', productName: 'Café Molido', unitPrice: 250, quantity: 2, lineTotal: 500 },
          ],
          createdAt: '2026-12-03T15:00:00Z',
        },
      ],
      periodExpenses: [
        {
          id: 'e1',
          amount: 150,
          description: 'Hielo y agua',
          category: 'compras',
          date: '2026-12-03',
          note: '=SUM(A1:A2)',
          createdAt: '2026-12-03T16:00:00Z',
          updatedAt: '2026-12-03T16:00:00Z',
        },
      ],
      timezone: 'America/Santo_Domingo',
    });

    expect(csv).toContain('"Colmado, ""La Esquina"""');
    expect(csv).toContain('Café Molido');
    expect(csv).toContain('Hielo y agua');
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('500');
    expect(csv).toContain('150');
    expect(csv).toContain('350');

    const emptyCsv = buildFinancialReportCsv({
      businessName: 'Tienda Vacía',
      period: 'semana',
      periodLabel: 'Semana',
      currency: 'USD',
      summary: {
        period: 'semana',
        salesTotal: 0,
        expensesTotal: 0,
        estimatedResult: 0,
        salesCount: 0,
        expensesCount: 0,
        averageTicket: 0,
      },
      paymentBreakdown: [],
      topProducts: [],
      periodSales: [],
      periodExpenses: [],
      timezone: 'UTC',
    });
    expect(emptyCsv).toContain('Tienda Vacía');
    expect(emptyCsv).toContain('USD');
  });
});

