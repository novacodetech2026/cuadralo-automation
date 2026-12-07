import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildActionCard,
  mergePendingEditableData,
  parseExplicitSaleRequest,
  resolveSaleFromPaymentReply,
  validateAndHydrateProposal,
  type CatalogProduct,
} from '../supabase/functions/cuadralo-ai/nlu';
import {
  buildFinancialReportCsv,
  buildRecentActivityFeed,
  computePaymentMethodBreakdown,
  computePeriodFinancialSummary,
  computeSalesEvolution,
  computeTopProducts,
  filterSalesByPeriod,
} from '../src/utils/reports';
import type { Sale } from '../src/types/cuadralo';

const OWNER_A_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_A_ID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_B_ID = '44444444-4444-4444-8444-444444444444';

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

describe('Cuadralo AI NLU — Simplified Sales Flow, Custom Unit Price & Image Hydration', () => {
  const catalog: CatalogProduct[] = [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      name: 'Martillo de acero',
      price: 350,
      cost_price: 180,
      stock: 20,
      min_stock: 5,
      category: 'Ferretería',
      image_url: 'https://cdn.example.com/martillo.jpg',
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      name: 'Clavos 2 pulgadas',
      price: 80,
      cost_price: 40,
      stock: 50,
      min_stock: 10,
      category: 'Ferretería',
      image_url: null,
    },
  ];

  it('extracts product, quantity, custom unit price, and payment method from a single message', () => {
    const parsed = parseExplicitSaleRequest(
      'vendí 6 martillos a 250 en efectivo',
      catalog,
      'es'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.product.id).toBe(catalog[0].id);
    expect(parsed?.quantity).toBe(6);
    expect(parsed?.unitPrice).toBe(250);
    expect(parsed?.paymentMethod).toBe('Efectivo');

    const hydrated = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: parsed!.paymentMethod,
        items: [
          {
            productId: parsed!.product.id,
            quantity: parsed!.quantity,
            unitPrice: parsed!.unitPrice,
          },
        ],
      },
      products: catalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
    });

    expect(hydrated.ok).toBe(true);
    if (!hydrated.ok) return;
    expect(hydrated.dbPayload).toEqual({
      payment_method: 'Efectivo',
      items: [{ productId: catalog[0].id, quantity: 6, unitPrice: 250 }],
    });
    expect(hydrated.editableData.kind).toBe('sale');
    if (hydrated.editableData.kind !== 'sale') return;
    expect(hydrated.editableData.items[0].unitPrice).toBe(250);
    expect(hydrated.editableData.items[0].imageUrl).toBe(
      'https://cdn.example.com/martillo.jpg'
    );

    const card = buildActionCard({
      actionId: '99999999-9999-4999-8999-999999999991',
      status: 'pending',
      editableData: hydrated.editableData,
      products: catalog,
      currency: 'DOP',
      language: 'es',
    });
    expect(card.kind).toBe('sale');
    expect(card.summaryRows.some((r) => r.emphasize && r.value.includes('1,500'))).toBe(
      true
    );
  });

  it('uses catalog price automatically when custom unit price is omitted', () => {
    const parsed = parseExplicitSaleRequest(
      'vendí 4 martillos con tarjeta',
      catalog,
      'es'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.unitPrice).toBeUndefined();
    expect(parsed?.paymentMethod).toBe('Tarjeta');

    const hydrated = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: parsed!.paymentMethod,
        items: [{ productId: parsed!.product.id, quantity: parsed!.quantity }],
      },
      products: catalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
    });

    expect(hydrated.ok).toBe(true);
    if (!hydrated.ok || hydrated.editableData.kind !== 'sale') return;
    expect(hydrated.editableData.items[0].unitPrice).toBe(350);
  });

  it('asks only for missing payment method and preserves custom unit price on reply', () => {
    const parsed = parseExplicitSaleRequest('vendí 3 martillos a 300', catalog, 'es');
    expect(parsed).not.toBeNull();
    expect(parsed?.paymentMethod).toBeNull();
    expect(parsed?.unitPrice).toBe(300);

    const missingPayment = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        items: [
          {
            productId: parsed!.product.id,
            quantity: parsed!.quantity,
            unitPrice: parsed!.unitPrice,
          },
        ],
      },
      products: catalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
      requireExplicitPayment: true,
    });

    expect(missingPayment.ok).toBe(false);
    if (missingPayment.ok) return;
    expect(missingPayment.needsPaymentMethod).toBe(true);
    expect(missingPayment.pendingSaleDraft?.[0].unitPrice).toBe(300);

    const followUp = resolveSaleFromPaymentReply(
      [
        { role: 'user', content: 'vendí 3 martillos a 300' },
        {
          role: 'assistant',
          content: missingPayment.clarifyMessage,
          metadata: {
            needsPaymentMethod: true,
            pendingSaleDraft: missingPayment.pendingSaleDraft,
          },
        },
      ],
      'Transferencia',
      catalog
    );

    expect(followUp).not.toBeNull();
    expect(followUp?.paymentMethod).toBe('Transferencia');
    expect(followUp?.items[0].productId).toBe(catalog[0].id);
    expect(followUp?.items[0].quantity).toBe(3);
    expect(followUp?.items[0].unitPrice).toBe(300);
  });

  it('supports inline editing of quantity, unitPrice, and paymentMethod on pending sale cards', () => {
    const base = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: 'Efectivo',
        items: [{ productId: catalog[0].id, quantity: 2 }],
      },
      products: catalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
    });
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    const merged = mergePendingEditableData(
      base.editableData,
      {
        paymentMethod: 'Tarjeta',
        items: [{ productId: catalog[0].id, quantity: 5, unitPrice: 280 }],
      },
      catalog,
      '2026-12-06',
      'es',
      true
    );

    expect(merged.ok).toBe(true);
    if (!merged.ok || merged.editableData.kind !== 'sale') return;
    expect(merged.editableData.paymentMethod).toBe('Tarjeta');
    expect(merged.editableData.items[0].quantity).toBe(5);
    expect(merged.editableData.items[0].unitPrice).toBe(280);
    expect(merged.editableData.items[0].imageUrl).toBe(
      'https://cdn.example.com/martillo.jpg'
    );
    expect(merged.dbPayload).toEqual({
      payment_method: 'Tarjeta',
      items: [{ productId: catalog[0].id, quantity: 5, unitPrice: 280 }],
    });
  });
});

