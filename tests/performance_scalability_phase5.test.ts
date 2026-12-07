import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AI_GUARDRAIL_LIMITS,
  OPENAI_PRICING_TABLE,
  SafeRoleScopedCache,
  classifyRequestComplexity,
  compactToolResult,
  estimateAiCostUsd,
  selectDynamicTools,
  serializeCompactToolResult,
  sha256Hex,
  validateAiInputGuardrails,
} from '../supabase/functions/cuadralo-ai/optimizer';
import {
  CUADRALO_STATIC_SYSTEM_PROMPT,
  buildAllowedTools,
  buildCuadraloSystemPrompt,
} from '../supabase/functions/cuadralo-ai/prompt';
import {
  buildProgressiveConversationSummary,
  buildStructuredConversationMessages,
  createEmptyMemory,
  estimateApproxTokens,
  mergeConversationMemory,
} from '../supabase/functions/cuadralo-ai/memory';
import { detectEmployeeRestrictedRequest, detectPendingShortcut } from '../supabase/functions/cuadralo-ai/nlu';
import { resources } from '../src/i18n';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const ADMIN_A = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_A = '33333333-3333-4333-8333-333333333333';
const OWNER_B = '44444444-4444-4444-8444-444444444444';

const MIGRATIONS_DIR = resolve(process.cwd(), 'supabase/migrations');

const ORDERED_PRE_PHASE5_MIGRATIONS = [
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
  '20261214000000_p0_employee_financial_isolation_and_rbac.sql',
  '20261215000000_notifications_v2_categories_dedup_preferences.sql',
  '20261216000000_ai_conversational_intelligence_memory_and_tools.sql',
];

function readMigration(filename: string): string {
  return readFileSync(resolve(MIGRATIONS_DIR, filename), 'utf8').replace(
    /CREATE EXTENSION IF NOT EXISTS pgcrypto;/g,
    '-- pgcrypto skipped in PGlite'
  );
}

