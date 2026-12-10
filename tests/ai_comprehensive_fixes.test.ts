import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildActionCard,
  detectPendingShortcut,
  findCatalogMatches,
  mergePendingEditableData,
  normalizeImportMonetaryValue,
  sanitizeAssistantProse,
  validateAndHydrateProposal,
  type CatalogProduct,
} from '../supabase/functions/cuadralo-ai/nlu';
import {
  detectMessageLanguage,
  tAi,
  type SupportedLang,
} from '../supabase/functions/cuadralo-ai/i18n';
import {
  buildLegacyBlobMessages,
  buildStructuredConversationMessages,
  createEmptyMemory,
  estimateApproxTokens,
  mergeConversationMemory,
  parseConversationMemory,
  resolveAnaphoricProductFromMemory,
} from '../supabase/functions/cuadralo-ai/memory';

const OWNER_A_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const ADMIN_A_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
const EMPLOYEE_A_ID = 'cccccccc-3333-4333-8333-333333333333';
const OWNER_B_ID = 'dddddddd-4444-4444-8444-444444444444';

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

// ─────────────────────────────────────────────────────────────────────────────
// 1. UNIT TESTS: H1 (Fuzzy Search), H2 (Memory), H6 (Partial Edit Diff),
//    H7 (8-Language i18n), H8 (Natural Shortcuts vs Edits), H9 (RBAC), H10 (History Benchmark)
// ─────────────────────────────────────────────────────────────────────────────
describe('Cuadralo AI — Unit & Architecture Tests (H1, H2, H6, H7, H8, H9, H10)', () => {
  const sampleCatalog: CatalogProduct[] = [
    {
      id: '10000000-0000-4000-8000-000000000001',
      name: 'Martillo de Acero',
      price: 350,
      stock: 20,
      min_stock: 5,
      unit: 'unidad',
      category: 'Ferretería',
      barcode: '7501234567890',
      sku: 'MRT-001',
    },
    {
      id: '10000000-0000-4000-8000-000000000002',
      name: 'Cemento Gris 42.5kg',
      price: 520,
      stock: 40,
      min_stock: 10,
      unit: 'funda',
      category: 'Construcción',
      barcode: '7509998887776',
      sku: 'CEM-42',
    },
    {
      id: '10000000-0000-4000-8000-000000000003',
      name: 'Pintura Blanca Mate',
      price: 980,
      stock: 8,
      min_stock: 3,
      unit: 'galón',
      category: 'Pinturas',
      sku: 'PNT-BL-M',
    },
    {
      id: '10000000-0000-4000-8000-000000000004',
      name: 'Pintura Blanca Satinada',
      price: 1120,
      stock: 6,
      min_stock: 3,
      unit: 'galón',
      category: 'Pinturas',
      sku: 'PNT-BL-S',
    },
    {
      id: '10000000-0000-4000-8000-000000000005',
      name: 'Café Molido Orgánico',
      price: 280,
      stock: 15,
      min_stock: 4,
      unit: 'bolsa',
      category: 'Alimentos',
      sku: 'CAF-ORG',
    },
  ];

  it('H1: matches singular/plural, typos, accents, partial names, SKU, barcode, and flags ambiguity cleanly', () => {
    // Singular / plural / typo
    expect(findCatalogMatches('martillo', sampleCatalog).exactMatch?.id).toBe(sampleCatalog[0].id);
    expect(findCatalogMatches('martillos', sampleCatalog).exactMatch?.id).toBe(sampleCatalog[0].id);
    expect(findCatalogMatches('martilo', sampleCatalog).exactMatch?.id).toBe(sampleCatalog[0].id);

    // Accents & case insensitivity
    expect(findCatalogMatches('CAFE MOLIDO', sampleCatalog).exactMatch?.id).toBe(sampleCatalog[4].id);

    // SKU & Barcode exact matches
    expect(findCatalogMatches('MRT-001', sampleCatalog).exactMatch?.id).toBe(sampleCatalog[0].id);
    expect(findCatalogMatches('7509998887776', sampleCatalog).exactMatch?.id).toBe(sampleCatalog[1].id);

    // Ambiguous query MUST NOT arbitrarily pick one product
    const ambig = findCatalogMatches('pintura blanca', sampleCatalog);
    expect(ambig.exactMatch).toBeNull();
    expect(ambig.ambiguous).toBe(true);
    expect(ambig.candidates.length).toBe(2);
  });

  it('H2: resolves structured conversation memory and anaphoric references without scraping sanitized prose', () => {
    let mem = createEmptyMemory();
    mem = mergeConversationMemory(mem, {
      addProducts: [
        { id: sampleCatalog[0].id, name: sampleCatalog[0].name, sku: sampleCatalog[0].sku },
        { id: sampleCatalog[1].id, name: sampleCatalog[1].name, sku: sampleCatalog[1].sku },
      ],
      activeProduct: {
        id: sampleCatalog[0].id,
        name: sampleCatalog[0].name,
        sku: sampleCatalog[0].sku,
        lastSeenAt: new Date().toISOString(),
      },
      preferredLanguage: 'es',
    });

    const roundTripped = parseConversationMemory(JSON.parse(JSON.stringify(mem)));
    expect(roundTripped.activeProduct?.id).toBe(sampleCatalog[0].id);
    expect(roundTripped.recentProducts.length).toBe(2);

    // Anaphoric resolution across languages
    expect(resolveAnaphoricProductFromMemory('¿y cuánto cuesta?', roundTripped)?.id).toBe(
      sampleCatalog[0].id
    );
    expect(resolveAnaphoricProductFromMemory('cámbiale el precio a 400', roundTripped)?.id).toBe(
      sampleCatalog[0].id
    );
    expect(resolveAnaphoricProductFromMemory('agrega 20 más', roundTripped)?.id).toBe(
      sampleCatalog[0].id
    );
    expect(resolveAnaphoricProductFromMemory('elimina ese producto', roundTripped)?.id).toBe(
      sampleCatalog[0].id
    );
    expect(resolveAnaphoricProductFromMemory('how much does it cost?', roundTripped)?.id).toBe(
      sampleCatalog[0].id
    );
    // Ordinal selection ("el segundo")
    expect(resolveAnaphoricProductFromMemory('el segundo', roundTripped)?.id).toBe(
      sampleCatalog[1].id
    );
  });

  it('H6: partial edit_product preserves untouched fields and generates visual before -> after diff rows', () => {
    const res = validateAndHydrateProposal({
      kind: 'edit_product',
      rawPayload: {
        product_id: sampleCatalog[0].id,
        price: 420,
      },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'admin',
      currency: 'DOP',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Only product_id + price in dbPayload! Untouched fields omitted/preserved
    expect(res.dbPayload.product_id).toBe(sampleCatalog[0].id);
    expect(res.dbPayload.price).toBe(420);
    expect(res.dbPayload.category).toBeUndefined();
    expect(res.dbPayload.barcode).toBeUndefined();

    const card = buildActionCard({
      actionId: '20000000-0000-4000-8000-000000000001',
      editableData: res.editableData,
      products: sampleCatalog,
      currency: 'DOP',
      language: 'es',
      status: 'pending',
    });

    const priceRow = card.summaryRows.find((r) => r.beforeValue && r.afterValue);
    expect(priceRow).toBeDefined();
    expect(priceRow?.beforeValue).toContain('350');
    expect(priceRow?.afterValue).toContain('420');
  });

  it('H7: full 8-language localization (es, en, pt, fr, it, de, nl, ht) with language auto-detection', () => {
    const langs: SupportedLang[] = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];
    for (const l of langs) {
      expect(tAi(l, 'prompt.confirmAction').length).toBeGreaterThan(5);
      expect(tAi(l, 'error.forbiddenOwner').length).toBeGreaterThan(5);
      expect(tAi(l, 'card.archive.title').length).toBeGreaterThan(3);
      expect(tAi(l, 'card.restore.title').length).toBeGreaterThan(3);
    }

    expect(detectMessageLanguage('I sold 5 hammers in cash', 'es')).toBe('en');
    expect(detectMessageLanguage('Vendi 3 martelos em dinheiro', 'es')).toBe('pt');
    expect(detectMessageLanguage('Combien coûte ce produit en espèces?', 'es')).toBe('fr');
    expect(detectMessageLanguage('Quanto costa questo prodotto in contanti?', 'es')).toBe('it');
    expect(detectMessageLanguage('Wie viel kostet das Produkt mit Bargeld?', 'es')).toBe('de');
    expect(detectMessageLanguage('Hoeveel kost dit product contant?', 'es')).toBe('nl');
    expect(detectMessageLanguage('Mwen vann 3 pwodwi ak lajan kach', 'es')).toBe('ht');
  });

  it('H8: distinguishes natural confirmations/cancellations across 8 languages from parameter edits', () => {
    // Confirmations across all 8 languages
    for (const phrase of ['sí', 'dale', 'confirmar', 'yes', 'go ahead', 'sim', 'oui', 'sì', 'ja', 'dakò']) {
      expect(detectPendingShortcut(phrase)).toBe('confirm');
    }
    // Cancellations across all 8 languages
    for (const phrase of ['cancelar', 'no', 'cancel', 'nevermind', 'annuler', 'annulla', 'abbrechen', 'annuleer', 'anile']) {
      expect(detectPendingShortcut(phrase)).toBe('cancel');
    }
    // Modifications MUST return 'none' (NEVER mistakenly confirm or cancel!)
    for (const mod of [
      'sí, pero cambia la cantidad a 10',
      'mejor ponlo a 250',
      'ok pero por tarjeta',
      'yes, actually make it 5 by card',
      'no, mejor 8 unidades',
      'sí, pon el precio en 300',
    ]) {
      expect(detectPendingShortcut(mod)).toBe('none');
    }
  });

  it('H9: validates role permissions (employee blocked from stock, expense, edits, archive, and price overrides; admin blocked from archive/restore)', () => {
    // Employee blocked from stock adjustment (fixes H9 regression)
    const empStock = validateAndHydrateProposal({
      kind: 'stock',
      rawPayload: { product_id: sampleCatalog[0].id, type: 'add', quantity: 5, reason: 'Compra' },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: false,
      callerRole: 'employee',
    });
    expect(empStock.ok).toBe(false);

    // Employee blocked from price override in sale
    const empOverride = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: 'Efectivo',
        items: [{ productId: sampleCatalog[0].id, quantity: 2, unitPrice: 100 }],
      },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: false,
      callerRole: 'employee',
    });
    expect(empOverride.ok).toBe(false);

    // Employee allowed to sell at catalog price
    const empSaleOk = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: 'Efectivo',
        items: [{ productId: sampleCatalog[0].id, quantity: 2 }],
      },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: false,
      callerRole: 'employee',
    });
    expect(empSaleOk.ok).toBe(true);

    // Admin blocked from archive_product & restore_product
    const adminArchive = validateAndHydrateProposal({
      kind: 'archive_product',
      rawPayload: { product_id: sampleCatalog[0].id },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'admin',
    });
    expect(adminArchive.ok).toBe(false);

    // Owner allowed to stage archive_product (with requiresOwnerPin=true)
    const ownerArchive = validateAndHydrateProposal({
      kind: 'archive_product',
      rawPayload: { product_id: sampleCatalog[0].id, reason: 'Descontinuado' },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'owner',
    });
    expect(ownerArchive.ok).toBe(true);
    if (ownerArchive.ok && ownerArchive.editableData.kind === 'archive_product') {
      expect(ownerArchive.editableData.requiresOwnerPin).toBe(true);
    }
  });

  it('H10: structured multi-turn conversation builder produces native roles and lower JSON-escaping overhead than legacy single-blob', () => {
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [
      { role: 'user', content: 'Hola, ¿cuántos martillos quedan en inventario?' },
      { role: 'assistant', content: 'Tienes 20 unidades de "Martillo de Acero" a RD$350.' },
      { role: 'user', content: '¿Y cuánto vendimos esta semana en "Ferretería"?' },
      { role: 'assistant', content: 'Esta semana vendiste RD$14,500 en 12 ventas.' },
      { role: 'user', content: 'Perfecto, prepárame una venta de 3 martillos en efectivo' },
      { role: 'assistant', content: 'Listo, preparé tu venta de 3 × Martillo de Acero por RD$1,050.' },
    ];
    const mem = mergeConversationMemory(createEmptyMemory(), {
      activeProduct: {
        id: sampleCatalog[0].id,
        name: sampleCatalog[0].name,
        lastSeenAt: '2026-12-06T12:00:00Z',
      },
    });
    const structured = buildStructuredConversationMessages({
      systemPrompt: 'System prompt',
      contextSnapshot: { today: '2026-12-06', currency: 'DOP' },
      memory: mem,
      history,
      currentUserMessage: 'Cámbiale el precio a 400',
    });
    const legacy = buildLegacyBlobMessages({
      systemPrompt: 'System prompt',
      contextSnapshot: { today: '2026-12-06', currency: 'DOP', products: sampleCatalog },
      history,
      currentUserMessage: 'Cámbiale el precio a 400',
    });

    // Native multi-turn structure: 2 system msgs + 6 history turns + 1 current user turn = 9 messages
    expect(structured.length).toBe(9);
    expect(structured.filter((m) => m.role === 'assistant').length).toBe(3);
    expect(structured[structured.length - 1]).toEqual({
      role: 'user',
      content: 'Cámbiale el precio a 400',
    });
    // Legacy dumps everything into 2 messages with bloated catalog + escaped JSON
    expect(legacy.length).toBe(2);
    expect(estimateApproxTokens(structured)).toBeLessThan(estimateApproxTokens(legacy));
  });

  it('H3: sanitizeAssistantProse strips UUIDs, legacy commands, and JSON artifacts', () => {
    const dirty =
      'Listo [action:11111111-1111-4111-8111-111111111111] CONFIRMAR 11111111-1111-4111-8111-111111111111 producto 22222222-2222-4222-8222-222222222222';
    const clean = sanitizeAssistantProse(dirty);
    expect(clean).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(clean).not.toContain('CONFIRMAR');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. REAL POSTGRESQL (PGlite) INTEGRATION TESTS:
//    H1, H2, H4, H6, H9, H11 (>250 products), H12 (Business Timezone), #13 (Bulk Import)
// ─────────────────────────────────────────────────────────────────────────────
describe('Cuadralo AI — Real PostgreSQL (PGlite) Integration Tests (H1–H12 + #13)', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;
  let hammerId: string;
  let cementId: string;
  let ownerConvId: string;

  beforeAll(async () => {
    db = new PGlite();

    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS extensions;
      GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

      CREATE OR REPLACE FUNCTION extensions.gen_salt(algorithm text, iter integer DEFAULT 10)
      RETURNS text LANGUAGE sql AS $$
        SELECT '$test$' || md5(random()::text || clock_timestamp()::text);
      $$;

      CREATE OR REPLACE FUNCTION extensions.crypt(password text, salt text)
      RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
      DECLARE v_salt_part text;
      BEGIN
        v_salt_part := split_part(salt, ':', 1);
        RETURN v_salt_part || ':' || encode(pg_catalog.sha256((v_salt_part || '::' || password)::bytea), 'hex');
      END;
      $$;

      CREATE OR REPLACE FUNCTION extensions.digest(data text, algo text)
      RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT pg_catalog.sha256(data::bytea); $$;
      CREATE OR REPLACE FUNCTION extensions.digest(data bytea, algo text)
      RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT pg_catalog.sha256(data); $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        email_confirmed_at timestamptz DEFAULT pg_catalog.now(),
        created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
      );
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT COALESCE(NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
      $$;

      CREATE SCHEMA IF NOT EXISTS storage;
      GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
      CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
      CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL);
      CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT pg_catalog.string_to_array(name, '/'); $$;
      DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF; END; $$;
    `);

    const preAiMigrations = [
      '20261202_0001_cuadralo_core_schema_and_rls.sql',
      '20261202_0002_cuadralo_rpcs_storage_and_realtime.sql',
      '20261202_0003_cuadralo_onboarding_and_business_prefs.sql',
      '20261203212547_account_preferences_and_help.sql',
      '20261203213910_expanded_languages.sql',
      '20261204000000_account_i18n_invitations_rbac.sql',
    ];
    const allPostMigrations = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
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
        await db.exec('DROP FUNCTION IF EXISTS public.adjust_inventory(uuid, uuid, text, integer, text);');
      }
      const sql = readMigration(file)
        .replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto(?:\s+WITH\s+SCHEMA\s+\w+)?;/gi, '-- shimmed')
        .replace(/ALTER PUBLICATION supabase_realtime ADD TABLE[^;]*;/gi, '-- skipped');
      await db.exec(sql);
    };

    for (const f of preAiMigrations) await runMigrationFile(f);

    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS private;
      CREATE OR REPLACE FUNCTION private.set_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$ BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END; $$;
      CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid()); $$;
      CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid() AND bm.role IN ('owner', 'admin')); $$;
      CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = target_business_id AND bm.user_id = auth.uid() AND bm.role = 'owner'); $$;
      CREATE TABLE IF NOT EXISTS public.ai_conversations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT pg_catalog.now());
      CREATE TABLE IF NOT EXISTS public.ai_messages (id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE, role text NOT NULL CHECK (role IN ('user', 'assistant')), content text NOT NULL DEFAULT '', metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT pg_catalog.now());
      CREATE TABLE IF NOT EXISTS public.ai_actions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, conversation_id uuid NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE, kind text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, status text NOT NULL DEFAULT 'pending', result jsonb NULL, executed_at timestamptz NULL, created_at timestamptz NOT NULL DEFAULT pg_catalog.now(), updated_at timestamptz NOT NULL DEFAULT pg_catalog.now());
    `);

    const postAiBase = [
      '20261205000000_ai_conversational_ux_and_security.sql',
      '20261206000000_sales_management_audit_and_ai_pricing.sql',
    ];
    const preArchive = allPostMigrations.filter((f) => !postAiBase.includes(f) && f < '20261207000000');
    const decimalQuantityMigration = '20261220000000_decimal_quantities.sql';
    // Migrations that redefine a function the decimal migration patches must run after it.
    const postDecimalRedefinitions = ['20261224000000_inventory_import_reupload_fix.sql'];
    const postArchive = allPostMigrations.filter(
      (f) =>
        !postAiBase.includes(f) &&
        f > '20261207000000' &&
        f !== decimalQuantityMigration &&
        !postDecimalRedefinitions.includes(f)
    );

    for (const f of [
      ...postAiBase,
      ...preArchive,
      '20261207000000_archive_products_and_owner_security_pin.sql',
      ...postArchive,
      // Re-run our latest stabilization migration to prove 100% idempotency
      '20261210000000_ai_stabilization_security_and_idempotency.sql',
    ]) {
      await runMigrationFile(f);
    }
    // This migration changes adjust_inventory's signature from integer to numeric, so apply it
    // after the legacy stabilization migration has had its idempotency pass.
    await runMigrationFile(decimalQuantityMigration);
    for (const f of postDecimalRedefinitions) await runMigrationFile(f);

    await db.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ($1, 'owner@biz-a.test', '{"full_name": "Owner A"}'::jsonb),
        ($2, 'admin@biz-a.test', '{"full_name": "Admin A"}'::jsonb),
        ($3, 'emp@biz-a.test', '{"full_name": "Emp A"}'::jsonb),
        ($4, 'owner@biz-b.test', '{"full_name": "Owner B"}'::jsonb);`,
      [OWNER_A_ID, ADMIN_A_ID, EMPLOYEE_A_ID, OWNER_B_ID]
    );

    bizAId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.upsert_onboarding_business(NULL, 'Ferretería Central', 'otro', 'República Dominicana', 'DOP', 'America/Santo_Domingo') -> 'business' ->> 'id')::uuid AS id;`
      );
      return r.rows[0].id;
    });

    bizBId = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.upsert_onboarding_business(NULL, 'Otro Negocio', 'otro', 'República Dominicana', 'DOP', 'America/Santo_Domingo') -> 'business' ->> 'id')::uuid AS id;`
      );
      return r.rows[0].id;
    });

    // Upgrade Business A test fixture to Business trial plan so 3 team members and >300 products are allowed
    await asAuthenticated(db, OWNER_A_ID, (tx) =>
      tx.query(`SELECT public.change_trial_plan($1, 'business', 'monthly');`, [bizAId])
    );

    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'employee');`,
      [bizAId, ADMIN_A_ID, EMPLOYEE_A_ID]
    );

    // Configure Owner A PIN = 2468
    await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const pinRes = await tx.query<{ res: { ok: boolean } }>(
        `SELECT public.set_owner_security_pin($1, '2468', NULL) AS res;`,
        [bizAId]
      );
      expect(pinRes.rows[0].res.ok).toBe(true);
    });

    // Seed core products
    hammerId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Martillo de Acero', 350, 25, 5, 'unidad', 'Ferretería', NULL, NULL, '7500001112223', 180);`,
        [bizAId]
      );
      return r.rows[0].id;
    });
    await db.query(`UPDATE public.products SET sku = 'MRT-99', description = 'Mango reforzado' WHERE id = $1;`, [
      hammerId,
    ]);

    cementId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT id FROM public.create_product_with_initial_stock($1, 'Cemento Rápido', 500, 12, 5, 'funda', 'Construcción', NULL, NULL, '7500009998887', 310);`,
        [bizAId]
      );
      return r.rows[0].id;
    });

    ownerConvId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;`,
        [bizAId, OWNER_A_ID]
      );
      return r.rows[0].id;
    });
  });

  afterAll(async () => {
    await db.close();
  });

  it('H1 & H11: seeds 320 products (>250 cap) and finds product #315 via ai_search_products & paginated ai_list_products', async () => {
    // Bulk seed 320 products directly in Business A
    await db.query(
      `INSERT INTO public.products (business_id, name, price, stock, min_stock, category, unit, sku)
       SELECT $1, 'Artículo Especial #' || g, (100 + g)::numeric, 10, 2, 'Catálogo Extenso', 'unidad', 'SKU-' || LPAD(g::text, 4, '0')
       FROM generate_series(1, 320) AS g;`,
      [bizAId]
    );

    // Search for product #315 by SKU and by accent-free natural name (well beyond old 250-item cap!)
    const bySku = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const r = await tx.query<{ rows: Array<{ name: string; sku: string; cost_price: number | null }> }>(
        `SELECT public.ai_search_products($1, 'SKU-0315', 10, false) AS rows;`,
        [bizAId]
      );
      return r.rows[0].rows;
    });
    expect(bySku.length).toBe(1);
    expect(bySku[0].name).toBe('Artículo Especial #315');
    // Employee MUST NOT receive cost_price (RBAC)
    expect(bySku[0].cost_price).toBeNull();

    // Accent-insensitive search for "articulo especial 315"
    const byName = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ rows: Array<{ name: string; cost_price: number | null }> }>(
        `SELECT public.ai_search_products($1, 'articulo especial #315', 10, false) AS rows;`,
        [bizAId]
      );
      return r.rows[0].rows;
    });
    expect(byName.some((p) => p.name === 'Artículo Especial #315')).toBe(true);

    // Paginated ai_list_products across >320 products
    const page1 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { total_count: number; has_more: boolean; products: unknown[] } }>(
        `SELECT public.ai_list_products($1, 'Catálogo Extenso', 'all', NULL, NULL, NULL, false, 20, 0) AS res;`,
        [bizAId]
      );
      return r.rows[0].res;
    });
    expect(page1.total_count).toBe(320);
    expect(page1.products.length).toBe(20);
    expect(page1.has_more).toBe(true);
  });

  it('H2: ai_conversations.memory persists per user and is strictly isolated by RLS', async () => {
    const sampleMem = {
      version: 2,
      activeProduct: { id: hammerId, name: 'Martillo de Acero', lastSeenAt: '2026-12-06T12:00:00Z' },
    };

    // Owner updates own conversation memory
    await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      await tx.query(`UPDATE public.ai_conversations SET memory = $1::jsonb WHERE id = $2;`, [
        JSON.stringify(sampleMem),
        ownerConvId,
      ]);
    });

    // Admin A & Owner B CANNOT read or overwrite Owner A's conversation memory
    const adminRead = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query(`SELECT memory FROM public.ai_conversations WHERE id = $1;`, [
        ownerConvId,
      ]);
      return r.rows;
    });
    expect(adminRead.length).toBe(0);

    const bizBRead = await asAuthenticated(db, OWNER_B_ID, async (tx) => {
      const r = await tx.query(`SELECT memory FROM public.ai_conversations WHERE id = $1;`, [
        ownerConvId,
      ]);
      return r.rows;
    });
    expect(bizBRead.length).toBe(0);
  });

  it('H6: confirm_ai_action partial edit_product updates ONLY changed fields and writes updated audit log', async () => {
    const adminConvId = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const conv = await tx.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;`,
        [bizAId, ADMIN_A_ID]
      );
      return conv.rows[0].id;
    });
    // Edge Function stages ai_actions using service_role (authenticated cannot INSERT directly)
    const act = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, payload)
       VALUES ($1, $2, $3, 'edit_product', $4::jsonb) RETURNING id;`,
      [bizAId, ADMIN_A_ID, adminConvId, JSON.stringify({ product_id: hammerId, price: 395 })]
    );
    const actionId = act.rows[0].id;

    await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      await tx.query(`SELECT public.confirm_ai_action($1);`, [actionId]);
    });

    // Verify ONLY price changed; name, category, sku, description, barcode, cost_price preserved!
    const prod = await db.query<{
      name: string;
      price: string;
      category: string;
      sku: string;
      description: string;
      barcode: string;
      cost_price: string | null;
      disk_cost_price: string | null;
    }>(
      `SELECT
         p.name,
         p.price::text,
         p.category,
         p.sku,
         p.description,
         p.barcode,
         COALESCE(pc.cost_price, p.cost_price)::text AS cost_price,
         p.cost_price::text AS disk_cost_price
       FROM public.products p
       LEFT JOIN public.product_costs pc ON pc.product_id = p.id
       WHERE p.id = $1;`,
      [hammerId]
    );
    expect(prod.rows[0].name).toBe('Martillo de Acero');
    expect(Number(prod.rows[0].price)).toBe(395);
    expect(prod.rows[0].category).toBe('Ferretería');
    expect(prod.rows[0].sku).toBe('MRT-99');
    expect(prod.rows[0].description).toBe('Mango reforzado');
    expect(prod.rows[0].barcode).toBe('7500001112223');
    expect(Number(prod.rows[0].cost_price)).toBe(180);
    expect(prod.rows[0].disk_cost_price).toBeNull();

    // Verify 'updated' audit log row recorded
    const audit = await db.query<{ action_type: string }>(
      `SELECT action_type FROM public.product_audit_logs WHERE product_id = $1 AND action_type = 'updated';`,
      [hammerId]
    );
    expect(audit.rows.length).toBe(1);
  });

  it('H4: owner PIN-protected archive_product + restore_archived_product + complete_owner_pin_ai_action + direct tampering blocked', async () => {
    // Stage archive_product ai_action (service_role in Edge Function)
    const stagedAct = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, payload)
       VALUES ($1, $2, $3, 'archive_product', $4::jsonb) RETURNING id;`,
      [bizAId, OWNER_A_ID, ownerConvId, JSON.stringify({ product_id: cementId, reason: 'Temporada cerrada' })]
    );
    const archiveActionId = stagedAct.rows[0].id;

    // confirm_ai_action MUST refuse archive_product without PIN flow
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.confirm_ai_action($1);`, [archiveActionId])
      )
    ).rejects.toThrow(/PIN_REQUIRED_IN_UI/);

    // complete_owner_pin_ai_action MUST refuse while product is NOT yet archived
    await expect(
      asAuthenticated(db, OWNER_A_ID, (tx) =>
        tx.query(`SELECT public.complete_owner_pin_ai_action($1);`, [archiveActionId])
      )
    ).rejects.toThrow(/PRODUCT_NOT_ARCHIVED/);

    // Owner archives with valid PIN
    const archRes = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean } }>(
        `SELECT public.archive_product($1, $2, '2468', 'Temporada cerrada') AS res;`,
        [bizAId, cementId]
      );
      return r.rows[0].res;
    });
    expect(archRes.ok).toBe(true);

    // Now complete_owner_pin_ai_action succeeds!
    const doneArch = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { status: string; kind: string } }>(
        `SELECT public.complete_owner_pin_ai_action($1) AS res;`,
        [archiveActionId]
      );
      return r.rows[0].res;
    });
    expect(doneArch.status).toBe('archived');

    // Direct SQL reactivation STILL blocked by trigger!
    await expect(
      db.query(`UPDATE public.products SET archived_at = NULL WHERE id = $1;`, [cementId])
    ).rejects.toThrow(/PRODUCT_ARCHIVE_IMMUTABLE/);

    // Admin CANNOT restore archived product or search archived products
    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(`SELECT public.restore_archived_product($1, $2, '2468', NULL);`, [bizAId, cementId])
      )
    ).rejects.toThrow(/FORBIDDEN_OWNER_ONLY/);

    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(`SELECT public.ai_search_products($1, 'Cemento', 10, true);`, [bizAId])
      )
    ).rejects.toThrow(/FORBIDDEN_OWNER_ONLY/);

    // Owner restores archived product with wrong PIN -> INVALID_PIN
    const badPin = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; code: string } }>(
        `SELECT public.restore_archived_product($1, $2, '9999', NULL) AS res;`,
        [bizAId, cementId]
      );
      return r.rows[0].res;
    });
    expect(badPin.ok).toBe(false);
    expect(badPin.code).toBe('INVALID_PIN');

    // Owner restores archived product with valid PIN -> ok + 'restored' audit log
    const okRestore = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { ok: boolean; status: string } }>(
        `SELECT public.restore_archived_product($1, $2, '2468', 'Reingreso') AS res;`,
        [bizAId, cementId]
      );
      return r.rows[0].res;
    });
    expect(okRestore.ok).toBe(true);
    expect(okRestore.status).toBe('restored');

    const auditRestored = await db.query<{ action_type: string }>(
      `SELECT action_type FROM public.product_audit_logs WHERE product_id = $1 AND action_type = 'restored';`,
      [cementId]
    );
    expect(auditRestored.rows.length).toBe(1);
  });

  it('H9: RLS and RPCs strictly enforce role permissions for employees', async () => {
    const empConv = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;`,
        [bizAId, EMPLOYEE_A_ID]
      );
      return r.rows[0].id;
    });

    // Employee CANNOT insert directly into ai_actions AND cannot confirm privileged actions even if staged
    for (const forbiddenKind of ['stock', 'expense', 'product', 'edit_product', 'archive_product']) {
      await expect(
        asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
          tx.query(
            `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, payload)
             VALUES ($1, $2, $3, $4, '{}'::jsonb);`,
            [bizAId, EMPLOYEE_A_ID, empConv, forbiddenKind]
          )
        )
      ).rejects.toThrow();
    }

    const empStockAct = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, payload)
       VALUES ($1, $2, $3, 'stock', $4::jsonb) RETURNING id;`,
      [bizAId, EMPLOYEE_A_ID, empConv, JSON.stringify({ product_id: hammerId, action: 'add', quantity: 5 })]
    );
    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(`SELECT public.confirm_ai_action($1);`, [empStockAct.rows[0].id])
      )
    ).rejects.toThrow(/FORBIDDEN/);

    // Employee CANNOT call ai_get_sales_history or stage_inventory_import_for_user
    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(`SELECT public.ai_get_sales_history($1, '2026-12-01', '2026-12-06', 20);`, [bizAId])
      )
    ).rejects.toThrow(/FORBIDDEN/);

    await expect(
      asAuthenticated(db, EMPLOYEE_A_ID, (tx) =>
        tx.query(
          `SELECT public.stage_inventory_import_for_user($1, $2, 'abc', 'create_only', '[{"name":"X","price":10,"quantity":1}]'::jsonb);`,
          [bizAId, empConv]
        )
      )
    ).rejects.toThrow(/FORBIDDEN/);
  });

  it('H12: ai_get_sales_history and ai_get_inventory_movements respect businesses.timezone (America/Santo_Domingo UTC-4)', async () => {
    // 2026-12-06 22:30 local in America/Santo_Domingo = 2026-12-07T02:30:00Z in UTC!
    const lateLocalUtcTimestamp = '2026-12-07T02:30:00Z';

    const saleId = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT (public.complete_manual_sale($1, 'Efectivo', $2::jsonb, 0, NULL, 'tz-test-sale-1', 'fixed') ->> 'id')::uuid AS id;`,
        [bizAId, JSON.stringify([{ productId: hammerId, quantity: 1 }])]
      );
      return r.rows[0].id;
    });

    // Move sale and its movement to 2026-12-07T02:30:00Z (= 2026-12-06 22:30 Santo Domingo)
    await db.query(`UPDATE public.sales SET created_at = $1::timestamptz WHERE id = $2;`, [
      lateLocalUtcTimestamp,
      saleId,
    ]);
    await db.query(
      `UPDATE public.inventory_movements SET created_at = $1::timestamptz WHERE product_id = $2 AND source = 'sale';`,
      [lateLocalUtcTimestamp, hammerId]
    );

    // Querying local business date 2026-12-06 MUST include the 22:30 local sale & movement
    const salesOnDec6 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { timezone: string; sales: Array<{ id: string }> } }>(
        `SELECT public.ai_get_sales_history($1, '2026-12-06', '2026-12-06', 50) AS res;`,
        [bizAId]
      );
      return r.rows[0].res;
    });
    expect(salesOnDec6.timezone).toBe('America/Santo_Domingo');
    expect(salesOnDec6.sales.some((s) => s.id === saleId)).toBe(true);

    // Querying local business date 2026-12-07 MUST NOT include the Dec 6 22:30 local sale!
    const salesOnDec7 = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: { sales: Array<{ id: string }> } }>(
        `SELECT public.ai_get_sales_history($1, '2026-12-07', '2026-12-07', 50) AS res;`,
        [bizAId]
      );
      return r.rows[0].res;
    });
    expect(salesOnDec7.sales.some((s) => s.id === saleId)).toBe(false);

    const movsOnDec6 = await asAuthenticated(db, EMPLOYEE_A_ID, async (tx) => {
      const r = await tx.query<{ res: { timezone: string; movements: Array<{ product_id: string }> } }>(
        `SELECT public.ai_get_inventory_movements($1, '2026-12-06', '2026-12-06', $2, 50) AS res;`,
        [bizAId, hammerId]
      );
      return r.rows[0].res;
    });
    expect(movsOnDec6.timezone).toBe('America/Santo_Domingo');
    expect(movsOnDec6.movements.length).toBeGreaterThanOrEqual(1);
  });

  it('#13: conversational bulk import full lifecycle (stage -> error detection -> revise -> transactional confirm -> idempotency & cancel)', async () => {
    const rawRows = [
      { name: 'Taladro Inalámbrico 20V', barcode: '7501112223334', price: '4500', quantity: '10' },
      { name: 'Broca Acero 1/4', barcode: '7501112223335', price: '', quantity: '25' }, // Missing price in create_only -> error!
    ];

    const jobId = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT public.stage_inventory_import_for_user($1, NULL, $2, 'create_only', $3::jsonb) AS id;`,
        [bizAId, 'a'.repeat(64), JSON.stringify(rawRows)]
      );
      return r.rows[0].id;
    });

    // Confirming while row 2 has missing price MUST fail
    await expect(
      asAuthenticated(db, ADMIN_A_ID, (tx) =>
        tx.query(`SELECT public.confirm_inventory_import($1);`, [jobId])
      )
    ).rejects.toThrow();

    // Revise row 2 to provide valid price = 150 (revise_inventory_import takes full updated p_rows array)
    const revisedRows = [
      { name: 'Taladro Inalámbrico 20V', barcode: '7501112223334', price: '4500', quantity: '10' },
      { name: 'Broca Acero 1/4', barcode: '7501112223335', price: '150', quantity: '25' },
    ];
    await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      await tx.query(`SELECT public.revise_inventory_import($1, $2::jsonb);`, [
        jobId,
        JSON.stringify(revisedRows),
      ]);
    });

    // Now confirm transactionally!
    const confirmRes = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ res: { status: string; rows: number; already_executed: boolean } }>(
        `SELECT public.confirm_inventory_import($1) AS res;`,
        [jobId]
      );
      return r.rows[0].res;
    });
    expect(confirmRes.status).toBe('executed');
    expect(confirmRes.rows).toBe(2);
    expect(confirmRes.already_executed).toBe(false);

    // Double-confirm is idempotent (already_executed: true, never duplicates products!)
    const retryRes = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ res: { status: string; already_executed: boolean } }>(
        `SELECT public.confirm_inventory_import($1) AS res;`,
        [jobId]
      );
      return r.rows[0].res;
    });
    expect(retryRes.status).toBe('executed');
    expect(retryRes.already_executed).toBe(true);

    // Verify products exist in DB with exact stock
    const created = await db.query<{ name: string; price: string; stock: number }>(
      `SELECT name, price::text, stock FROM public.products WHERE business_id = $1 AND barcode IN ('7501112223334','7501112223335') ORDER BY barcode;`,
      [bizAId]
    );
    expect(created.rows.length).toBe(2);
    expect(created.rows[0].name).toBe('Taladro Inalámbrico 20V');
    expect(Number(created.rows[0].stock)).toBe(10);
    expect(Number(created.rows[1].price)).toBe(150);

    // Cancel workflow test
    const cancelJobId = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT public.stage_inventory_import_for_user($1, NULL, $2, 'create_only', $3::jsonb) AS id;`,
        [bizAId, 'b'.repeat(64), JSON.stringify([{ name: 'Cancelado Item', barcode: '', price: '100', quantity: '5' }])]
      );
      return r.rows[0].id;
    });
    const cancelRes = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ res: { status: string } }>(
        `SELECT public.cancel_inventory_import($1) AS res;`,
        [cancelJobId]
      );
      return r.rows[0].res;
    });
    expect(cancelRes.status).toBe('cancelled');
  });

  it('Security: all new SECURITY DEFINER RPCs pin search_path and revoke EXECUTE from PUBLIC/anon', async () => {
    const newFuncs = [
      'restore_archived_product',
      'ai_search_products',
      'ai_list_products',
      'ai_get_inventory_movements',
      'ai_get_sales_history',
      'complete_owner_pin_ai_action',
      'stage_inventory_import_for_user',
      'cancel_inventory_import',
    ];
    for (const fn of newFuncs) {
      const meta = await db.query<{
        prosecdef: boolean;
        proconfig: string[] | null;
        anon_can_exec: boolean;
      }>(
        `SELECT p.prosecdef, p.proconfig,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = $1;`,
        [fn]
      );
      expect(meta.rows.length).toBeGreaterThanOrEqual(1);
      for (const row of meta.rows) {
        expect(row.prosecdef).toBe(true);
        expect(row.proconfig?.some((c) => c.includes('search_path=pg_catalog, pg_temp'))).toBe(true);
        expect(row.anon_can_exec).toBe(false);
      }
    }
  });

  // ─── FINAL STABILIZATION REGRESSION SUITE (FIX 01 – FIX 09) ───────────────

  it('FIX 01: mergePendingEditableData preserves authorized unitPrice when omitted and resolves catalog price for added items', () => {
    const sampleCatalog: CatalogProduct[] = [
      { id: '11111111-1111-4111-8111-111111111111', name: 'Martillo Stanley 16oz', price: 350, stock: 25, min_stock: 5, unit: 'unidad', category: 'Herramientas', archived_at: null },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Cemento Gris 42.5kg', price: 520, stock: 40, min_stock: 10, unit: 'funda', category: 'Construcción', archived_at: null },
    ];

    const initialSale = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        items: [{ productId: sampleCatalog[0].id, quantity: 3 }],
        payment_method: 'Efectivo',
      },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: false,
      callerRole: 'employee',
      currency: 'DOP',
    });
    expect(initialSale.ok).toBe(true);
    if (!initialSale.ok || initialSale.editableData.kind !== 'sale') throw new Error('Expected sale');

    // Employee modifies ONLY quantity (unitPrice omitted) -> MUST keep 350, NEVER 0!
    const qtyOnly = mergePendingEditableData(
      initialSale.editableData,
      { items: [{ productId: sampleCatalog[0].id, quantity: 7 }] },
      sampleCatalog,
      '2026-12-06',
      'es',
      false,
      'employee',
      'DOP'
    );
    expect(qtyOnly.ok).toBe(true);
    if (!qtyOnly.ok || qtyOnly.editableData.kind !== 'sale') throw new Error('Expected merged sale');
    expect(qtyOnly.editableData.items[0].quantity).toBe(7);
    expect(qtyOnly.editableData.items[0].unitPrice).toBe(350);
    expect(qtyOnly.editableData.items[0].quantity * qtyOnly.editableData.items[0].unitPrice).toBe(2450);

    // Adding a second product without specifying unitPrice -> resolves catalog price (520), NEVER 0
    const withNewItem = mergePendingEditableData(
      initialSale.editableData,
      {
        items: [
          { productId: sampleCatalog[0].id, quantity: 2 },
          { productId: sampleCatalog[1].id, quantity: 1 },
        ],
      },
      sampleCatalog,
      '2026-12-06',
      'es',
      false,
      'employee',
      'DOP'
    );
    expect(withNewItem.ok).toBe(true);
    if (!withNewItem.ok || withNewItem.editableData.kind !== 'sale') throw new Error('Expected 2-item sale');
    expect(withNewItem.editableData.items[0].unitPrice).toBe(350);
    expect(withNewItem.editableData.items[1].unitPrice).toBe(520);
    expect(
      withNewItem.editableData.items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0)
    ).toBe(1220);

    // Employee attempting explicit unauthorized price override -> rejected!
    const unauthorizedOverride = mergePendingEditableData(
      initialSale.editableData,
      { items: [{ productId: sampleCatalog[0].id, quantity: 3, unitPrice: 100 }] },
      sampleCatalog,
      '2026-12-06',
      'es',
      false,
      'employee',
      'DOP'
    );
    expect(unauthorizedOverride.ok).toBe(false);

    // Manager authorized custom price preserved when subsequently editing quantity only
    const mgrSale = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        items: [{ productId: sampleCatalog[0].id, quantity: 2, unitPrice: 320 }],
        payment_method: 'Tarjeta',
      },
      products: sampleCatalog,
      today: '2026-12-06',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'owner',
      currency: 'DOP',
    });
    expect(mgrSale.ok).toBe(true);
    if (!mgrSale.ok || mgrSale.editableData.kind !== 'sale') throw new Error('Expected manager sale');
    const mgrQtyOnly = mergePendingEditableData(
      mgrSale.editableData,
      { items: [{ productId: sampleCatalog[0].id, quantity: 5 }] },
      sampleCatalog,
      '2026-12-06',
      'es',
      true,
      'owner',
      'DOP'
    );
    expect(mgrQtyOnly.ok).toBe(true);
    if (!mgrQtyOnly.ok || mgrQtyOnly.editableData.kind !== 'sale') throw new Error('Expected merged manager sale');
    expect(mgrQtyOnly.editableData.items[0].unitPrice).toBe(320);
    expect(mgrQtyOnly.editableData.items[0].quantity * mgrQtyOnly.editableData.items[0].unitPrice).toBe(1600);
  });

  it('FIX 02: detectMessageLanguage eliminates shared-word false positives (stock/plurals/German/8 langs)', () => {
    expect(detectMessageLanguage('¿Cuánto stock de martillos queda?', 'es')).toBe('es');
    expect(detectMessageLanguage('¿Cuántos martillos tenemos en stock?', 'es')).toBe('es');
    expect(detectMessageLanguage('How much stock of hammers do we have?', 'es')).toBe('en');
    expect(detectMessageLanguage('Add 20 units to stock', 'es')).toBe('en');
    expect(detectMessageLanguage('Wie viel Lagerbestand haben wir?', 'es')).toBe('de');
    expect(detectMessageLanguage('Was kostet der Hammer?', 'es')).toBe('de');
    expect(detectMessageLanguage('Combien coûte le marteau en stock ?', 'es')).toBe('fr');
    expect(detectMessageLanguage('Quanto custa o martelo no estoque?', 'es')).toBe('pt');
    expect(detectMessageLanguage('Quanto costa il martello in magazzino?', 'es')).toBe('it');
    expect(detectMessageLanguage('Hoeveel voorraad hebben we?', 'es')).toBe('nl');
    expect(detectMessageLanguage('Konbyen mato nou genyen nan stòk?', 'es')).toBe('ht');
    // Ambiguous short follow-up preserves conversation fallback
    expect(detectMessageLanguage('ok', 'fr')).toBe('fr');
    expect(detectMessageLanguage('12', 'de')).toBe('de');
  });

  it('FIX 04: archived product memory tracks lastArchivedProduct and resolves restore anaphora across 8 languages', () => {
    let mem = createEmptyMemory();
    const prodRef = {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Pintura Blanca Galón',
      sku: 'PNT-001',
      barcode: null,
      archived: true,
      lastSeenAt: new Date().toISOString(),
    };
    mem = mergeConversationMemory(mem, {
      activeProduct: prodRef,
      lastArchivedProduct: prodRef,
      addProducts: [prodRef],
    });
    const roundTrip = parseConversationMemory(JSON.parse(JSON.stringify(mem)));
    expect(roundTrip.lastArchivedProduct?.id).toBe(prodRef.id);
    expect(roundTrip.lastArchivedProduct?.archived).toBe(true);

    // Even if another active product is viewed afterwards, restore-archived anaphora resolves lastArchivedProduct!
    const afterOther = mergeConversationMemory(roundTrip, {
      activeProduct: {
        id: '44444444-4444-4444-8444-444444444444',
        name: 'Clavos 2"',
        archived: false,
        lastSeenAt: new Date().toISOString(),
      },
    });
    const phrases = [
      'Restaura el producto que acabo de archivar',
      'Restore the product I just archived',
      'Restaura o produto que acabei de arquivar',
      "Restaure le produit que je viens d'archiver",
      'Ripristina il prodotto che ho appena archiviato',
      'Stelle das Produkt, das ich gerade archiviert habe, wieder her',
      'Herstel het product dat ik net heb gearchiveerd',
      'Restore pwodwi mwen fèk achive a',
    ];
    for (const phrase of phrases) {
      const resolved = resolveAnaphoricProductFromMemory(phrase, afterOther);
      expect(resolved?.id).toBe(prodRef.id);
    }

    // Verify Edge Function uses correct RPC parameter name `p_action_id` and never passes empty query to searchCatalogRpc
    const indexSrc = readFileSync(
      resolve(process.cwd(), 'supabase/functions/cuadralo-ai/index.ts'),
      'utf8'
    );
    expect(indexSrc).toContain("{ p_action_id: actionId }");
    expect(indexSrc).not.toContain("searchCatalogRpc(db, businessId, ''");
    expect(indexSrc).toContain('fetchOwnerProductById');
  });

  it('FIX 05: detectPendingShortcut recognizes natural confirm/cancel phrases across 8 languages while rejecting edits', () => {
    const confirms = [
      'Sí, registra la venta',
      'Perfecto, hazlo',
      'Yes, confirm it',
      'Pode confirmar',
      'Sì, conferma',
      'Ja, bestätigen',
      'Ja, bevestigen',
      'Wi, konfime',
      'Dale, confirma eso',
      'Oui, confirme',
    ];
    for (const msg of confirms) {
      expect(detectPendingShortcut(msg)).toBe('confirm');
    }

    const cancels = ['Cancela eso', 'No, olvídalo', 'Cancel it', 'Não, cancela', 'Annule ça', 'Nein, abbrechen'];
    for (const msg of cancels) {
      expect(detectPendingShortcut(msg)).toBe('cancel');
    }

    const nonShortcuts = [
      'Sí, pero cambia la cantidad a 10',
      'Yes, change the price to 200',
      'Mejor ponlo con tarjeta',
      '¿Cuánto es el total?',
      'No, pon 5 unidades en lugar de 3',
      'Sí, pero cancela mejor',
    ];
    for (const msg of nonShortcuts) {
      expect(detectPendingShortcut(msg)).toBe('none');
    }
  });

  it('FIX 06: ZERO SECURITY DEFINER functions in public grant EXECUTE to anon (create_product_with_initial_stock & adjust_inventory locked down)', async () => {
    const leaking = await db.query<{ proname: string; proconfig: string[] | null }>(
      `SELECT p.proname, p.proconfig
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.prosecdef = true
         AND has_function_privilege('anon', p.oid, 'EXECUTE') = true;`
    );
    expect(leaking.rows).toEqual([]);

    for (const fn of ['create_product_with_initial_stock', 'adjust_inventory']) {
      const check = await db.query<{ proconfig: string[] | null; auth_exec: boolean; anon_exec: boolean }>(
        `SELECT p.proconfig,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = $1;`,
        [fn]
      );
      expect(check.rows.length).toBe(1);
      expect(check.rows[0].anon_exec).toBe(false);
      expect(check.rows[0].auth_exec).toBe(true);
      expect(check.rows[0].proconfig?.some((c) => c.includes('search_path=pg_catalog, pg_temp'))).toBe(true);
    }
  });

  it('FIX 07: normalizeImportMonetaryValue normalizes currency formats and protects against foreign currency & ambiguity', async () => {
    expect(normalizeImportMonetaryValue('RD$180', 'DOP')).toMatchObject({ ok: true, normalized: '180' });
    expect(normalizeImportMonetaryValue('$1,250.00', 'DOP')).toMatchObject({ ok: true, normalized: '1250' });
    expect(normalizeImportMonetaryValue('RD$2,500.50', 'DOP')).toMatchObject({ ok: true, normalized: '2500.5' });
    expect(normalizeImportMonetaryValue('€1.250,50', 'EUR')).toMatchObject({ ok: true, normalized: '1250.5' });
    expect(normalizeImportMonetaryValue('$1,250.00', 'USD')).toMatchObject({ ok: true, normalized: '1250' });
    expect(normalizeImportMonetaryValue('R$ 3.400,25', 'BRL')).toMatchObject({ ok: true, normalized: '3400.25' });

    // Foreign currency MUST NOT be silently converted
    const foreignEurInDop = normalizeImportMonetaryValue('€1.250,50', 'DOP');
    expect(foreignEurInDop.ok).toBe(false);
    expect(foreignEurInDop.reason).toBe('foreign_currency');
    expect(foreignEurInDop.normalized).toBe('€1.250,50');

    const foreignUsdInDop = normalizeImportMonetaryValue('US$50.00', 'DOP');
    expect(foreignUsdInDop.ok).toBe(false);
    expect(foreignUsdInDop.reason).toBe('foreign_currency');

    // Ambiguous 3-digit separator MUST NOT be silently guessed
    const ambigDotInDop = normalizeImportMonetaryValue('1.250', 'DOP');
    expect(ambigDotInDop.ok).toBe(false);
    expect(ambigDotInDop.reason).toBe('ambiguous');

    const ambigCommaInEur = normalizeImportMonetaryValue('1,250', 'EUR');
    expect(ambigCommaInEur.ok).toBe(false);
    expect(ambigCommaInEur.reason).toBe('ambiguous');

    // End-to-end transactional staging in PGlite with normalized DOP prices
    const normalizedRows = [
      {
        name: 'Llave Ajustable 12"',
        barcode: '7509998887771',
        price: normalizeImportMonetaryValue('RD$180', 'DOP').normalized,
        quantity: '15',
      },
      {
        name: 'Sierra Circular Pro',
        barcode: '7509998887772',
        price: normalizeImportMonetaryValue('RD$2,500.50', 'DOP').normalized,
        quantity: '4',
      },
    ];
    const jobId = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `SELECT public.stage_inventory_import_for_user($1, NULL, $2, 'create_only', $3::jsonb) AS id;`,
        [bizAId, 'c'.repeat(64), JSON.stringify(normalizedRows)]
      );
      return r.rows[0].id;
    });
    const confirmRes = await asAuthenticated(db, ADMIN_A_ID, async (tx) => {
      const r = await tx.query<{ res: { status: string; rows: number } }>(
        `SELECT public.confirm_inventory_import($1) AS res;`,
        [jobId]
      );
      return r.rows[0].res;
    });
    expect(confirmRes.status).toBe('executed');
    expect(confirmRes.rows).toBe(2);
  });

  it('FIX 08 & FIX 03 & FIX 09: confirm_ai_action returns already_executed on re-confirm/concurrency, updates memory on create, and flattens tool outputs', async () => {
    const conv = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO public.ai_conversations (business_id, user_id) VALUES ($1, $2) RETURNING id;`,
        [bizAId, OWNER_A_ID]
      );
      return r.rows[0].id;
    });

    const actRow = await db.query<{ id: string }>(
      `INSERT INTO public.ai_actions (business_id, user_id, conversation_id, kind, payload)
       VALUES ($1, $2, $3, 'product', $4::jsonb)
       RETURNING id;`,
      [
        bizAId,
        OWNER_A_ID,
        conv,
        JSON.stringify({ name: 'Destornillador Phillips', price: 225, stock: 12, min_stock: 3 }),
      ]
    );
    const act = actRow.rows[0].id;

    // First confirmation executes cleanly with already_executed falsy
    const first = await asAuthenticated(db, OWNER_A_ID, async (tx) => {
      const r = await tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.confirm_ai_action($1) AS res;`,
        [act]
      );
      return r.rows[0].res;
    });
    expect(first.already_executed).toBeUndefined();
    expect(first.name).toBe('Destornillador Phillips');

    // Second confirmation (and concurrent retry) returns already_executed: true without duplicating product
    const [second, third] = await Promise.all([
      asAuthenticated(db, OWNER_A_ID, async (tx) => {
        const r = await tx.query<{ res: Record<string, unknown> }>(
          `SELECT public.confirm_ai_action($1) AS res;`,
          [act]
        );
        return r.rows[0].res;
      }),
      asAuthenticated(db, OWNER_A_ID, async (tx) => {
        const r = await tx.query<{ res: Record<string, unknown> }>(
          `SELECT public.confirm_ai_action($1) AS res;`,
          [act]
        );
        return r.rows[0].res;
      }),
    ]);
    expect(second.already_executed).toBe(true);
    expect(third.already_executed).toBe(true);

    const prodCount = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.products WHERE business_id = $1 AND name = 'Destornillador Phillips';`,
      [bizAId]
    );
    expect(Number(prodCount.rows[0].c)).toBe(1);

    // Static checks on Edge Function for FIX 03 (memory update on product create), FIX 08 (alreadyExecuted skip), FIX 09 (no { rows: r.data } wrapper)
    const indexSrc = readFileSync(
      resolve(process.cwd(), 'supabase/functions/cuadralo-ai/index.ts'),
      'utf8'
    );
    expect(indexSrc).toContain('if (alreadyExecuted)');
    expect(indexSrc).toContain("if (actionRow.kind === 'product' || actionRow.kind === 'edit_product')");
    expect(indexSrc).not.toContain('{ rows: r.data || [], limit: 50, timezone }');
  });
});