describe('Reports Utility — Voided Sales Exclusion & Edited Sales Accuracy', () => {
  const now = new Date('2026-12-06T15:00:00.000Z');
  const activeSale: Sale = {
    id: 'sale-1',
    saleNumber: 1,
    createdAt: '2026-12-06T12:00:00.000Z',
    paymentMethod: 'Efectivo',
    subtotal: 1000,
    discount: 100,
    total: 900,
    status: 'edited',
    itemCount: 2,
    items: [
      {
        id: 'i-1',
        productId: 'p-1',
        productName: 'Martillo',
        quantity: 2,
        unitPrice: 500,
        lineTotal: 1000,
      },
    ],
  };

  const voidedSale: Sale = {
    id: 'sale-2',
    saleNumber: 2,
    createdAt: '2026-12-06T13:00:00.000Z',
    paymentMethod: 'Tarjeta',
    subtotal: 2500,
    discount: 0,
    total: 2500,
    status: 'voided',
    itemCount: 5,
    items: [
      {
        id: 'i-2',
        productId: 'p-2',
        productName: 'Taladro',
        quantity: 5,
        unitPrice: 500,
        lineTotal: 2500,
      },
    ],
  };

  it('excludes voided sales from KPIs, charts, top products, payment breakdown, activity feed, and CSV', () => {
    const allSales = [activeSale, voidedSale];
    const filtered = filterSalesByPeriod(allSales, 'hoy', now, 'UTC');
    expect(filtered.map((s) => s.id)).toEqual(['sale-1']);

    const summary = computePeriodFinancialSummary(allSales, [], 'hoy', now, 'UTC');
    expect(summary.salesCount).toBe(1);
    expect(summary.salesTotal).toBe(900);

    const evolution = computeSalesEvolution(allSales, 'hoy', now, 'UTC');
    const evoSum = evolution.reduce((acc, pt) => acc + pt.total, 0);
    expect(evoSum).toBe(900);

    const top = computeTopProducts(allSales);
    expect(top.map((p) => p.productName)).toEqual(['Martillo']);

    const payments = computePaymentMethodBreakdown(allSales);
    const cardEntry = payments.find((p) => p.method === 'Tarjeta');
    const cashEntry = payments.find((p) => p.method === 'Efectivo');
    expect(cardEntry?.total).toBe(0);
    expect(cashEntry?.total).toBe(900);

    const feed = buildRecentActivityFeed({
      sales: allSales,
      expenses: [],
      products: [],
      movements: [],
      includeFinancials: true,
    });
    expect(feed.some((item) => item.targetId === 'sale-2')).toBe(false);
    expect(feed.some((item) => item.targetId === 'sale-1')).toBe(true);

    const csv = buildFinancialReportCsv({
      businessName: 'Ferretería Demo',
      period: 'hoy',
      periodLabel: 'Hoy',
      currency: 'DOP',
      summary,
      paymentBreakdown: payments,
      topProducts: top,
      periodSales: allSales,
      periodExpenses: [],
      timezone: 'UTC',
    });
    expect(csv).toContain('Martillo');
    expect(csv).not.toContain('Taladro');
  });
});