async function bootstrapPglite(db: PGlite): Promise<void> {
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

    CREATE OR REPLACE FUNCTION auth.role()
    RETURNS text
    LANGUAGE sql
    STABLE
    AS $$
      SELECT COALESCE(NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''), 'authenticated');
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

    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;

    CREATE SCHEMA IF NOT EXISTS storage;
    GRANT USAGE ON SCHEMA storage TO public, anon, authenticated, service_role;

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
      name text NOT NULL,
      owner uuid NULL
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

    CREATE OR REPLACE FUNCTION storage.foldername(name text)
    RETURNS text[]
    LANGUAGE sql
    IMMUTABLE
    AS $$
      SELECT pg_catalog.string_to_array(name, '/');
    $$;

    CREATE SCHEMA IF NOT EXISTS extensions;
    GRANT USAGE ON SCHEMA extensions TO public, anon, authenticated, service_role;
    CREATE OR REPLACE FUNCTION extensions.gen_salt(algo text, iter integer DEFAULT 8)
    RETURNS text LANGUAGE sql
    AS $$ SELECT 'mock_salt_' || iter::text; $$;

    CREATE OR REPLACE FUNCTION extensions.crypt(password text, salt text)
    RETURNS text LANGUAGE sql
    AS $$ SELECT 'mock_hash:' || encode(sha256(convert_to(password || ':' || salt, 'UTF8')), 'hex'); $$;

    CREATE OR REPLACE FUNCTION extensions.unaccent(val text)
    RETURNS text LANGUAGE sql IMMUTABLE
    AS $$
      SELECT translate(val, 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÑáàâãäéèêëíìîïóòôõöúùûüñ', 'AAAAAEEEEIIIIOOOOOUUUUNaaaaaeeeeiiiiooooouuuun');
    $$;
    CREATE OR REPLACE FUNCTION public.unaccent(val text)
    RETURNS text LANGUAGE sql IMMUTABLE
    AS $$ SELECT extensions.unaccent(val); $$;
  `);
}

async function applyMigrations(db: PGlite, files: string[]): Promise<void> {
  for (const file of files) {
    if (file === '20261205000000_ai_conversational_ux_and_security.sql') {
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
          content text NOT NULL,
          metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
        );
        CREATE TABLE IF NOT EXISTS public.ai_actions (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          conversation_id uuid REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
          kind text NOT NULL,
          payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          status text NOT NULL DEFAULT 'pending',
          result jsonb,
          executed_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
          updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
        );
        GRANT USAGE, SELECT ON SEQUENCE public.ai_messages_id_seq TO authenticated;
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
    await db.exec(
      readMigration(file).replace(/CREATE EXTENSION IF NOT EXISTS\s+unaccent[^;]*;/gi, '-- unaccent skipped')
    );
  }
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

async function asServiceRole<T>(
  db: PGlite,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE service_role;');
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

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function extractPlanNodes(plan: any, acc: string[] = []): string[] {
  if (!plan || typeof plan !== 'object') return acc;
  const label = plan['Index Name']
    ? `${plan['Node Type']}(${plan['Index Name']})`
    : String(plan['Node Type'] ?? '');
  acc.push(label);
  if (Array.isArray(plan.Plans)) {
    for (const child of plan.Plans) extractPlanNodes(child, acc);
  }
  return acc;
}

describe('FASE 5 — Token Optimization, 3-Level Routing, Dynamic Tools & Safe Role-Scoped Cache', () => {
  it('reduces prompt + tool schema tokens dramatically vs FASE 4 baseline while preserving static prefix caching', () => {
    const ownerTools = buildAllowedTools('owner');
    const employeeTools = buildAllowedTools('employee');

    // FASE 4 baseline: verbose ~1,937-token prompt + ALL 22 owner tool definitions sent every turn
    const fullOwnerToolTokens = estimateTokens(JSON.stringify(ownerTools));
    const fase4BaselinePromptTokens = 1937;
    const fase4TotalInputTokens = fase4BaselinePromptTokens + fullOwnerToolTokens;

    // FASE 5 static cacheable prefix + compact session footer
    const promptA = buildCuadraloSystemPrompt({
      businessName: 'Ferretería Central',
      currency: 'DOP',
      role: 'owner',
      lang: 'es',
      today: '2026-12-06',
      defaultPaymentMethod: 'Efectivo',
    });
    const promptB = buildCuadraloSystemPrompt({
      businessName: 'Colmado Norte',
      currency: 'USD',
      role: 'admin',
      lang: 'en',
      today: '2026-12-07',
      defaultPaymentMethod: null,
    });

    // Prompt prefix caching invariant: identical static prefix byte-for-byte
    expect(promptA.startsWith(CUADRALO_STATIC_SYSTEM_PROMPT)).toBe(true);
    expect(promptB.startsWith(CUADRALO_STATIC_SYSTEM_PROMPT)).toBe(true);
    expect(estimateTokens(CUADRALO_STATIC_SYSTEM_PROMPT)).toBeGreaterThan(250);

    const fase5SystemPromptTokens = estimateTokens(promptA);
    expect(fase5SystemPromptTokens).toBeLessThan(1000);

    // Level 1 deterministic fast-paths (0 LLM tokens!)
    expect(detectPendingShortcut('sí, confirmar')).toBe('confirm');
    expect(detectPendingShortcut('cancelar')).toBe('cancel');
    expect(detectEmployeeRestrictedRequest('¿Cuál es la ganancia del mes?', 'employee').restricted).toBe(true);

    // Level 2 focused operational routing
    const lvl2Stock = classifyRequestComplexity({
      text: '¿Cuánto queda del martillo?',
      role: 'owner',
      hasActivePending: false,
      hasNonAudioAttachments: false,
      hasPendingImport: false,
      historyLength: 2,
    });
    expect(lvl2Stock.level).toBe(2);
    expect(lvl2Stock.domains).toContain('inventory');

    const lvl2Sale = classifyRequestComplexity({
      text: 'Vendí 3 taladros en efectivo',
      role: 'owner',
      hasActivePending: false,
      hasNonAudioAttachments: false,
      hasPendingImport: false,
      historyLength: 2,
    });
    expect(lvl2Sale.level).toBe(2);
    expect(lvl2Sale.domains).toContain('sales');

    // Level 3 complex analytical / comparative / ambiguous routing (keeps full tools!)
    const lvl3Complex = classifyRequestComplexity({
      text: 'Compara mis ventas de esta semana vs la pasada y dime qué producto dejó mayor margen',
      role: 'owner',
      hasActivePending: false,
      hasNonAudioAttachments: false,
      hasPendingImport: false,
      historyLength: 6,
    });
    expect(lvl3Complex.level).toBe(3);
    expect(lvl3Complex.useFullToolSet).toBe(true);

    const lvl3Ambiguous = classifyRequestComplexity({
      text: '¿Y ayer cómo nos fue?',
      role: 'owner',
      hasActivePending: false,
      hasNonAudioAttachments: false,
      hasPendingImport: false,
      historyLength: 4,
    });
    expect(lvl3Ambiguous.level).toBe(3);
    expect(lvl3Ambiguous.useFullToolSet).toBe(true);

    // Dynamic tool selection cuts tool schema overhead sharply for Level 2 turns
    const stockTools = selectDynamicTools(ownerTools, lvl2Stock, false);
    const saleTools = selectDynamicTools(ownerTools, lvl2Sale, false);
    const empSalePlan = classifyRequestComplexity({
      text: 'Vendí 2 refrescos en tarjeta',
      role: 'employee',
      hasActivePending: false,
      hasNonAudioAttachments: false,
      hasPendingImport: false,
      historyLength: 0,
    });
    const empSaleTools = selectDynamicTools(employeeTools, empSalePlan, false);
    const complexTools = selectDynamicTools(ownerTools, lvl3Complex, false);

    expect(stockTools.length).toBeLessThan(ownerTools.length);
    expect(saleTools.length).toBeLessThan(ownerTools.length);
    // Strict RBAC invariant: employee dynamic tools NEVER include financial tools
    expect(empSaleTools.every((t) => t.function.name !== 'get_business_metrics')).toBe(true);
    expect(empSaleTools.every((t) => t.function.name !== 'get_expenses')).toBe(true);
    expect(complexTools.length).toBe(ownerTools.length);

    const lvl2StockTotalTokens = fase5SystemPromptTokens + estimateTokens(JSON.stringify(stockTools));
    const lvl2SaleTotalTokens = fase5SystemPromptTokens + estimateTokens(JSON.stringify(saleTools));
    const lvl3TotalTokens = fase5SystemPromptTokens + estimateTokens(JSON.stringify(complexTools));

    const promptOnlyReductionPct = Math.round(
      ((fase4BaselinePromptTokens - fase5SystemPromptTokens) / fase4BaselinePromptTokens) * 100
    );
    const stockReductionPct = Math.round(
      ((fase4TotalInputTokens - lvl2StockTotalTokens) / fase4TotalInputTokens) * 100
    );
    const saleReductionPct = Math.round(
      ((fase4TotalInputTokens - lvl2SaleTotalTokens) / fase4TotalInputTokens) * 100
    );
    const lvl3ReductionPct = Math.round(
      ((fase4TotalInputTokens - lvl3TotalTokens) / fase4TotalInputTokens) * 100
    );

    expect(promptOnlyReductionPct).toBeGreaterThanOrEqual(45);
    expect(stockReductionPct).toBeGreaterThanOrEqual(50);
    expect(saleReductionPct).toBeGreaterThanOrEqual(55);

    // Compact tool output eliminates null/empty/image_url bloat while preserving all exact numbers
    const bloatedPayload = {
      products: Array.from({ length: 40 }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        name: `Producto ${i + 1}`,
        price: 150 + i,
        stock: 20,
        description: null,
        image_url: 'https://xtumewhjfajrwgadzysi.supabase.co/storage/v1/object/public/products/very-long-url.jpg',
        barcode: '',
        sku: null,
        updated_at: '2026-12-06T12:00:00Z',
        business_id: '11111111-1111-4111-8111-111111111111',
      })),
    };
    const rawJson = JSON.stringify(bloatedPayload);
    const compactJson = serializeCompactToolResult(bloatedPayload);
    const compacted = compactToolResult(bloatedPayload) as { products: Array<Record<string, unknown>> };
    expect(compacted.products.length).toBeLessThanOrEqual(25);
    expect(compacted.products[0].price).toBe(150);
    expect(compacted.products[0].stock).toBe(20);
    expect(compacted.products[0].image_url).toBeUndefined();
    expect(compactJson.length).toBeLessThan(rawJson.length * 0.45);

    // Pricing estimator sanity
    expect(OPENAI_PRICING_TABLE['gpt-4.1-mini'].inputPerMillion).toBe(0.4);
    const estCost = estimateAiCostUsd({
      model: 'gpt-4.1-mini',
      promptTokens: 1400,
      cachedTokens: 700,
      completionTokens: 180,
      audioDurationMs: 6000,
    });
    expect(estCost).toBeGreaterThan(0);
    expect(estCost).toBeLessThan(0.01);

    console.log(
      JSON.stringify({
        benchmark: 'token_optimization',
        fase4SystemPromptTokens: fase4BaselinePromptTokens,
        fase4OwnerToolCount: ownerTools.length,
        fase4ToolSchemaTokens: fullOwnerToolTokens,
        fase4TotalBaselineTokens: fase4TotalInputTokens,
        fase5SystemPromptTokens,
        fase5StaticCacheablePrefixTokens: estimateTokens(CUADRALO_STATIC_SYSTEM_PROMPT),
        promptOnlyReductionPct,
        lvl1LlmTokens: 0,
        lvl2StockToolsCount: stockTools.length,
        lvl2StockTotalTokens,
        lvl2StockReductionPct: stockReductionPct,
        lvl2SaleToolsCount: saleTools.length,
        lvl2SaleTotalTokens,
        lvl2SaleReductionPct: saleReductionPct,
        lvl3ComplexToolsCount: complexTools.length,
        lvl3TotalTokens,
        lvl3ReductionPct,
        toolPayloadBytesBefore: rawJson.length,
        toolPayloadBytesAfter: compactJson.length,
      })
    );
  });

  it('enforces SafeRoleScopedCache isolation across role downgrades, tenants, and TTL', () => {
    const cache = new SafeRoleScopedCache<{ name: string; currency: string }>(100);
    const t0 = 1_000_000;
    cache.set('biz-1', 'user-1', 'admin', { name: 'Ferretería A', currency: 'DOP' }, 60_000, t0);

    expect(cache.get('biz-1', 'user-1', 'admin', t0 + 1000)?.name).toBe('Ferretería A');
    // Immediate miss on live role downgrade (never serves stale admin entry to employee!)
    expect(cache.get('biz-1', 'user-1', 'employee', t0 + 1000)).toBeNull();
    // Immediate miss on different tenant or user
    expect(cache.get('biz-2', 'user-1', 'admin', t0 + 1000)).toBeNull();
    expect(cache.get('biz-1', 'user-2', 'admin', t0 + 1000)).toBeNull();
    // Immediate miss after TTL expiry
    expect(cache.get('biz-1', 'user-1', 'admin', t0 + 60_001)).toBeNull();

    cache.set('biz-1', 'user-1', 'admin', { name: 'Ferretería A', currency: 'DOP' }, 60_000, t0);
    cache.invalidateBusiness('biz-1');
    expect(cache.get('biz-1', 'user-1', 'admin', t0 + 1000)).toBeNull();
  });

  it('validates input guardrails and SHA-256 audio deduplication hashing', async () => {
    expect(validateAiInputGuardrails({ text: 'Hola', attachments: [] }).ok).toBe(true);
    expect(
      validateAiInputGuardrails({
        text: 'x'.repeat(AI_GUARDRAIL_LIMITS.maxMessageChars + 1),
        attachments: [],
      }).errorCode
    ).toBe('MESSAGE_TOO_LONG');
    expect(
      validateAiInputGuardrails({
        text: 'Hola',
        attachments: [{}, {}, {}, {}],
      }).errorCode
    ).toBe('TOO_MANY_ATTACHMENTS');
    expect(
      validateAiInputGuardrails({
        text: '',
        attachments: [
          {
            mime: 'audio/webm',
            name: 'voice.webm',
            data: 'A'.repeat(Math.ceil((AI_GUARDRAIL_LIMITS.maxAudioBytes + 100) * (4 / 3))),
          },
        ],
      }).errorCode
    ).toBe('AUDIO_TOO_LARGE');

    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const h1 = await sha256Hex(bytes);
    const h2 = await sha256Hex(bytes);
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });

  it('keeps ProfileScreen default_payment_method inside owner-only fieldset with all 8 locales in parity', () => {
    const profileSource = readFileSync(resolve(process.cwd(), 'src/screens/ProfileScreen.tsx'), 'utf8');
    expect(profileSource).toContain('defaultPaymentMethod');
    expect(profileSource).toContain('financial.defaultPaymentLabel');
    expect(profileSource).toMatch(/<fieldset[\s\S]*?disabled=\{!owner\b/);

    const locales = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'] as const;
    for (const loc of locales) {
      const fin = (resources as any)[loc]?.translation?.financial;
      expect(typeof fin?.defaultPaymentLabel).toBe('string');
      expect(typeof fin?.defaultPaymentHint).toBe('string');
      expect(typeof fin?.defaultPaymentNone).toBe('string');
    }
  });
});

describe('FASE 5 — Real PostgreSQL EXPLAIN ANALYZE (BEFORE vs AFTER 20261217000000), Telemetry, Dedup, Rate Limit & Scalability', () => {
  let db: PGlite;
  let bizAId: string;
  let bizBId: string;
  let sampleProductId: string;

  beforeAll(async () => {
    db = new PGlite();
    await bootstrapPglite(db);

    await applyMigrations(db, ORDERED_PRE_PHASE5_MIGRATIONS);

    for (const [id, email, name] of [
      [OWNER_A, 'owner-a@perf.test', 'Laura Owner'],
      [ADMIN_A, 'admin-a@perf.test', 'Carlos Admin'],
      [EMPLOYEE_A, 'emp-a@perf.test', 'Sofía Empleada'],
      [OWNER_B, 'owner-b@perf.test', 'Diego Otro'],
    ]) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb);`,
        [id, email, JSON.stringify({ display_name: name })]
      );
    }

    const bA = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Ferretería Escala A', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    bizAId = bA.rows[0].payload.business.id;

    const bB = await asUser(db, OWNER_B, (tx) =>
      tx.query<{ payload: { business: { id: string } } }>(
        `SELECT public.create_business_with_owner('Tienda Escala B', 'DOP', 'America/Santo_Domingo', 'República Dominicana') AS payload;`
      )
    );
    bizBId = bB.rows[0].payload.business.id;

    await db.query(
      `INSERT INTO public.business_members (business_id, user_id, role)
       VALUES ($1, $2, 'admin'), ($1, $3, 'employee');`,
      [bizAId, ADMIN_A, EMPLOYEE_A]
    );

    // Seed representative multi-tenant operational volume BEFORE running 20261217000000
    await db.query(
      `
      INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category, sku)
      SELECT
        $1::uuid,
        'Producto A ' || gs,
        (50 + (gs % 500))::numeric(12,2),
        (30 + (gs % 250))::numeric(12,2),
        100,
        5,
        (ARRAY['Ferretería','Alimentos','Bebidas','Limpieza','Electrónica'])[1 + (gs % 5)],
        'SKU-A-' || gs
      FROM generate_series(1, 2000) AS gs;
      `,
      [bizAId]
    );
    await db.query(
      `
      INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category, sku)
      SELECT
        $1::uuid,
        'Producto B ' || gs,
        (60 + (gs % 400))::numeric(12,2),
        (35 + (gs % 200))::numeric(12,2),
        50,
        5,
        (ARRAY['Ferretería','Alimentos','Bebidas'])[1 + (gs % 3)],
        'SKU-B-' || gs
      FROM generate_series(1, 500) AS gs;
      `,
      [bizBId]
    );

    const pRow = await db.query<{ id: string }>(
      `SELECT id FROM public.products WHERE business_id = $1 ORDER BY name LIMIT 1;`,
      [bizAId]
    );
    sampleProductId = pRow.rows[0].id;

    await db.query(
      `
      INSERT INTO public.sales (business_id, sale_number, total, subtotal, payment_method, status, created_by, created_at)
      SELECT
        CASE WHEN gs <= 1000 THEN $1::uuid ELSE $2::uuid END,
        CASE WHEN gs <= 1000 THEN gs ELSE gs - 1000 END,
        (100 + (gs % 900))::numeric(12,2),
        (100 + (gs % 900))::numeric(12,2),
        (ARRAY['Efectivo','Tarjeta','Transferencia'])[1 + (gs % 3)],
        CASE WHEN gs % 25 = 0 THEN 'voided' ELSE 'completed' END,
        CASE WHEN gs <= 500 THEN $3::uuid WHEN gs <= 1000 THEN $4::uuid ELSE $5::uuid END,
        now() - ((gs % 90) || ' days')::interval
      FROM generate_series(1, 1200) AS gs;
      `,
      [bizAId, bizBId, OWNER_A, EMPLOYEE_A, OWNER_B]
    );

    await db.query(
      `
      INSERT INTO public.expenses (business_id, description, amount, date, category)
      SELECT
        CASE WHEN gs <= 500 THEN $1::uuid ELSE $2::uuid END,
        'Gasto operativo ' || gs,
        (200 + (gs % 1500))::numeric(12,2),
        (current_date - (gs % 90)),
        (ARRAY['compras','servicios','transporte','alquiler','otros'])[1 + (gs % 5)]
      FROM generate_series(1, 600) AS gs;
      `,
      [bizAId, bizBId]
    );

    await db.query(
      `
      INSERT INTO public.inventory_movements (business_id, product_id, type, quantity, previous_stock, new_stock, reason, source, created_at)
      SELECT
        $1::uuid,
        $2::uuid,
        CASE WHEN gs % 2 = 0 THEN 'add' ELSE 'remove' END,
        2,
        100,
        102,
        'Benchmark',
        'import',
        now() - ((gs % 60) || ' hours')::interval
      FROM generate_series(1, 1200) AS gs;
      `,
      [bizAId, sampleProductId]
    );

    await db.query(
      `
      INSERT INTO public.notifications (business_id, type, category, title, message, created_at)
      SELECT
        CASE WHEN gs <= 650 THEN $1::uuid ELSE $2::uuid END,
        CASE WHEN gs % 3 = 0 THEN 'low_stock' WHEN gs % 3 = 1 THEN 'sale_completed' ELSE 'system' END,
        CASE WHEN gs % 3 = 0 THEN 'inventory' WHEN gs % 3 = 1 THEN 'sales' ELSE 'system' END,
        'Notificación ' || gs,
        'Detalle operativo ' || gs,
        now() - (gs || ' minutes')::interval
      FROM generate_series(1, 800) AS gs;
      `,
      [bizAId, bizBId]
    );

    await db.exec('ANALYZE;');
  }, 60000);

  afterAll(async () => {
    await db.close();
  });

  it('measures real PostgreSQL EXPLAIN ANALYZE plans BEFORE vs AFTER 20261217000000 and verifies idempotency & security grants', async () => {
    const queries: Array<{ name: string; sql: string; params: unknown[]; expectedIndex: string }> = [
      {
        name: 'sales_active_range',
        sql: `SELECT id, total, created_at FROM public.sales WHERE business_id = $1 AND status = 'completed' AND created_at >= now() - interval '7 days' ORDER BY created_at DESC LIMIT 50;`,
        params: [bizAId],
        expectedIndex: 'idx_sales_business_status_created_at',
      },
      {
        name: 'sales_employee_own',
        sql: `SELECT id, total, created_at FROM public.sales WHERE business_id = $1 AND created_by = $2 ORDER BY created_at DESC LIMIT 20;`,
        params: [bizAId, EMPLOYEE_A],
        expectedIndex: 'idx_sales_business_creator_created_at',
      },
      {
        name: 'expenses_category_range',
        sql: `SELECT id, description, amount, date FROM public.expenses WHERE business_id = $1 AND category = 'servicios' AND date >= current_date - 30 ORDER BY date DESC;`,
        params: [bizAId],
        expectedIndex: 'idx_expenses_business_date_category',
      },
      {
        name: 'inventory_movements_recent',
        sql: `SELECT id, type, quantity, created_at FROM public.inventory_movements WHERE business_id = $1 ORDER BY created_at DESC LIMIT 25;`,
        params: [bizAId],
        expectedIndex: 'idx_inventory_movements_business_created',
      },
      {
        name: 'products_active_category',
        sql: `SELECT id, name, price, stock FROM public.products WHERE business_id = $1 AND archived_at IS NULL AND lower(category) = 'ferretería' ORDER BY name LIMIT 25;`,
        params: [bizAId],
        expectedIndex: 'idx_products_business_category_active',
      },
      {
        name: 'notifications_category_feed',
        sql: `SELECT id, title, created_at FROM public.notifications WHERE business_id = $1 AND category = 'inventory' ORDER BY created_at DESC LIMIT 25;`,
        params: [bizAId],
        expectedIndex: 'idx_notifications_business_cat_created',
      },
    ];

    const beforeMetrics: Record<string, { ms: number; nodes: string[] }> = {};
    for (const q of queries) {
      const res = await db.query<{ 'QUERY PLAN': any[] }>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q.sql}`,
        q.params
      );
      const root = res.rows[0]['QUERY PLAN'][0];
      beforeMetrics[q.name] = {
        ms: Number(root['Execution Time'].toFixed(3)),
        nodes: extractPlanNodes(root.Plan),
      };
    }

    // Apply FASE 5 migration TWICE to guarantee strict idempotency
    const phase5Sql = readMigration('20261217000000_performance_indexes_telemetry_and_guardrails.sql');
    await db.exec(phase5Sql);
    await db.exec(phase5Sql);
    await db.exec('ANALYZE;');

    const afterMetrics: Record<string, { ms: number; nodes: string[]; usedNewIndex: boolean }> = {};
    let newIndexHits = 0;
    for (const q of queries) {
      const res = await db.query<{ 'QUERY PLAN': any[] }>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q.sql}`,
        q.params
      );
      const root = res.rows[0]['QUERY PLAN'][0];
      const nodes = extractPlanNodes(root.Plan);
      const usedNewIndex = nodes.some((n) => n.includes(q.expectedIndex));
      if (usedNewIndex) newIndexHits += 1;
      afterMetrics[q.name] = {
        ms: Number(root['Execution Time'].toFixed(3)),
        nodes,
        usedNewIndex,
      };
    }

    const idxRes = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE 'idx_%';`
    );
    const idxSet = new Set(idxRes.rows.map((r) => r.indexname));
    for (const expected of [
      'idx_sales_business_status_created_at',
      'idx_sales_business_creator_created_at',
      'idx_sale_items_business_sale_product',
      'idx_expenses_business_date_category',
      'idx_inventory_movements_business_created',
      'idx_products_business_category_active',
      'idx_notifications_business_cat_created',
    ]) {
      expect(idxSet.has(expected)).toBe(true);
    }
    expect(newIndexHits).toBeGreaterThanOrEqual(4);

    // Verify SECURITY DEFINER hardening & zero anon grants on all FASE 5 RPCs
    const fnCheck = await db.query<{ proname: string; proconfig: string[] | null }>(
      `
      SELECT p.proname, p.proconfig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'record_ai_usage_event',
          'get_business_ai_usage_summary',
          'lookup_ai_audio_transcript',
          'store_ai_audio_transcript',
          'check_ai_rate_limit',
          'cleanup_expired_ai_transient_data'
        );
      `
    );
    expect(fnCheck.rows.length).toBe(6);
    for (const fn of fnCheck.rows) {
      expect(fn.proconfig?.some((c) => c.includes('pg_catalog'))).toBe(true);
    }

    await expect(
      asAnon(db, (tx) => tx.query(`SELECT public.check_ai_rate_limit($1);`, [bizAId]))
    ).rejects.toThrow(/permission denied/i);

    console.log(
      JSON.stringify({
        benchmark: 'sql_explain_analyze',
        newIndexHits,
        totalQueries: queries.length,
        before: beforeMetrics,
        after: afterMetrics,
      })
    );
  });

  it('enforces AI usage telemetry RBAC, zero-text privacy, SHA-256 audio dedup isolation, rate limiting, and safe cleanup', async () => {
    // 1. Verify ai_usage_events has ZERO text/content/secret/PIN columns
    const cols = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ai_usage_events';`
    );
    const colNames = cols.rows.map((r) => r.column_name);
    for (const forbidden of ['content', 'message', 'prompt', 'transcript', 'pin', 'secret', 'api_key']) {
      expect(colNames).not.toContain(forbidden);
    }

    // 2. Record numeric telemetry as Owner & Employee
    await asUser(db, OWNER_A, (tx) =>
      tx.query(
        `SELECT public.record_ai_usage_event($1, NULL, 2::smallint, 'gpt-4.1-mini', 820, 110, 400, 1, 0, 0, false, 0::smallint, NULL, 240, 0.00048);`,
        [bizAId]
      )
    );
    await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query(
        `SELECT public.record_ai_usage_event($1, NULL, 2::smallint, 'gpt-4.1-mini', 740, 95, 380, 1, 18432, 5000, false, 0::smallint, NULL, 310, 0.00065);`,
        [bizAId]
      )
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const tomorrowStr = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

    // 3. Owner and Admin can read summary; Employee and cross-tenant Owner B are BLOCKED
    const ownerSummary = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ summary: any }>(
        `SELECT public.get_business_ai_usage_summary($1, $2::date, $3::date) AS summary;`,
        [bizAId, todayStr, tomorrowStr]
      )
    );
    expect(ownerSummary.rows[0].summary.totals.requests_count).toBe(2);
    expect(Number(ownerSummary.rows[0].summary.totals.prompt_tokens)).toBe(1560);
    expect(Number(ownerSummary.rows[0].summary.totals.audio_duration_ms)).toBe(5000);

    const adminSummary = await asUser(db, ADMIN_A, (tx) =>
      tx.query<{ summary: any }>(
        `SELECT public.get_business_ai_usage_summary($1, $2::date, $3::date) AS summary;`,
        [bizAId, todayStr, tomorrowStr]
      )
    );
    expect(adminSummary.rows[0].summary.totals.requests_count).toBe(2);

    await expect(
      asUser(db, EMPLOYEE_A, (tx) =>
        tx.query(`SELECT public.get_business_ai_usage_summary($1, $2::date, $3::date);`, [
          bizAId,
          todayStr,
          tomorrowStr,
        ])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    const empDirectRows = await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query(`SELECT id FROM public.ai_usage_events WHERE business_id = $1;`, [bizAId])
    );
    expect(empDirectRows.rows.length).toBe(0);

    await expect(
      asUser(db, OWNER_B, (tx) =>
        tx.query(`SELECT public.get_business_ai_usage_summary($1, $2::date, $3::date);`, [
          bizAId,
          todayStr,
          tomorrowStr,
        ])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // 4. Audio SHA-256 retry deduplication & strict cross-user isolation
    const audioHash = await sha256Hex(new TextEncoder().encode('fake-audio-opus-payload-v1'));
    const stored = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ ok: boolean }>(
        `SELECT public.store_ai_audio_transcript($1, $2, 'Vende 3 martillos en efectivo', 18432, 900) AS ok;`,
        [bizAId, audioHash]
      )
    );
    expect(stored.rows[0].ok).toBe(true);

    const ownerHit = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ transcript: string | null }>(
        `SELECT public.lookup_ai_audio_transcript($1, $2) AS transcript;`,
        [bizAId, audioHash]
      )
    );
    expect(ownerHit.rows[0].transcript).toBe('Vende 3 martillos en efectivo');

    // Different user in the SAME business MUST NOT see Owner A's audio cache
    const empMiss = await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query<{ transcript: string | null }>(
        `SELECT public.lookup_ai_audio_transcript($1, $2) AS transcript;`,
        [bizAId, audioHash]
      )
    );
    expect(empMiss.rows[0].transcript).toBeNull();

    // 5. DB Rate Limiter (allows legitimate burst, blocks scripted flood cleanly)
    for (let i = 0; i < 3; i++) {
      const rl = await asUser(db, OWNER_A, (tx) =>
        tx.query<{ res: { allowed: boolean; retry_after_seconds: number } }>(
          `SELECT public.check_ai_rate_limit($1, 60, 3, 200) AS res;`,
          [bizAId]
        )
      );
      expect(rl.rows[0].res.allowed).toBe(true);
    }
    const blocked = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ res: { allowed: boolean; reason: string; retry_after_seconds: number } }>(
        `SELECT public.check_ai_rate_limit($1, 60, 3, 200) AS res;`,
        [bizAId]
      )
    );
    expect(blocked.rows[0].res.allowed).toBe(false);
    expect(blocked.rows[0].res.reason).toBe('USER_RATE_LIMIT');
    expect(blocked.rows[0].res.retry_after_seconds).toBeGreaterThan(0);

    await expect(
      asUser(db, OWNER_B, (tx) =>
        tx.query(`SELECT public.check_ai_rate_limit($1);`, [bizAId])
      )
    ).rejects.toThrow(/FORBIDDEN_BUSINESS/);

    // 6. Cleanup RPC strictly service_role only and preserves commercial data
    await expect(
      asUser(db, OWNER_A, (tx) => tx.query(`SELECT public.cleanup_expired_ai_transient_data();`))
    ).rejects.toThrow(/permission denied/i);

    const salesBeforeCleanup = await db.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM public.sales WHERE business_id = $1;`,
      [bizAId]
    );
    const cleanupRes = await asServiceRole(db, (tx) =>
      tx.query<{ res: Record<string, number> }>(`SELECT public.cleanup_expired_ai_transient_data() AS res;`)
    );
    expect(Object.values(cleanupRes.rows[0].res).every((v) => typeof v === 'number')).toBe(true);

    const salesAfterCleanup = await db.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM public.sales WHERE business_id = $1;`,
      [bizAId]
    );
    expect(salesAfterCleanup.rows[0].c).toBe(salesBeforeCleanup.rows[0].c);
  });

  it('persists businesses.default_payment_method strictly for owners and blocks admin/employee edits', async () => {
    await asUser(db, OWNER_A, (tx) =>
      tx.query(
        `UPDATE public.businesses SET default_payment_method = 'Tarjeta' WHERE id = $1;`,
        [bizAId]
      )
    );
    const readBack = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ default_payment_method: string | null }>(
        `SELECT default_payment_method FROM public.businesses WHERE id = $1;`,
        [bizAId]
      )
    );
    expect(readBack.rows[0].default_payment_method).toBe('Tarjeta');

    await expect(
      asUser(db, OWNER_A, (tx) =>
        tx.query(
          `UPDATE public.businesses SET default_payment_method = 'Cripto' WHERE id = $1;`,
          [bizAId]
        )
      )
    ).rejects.toThrow();

    const adminAttempt = await asUser(db, ADMIN_A, (tx) =>
      tx.query(
        `UPDATE public.businesses SET default_payment_method = 'Efectivo' WHERE id = $1 RETURNING id;`,
        [bizAId]
      )
    );
    expect(adminAttempt.rows.length).toBe(0);

    const empAttempt = await asUser(db, EMPLOYEE_A, (tx) =>
      tx.query(
        `UPDATE public.businesses SET default_payment_method = 'Efectivo' WHERE id = $1 RETURNING id;`,
        [bizAId]
      )
    );
    expect(empAttempt.rows.length).toBe(0);

    await asUser(db, OWNER_A, (tx) =>
      tx.query(
        `UPDATE public.businesses SET default_payment_method = NULL WHERE id = $1;`,
        [bizAId]
      )
    );
    const cleared = await asUser(db, OWNER_A, (tx) =>
      tx.query<{ default_payment_method: string | null }>(
        `SELECT default_payment_method FROM public.businesses WHERE id = $1;`,
        [bizAId]
      )
    );
    expect(cleared.rows[0].default_payment_method).toBeNull();
  });

  it('executes real scalability benchmarks: 100 businesses, 25,000 products, 100-turn memory, concurrent sales & massive notifications', async () => {
    // 1. Multi-tenant benchmark: seed 100 additional businesses + owners
    const tMultiStart = performance.now();
    await db.exec(`
      WITH new_users AS (
        INSERT INTO auth.users (id, email, raw_user_meta_data)
        SELECT
          ('99999999-9999-4999-8999-' || lpad(gs::text, 12, '0'))::uuid,
          'tenant' || gs || '@scale.test',
          '{"display_name":"Tenant Owner"}'::jsonb
        FROM generate_series(1, 100) AS gs
        RETURNING id
      ),
      numbered_users AS (
        SELECT id AS user_id, row_number() OVER () AS rn FROM new_users
      ),
      new_biz AS (
        INSERT INTO public.businesses (name, currency, timezone, country, created_by)
        SELECT 'Negocio Multi ' || rn, 'DOP', 'America/Santo_Domingo', 'República Dominicana', user_id
        FROM numbered_users
        RETURNING id, created_by
      )
      INSERT INTO public.business_members (business_id, user_id, role)
      SELECT id, created_by, 'owner'
      FROM new_biz;
    `);
    const multiSeedMs = Number((performance.now() - tMultiStart).toFixed(2));
    const totalBusinesses = await db.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.businesses;`);
    expect(totalBusinesses.rows[0].c).toBeGreaterThanOrEqual(102);

    // 2. Large catalog benchmarks: 2,000 -> 10,000 -> 25,000 products in Business A
    const catalogBenchmarks: Record<string, { totalProducts: number; summaryP50Ms: number; summaryP95Ms: number; categoryP95Ms: number }> = {};

    const measureCatalog = async (label: string, expectedTotal: number) => {
      await db.exec('ANALYZE public.products;');
      const summaryTimes: number[] = [];
      const categoryTimes: number[] = [];
      let reportedTotal = 0;
      for (let i = 0; i < 10; i++) {
        const t0 = performance.now();
        const r = await asUser(db, OWNER_A, (tx) =>
          tx.query<{ summary: { registeredProducts?: number; registered_products?: number; total_products?: number } }>(
            `SELECT public.ai_inventory_summary($1) AS summary;`,
            [bizAId]
          )
        );
        summaryTimes.push(performance.now() - t0);
        const s = r.rows[0].summary;
        reportedTotal = Number(s.registeredProducts ?? s.registered_products ?? s.total_products ?? 0);

        const t1 = performance.now();
        await asUser(db, OWNER_A, (tx) =>
          tx.query(
            `SELECT id, name, price, stock FROM public.products WHERE business_id = $1 AND archived_at IS NULL AND lower(category) = 'ferretería' ORDER BY name LIMIT 50;`,
            [bizAId]
          )
        );
        categoryTimes.push(performance.now() - t1);
      }
      summaryTimes.sort((a, b) => a - b);
      categoryTimes.sort((a, b) => a - b);
      expect(reportedTotal).toBe(expectedTotal);
      catalogBenchmarks[label] = {
        totalProducts: reportedTotal,
        summaryP50Ms: percentile(summaryTimes, 50),
        summaryP95Ms: percentile(summaryTimes, 95),
        categoryP95Ms: percentile(categoryTimes, 95),
      };
    };

    await measureCatalog('2000_products', 2000);

    await db.query(
      `
      INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category, sku)
      SELECT
        $1::uuid,
        'Producto Escala ' || gs,
        (75 + (gs % 600))::numeric(12,2),
        (40 + (gs % 300))::numeric(12,2),
        25,
        5,
        (ARRAY['Ferretería','Alimentos','Bebidas','Limpieza','Electrónica'])[1 + (gs % 5)],
        'SKU-10K-' || gs
      FROM generate_series(2001, 10000) AS gs;
      `,
      [bizAId]
    );
    await measureCatalog('10000_products', 10000);

    await db.query(
      `
      INSERT INTO public.products (business_id, name, price, cost_price, stock, min_stock, category, sku)
      SELECT
        $1::uuid,
        'Producto Escala ' || gs,
        (80 + (gs % 700))::numeric(12,2),
        (45 + (gs % 350))::numeric(12,2),
        15,
        5,
        (ARRAY['Ferretería','Alimentos','Bebidas','Limpieza','Electrónica'])[1 + (gs % 5)],
        'SKU-25K-' || gs
      FROM generate_series(10001, 25000) AS gs;
      `,
      [bizAId]
    );
    await measureCatalog('25000_products', 25000);

    // 3. Massive notifications unread count accuracy (> 100 rows, exact server count)
    const notifTimes: number[] = [];
    let unreadCount = 0;
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      const res = await asUser(db, OWNER_A, (tx) =>
        tx.query<{ c: number }>(`SELECT public.get_unread_notifications_count($1) AS c;`, [bizAId])
      );
      notifTimes.push(performance.now() - t0);
      unreadCount = Number(res.rows[0].c);
    }
    notifTimes.sort((a, b) => a - b);
    expect(unreadCount).toBeGreaterThanOrEqual(650);

    // 4. Concurrent sales burst (20 rapid sales on same product -> exact stock deduction, zero drift, zero duplicates)
    const stockBefore = await db.query<{ stock: number }>(
      `SELECT stock FROM public.products WHERE id = $1;`,
      [sampleProductId]
    );
    const saleLatencies: number[] = [];
    const saleResults = await Promise.all(
      Array.from({ length: 20 }, async (_, idx) => {
        const t0 = performance.now();
        const r = await asUser(db, EMPLOYEE_A, (tx) =>
          tx.query<{ sale: any }>(
            `SELECT public.complete_sale($1, 'Efectivo', $2::jsonb, NULL, $3) AS sale;`,
            [
              bizAId,
              JSON.stringify([{ productId: sampleProductId, quantity: 1 }]),
              `phase5-concurrent-sale-${idx}`,
            ]
          )
        );
        saleLatencies.push(performance.now() - t0);
        return r.rows[0].sale;
      })
    );
    saleLatencies.sort((a, b) => a - b);
    expect(saleResults.length).toBe(20);
    const uniqueSaleIds = new Set(saleResults.map((s) => s.id));
    expect(uniqueSaleIds.size).toBe(20);

    const stockAfter = await db.query<{ stock: number }>(
      `SELECT stock FROM public.products WHERE id = $1;`,
      [sampleProductId]
    );
    expect(stockAfter.rows[0].stock).toBe(stockBefore.rows[0].stock - 20);

    // 5. 50-turn & 100-turn conversation memory compression & bounded prompt tokens
    let mem = createEmptyMemory();
    const allTurns: Array<{ id: number; role: 'user' | 'assistant'; content: string }> = [];
    const tokenSnapshots: Record<string, number> = {};
    const sysPrompt = buildCuadraloSystemPrompt({
      businessName: 'Ferretería Escala A',
      currency: 'DOP',
      role: 'owner',
      lang: 'es',
      today: '2026-12-06',
    });

    for (let turn = 1; turn <= 100; turn++) {
      allTurns.push(
        {
          id: turn * 2 - 1,
          role: 'user',
          content:
            turn === 1
              ? 'Recuerda que mi proveedor principal es Ferretería del Caribe y quiero revisar Martillo'
              : `Consulta operativa turno ${turn} sobre stock y ventas del producto ${turn % 10}`,
        },
        {
          id: turn * 2,
          role: 'assistant',
          content: `Respuesta turno ${turn}: todo verificado correctamente en tu inventario.`,
        }
      );

      if (allTurns.length > 16) {
        const older = allTurns.slice(0, allTurns.length - 16);
        const delta = older.filter(
          (m) => mem.summarizedUpToMessageId === null || m.id > mem.summarizedUpToMessageId
        );
        if (delta.length > 0) {
          const rolled = buildProgressiveConversationSummary({
            existingSummary: mem.conversationSummary,
            olderTurns: delta,
            memory: mem,
          });
          mem = mergeConversationMemory(mem, {
            conversationSummary: rolled.summary,
            summarizedUpToMessageId: rolled.summarizedUpToMessageId,
            activeProduct: {
              id: sampleProductId,
              name: 'Producto A 1',
              sku: 'SKU-A-1',
              barcode: null,
              archived: false,
              lastSeenAt: new Date().toISOString(),
            },
          });
        }
      }

      if (turn === 50 || turn === 100) {
        const built = buildStructuredConversationMessages({
          systemPrompt: sysPrompt,
          contextSnapshot: { currency: 'DOP', role: 'owner' },
          memory: mem,
          history: allTurns,
          currentUserMessage: '¿Quién era mi proveedor principal?',
          maxHistoryTurns: 10,
        });
        tokenSnapshots[`turn_${turn}_full_prompt_tokens`] = estimateApproxTokens(built);
        // Selective recall check: Turn-1 fact is surfaced even at Turn 50 & Turn 100!
        const serialized = JSON.stringify(built);
        expect(serialized).toContain('Ferretería del Caribe');
      }
    }

    // Even at 100 turns, total prompt + memory + sliding window stays strictly bounded (< 1,600 tokens!)
    expect(tokenSnapshots.turn_50_full_prompt_tokens).toBeLessThan(1600);
    expect(tokenSnapshots.turn_100_full_prompt_tokens).toBeLessThan(1600);
    expect(mem.conversationSummary?.length ?? 0).toBeLessThanOrEqual(1600);

    const heapMb = Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1));

    console.log(
      JSON.stringify({
        benchmark: 'scalability_executed_local_pglite',
        multiTenantBusinessesSeeded: totalBusinesses.rows[0].c,
        multiTenantSeedMs: multiSeedMs,
        catalogBenchmarks,
        notificationsUnreadCount: unreadCount,
        notificationsCountP50Ms: percentile(notifTimes, 50),
        notificationsCountP95Ms: percentile(notifTimes, 95),
        concurrentSalesCount: 20,
        concurrentSalesP50Ms: percentile(saleLatencies, 50),
        concurrentSalesP95Ms: percentile(saleLatencies, 95),
        concurrentSalesP99Ms: percentile(saleLatencies, 99),
        concurrentSalesExactStockVerified: true,
        conversationMemoryBoundedTokens: tokenSnapshots,
        heapUsedMb: heapMb,
      })
    );
  }, 60000);
});
