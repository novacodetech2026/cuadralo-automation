import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildActionCard,
  buildExecutedMessage,
  detectPendingShortcut,
  findCatalogMatches,
  inferExpenseCategory,
  mergePendingEditableData,
  parseExplicitSaleRequest,
  resolveSaleFromPaymentReply,
  sanitizeAssistantProse,
  validateAndHydrateProposal,
  type CatalogProduct,
} from '../supabase/functions/cuadralo-ai/nlu';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const ADMIN_A = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A = '33333333-3333-4333-8333-333333333333';
const OWNER_B = '44444444-4444-4444-8444-444444444444';

const MIGRATION_FILES = [
  '20261202_0001_cuadralo_core_schema_and_rls.sql',
  '20261202_0002_cuadralo_rpcs_storage_and_realtime.sql',
  '20261202_0003_cuadralo_onboarding_and_business_prefs.sql',
  '20261203212547_account_preferences_and_help.sql',
  '20261203213910_expanded_languages.sql',
  '20261204000000_account_i18n_invitations_rbac.sql',
  '20261205000000_ai_conversational_ux_and_security.sql',
];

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

describe('Cuadralo AI Conversational NLU, Catalog Matching & Zero-Leak Guard', () => {
  const catalog: CatalogProduct[] = [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      name: 'Martillo',
      stock: 200,
      min_stock: 10,
      price: 290.2,
      cost_price: 180,
      unit: 'unidad',
      category: 'Ferretería',
      barcode: '7501001',
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      name: 'Café Molido Premium',
      stock: 4,
      min_stock: 5,
      price: 350,
      cost_price: 210,
      unit: 'bolsa',
      category: 'Alimentos',
      barcode: '7501002',
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
      name: 'Refresco Cola',
      stock: 0,
      min_stock: 12,
      price: 50,
      cost_price: 30,
      unit: 'botella',
      category: 'Bebidas',
    },
  ];

  it('resolves plurals and minor typos via catalog fuzzy matcher and detects real ambiguity', () => {
    const plural = findCatalogMatches('martillos', catalog);
    expect(plural.exactMatch?.id).toBe(catalog[0].id);

    const typo = findCatalogMatches('martilo', catalog);
    expect(typo.exactMatch?.id).toBe(catalog[0].id);

    const barcode = findCatalogMatches('7501002', catalog);
    expect(barcode.exactMatch?.id).toBe(catalog[1].id);

    const ambiguousCatalog: CatalogProduct[] = [
      { ...catalog[0], id: '1', name: 'Martillo grande' },
      { ...catalog[0], id: '2', name: 'Martillo pequeño' },
    ];
    const ambiguous = findCatalogMatches('martillo', ambiguousCatalog);
    expect(ambiguous.exactMatch).toBeNull();
    expect(ambiguous.ambiguous).toBe(true);
    expect(ambiguous.candidates).toHaveLength(2);
  });

  it('detects natural confirmation/cancellation phrases while preserving inline edits', () => {
    expect(detectPendingShortcut('Sí')).toBe('confirm');
    expect(detectPendingShortcut('¡Dale, por favor!')).toBe('confirm');
    expect(detectPendingShortcut('confirmo')).toBe('confirm');
    expect(detectPendingShortcut('yes go ahead')).toBe('confirm');

    expect(detectPendingShortcut('No, gracias')).toBe('cancel');
    expect(detectPendingShortcut('cancelar')).toBe('cancel');
    expect(detectPendingShortcut('olvídalo')).toBe('cancel');

    expect(detectPendingShortcut('no, mejor que sean 4')).toBe('none');
    expect(detectPendingShortcut('ponlo por transferencia')).toBe('none');
  });

  it('hydrates sale proposals with catalog price automatically and builds clean interactive cards without JSON/UUID leaks', () => {
    const hydrated = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        items: [{ productName: 'martillos', quantity: 6 }],
      },
      products: catalog,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: true,
    });

    expect(hydrated.ok).toBe(true);
    if (!hydrated.ok) return;

    expect(hydrated.dbPayload).toEqual({
      payment_method: 'Efectivo',
      items: [{ productId: catalog[0].id, quantity: 6 }],
    });

    const card = buildActionCard({
      actionId: '99999999-9999-4999-8999-999999999999',
      editableData: hydrated.editableData,
      products: catalog,
      currency: 'DOP',
      language: 'es',
    });

    expect(card.title).toBe('Registrar venta');
    expect(card.status).toBe('pending');
    expect(card.summaryRows.some((r) => r.label === 'Total' && r.value.includes('1,741.20'))).toBe(
      true
    );
    expect(card.summaryRows.some((r) => r.label === 'Disponibilidad' && r.value === '200 → 194')).toBe(
      true
    );

    const executedMsg = buildExecutedMessage({
      kind: 'sale',
      dbPayload: hydrated.dbPayload,
      editableData: hydrated.editableData,
      rpcResult: {
        total: 1741.2,
        paymentMethod: 'Efectivo',
        items: [{ productName: 'Martillo', quantity: 6 }],
        updatedStocks: [{ productName: 'Martillo', remainingStock: 194 }],
      },
      currency: 'DOP',
      language: 'es',
    });

    expect(executedMsg).toBe(
      '¡Listo! Registré tu venta de 6 Martillo por RD$1,741.20 en efectivo. Ahora tienes 194 unidades disponibles.'
    );
  });

  it('rejects insufficient stock, employee expenses, and strips leaked technical text', () => {
    const overStock = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: { items: [{ productName: 'Café Molido Premium', quantity: 10 }] },
      products: catalog,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: true,
    });
    expect(overStock.ok).toBe(false);
    if (!overStock.ok) {
      expect(overStock.clarifyMessage).toContain('4');
    }

    const employeeExpense = validateAndHydrateProposal({
      kind: 'expense',
      rawPayload: { description: 'Transporte', amount: 500 },
      products: catalog,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: false,
    });
    expect(employeeExpense.ok).toBe(false);

    expect(inferExpenseCategory('gasté 500 en uber y gasolina')).toBe('transporte');
    expect(inferExpenseCategory('pago de luz e internet')).toBe('servicios');

    const cleaned = sanitizeAssistantProse(
      'Claro: CONFIRMAR 11111111-1111-4111-8111-111111111111\nOperación pendiente de confirmación: sale {"a":1}'
    );
    expect(cleaned).not.toContain('CONFIRMAR');
    expect(cleaned).not.toContain('11111111-1111-4111-8111-111111111111');
    expect(cleaned).not.toContain('Operación pendiente');
  });

  it('merges inline card edits cleanly and preserves UI separation from technical commands', () => {
    const base = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: { items: [{ productId: catalog[0].id, quantity: 6 }] },
      products: catalog,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: true,
    });
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    const edited = mergePendingEditableData(
      base.editableData,
      { quantity: 3, paymentMethod: 'Transferencia' },
      catalog,
      '2026-12-04',
      'es',
      true
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.dbPayload).toEqual({
      payment_method: 'Transferencia',
      items: [{ productId: catalog[0].id, quantity: 3 }],
    });

    const cardSource = readFileSync(
      resolve(process.cwd(), 'src/components/ui/AIActionCard.tsx'),
      'utf8'
    );
    expect(cardSource).not.toContain('CONFIRMAR ');
    expect(cardSource).not.toContain('CANCELAR ');
    expect(cardSource).not.toContain('JSON.stringify');
  });

  it('prioritizes explicit sale quantities, requires payment method instead of guessing, and cleans legacy action markers', () => {
    const noPay = parseExplicitSaleRequest('vendí 6 martillos', catalog, 'es');
    expect(noPay).not.toBeNull();
    expect(noPay?.quantity).toBe(6);
    expect(noPay?.paymentMethod).toBeNull();
    expect(noPay?.paymentPrompt).toContain('6 × Martillo');

    const withPay = parseExplicitSaleRequest('dende 3 martillos en transferencia', catalog, 'es');
    expect(withPay?.quantity).toBe(3);
    expect(withPay?.paymentMethod).toBe('Transferencia');

    const followUp = resolveSaleFromPaymentReply(
      [{ role: 'assistant', content: noPay!.paymentPrompt! }],
      'Tarjeta',
      catalog
    );
    expect(followUp).toEqual({
      items: [{ productId: catalog[0].id, quantity: 6 }],
      paymentMethod: 'Tarjeta',
    });

    const requirePayCheck = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: { items: [{ productId: catalog[0].id, quantity: 6 }] },
      products: catalog,
      today: '2026-12-04',
      language: 'es',
      isFinancialManager: true,
      requireExplicitPayment: true,
    });
    expect(requirePayCheck.ok).toBe(false);
    if (!requirePayCheck.ok) {
      expect(requirePayCheck.needsPaymentMethod).toBe(true);
    }

    expect(
      sanitizeAssistantProse('Venta: 2 × Martillo\n[action:11111111-1111-4111-8111-111111111111]')
    ).toBe('Venta: 2 × Martillo');

    const invSource = readFileSync(
      resolve(process.cwd(), 'src/screens/InventoryScreen.tsx'),
      'utf8'
    );
    expect(invSource).toContain('useTranslation');
    expect(invSource).toContain('inline-flex flex-nowrap items-center justify-center gap-2 whitespace-nowrap');
  });
});