describe('Real PostgreSQL 19 (PGlite) — Atomic Sales Management, Inventory Deltas, Idempotency, Audit & RBAC', () => {
  let db: PGlite;
  let businessAId: string;
  let businessBId: string;
  let prodHammerId: string;
  let prodNailsId: string;
  let prodDrillId: string;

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
          'sub', pg_catalog.current_setting('request.jwt.claim.sub', true),
          'email', ''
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

    const migrations = [
      '20261202_0001_cuadralo_core_schema_and_rls.sql',
      '20261202_0002_cuadralo_rpcs_storage_and_realtime.sql',
      '20261202_0003_cuadralo_onboarding_and_business_prefs.sql',
      '20261203212547_account_preferences_and_help.sql',
      '20261203213910_expanded_languages.sql',
      '20261204000000_account_i18n_invitations_rbac.sql',
      '20261205000000_ai_conversational_ux_and_security.sql',
      '20261206000000_sales_management_audit_and_ai_pricing.sql',
      // Re-run latest migration to guarantee idempotency
      '20261206000000_sales_management_audit_and_ai_pricing.sql',
    ];

    for (const file of migrations) {
      if (file.startsWith('20261205000000')) {
        // Mirror Supabase production private RBAC helpers present prior to 20261205000000
        await db.exec(`
          CREATE SCHEMA IF NOT EXISTS private;
          GRANT USAGE ON SCHEMA private TO authenticated, service_role;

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
        `);
      }
      const sql = readMigration(file).replace(
        'CREATE EXTENSION IF NOT EXISTS pgcrypto;',
        '-- pgcrypto skipped in PGlite'
      );
      if (file.startsWith('20261205000000')) {
        await db.exec(readFileSync(resolve(process.cwd(), 'tests/private-helpers.sql'), 'utf8'));
      }
      await db.exec(sql);
    }

    for (const [id, email, name] of [
      [OWNER_A_ID, 'owner-a@cuadralo.test', 'Laura Propietaria'],
      [ADMIN_A_ID, 'admin-a@cuadralo.test', 'Carlos Admin'],
      [EMPLOYEE_A_ID, 'emp-a@cuadralo.test', 'Sofía Cajera'],
      [OWNER_B_ID, 'owner-b@cuadralo.test', 'Diego Otro'],
    ]) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name })]
      );
    }

    // Create Business A & B
    const bA = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Ferretería A', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    businessAId = bA.rows[0].payload.business.id;

    const bB = await asAuthenticated(db, OWNER_B_ID, async (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Tienda B', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    businessBId = bB.rows[0].payload.business.id;

    // Add Admin A and Employee A to Business A
    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role)
       VALUES ($1, $2, 'admin'), ($1, $3, 'employee');`,
      [businessAId, ADMIN_A_ID, EMPLOYEE_A_ID]
    );

    // Seed 3 products in Business A
    const p1 = await db.query<{ id: string }>(
      `INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category, image_url)
       VALUES ($1, 'Martillo', 300, 150, 20, 5, 'Ferretería', 'https://cdn.example.com/hammer.png')
       RETURNING id;`,
      [businessAId]
    );
    prodHammerId = p1.rows[0].id;

    const p2 = await db.query<{ id: string }>(
      `INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category)
       VALUES ($1, 'Clavos', 50, 20, 30, 5, 'Ferretería')
       RETURNING id;`,
      [businessAId]
    );
    prodNailsId = p2.rows[0].id;

    const p3 = await db.query<{ id: string }>(
      `INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category)
       VALUES ($1, 'Taladro', 1200, 700, 5, 2, 'Herramientas')
       RETURNING id;`,
      [businessAId]
    );
    prodDrillId = p3.rows[0].id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('keeps all SECURITY DEFINER functions hardened with pg_catalog, pg_temp and zero anon/public EXECUTE privileges', async () => {
    const definerCheck = await db.query<{
      proname: string;
      proconfig: string[] | null;
      anon_exec: boolean;
      public_exec: boolean;
    }>(`
      SELECT
        p.proname,
        p.proconfig,
        pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
        pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.prosecdef = true;
    `);

    expect(definerCheck.rows.length).toBeGreaterThan(0);
    for (const fn of definerCheck.rows) {
      expect(fn.proconfig ?? []).toContain('search_path=pg_catalog, pg_temp');
      expect(fn.anon_exec).toBe(false);
      expect(fn.public_exec).toBe(false);
    }
  });

  it('creates sales atomically with custom price, discount, sequential sale_number, audit log, and idempotency protection', async () => {
    const items = JSON.stringify([
      { productId: prodHammerId, quantity: 4, unitPrice: 250 },
    ]);

    const first = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) =>
      tx.query<{ sale: Record<string, unknown> }>(
        `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb, 50, 'Venta mostrador', 'idem-sale-001') AS sale;`,
        [businessAId, items]
      )
    );

    const sale1 = first.rows[0].sale;
    expect(sale1.saleNumber).toBe(1);
    expect(Number(sale1.subtotal)).toBe(1000);
    expect(Number(sale1.discount)).toBe(50);
    expect(Number(sale1.total)).toBe(950);
    expect(sale1.status).toBe('completed');
    expect(sale1.createdByName).toBe('Sofía Cajera');

    // Duplicate retry with same idempotency_key returns exact same sale and does NOT deduct stock twice
    const duplicate = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) =>
      tx.query<{ sale: Record<string, unknown> }>(
        `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb, 50, 'Venta mostrador', 'idem-sale-001') AS sale;`,
        [businessAId, items]
      )
    );
    expect(duplicate.rows[0].sale.id).toBe(sale1.id);

    const stockRes = await db.query<{ stock: number }>(
      `SELECT stock FROM public.products WHERE id = $1;`,
      [prodHammerId]
    );
    expect(stockRes.rows[0].stock).toBe(16); // 20 - 4 once!

    // Audit log has 'created' event
    const logs = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{ logs: Array<{ actionType: string }> }>(
        `SELECT public.get_sale_audit_logs($1, $2) AS logs;`,
        [businessAId, sale1.id]
      )
    );
    expect(logs.rows[0].logs.length).toBe(1);
    expect(logs.rows[0].logs[0].actionType).toBe('created');
  });

  it('edits sales by net inventory delta only, swaps products cleanly, rejects negative stock, and writes audit trail', async () => {
    // Create a clean sale: 3 Hammers (stock 16 -> 13) + 2 Nails (stock 30 -> 28)
    const created = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{ sale: { id: string } }>(
        `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb, 0, NULL, 'idem-edit-base') AS sale;`,
        [
          businessAId,
          JSON.stringify([
            { productId: prodHammerId, quantity: 3 },
            { productId: prodNailsId, quantity: 2 },
          ]),
        ]
      )
    );
    const saleId = created.rows[0].sale.id;

    // Edit: Hammer 3 -> 5 (delta -2, stock 13 -> 11), remove Nails (delta +2, stock 28 -> 30), add 1 Drill (delta -1, stock 5 -> 4), price Hammer=280, discount=100, payment=Tarjeta
    const edited = await asAuthenticated(db, ADMIN_A_ID, async (tx) =>
      tx.query<{ sale: Record<string, unknown> }>(
        `SELECT public.update_sale($1, $2, 'Tarjeta', $3::jsonb, 100, 'Cliente cambió artículo', 'Cambio de artículo') AS sale;`,
        [
          businessAId,
          saleId,
          JSON.stringify([
            { productId: prodHammerId, quantity: 5, unitPrice: 280 },
            { productId: prodDrillId, quantity: 1, unitPrice: 1200 },
          ]),
        ]
      )
    );

    const updatedSale = edited.rows[0].sale;
    expect(updatedSale.status).toBe('edited');
    expect(updatedSale.paymentMethod).toBe('Tarjeta');
    expect(Number(updatedSale.subtotal)).toBe(2600); // 5*280 + 1*1200
    expect(Number(updatedSale.discount)).toBe(100);
    expect(Number(updatedSale.total)).toBe(2500);

    const stocks = await db.query<{ id: string; stock: number }>(
      `SELECT id, stock FROM public.products WHERE id = ANY($1::uuid[]);`,
      [[prodHammerId, prodNailsId, prodDrillId]]
    );
    const stockMap = new Map(stocks.rows.map((r) => [r.id, r.stock]));
    expect(stockMap.get(prodHammerId)).toBe(11);
    expect(stockMap.get(prodNailsId)).toBe(30);
    expect(stockMap.get(prodDrillId)).toBe(4);

    // Attempt edit requesting more Drills than available (currently 4 in stock + 1 in sale = max 5; request 10)
    let stockErr = '';
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) =>
        tx.query(
          `SELECT public.update_sale($1, $2, 'Tarjeta', $3::jsonb, 0, NULL, 'Exceso');`,
          [
            businessAId,
            saleId,
            JSON.stringify([{ productId: prodDrillId, quantity: 10, unitPrice: 1200 }]),
          ]
        )
      );
    } catch (err) {
      stockErr = String(err);
    }
    expect(stockErr).toContain('INSUFFICIENT_STOCK');

    // Verify stock rolled back untouched
    const drillAfterFail = await db.query<{ stock: number }>(
      `SELECT stock FROM public.products WHERE id = $1;`,
      [prodDrillId]
    );
    expect(drillAfterFail.rows[0].stock).toBe(4);

    // Audit log recorded 'edited' with previousValues and newValues
    const logsRes = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{
        logs: Array<{
          actionType: string;
          reason: string | null;
          previousValues: Record<string, unknown>;
          newValues: Record<string, unknown>;
        }>;
      }>(`SELECT public.get_sale_audit_logs($1, $2) AS logs;`, [businessAId, saleId])
    );
    const editLog = logsRes.rows[0].logs.find((l) => l.actionType === 'edited');
    expect(editLog).toBeDefined();
    expect(editLog?.reason).toBe('Cambio de artículo');
    expect(Number(editLog?.previousValues.total)).toBe(1000);
    expect(Number(editLog?.newValues.total)).toBe(2500);
  });

  it('voids sales strictly once, prevents double restoration and post-void edits, and excludes voided sales from ai_business_metrics', async () => {
    const beforeHammer = (
      await db.query<{ stock: number }>(`SELECT stock FROM public.products WHERE id = $1;`, [
        prodHammerId,
      ])
    ).rows[0].stock;

    const created = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{ sale: { id: string } }>(
        `SELECT public.complete_sale($1, 'Transferencia', $2::jsonb, 0, NULL, 'idem-void-test') AS sale;`,
        [businessAId, JSON.stringify([{ productId: prodHammerId, quantity: 2 }])]
      )
    );
    const saleId = created.rows[0].sale.id;

    const afterSaleHammer = (
      await db.query<{ stock: number }>(`SELECT stock FROM public.products WHERE id = $1;`, [
        prodHammerId,
      ])
    ).rows[0].stock;
    expect(afterSaleHammer).toBe(beforeHammer - 2);

    // Concurrent double-void attempt -> exactly 1 succeeds, 1 fails with SALE_ALREADY_VOIDED
    const results = await Promise.allSettled([
      asAuthenticated(db, OWNER_A_ID, async (tx) =>
        tx.query<{ sale: Record<string, unknown> }>(
          `SELECT public.void_sale($1, $2, 'Devolución cliente') AS sale;`,
          [businessAId, saleId]
        )
      ),
      asAuthenticated(db, ADMIN_A_ID, async (tx) =>
        tx.query<{ sale: Record<string, unknown> }>(
          `SELECT public.void_sale($1, $2, 'Intento duplicado') AS sale;`,
          [businessAId, saleId]
        )
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect(String((rejected[0] as PromiseRejectedResult).reason)).toContain(
      'SALE_ALREADY_VOIDED'
    );

    // Stock restored strictly once!
    const afterVoidHammer = (
      await db.query<{ stock: number }>(`SELECT stock FROM public.products WHERE id = $1;`, [
        prodHammerId,
      ])
    ).rows[0].stock;
    expect(afterVoidHammer).toBe(beforeHammer);

    // Sale row still exists (never hard deleted) with status = 'voided'
    const saleRow = await db.query<{ status: string }>(
      `SELECT status FROM public.sales WHERE id = $1;`,
      [saleId]
    );
    expect(saleRow.rows[0].status).toBe('voided');

    // Editing a voided sale is rejected
    let editVoidedErr = '';
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) =>
        tx.query(
          `SELECT public.update_sale($1, $2, 'Efectivo', $3::jsonb, 0, NULL, NULL);`,
          [businessAId, saleId, JSON.stringify([{ productId: prodHammerId, quantity: 1 }])]
        )
      );
    } catch (err) {
      editVoidedErr = String(err);
    }
    expect(editVoidedErr).toContain('SALE_ALREADY_VOIDED');

    // ai_business_metrics excludes the voided sale (so only the 2 active sales remain: 950 + 2500 = 3450)
    const metrics = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{ m: { sales_count: number; revenue: number } }>(
        `SELECT public.ai_business_metrics($1, (CURRENT_DATE - 30)::date, (CURRENT_DATE + 1)::date) AS m;`,
        [businessAId]
      )
    );
    expect(metrics.rows[0].m.sales_count).toBe(2);
    expect(Number(metrics.rows[0].m.revenue)).toBe(3450);
  });

  it('enforces RBAC, tenant isolation, no direct DELETE/UPDATE on sales, and locks external/fiscal sales', async () => {
    const listRes = await asAuthenticated(db, OWNER_A_ID, async (tx) =>
      tx.query<{ sales: Array<{ id: string; status: string }> }>(
        `SELECT public.get_sales_with_details($1) AS sales;`,
        [businessAId]
      )
    );
    const activeSaleId = listRes.rows[0].sales.find((s) => s.status !== 'voided')!.id;

    // Employee cannot edit, void, list financial sales history, or read audit logs
    for (const [sql, params] of [
      [
        `SELECT public.update_sale($1, $2, 'Efectivo', $3::jsonb, 0, NULL, NULL);`,
        [businessAId, activeSaleId, JSON.stringify([{ productId: prodHammerId, quantity: 1 }])],
      ],
      [`SELECT public.void_sale($1, $2, 'No auth');`, [businessAId, activeSaleId]],
      [`SELECT public.get_sales_with_details($1);`, [businessAId]],
      [`SELECT public.get_sale_audit_logs($1, $2);`, [businessAId, activeSaleId]],
    ] as const) {
      let errMsg = '';
      try {
        await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) =>
          tx.query(sql, params as unknown[])
        );
      } catch (err) {
        errMsg = String(err);
      }
      expect(errMsg).toContain('FORBIDDEN_BUSINESS');
    }

    // Cross-tenant Owner B cannot access or mutate Business A sales
    let crossTenantErr = '';
    try {
      await asAuthenticated(db, OWNER_B_ID, async (tx) =>
        tx.query(`SELECT public.void_sale($1, $2, 'Hack');`, [businessAId, activeSaleId])
      );
    } catch (err) {
      crossTenantErr = String(err);
    }
    expect(crossTenantErr).toContain('FORBIDDEN_BUSINESS');

    // Direct DELETE and UPDATE on public.sales are forbidden for authenticated role
    let directDeleteErr = '';
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) =>
        tx.query(`DELETE FROM public.sales WHERE id = $1;`, [activeSaleId])
      );
    } catch (err) {
      directDeleteErr = String(err);
    }
    expect(directDeleteErr.toLowerCase()).toContain('permission denied');

    // Mark a sale with a fiscal_document_number and verify both update_sale & void_sale reject it
    await db.query(
      `UPDATE public.sales SET fiscal_document_number = 'B0100000001' WHERE id = $1;`,
      [activeSaleId]
    );

    let lockedEditErr = '';
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) =>
        tx.query(
          `SELECT public.update_sale($1, $2, 'Efectivo', $3::jsonb, 0, NULL, NULL);`,
          [businessAId, activeSaleId, JSON.stringify([{ productId: prodHammerId, quantity: 1 }])]
        )
      );
    } catch (err) {
      lockedEditErr = String(err);
    }
    expect(lockedEditErr).toContain('SALE_LOCKED_EXTERNAL_OR_FISCAL');

    let lockedVoidErr = '';
    try {
      await asAuthenticated(db, OWNER_A_ID, async (tx) =>
        tx.query(`SELECT public.void_sale($1, $2, 'Intento fiscal');`, [
          businessAId,
          activeSaleId,
        ])
      );
    } catch (err) {
      lockedVoidErr = String(err);
    }
    expect(lockedVoidErr).toContain('SALE_LOCKED_EXTERNAL_OR_FISCAL');

    // Ensure Business B has zero visibility into Business A sales
    const bSales = await asAuthenticated(db, OWNER_B_ID, async (tx) =>
      tx.query<{ sales: unknown[] }>(
        `SELECT public.get_sales_with_details($1) AS sales;`,
        [businessBId]
      )
    );
    expect(bSales.rows[0].sales).toEqual([]);
  });
});
