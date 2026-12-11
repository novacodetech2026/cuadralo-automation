import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { languages } from '../src/i18n/account';
import { analyzeBusinessGrowthOpportunities } from '../src/utils/growthInsightsEngine';
import type {
  Expense,
  InventoryMovement,
  Product,
  Sale,
} from '../src/types/cuadralo';

const REF_NOW = new Date('2026-12-08T16:00:00Z');
const TZ = 'America/Santo_Domingo';

function daysAgoIso(daysAgo: number, hourUtc = 15): string {
  const d = new Date(REF_NOW.getTime() - daysAgo * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
}

function daysAgoDateKey(daysAgo: number): string {
  return daysAgoIso(daysAgo).slice(0, 10);
}

function makeProduct(overrides: Partial<Product> & { id: string; name: string }): Product {
  return {
    id: overrides.id,
    name: overrides.name,
    price: overrides.price ?? 100,
    costPrice: overrides.costPrice,
    stock: overrides.stock ?? 20,
    minStock: overrides.minStock ?? 5,
    unit: overrides.unit ?? 'ud',
    createdAt: overrides.createdAt ?? daysAgoIso(90),
    ...overrides,
  };
}

function makeSale(
  id: string,
  daysAgo: number,
  items: Array<{ productId: string; productName: string; quantity: number; unitPrice: number }>,
  options?: { status?: 'completed' | 'voided'; discount?: number; taxAmount?: number }
): Sale {
  const subtotal = items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const discount = options?.discount ?? 0;
  const taxAmount = options?.taxAmount ?? 0;
  const total = Math.max(0, subtotal - discount + taxAmount);
  return {
    id,
    items: items.map((i) => ({
      productId: i.productId,
      productName: i.productName,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      lineTotal: i.quantity * i.unitPrice,
    })),
    subtotal,
    discount,
    taxAmount,
    total,
    paymentMethod: 'Efectivo',
    status: options?.status ?? 'completed',
    createdAt: daysAgoIso(daysAgo),
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
  };
}

function makeExpense(
  id: string,
  daysAgo: number,
  amount: number,
  category: Expense['category']
): Expense {
  return {
    id,
    description: `Gasto ${id}`,
    amount,
    category,
    date: daysAgoDateKey(daysAgo),
    createdAt: daysAgoIso(daysAgo),
  };
}

describe('Cuadralo Insights — deterministic BI engine', () => {
  it('returns insufficient data and zero invented insights when business has sparse records', () => {
    const result = analyzeBusinessGrowthOpportunities({
      products: [makeProduct({ id: 'p1', name: 'Café', price: 150, stock: 10 })],
      sales: [makeSale('s1', 1, [{ productId: 'p1', productName: 'Café', quantity: 1, unitPrice: 150 }])],
      expenses: [],
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });

    expect(result.dataSufficiency).toBe('insufficient');
    expect(result.candidates).toHaveLength(0);
    expect(result.dataSignature).toBe('insufficient:empty');
  });

  it('returns insufficient data and zero recommendations when catalog has products but no sales history', () => {
    const result = analyzeBusinessGrowthOpportunities({
      products: [
        makeProduct({ id: 'p1', name: 'Camisa Lino', price: 900, stock: 12 }),
        makeProduct({ id: 'p2', name: 'Pantalón Azul', price: 1200, stock: 10 }),
        makeProduct({ id: 'p3', name: 'Cinturón Cuero', price: 650, stock: 8 }),
      ],
      sales: [],
      expenses: [makeExpense('e1', 3, 5000, 'alquiler'), makeExpense('e2', 5, 1500, 'servicios')],
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });

    expect(result.dataSufficiency).toBe('insufficient');
    expect(result.candidates).toHaveLength(0);
  });

  it('suppresses irrelevant one-off discount alerts, archived cross-sell targets, and duplicate expense category cards', () => {
    const products: Product[] = [
      makeProduct({ id: 'p1', name: 'Café Molido', price: 300, costPrice: 120, stock: 25 }),
      makeProduct({ id: 'p2', name: 'Azúcar Morena', price: 150, costPrice: 80, stock: 25, archivedAt: daysAgoIso(1) }),
      makeProduct({ id: 'p3', name: 'Taza Cerámica', price: 250, costPrice: 100, stock: 25 }),
    ];
    const sales: Sale[] = [
      makeSale('s1', 2, [
        { productId: 'p1', productName: 'Café Molido', quantity: 2, unitPrice: 300 },
        { productId: 'p2', productName: 'Azúcar Morena', quantity: 1, unitPrice: 150 },
      ], { discount: 250 }),
      makeSale('s2', 5, [
        { productId: 'p1', productName: 'Café Molido', quantity: 2, unitPrice: 300 },
        { productId: 'p2', productName: 'Azúcar Morena', quantity: 1, unitPrice: 150 },
      ]),
      makeSale('s3', 9, [
        { productId: 'p1', productName: 'Café Molido', quantity: 2, unitPrice: 300 },
        { productId: 'p2', productName: 'Azúcar Morena', quantity: 1, unitPrice: 150 },
      ]),
    ];
    // Single category dominates >=70% of expenses and spiked vs prior period
    const expenses: Expense[] = [
      makeExpense('ep1', 40, 1000, 'alquiler'),
      makeExpense('ec1', 4, 1500, 'alquiler'),
      makeExpense('ec2', 12, 1500, 'alquiler'),
    ];

    const result = analyzeBusinessGrowthOpportunities({
      products,
      sales,
      expenses,
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });

    // Only 1 discounted sale -> should NOT fire discount erosion alert
    expect(result.candidates.some((c) => c.fingerprint === 'loss_prevention:discount_erosion_30d')).toBe(false);
    // Archived product p2 -> should NOT suggest creating a combo with an archived product
    expect(result.candidates.some((c) => c.fingerprint.startsWith('cross_sell:pair:'))).toBe(false);
    // Spiking category already dominates 100% of expenses -> should NOT emit duplicate high_operating_ratio card
    expect(result.candidates.some((c) => c.fingerprint === 'expense_reduction:spike:alquiler')).toBe(true);
    expect(result.candidates.some((c) => c.fingerprint === 'expense_reduction:high_operating_ratio')).toBe(false);
  });

  it('detects all 8 commercial intelligence domains on real operational data without duplicates', () => {
    const products: Product[] = [
      makeProduct({ id: 'p-cemento', name: 'Cemento Gris', price: 500, costPrice: 450, stock: 2, minStock: 10 }),
      makeProduct({ id: 'p-arena', name: 'Arena Fina', price: 300, costPrice: 180, stock: 40 }),
      makeProduct({ id: 'p-lento', name: 'Lámpara Decorativa', price: 400, costPrice: 200, stock: 30 }),
      makeProduct({ id: 'p-extra', name: 'Brocha 3"', price: 120, costPrice: 60, stock: 25 }),
    ];

    const prevSales: Sale[] = [
      makeSale('prev-1', 35, [{ productId: 'p-cemento', productName: 'Cemento Gris', quantity: 10, unitPrice: 500 }]),
      makeSale('prev-2', 40, [{ productId: 'p-cemento', productName: 'Cemento Gris', quantity: 10, unitPrice: 500 }]),
      makeSale('prev-3', 45, [{ productId: 'p-cemento', productName: 'Cemento Gris', quantity: 10, unitPrice: 500 }]),
      makeSale('prev-4', 50, [{ productId: 'p-cemento', productName: 'Cemento Gris', quantity: 10, unitPrice: 500 }]),
    ];

    const currentSales: Sale[] = [
      makeSale('cur-1', 3, [
        { productId: 'p-cemento', productName: 'Cemento Gris', quantity: 6, unitPrice: 500 },
        { productId: 'p-arena', productName: 'Arena Fina', quantity: 4, unitPrice: 300 },
      ], { discount: 500 }),
      makeSale('cur-2', 10, [
        { productId: 'p-cemento', productName: 'Cemento Gris', quantity: 5, unitPrice: 500 },
        { productId: 'p-arena', productName: 'Arena Fina', quantity: 3, unitPrice: 300 },
      ], { discount: 400 }),
      makeSale('cur-3', 17, [
        { productId: 'p-cemento', productName: 'Cemento Gris', quantity: 4, unitPrice: 500 },
        { productId: 'p-arena', productName: 'Arena Fina', quantity: 2, unitPrice: 300 },
      ], { discount: 300 }),
      makeSale('cur-4', 1, [{ productId: 'p-extra', productName: 'Brocha 3"', quantity: 2, unitPrice: 120 }]),
      makeSale('cur-5', 2, [{ productId: 'p-extra', productName: 'Brocha 3"', quantity: 2, unitPrice: 120 }]),
      makeSale('cur-6', 8, [{ productId: 'p-extra', productName: 'Brocha 3"', quantity: 2, unitPrice: 120 }]),
      makeSale('cur-7', 9, [{ productId: 'p-extra', productName: 'Brocha 3"', quantity: 2, unitPrice: 120 }]),
      makeSale('cur-8', 15, [{ productId: 'p-extra', productName: 'Brocha 3"', quantity: 2, unitPrice: 120 }]),
      makeSale('void-1', 4, [{ productId: 'p-cemento', productName: 'Cemento Gris', quantity: 2, unitPrice: 500 }], { status: 'voided' }),
      makeSale('void-2', 6, [{ productId: 'p-arena', productName: 'Arena Fina', quantity: 3, unitPrice: 300 }], { status: 'voided' }),
    ];

    const expenses: Expense[] = [
      makeExpense('exp-prev-1', 40, 1000, 'transporte'),
      makeExpense('exp-cur-1', 5, 3500, 'transporte'),
      makeExpense('exp-cur-2', 12, 4500, 'alquiler'),
    ];

    const movements: InventoryMovement[] = [
      {
        id: 'm1',
        productId: 'p-cemento',
        type: 'remove',
        quantity: 4,
        previousStock: 10,
        newStock: 6,
        reason: 'Sacos dañados por humedad',
        source: 'manual_adjustment',
        createdAt: daysAgoIso(7),
      },
      {
        id: 'm2',
        productId: 'p-cemento',
        type: 'remove',
        quantity: 3,
        previousStock: 6,
        newStock: 3,
        reason: 'Rotura en almacén',
        source: 'manual_adjustment',
        createdAt: daysAgoIso(14),
      },
    ];

    const result = analyzeBusinessGrowthOpportunities({
      products,
      sales: [...prevSales, ...currentSales],
      expenses,
      inventoryMovements: movements,
      currency: 'USD',
      timezone: 'America/New_York',
      language: 'es',
      now: REF_NOW,
    });

    expect(result.dataSufficiency).toBe('sufficient');
    expect(result.dataSignature.length).toBeGreaterThan(10);

    const types = new Set(result.candidates.map((c) => c.insightType));
    expect(types.has('sales_growth')).toBe(true);
    expect(types.has('pricing_margin')).toBe(true);
    expect(types.has('low_rotation')).toBe(true);
    expect(types.has('expense_reduction')).toBe(true);
    expect(types.has('cross_sell_promo')).toBe(true);
    expect(types.has('strategic_restock')).toBe(true);
    expect(types.has('demand_trend')).toBe(true);
    expect(types.has('loss_prevention')).toBe(true);

    const fingerprints = result.candidates.map((c) => c.fingerprint);
    expect(new Set(fingerprints).size).toBe(fingerprints.length);

    for (const candidate of result.candidates) {
      expect(candidate.currency).toBe('USD');
      expect(candidate.aiContextPrompt.length).toBeGreaterThan(20);
      expect(candidate.title).not.toContain('{{');
      expect(candidate.finding).not.toContain('{{');
      expect(candidate.strategy).not.toContain('{{');
    }
  });

  it('keeps dataSignature stable on minor noise but invalidates cache when business data changes significantly', () => {
    const baseProducts: Product[] = [
      makeProduct({ id: 'p1', name: 'Taladro 18V', price: 100, costPrice: 88, stock: 1 }),
      makeProduct({ id: 'p2', name: 'Caja Herramientas', price: 80, costPrice: 40, stock: 30 }),
      makeProduct({ id: 'p3', name: 'Guantes', price: 20, costPrice: 10, stock: 40 }),
    ];
    const baseSales: Sale[] = [
      makeSale('s1', 2, [{ productId: 'p1', productName: 'Taladro 18V', quantity: 5, unitPrice: 100 }]),
      makeSale('s2', 6, [{ productId: 'p1', productName: 'Taladro 18V', quantity: 5, unitPrice: 100 }]),
      makeSale('s3', 12, [{ productId: 'p1', productName: 'Taladro 18V', quantity: 5, unitPrice: 100 }]),
      makeSale('s0', 14, [{ productId: 'p3', productName: 'Guantes', quantity: 1, unitPrice: 20 }]),
      makeSale('s0b', 16, [{ productId: 'p3', productName: 'Guantes', quantity: 1, unitPrice: 20 }]),
    ];

    const baseline = analyzeBusinessGrowthOpportunities({
      products: baseProducts,
      sales: baseSales,
      expenses: [],
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });

    // Minor non-material change (+1.3% revenue on an already-active SKU) preserves signature & 12h cache
    const minorChange = analyzeBusinessGrowthOpportunities({
      products: baseProducts,
      sales: [
        ...baseSales,
        makeSale('s4', 1, [{ productId: 'p3', productName: 'Guantes', quantity: 1, unitPrice: 20 }]),
      ],
      expenses: [],
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });
    expect(minorChange.dataSignature).toBe(baseline.dataSignature);

    // Significant operational change: owner restocks Taladro 18V from 1 -> 50 units
    const afterRestock = analyzeBusinessGrowthOpportunities({
      products: [
        makeProduct({ id: 'p1', name: 'Taladro 18V', price: 100, costPrice: 88, stock: 50 }),
        baseProducts[1],
        baseProducts[2],
      ],
      sales: baseSales,
      expenses: [],
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });

    expect(afterRestock.dataSignature).not.toBe(baseline.dataSignature);
    expect(baseline.candidates.some((c) => c.insightType === 'strategic_restock')).toBe(true);
    expect(afterRestock.candidates.some((c) => c.insightType === 'strategic_restock')).toBe(false);

    // Resolving low margin too (raising price from 100 -> 150) removes pricing_margin and changes signature again
    const afterMarginFix = analyzeBusinessGrowthOpportunities({
      products: [
        makeProduct({ id: 'p1', name: 'Taladro 18V', price: 150, costPrice: 88, stock: 50 }),
        baseProducts[1],
        baseProducts[2],
      ],
      sales: baseSales,
      expenses: [],
      inventoryMovements: [],
      currency: 'DOP',
      timezone: TZ,
      language: 'es',
      now: REF_NOW,
    });

    expect(afterMarginFix.dataSignature).not.toBe(afterRestock.dataSignature);
    expect(afterMarginFix.candidates.some((c) => c.insightType === 'pricing_margin')).toBe(false);
  });

  it('keeps impactAmount null when product unit costs are missing instead of fabricating a figure', () => {
    const products: Product[] = [
      makeProduct({ id: 'p1', name: 'Camiseta Azul', price: 25, costPrice: undefined, stock: 30 }),
      makeProduct({ id: 'p2', name: 'Gorra Negra', price: 15, costPrice: undefined, stock: 25 }),
      makeProduct({ id: 'p3', name: 'Medias Pack', price: 10, costPrice: undefined, stock: 40 }),
    ];
    const sales: Sale[] = [
      makeSale('s1', 2, [{ productId: 'p1', productName: 'Camiseta Azul', quantity: 4, unitPrice: 25 }]),
      makeSale('s2', 5, [{ productId: 'p2', productName: 'Gorra Negra', quantity: 4, unitPrice: 15 }]),
      makeSale('s3', 8, [{ productId: 'p1', productName: 'Camiseta Azul', quantity: 3, unitPrice: 25 }]),
    ];

    const result = analyzeBusinessGrowthOpportunities({
      products,
      sales,
      expenses: [],
      inventoryMovements: [],
      currency: 'EUR',
      timezone: 'Europe/Madrid',
      language: 'en',
      now: REF_NOW,
    });

    const missingCostInsight = result.candidates.find(
      (c) => c.fingerprint === 'pricing_margin:missing_costs_top_sellers'
    );
    expect(missingCostInsight).toBeDefined();
    expect(missingCostInsight?.impactAmount).toBeNull();
    expect(missingCostInsight?.impactLabel).toBeNull();
  });

  it('produces clean localized insights across all 8 supported languages with zero unresolved placeholders', () => {
    const products: Product[] = [
      makeProduct({ id: 'p1', name: 'Producto A', price: 100, costPrice: 90, stock: 1 }),
      makeProduct({ id: 'p2', name: 'Producto B', price: 80, costPrice: 40, stock: 20 }),
      makeProduct({ id: 'p3', name: 'Producto C', price: 60, costPrice: 30, stock: 15 }),
    ];
    const sales: Sale[] = [
      makeSale('s1', 2, [{ productId: 'p1', productName: 'Producto A', quantity: 5, unitPrice: 100 }]),
      makeSale('s2', 6, [{ productId: 'p1', productName: 'Producto A', quantity: 5, unitPrice: 100 }]),
      makeSale('s3', 10, [{ productId: 'p1', productName: 'Producto A', quantity: 5, unitPrice: 100 }]),
    ];

    for (const lang of languages) {
      const result = analyzeBusinessGrowthOpportunities({
        products,
        sales,
        expenses: [],
        inventoryMovements: [],
        currency: 'DOP',
        timezone: TZ,
        language: lang.code,
        now: REF_NOW,
      });

      expect(result.candidates.length).toBeGreaterThan(0);
      for (const item of result.candidates) {
        expect(item.title.trim().length).toBeGreaterThan(5);
        expect(item.finding.trim().length).toBeGreaterThan(10);
        expect(item.strategy.trim().length).toBeGreaterThan(10);
        expect(item.title).not.toContain('{{');
        expect(item.finding).not.toContain('{{');
        expect(item.strategy).not.toContain('{{');
        expect(item.aiContextPrompt).not.toContain('{{');
      }
    }
  });
});

describe('Cuadralo Insights — navigation, AI handoff, and Edge Function safeguards', () => {
  const sidebar = readFileSync(
    new URL('../src/components/ui/DesktopSidebar.tsx', import.meta.url),
    'utf8'
  );
  const profile = readFileSync(
    new URL('../src/screens/ProfileScreen.tsx', import.meta.url),
    'utf8'
  );
  const home = readFileSync(
    new URL('../src/screens/HomeScreen.tsx', import.meta.url),
    'utf8'
  );
  const bottomNav = readFileSync(
    new URL('../src/components/ui/BottomNavigation.tsx', import.meta.url),
    'utf8'
  );
  const insightsScreen = readFileSync(
    new URL('../src/screens/GrowthInsightsScreen.tsx', import.meta.url),
    'utf8'
  );
  const context = readFileSync(
    new URL('../src/store/CuadraloContext.tsx', import.meta.url),
    'utf8'
  );
  const edgeFn = readFileSync(
    new URL('../supabase/functions/cuadralo-insights/index.ts', import.meta.url),
    'utf8'
  );

  it('places Oportunidades de crecimiento directly below Reportes in DesktopSidebar with TrendingUp icon', () => {
    const reportsIdx = sidebar.indexOf("id: 'reportes'");
    const insightsIdx = sidebar.indexOf("id: 'oportunidades'");
    expect(reportsIdx).toBeGreaterThan(-1);
    expect(insightsIdx).toBeGreaterThan(reportsIdx);
    expect(sidebar).toContain('TrendingUp');
    expect(sidebar).toContain("label: t('growthInsights.navLabel')");
    expect(sidebar.slice(insightsIdx, insightsIdx + 160)).toContain('financialOnly: true');
  });

  it('places Oportunidades de crecimiento inside mobile Tu cuenta (ProfileScreen) for managers', () => {
    expect(profile).toContain("navigateTo('oportunidades')");
    expect(profile).toContain("t('growthInsights.navLabel')");
    expect(profile).toContain('TrendingUp');
  });

  it('strictly excludes Oportunidades de crecimiento from HomeScreen and BottomNavigation', () => {
    expect(home).not.toContain('oportunidades');
    expect(home).not.toContain('GrowthInsights');
    expect(bottomNav).not.toContain('oportunidades');
    expect(bottomNav).not.toContain('GrowthInsights');
  });

  it('transmits full selected recommendation data and context cleanly to Cuadralo AI via exploreInsightWithAI', () => {
    const aiServiceSource = readFileSync(
      new URL('../src/services/aiService.ts', import.meta.url),
      'utf8'
    );
    const aiEdgeFn = readFileSync(
      new URL('../supabase/functions/cuadralo-ai/index.ts', import.meta.url),
      'utf8'
    );
    expect(insightsScreen).toContain('exploreInsightWithAI(insight)');
    expect(context).toContain('const exploreInsightWithAI = useCallback');
    expect(context).toContain('setFloatingAIOpen(true)');
    expect(context).toContain('insightContext');
    expect(context).toContain('void sendAIMessage({ text: cleanPrompt, attachments: [], insightContext })');
    expect(aiServiceSource).toContain('insightContext: payload.insightContext');
    expect(aiEdgeFn).toContain('selectedGrowthInsight');
    expect(aiEdgeFn).toContain('contextSnapshot.selectedGrowthInsight');
  });

  it('keeps recommendation generation strictly deterministic with zero LLM/token consumption, RBAC, 12h cache, and stale-active invalidation', () => {
    const migrationSql = readFileSync(
      new URL('../supabase/migrations/20261221000000_cuadralo_insights.sql', import.meta.url),
      'utf8'
    );
    expect(migrationSql).toContain('pg_advisory_xact_lock');
    expect(insightsScreen).toContain('inFlightKeyRef');
    expect(insightsScreen).toContain('hasResolvedActiveInsights');
    expect(edgeFn).toContain('get_business_entitlements');
    expect(edgeFn).toContain("membership.role !== 'owner' && membership.role !== 'admin'");
    expect(edgeFn).toContain('CACHE_TTL_MS');
    expect(edgeFn).toContain('dataChangedSignificantly');
    expect(edgeFn).toContain('hasStaleActiveRows');
    expect(edgeFn).toContain('p_ai_enriched: false');
    expect(edgeFn).toContain('p_tokens_used: 0');
    expect(edgeFn).toContain('p_data_signature');
    // Deterministic engine must NEVER invoke OpenAI/LLMs or consume user monthly ai_queries chat quota
    expect(edgeFn).not.toContain('api.openai.com');
    expect(edgeFn).not.toContain('OPENAI_API_KEY');
    expect(edgeFn).not.toContain('consume_subscription_quota');
  });
});

describe('Real PostgreSQL (PGlite) — Migration 20261221000000_cuadralo_insights.sql: RLS, Multi-Tenant Isolation & Deduplication', () => {
  let db: PGlite;
  const BIZ_A = '11111111-1111-4111-8111-111111111111';
  const BIZ_B = '22222222-2222-4222-8222-222222222222';
  const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ADMIN_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const EMPLOYEE_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const OWNER_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    await db.exec('BEGIN;');
    try {
      await db.exec(`SET LOCAL ROLE authenticated;`);
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      const res = await fn();
      await db.exec('COMMIT;');
      return res;
    } catch (err) {
      await db.exec('ROLLBACK;');
      throw err;
    }
  }

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS auth;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text UNIQUE);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE TABLE public.businesses (id uuid PRIMARY KEY, name text NOT NULL);
      CREATE TABLE public.business_members (
        business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('owner', 'admin', 'employee')),
        PRIMARY KEY (business_id, user_id)
      );

      CREATE SCHEMA IF NOT EXISTS private;
      CREATE OR REPLACE FUNCTION private.can_manage_business(p_business_id uuid)
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public
      AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = p_business_id
            AND bm.user_id = auth.uid()
            AND bm.role IN ('owner', 'admin')
        );
      $$;

      INSERT INTO auth.users (id, email) VALUES
        ('${OWNER_A}', 'owner-a@cuadralo.test'),
        ('${ADMIN_A}', 'admin-a@cuadralo.test'),
        ('${EMPLOYEE_A}', 'emp-a@cuadralo.test'),
        ('${OWNER_B}', 'owner-b@cuadralo.test');

      INSERT INTO public.businesses (id, name) VALUES
        ('${BIZ_A}', 'Ferretería A'),
        ('${BIZ_B}', 'Tienda B');

      INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ('${BIZ_A}', '${OWNER_A}', 'owner'),
        ('${BIZ_A}', '${ADMIN_A}', 'admin'),
        ('${BIZ_A}', '${EMPLOYEE_A}', 'employee'),
        ('${BIZ_B}', '${OWNER_B}', 'owner');
    `);

    const migrationSql = readFileSync(
      new URL('../supabase/migrations/20261221000000_cuadralo_insights.sql', import.meta.url),
      'utf8'
    );
    await db.exec(migrationSql);
  });

  afterAll(async () => {
    await db.close();
  });

  it('persists deduplicated insights, preserves completed/dismissed history, and removes stale active rows', async () => {
    const initialBatch = [
      {
        fingerprint: 'strategic_restock:p1',
        category: 'inventory',
        insight_type: 'strategic_restock',
        priority: 'high',
        title: 'Reabastece Cemento Gris',
        finding: 'Solo quedan 2 unidades con demanda de 0.5/día.',
        strategy: 'Repón 15 unidades para cubrir 3 semanas.',
        period_label: 'Últimos 30 días',
        period_start: '2026-11-09',
        period_end: '2026-12-08',
        impact_amount: 3500,
        impact_label: 'Ingresos en riesgo',
        currency: 'DOP',
        metrics: { stock: 2 },
        ai_context_prompt: 'Diseña un plan de reabastecimiento para Cemento Gris sin alterar stock.',
      },
      {
        fingerprint: 'low_rotation:stagnant_stock_30d',
        category: 'inventory',
        insight_type: 'low_rotation',
        priority: 'medium',
        title: 'Libera capital inmovilizado',
        finding: '1 producto acumula 30 unidades sin ventas.',
        strategy: 'Crea un combo promocional.',
        period_label: 'Últimos 30 días',
        period_start: '2026-11-09',
        period_end: '2026-12-08',
        impact_amount: 3000,
        impact_label: 'Liquidez recuperable',
        currency: 'DOP',
        metrics: { units: 30 },
        ai_context_prompt: 'Diseña una liquidación controlada para inventario lento sin cambios automáticos.',
      },
    ];

    // Owner A syncs initial insights with signature + token tracking
    const firstSync = await asUser(OWNER_A, () =>
      db.query<{ id: string; fingerprint: string; status: string }>(
        `SELECT id, fingerprint, status FROM public.sync_business_insights($1::uuid, $2::jsonb, 'es', 'auto', 'sufficient', true, 'sig-v1', 420)`,
        [BIZ_A, JSON.stringify(initialBatch)]
      )
    );
    expect(firstSync.rows).toHaveLength(2);

    // Admin A marks the restock insight as completed
    const restockId = firstSync.rows.find((r) => r.fingerprint === 'strategic_restock:p1')!.id;
    await asUser(ADMIN_A, () =>
      db.query(
        `UPDATE public.business_insights SET status = 'completed', completed_at = now() WHERE business_id = $1::uuid AND id = $2::uuid`,
        [BIZ_A, restockId]
      )
    );

    // Owner A syncs updated batch: restock still present (must stay completed!), low_rotation resolved (must be removed), new pricing insight added
    const secondBatch = [
      initialBatch[0],
      {
        fingerprint: 'pricing_margin:low_margin:p2',
        category: 'profitability',
        insight_type: 'pricing_margin',
        priority: 'high',
        title: 'Optimiza el margen de Arena Fina',
        finding: 'Margen actual 15% por debajo del objetivo.',
        strategy: 'Evalúa un ajuste gradual de precio.',
        period_label: 'Últimos 30 días',
        period_start: '2026-11-09',
        period_end: '2026-12-08',
        impact_amount: 1200,
        impact_label: 'Ganancia adicional estimada',
        currency: 'DOP',
        metrics: { marginPct: 15 },
        ai_context_prompt: 'Analiza el margen de Arena Fina sin modificar precios todavía.',
      },
    ];

    const secondSync = await asUser(OWNER_A, () =>
      db.query<{ fingerprint: string; status: string }>(
        `SELECT fingerprint, status FROM public.sync_business_insights($1::uuid, $2::jsonb, 'es', 'manual', 'sufficient', false, 'sig-v2', 0)`,
        [BIZ_A, JSON.stringify(secondBatch)]
      )
    );

    const byFp = new Map(secondSync.rows.map((r) => [r.fingerprint, r.status]));
    expect(byFp.size).toBe(2);
    expect(byFp.get('strategic_restock:p1')).toBe('completed'); // History preserved!
    expect(byFp.get('pricing_margin:low_margin:p2')).toBe('active'); // New active insight!
    expect(byFp.has('low_rotation:stagnant_stock_30d')).toBe(false); // Resolved stale active insight removed!

    // Verify run log recorded data_signature and tokens_used accurately
    const runs = await asUser(OWNER_A, () =>
      db.query<{ data_signature: string; tokens_used: number; ai_enriched: boolean }>(
        `SELECT data_signature, tokens_used, ai_enriched FROM public.business_insight_runs WHERE business_id = $1::uuid ORDER BY created_at ASC`,
        [BIZ_A]
      )
    );
    expect(runs.rows).toHaveLength(2);
    expect(runs.rows[0].data_signature).toBe('sig-v1');
    expect(runs.rows[0].tokens_used).toBe(420);
    expect(runs.rows[1].data_signature).toBe('sig-v2');
    expect(runs.rows[1].tokens_used).toBe(0);
  });

  it('strictly blocks employees and enforces cross-tenant business isolation at PostgreSQL RLS & RPC layer', async () => {
    // Employee A cannot read Business A insights or runs
    const empInsights = await asUser(EMPLOYEE_A, () =>
      db.query(`SELECT id FROM public.business_insights WHERE business_id = $1::uuid`, [BIZ_A])
    );
    expect(empInsights.rows).toHaveLength(0);

    const empRuns = await asUser(EMPLOYEE_A, () =>
      db.query(`SELECT id FROM public.business_insight_runs WHERE business_id = $1::uuid`, [BIZ_A])
    );
    expect(empRuns.rows).toHaveLength(0);

    // Employee A calling sync_business_insights throws 42501 Forbidden
    let empRpcError: unknown = null;
    try {
      await asUser(EMPLOYEE_A, () =>
        db.query(
          `SELECT * FROM public.sync_business_insights($1::uuid, '[]'::jsonb, 'es', 'manual', 'sufficient', false, 'sig', 0)`,
          [BIZ_A]
        )
      );
    } catch (err) {
      empRpcError = err;
    }
    expect(empRpcError).not.toBeNull();
    expect(String(empRpcError)).toContain('Forbidden');

    // Owner B cannot read or mutate Business A insights (multi-tenant isolation)
    const crossTenantSelect = await asUser(OWNER_B, () =>
      db.query(`SELECT id FROM public.business_insights WHERE business_id = $1::uuid`, [BIZ_A])
    );
    expect(crossTenantSelect.rows).toHaveLength(0);

    let crossTenantRpcError: unknown = null;
    try {
      await asUser(OWNER_B, () =>
        db.query(
          `SELECT * FROM public.sync_business_insights($1::uuid, '[]'::jsonb, 'es', 'manual', 'sufficient', false, 'sig', 0)`,
          [BIZ_A]
        )
      );
    } catch (err) {
      crossTenantRpcError = err;
    }
    expect(crossTenantRpcError).not.toBeNull();
    expect(String(crossTenantRpcError)).toContain('Forbidden');

    // Owner B can still sync Business B independently
    const bizBSync = await asUser(OWNER_B, () =>
      db.query(
        `SELECT id FROM public.sync_business_insights($1::uuid, '[]'::jsonb, 'en', 'auto', 'insufficient', false, 'insufficient:empty', 0)`,
        [BIZ_B]
      )
    );
    expect(bizBSync.rows).toHaveLength(0);

    // Business A rows remain completely intact
    const bizAStillIntact = await asUser(OWNER_A, () =>
      db.query(`SELECT id FROM public.business_insights WHERE business_id = $1::uuid`, [BIZ_A])
    );
    expect(bizAStillIntact.rows).toHaveLength(2);
  });
});