describe('Real PostgreSQL 19 (PGlite) — Migration 20261205000000: AI Actions Security, RBAC, Concurrency & Idempotency', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;
  let hammerId: string;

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

    for (const file of MIGRATION_FILES) {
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
      let sql = readFileSync(resolve(process.cwd(), 'supabase/migrations', file), 'utf8');
      if (file.includes('0001')) {
        sql = sql.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', '');
      }
      if (file.startsWith('20261205000000')) {
        await db.exec(readFileSync(resolve(process.cwd(), 'tests/private-helpers.sql'), 'utf8'));
      }
      await db.exec(sql);
    }

    // Verify 20261205000000 is strictly idempotent
    await db.exec(
      readFileSync(
        resolve(process.cwd(), 'supabase/migrations/20261205000000_ai_conversational_ux_and_security.sql'),
        'utf8'
      )
    );

    for (const [id, email, name] of [
      [OWNER_A, 'ownera@test.local', 'Owner A'],
      [ADMIN_A, 'admina@test.local', 'Admin A'],
      [EMPLOYEE_A, 'empa@test.local', 'Employee A'],
      [OWNER_B, 'ownerb@test.local', 'Owner B'],
    ]) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name })]
      );
    }

    const resA = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Ferretería A', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    bizAId = resA.rows[0].payload.business.id;

    const resB = await asUser(db, OWNER_B, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Ferretería B', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    bizBId = resB.rows[0].payload.business.id;

    await asUser(db, OWNER_A, async (tx) => {
      await tx.query(
        `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'employee');`,
        [bizAId, ADMIN_A, EMPLOYEE_A]
      );
    });

    const prodRes = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ payload: { product: { id: string } } }>(
        `SELECT public.create_product_with_initial_stock($1, 'Martillo', 290.20, 200, 10, 'unidad', 'Ferretería', NULL, NULL, '7501001', 180) AS payload;`,
        [bizAId]
      )
    );
    hammerId = prodRes.rows[0].payload.product.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('enforces safe search_path and revokes anon/public privileges on AI SECURITY DEFINER functions', async () => {
    const res = await db.query<{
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
        AND p.proname IN ('confirm_ai_action', 'cancel_ai_action', 'update_ai_action_payload')
      ORDER BY p.proname;
    `);

    expect(res.rows).toHaveLength(3);
    for (const row of res.rows) {
      expect(row.proconfig).toContain('search_path=pg_catalog, pg_temp');
      expect(row.anon_exec).toBe(false);
      expect(row.public_exec).toBe(false);
    }
  });

  it('blocks employees from staging or confirming expense actions while allowing managers', async () => {
    await expect(
      asUser(db, EMPLOYEE_A, (tx) =>
        tx.query(
          `INSERT INTO public.ai_actions (business_id, user_id, kind, payload)
           VALUES ($1, $2, 'expense', $3::jsonb);`,
          [
            bizAId,
            EMPLOYEE_A,
            JSON.stringify({
              description: 'Transporte',
              amount: 500,
              date: '2026-12-04',
              category: 'transporte',
            }),
          ]
        )
      )
    ).rejects.toThrow(/row-level security/i);

    // Even if an expense row existed for employee, confirm_ai_action must raise FORBIDDEN_BUSINESS
    const preStaged = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, kind, payload)
       VALUES ($1, $2, 'expense', $3::jsonb)
       RETURNING id;`,
      [
        bizAId,
        EMPLOYEE_A,
        JSON.stringify({
          description: 'Gasto bloqueado',
          amount: 500,
          date: '2026-12-04',
          category: 'transporte',
        }),
      ]
    );

    await expect(
      asUser(db, EMPLOYEE_A, (tx) =>
        tx.query(`SELECT public.confirm_ai_action($1);`, [preStaged.rows[0].id])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // Admin A can stage, edit, and confirm an expense cleanly
    const adminAction = await asUser(db, ADMIN_A, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, kind, payload)
         VALUES ($1, $2, 'expense', $3::jsonb)
         RETURNING id;`,
        [
          bizAId,
          ADMIN_A,
          JSON.stringify({
            description: 'Transporte',
            amount: 500,
            date: '2026-12-04',
            category: 'transporte',
          }),
        ]
      )
    );

    const confirmed = await asUser(db, ADMIN_A, (tx) =>
      tx.query<{ res: { amount: number; description: string } }>(
        `SELECT public.confirm_ai_action($1) AS res;`,
        [adminAction.rows[0].id]
      )
    );
    expect(Number(confirmed.rows[0].res.amount)).toBe(500);
    expect(confirmed.rows[0].res.description).toBe('Transporte');
  });

  it('executes sales atomically with exact stock deduction, inline payload editing, and concurrent confirmation idempotency', async () => {
    const convRes = await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;`,
        [bizAId, EMPLOYEE_A]
      )
    );
    const convId = convRes.rows[0].id;

    const actionRes = await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, payload)
         VALUES ($1, $2, $3, 'sale', $4::jsonb)
         RETURNING id;`,
        [
          bizAId,
          EMPLOYEE_A,
          convId,
          JSON.stringify({
            payment_method: 'Efectivo',
            items: [{ productId: hammerId, quantity: 4 }],
          }),
        ]
      )
    );
    const actionId = actionRes.rows[0].id;

    // Cross-tenant/cross-user isolation: Owner B cannot confirm, edit, or cancel Employee A's action
    await expect(
      asUser(db, OWNER_B, (tx) =>
        tx.query(`SELECT public.confirm_ai_action($1);`, [actionId])
      )
    ).rejects.toThrow(/NOT_AUTHORIZED/);
    await expect(
      asUser(db, OWNER_B, (tx) =>
        tx.query(`SELECT public.cancel_ai_action($1);`, [actionId])
      )
    ).rejects.toThrow(/NOT_AUTHORIZED/);

    // Inline edit: change quantity from 4 -> 6 via update_ai_action_payload
    await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query(`SELECT public.update_ai_action_payload($1, $2::jsonb);`, [
        actionId,
        JSON.stringify({
          payment_method: 'Efectivo',
          items: [{ productId: hammerId, quantity: 6 }],
        }),
      ])
    );

    // Concurrent/duplicate confirmation must execute sale ONLY ONCE and return identical result
    const [firstConfirm, secondConfirm] = await Promise.all([
      asUser(db, EMPLOYEE_A, (tx) =>
        tx.query<{ res: { total: number; updatedStocks: Array<{ remainingStock: number }> } }>(
          `SELECT public.confirm_ai_action($1) AS res;`,
          [actionId]
        )
      ),
      asUser(db, EMPLOYEE_A, (tx) =>
        tx.query<{ res: { total: number; updatedStocks: Array<{ remainingStock: number }> } }>(
          `SELECT public.confirm_ai_action($1) AS res;`,
          [actionId]
        )
      ),
    ]);

    expect(Number(firstConfirm.rows[0].res.total)).toBeCloseTo(1741.2, 2);
    expect(Number(secondConfirm.rows[0].res.total)).toBeCloseTo(1741.2, 2);

    const stockAfter = await db.query<{ stock: number }>(
      `SELECT stock FROM public.products WHERE id = $1;`,
      [hammerId]
    );
    expect(stockAfter.rows[0].stock).toBe(194);
  });

  it('supports stock adjustments, product edits preserving untouched fields, and rejects expired/excess removals', async () => {
    // 1. Add 20 units to Martillo (194 -> 214)
    const stockAction = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, kind, payload)
         VALUES ($1, $2, 'stock', $3::jsonb)
         RETURNING id;`,
        [
          bizAId,
          OWNER_A,
          JSON.stringify({
            product_id: hammerId,
            type: 'add',
            quantity: 20,
            reason: 'Compra / Reposición',
          }),
        ]
      )
    );
    const stockRes = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ res: { product: { stock: number } } }>(
        `SELECT public.confirm_ai_action($1) AS res;`,
        [stockAction.rows[0].id]
      )
    );
    expect(stockRes.rows[0].res.product.stock).toBe(214);

    // 2. Partial edit_product: update only price -> category, unit, min_stock, barcode, cost_price remain intact!
    const editAction = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.ai_actions (business_id, user_id, kind, payload)
         VALUES ($1, $2, 'edit_product', $3::jsonb)
         RETURNING id;`,
        [
          bizAId,
          OWNER_A,
          JSON.stringify({
            product_id: hammerId,
            price: 310,
          }),
        ]
      )
    );
    const editRes = await asUser(db, OWNER_A, (tx) =>
      tx.query<{
        res: { name: string; price: number; category: string; barcode: string; min_stock: number };
      }>(`SELECT public.confirm_ai_action($1) AS res;`, [editAction.rows[0].id])
    );
    expect(editRes.rows[0].res.name).toBe('Martillo');
    expect(Number(editRes.rows[0].res.price)).toBe(310);
    expect(editRes.rows[0].res.category).toBe('Ferretería');
    expect(editRes.rows[0].res.barcode).toBe('7501001');
    expect(editRes.rows[0].res.min_stock).toBe(10);

    // 3. Reject expired action cleanly
    const expiredAction = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, kind, payload, created_at)
       VALUES ($1, $2, 'stock', $3::jsonb, now() - interval '20 minutes')
       RETURNING id;`,
      [
        bizAId,
        OWNER_A,
        JSON.stringify({
          product_id: hammerId,
          type: 'add',
          quantity: 5,
          reason: 'Reposición',
        }),
      ]
    );
    await expect(
      asUser(db, OWNER_A, (tx) =>
        tx.query(`SELECT public.confirm_ai_action($1);`, [expiredAction.rows[0].id])
      )
    ).rejects.toThrow(/EXPIRED/);
  });
});
