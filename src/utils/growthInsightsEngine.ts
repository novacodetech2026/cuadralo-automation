import {
  getLocaleForLanguage,
  normalizeAccountLanguage,
  type AccountLanguage,
} from '../i18n';
import { growthInsightsTranslations } from '../i18n/growthInsights';
import type {
  Expense,
  ExpenseCategory,
  GrowthInsightCandidate,
  GrowthInsightPriority,
  GrowthInsightsAnalysisResult,
  InventoryMovement,
  Product,
  Sale,
} from '../types/cuadralo';
import { formatCurrencyCompact, getDateKeyInTimezone } from './format';
import { roundMoney, roundQuantity } from './quantity';
import {
  addDaysToDateKey,
  dateKeyToUtcNoon,
  filterExpensesByDateKeyBounds,
  filterSalesByDateKeyBounds,
} from './reports';

export interface GrowthInsightsEngineInput {
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  inventoryMovements: InventoryMovement[];
  currency: string;
  timezone: string;
  language?: AccountLanguage | string;
  now?: Date;
}

const EXPENSE_CATEGORY_LABELS: Record<AccountLanguage, Record<ExpenseCategory, string>> = {
  es: {
    compras: 'Compras',
    servicios: 'Servicios',
    transporte: 'Transporte',
    alquiler: 'Alquiler',
    nomina: 'Nómina',
    impuestos: 'Impuestos',
    marketing: 'Marketing',
    otros: 'Otros',
  },
  en: {
    compras: 'Purchases',
    servicios: 'Utilities & services',
    transporte: 'Transport',
    alquiler: 'Rent',
    nomina: 'Payroll',
    impuestos: 'Taxes',
    marketing: 'Marketing',
    otros: 'Other',
  },
  pt: {
    compras: 'Compras',
    servicios: 'Serviços',
    transporte: 'Transporte',
    alquiler: 'Aluguel',
    nomina: 'Folha de pagamento',
    impuestos: 'Impostos',
    marketing: 'Marketing',
    otros: 'Outros',
  },
  fr: {
    compras: 'Achats',
    servicios: 'Services',
    transporte: 'Transport',
    alquiler: 'Loyer',
    nomina: 'Paie',
    impuestos: 'Impôts',
    marketing: 'Marketing',
    otros: 'Autres',
  },
  it: {
    compras: 'Acquisti',
    servicios: 'Servizi',
    transporte: 'Trasporti',
    alquiler: 'Affitto',
    nomina: 'Stipendi',
    impuestos: 'Tasse',
    marketing: 'Marketing',
    otros: 'Altri',
  },
  de: {
    compras: 'Einkäufe',
    servicios: 'Dienstleistungen',
    transporte: 'Transport',
    alquiler: 'Miete',
    nomina: 'Gehälter',
    impuestos: 'Steuern',
    marketing: 'Marketing',
    otros: 'Sonstiges',
  },
  nl: {
    compras: 'Inkopen',
    servicios: 'Diensten',
    transporte: 'Transport',
    alquiler: 'Huur',
    nomina: 'Loonkosten',
    impuestos: 'Belastingen',
    marketing: 'Marketing',
    otros: 'Overig',
  },
  ht: {
    compras: 'Acha',
    servicios: 'Sèvis',
    transporte: 'Transpò',
    alquiler: 'Lwaye',
    nomina: 'Salè',
    impuestos: 'Taks',
    marketing: 'Maketing',
    otros: 'Lòt',
  },
};

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : ''
  );
}

function slugKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'item';
}

function priorityRank(priority: GrowthInsightPriority): number {
  if (priority === 'high') return 3;
  if (priority === 'medium') return 2;
  return 1;
}

/**
 * Deterministic 64-bit hex hash (dual FNV-1a 32-bit lanes) so signatures
 * never truncate regardless of how many candidates a business produces.
 */
function deterministicSignatureHash(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Computes a deterministic signature of significant business findings.
 * Minor 1-5% fluctuations keep the same bucket (preserving the 12h cache),
 * while new/resolved opportunities, priority shifts, or >=15% impact swings
 * always produce a new signature without truncation so recommendations refresh automatically.
 */
export function computeSignificantDataSignature(
  dataSufficiency: GrowthInsightsAnalysisResult['dataSufficiency'],
  candidates: GrowthInsightCandidate[]
): string {
  if (candidates.length === 0) {
    return `${dataSufficiency}:empty`;
  }
  const parts = [...candidates]
    .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint))
    .map((item) => {
      const impactBucket =
        item.impactAmount === null || !Number.isFinite(item.impactAmount) || item.impactAmount <= 0
          ? 'n'
          : String(Math.round(Math.log(item.impactAmount + 1) / Math.log(1.15)));
      return `${item.fingerprint}|${item.priority}|${impactBucket}`;
    });
  const canonical = `${dataSufficiency}:${parts.join(';')}`;
  return `${dataSufficiency}:${parts.length}:${deterministicSignatureHash(canonical)}`;
}

function getWeekdayLabel(weekdayIndex: number, locale: string): string {
  // 2026-01-04 is a Sunday (UTC day 0)
  const baseUtc = new Date(Date.UTC(2026, 0, 4 + ((weekdayIndex % 7) + 7) % 7, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      weekday: 'long',
    }).format(baseUtc);
  } catch {
    const fallback = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return fallback[weekdayIndex] ?? 'day';
  }
}

function getSaleDateKey(sale: Sale, timezone: string): string | null {
  const parsed = new Date(sale.createdAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return getDateKeyInTimezone(parsed, timezone);
}

function getMovementDateKey(movement: InventoryMovement, timezone: string): string | null {
  const parsed = new Date(movement.createdAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return getDateKeyInTimezone(parsed, timezone);
}

/**
 * Pure, deterministic commercial intelligence engine.
 * Grounded exclusively in real business records; never fabricates numbers or generic advice.
 */
export function analyzeBusinessGrowthOpportunities(
  input: GrowthInsightsEngineInput
): GrowthInsightsAnalysisResult {
  const lang = normalizeAccountLanguage(input.language);
  const dict = growthInsightsTranslations[lang];
  const locale = getLocaleForLanguage(lang);
  const currency = (input.currency || 'DOP').trim().toUpperCase();
  const timezone = input.timezone?.trim() || 'UTC';
  const now = input.now ?? new Date();

  const todayKey = getDateKeyInTimezone(now, timezone);
  const last30Start = addDaysToDateKey(todayKey, -29);
  const prev30End = addDaysToDateKey(last30Start, -1);
  const prev30Start = addDaysToDateKey(prev30End, -29);
  const last60Start = addDaysToDateKey(todayKey, -59);

  const bounds30 = { startKey: last30Start, endKey: todayKey };
  const boundsPrev30 = { startKey: prev30Start, endKey: prev30End };
  const bounds60 = { startKey: last60Start, endKey: todayKey };

  const fmtMoney = (amount: number) => formatCurrencyCompact(roundMoney(amount), currency, lang);
  const activeProducts = input.products.filter((p) => !p.archivedAt);
  const productById = new Map<string, Product>(activeProducts.map((p) => [p.id, p]));

  const sales30 = filterSalesByDateKeyBounds(input.sales, bounds30, timezone);
  const salesPrev30 = filterSalesByDateKeyBounds(input.sales, boundsPrev30, timezone);
  const sales60 = filterSalesByDateKeyBounds(input.sales, bounds60, timezone);

  const expenses30 = filterExpensesByDateKeyBounds(input.expenses, bounds30, timezone);
  const expensesPrev30 = filterExpensesByDateKeyBounds(input.expenses, boundsPrev30, timezone);

  const stats = {
    activeProductsCount: activeProducts.length,
    completedSalesLast30d: sales30.length,
    expensesLast30d: expenses30.length,
  };

  // Strict guardrail: never generate recommendations without real operational history
  const hasComparativeSalesHistory = salesPrev30.length >= 3 && sales30.length >= 1;
  const hasComparativeExpenseHistory = expenses30.length >= 2 && expensesPrev30.length >= 1;
  if (
    stats.completedSalesLast30d < 3 &&
    !hasComparativeSalesHistory &&
    !hasComparativeExpenseHistory
  ) {
    return {
      dataSufficiency: 'insufficient',
      dataSignature: computeSignificantDataSignature('insufficient', []),
      candidates: [],
      periodStart: last30Start,
      periodEnd: todayKey,
      stats,
    };
  }

  const candidates: GrowthInsightCandidate[] = [];

  // Aggregate product sales over last 30d
  const productSales30 = new Map<
    string,
    { productId: string; productName: string; units: number; revenue: number; orders: number }
  >();
  const soldProductNames30 = new Set<string>();
  for (const sale of sales30) {
    const seenInSale = new Set<string>();
    for (const item of sale.items) {
      if (item.quantity <= 0) continue;
      const lineTotal = Number.isFinite(item.lineTotal)
        ? item.lineTotal
        : roundMoney(item.quantity * item.unitPrice);
      const key = item.productId || item.productName;
      if (item.productName) {
        soldProductNames30.add(item.productName.trim().toLowerCase());
      }
      const existing = productSales30.get(key);
      if (existing) {
        existing.units = roundQuantity(existing.units + item.quantity);
        existing.revenue = roundMoney(existing.revenue + lineTotal);
        if (!seenInSale.has(key)) existing.orders += 1;
      } else {
        productSales30.set(key, {
          productId: item.productId,
          productName: item.productName,
          units: roundQuantity(item.quantity),
          revenue: roundMoney(lineTotal),
          orders: 1,
        });
      }
      seenInSale.add(key);
    }
  }
  const rankedProducts30 = Array.from(productSales30.values()).sort(
    (a, b) => b.revenue - a.revenue || b.units - a.units
  );

  // =========================================================================
  // 1. SALES GROWTH (revenue drop recovery OR momentum capitalization)
  // =========================================================================
  const rev30 = roundMoney(sales30.reduce((sum, s) => sum + s.total, 0));
  const revPrev30 = roundMoney(salesPrev30.reduce((sum, s) => sum + s.total, 0));

  if (salesPrev30.length >= 3 && revPrev30 > 0 && sales30.length >= 1) {
    const changeRatio = (rev30 - revPrev30) / revPrev30;
    if (changeRatio <= -0.1) {
      const dropPct = Math.round(Math.abs(changeRatio) * 100);
      const gap = roundMoney(Math.max(0, revPrev30 - rev30));
      const vars = {
        dropPct,
        current: fmtMoney(rev30),
        previous: fmtMoney(revPrev30),
        salesCount: sales30.length,
      };
      candidates.push({
        fingerprint: 'sales_growth:revenue_drop_30d',
        category: 'sales',
        insightType: 'sales_growth',
        priority: dropPct >= 20 ? 'high' : 'medium',
        title: interpolate(dict.engine.salesDropTitle, vars),
        finding: interpolate(dict.engine.salesDropFinding, vars),
        strategy: interpolate(dict.engine.salesDropStrategy, vars),
        periodLabel: dict.periods.vsPrevious30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        impactAmount: gap > 0 ? gap : null,
        impactLabel: gap > 0 ? dict.engine.salesDropImpact : null,
        currency,
        metrics: {
          currentRevenue: rev30,
          previousRevenue: revPrev30,
          dropPct,
          salesCount: sales30.length,
        },
        aiContextPrompt: interpolate(dict.engine.salesDropPrompt, vars),
      });
    } else if (changeRatio >= 0.15 && sales30.length >= 3 && rankedProducts30.length > 0) {
      const activeLeader = rankedProducts30.find((entry) => productById.has(entry.productId));
      if (activeLeader) {
      const growthPct = Math.round(changeRatio * 100);
      const leader = activeLeader;
      const avgTicket = roundMoney(rev30 / sales30.length);
      const incrementalImpact = roundMoney(rev30 * 0.1);
      const vars = {
        growthPct,
        current: fmtMoney(rev30),
        previous: fmtMoney(revPrev30),
        product: leader.productName,
        units: leader.units,
        avgTicket: fmtMoney(avgTicket),
      };
      candidates.push({
        fingerprint: `sales_growth:momentum:${slugKey(leader.productId || leader.productName)}`,
        category: 'sales',
        insightType: 'sales_growth',
        priority: 'medium',
        title: interpolate(dict.engine.salesMomentumTitle, vars),
        finding: interpolate(dict.engine.salesMomentumFinding, vars),
        strategy: interpolate(dict.engine.salesMomentumStrategy, vars),
        periodLabel: dict.periods.vsPrevious30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        impactAmount: incrementalImpact > 0 ? incrementalImpact : null,
        impactLabel: incrementalImpact > 0 ? dict.engine.salesMomentumImpact : null,
        currency,
        metrics: {
          currentRevenue: rev30,
          previousRevenue: revPrev30,
          growthPct,
          leaderProduct: leader.productName,
          leaderUnits: leader.units,
          avgTicket,
        },
        aiContextPrompt: interpolate(dict.engine.salesMomentumPrompt, vars),
      });
      }
    }
  }

  // =========================================================================
  // 2. PRICING & MARGINS (thin gross margin OR missing cost data on top sellers)
  // =========================================================================
  const TARGET_MARGIN = 0.28;
  const lowMarginCandidates: Array<{
    product: Product;
    units: number;
    revenue: number;
    margin: number;
    targetPrice: number;
    extraProfit: number;
  }> = [];

  for (const item of rankedProducts30) {
    const product = productById.get(item.productId);
    if (!product || typeof product.costPrice !== 'number' || product.costPrice <= 0 || product.price <= 0) {
      continue;
    }
    if (item.units < 3) continue;
    const margin = (product.price - product.costPrice) / product.price;
    if (margin < 0.22) {
      const targetPrice = roundMoney(product.costPrice / (1 - TARGET_MARGIN));
      const unitLift = Math.max(0, targetPrice - product.price);
      const extraProfit = roundMoney(unitLift * item.units);
      lowMarginCandidates.push({
        product,
        units: item.units,
        revenue: item.revenue,
        margin,
        targetPrice,
        extraProfit,
      });
    }
  }

  lowMarginCandidates.sort((a, b) => b.extraProfit - a.extraProfit);
  if (lowMarginCandidates.length > 0) {
    const topLowMargin = lowMarginCandidates[0];
    const marginPct = Math.round(topLowMargin.margin * 100);
    const vars = {
      product: topLowMargin.product.name,
      revenue: fmtMoney(topLowMargin.revenue),
      units: topLowMargin.units,
      marginPct,
      price: fmtMoney(topLowMargin.product.price),
      cost: fmtMoney(topLowMargin.product.costPrice ?? 0),
      targetPrice: fmtMoney(topLowMargin.targetPrice),
    };
    candidates.push({
      fingerprint: `pricing_margin:low_margin:${slugKey(topLowMargin.product.id)}`,
      category: 'profitability',
      insightType: 'pricing_margin',
      priority: marginPct < 12 ? 'high' : 'medium',
      title: interpolate(dict.engine.lowMarginTitle, vars),
      finding: interpolate(dict.engine.lowMarginFinding, vars),
      strategy: interpolate(dict.engine.lowMarginStrategy, vars),
      periodLabel: dict.periods.last30Days,
      periodStart: last30Start,
      periodEnd: todayKey,
      impactAmount: topLowMargin.extraProfit > 0 ? topLowMargin.extraProfit : null,
      impactLabel: topLowMargin.extraProfit > 0 ? dict.engine.lowMarginImpact : null,
      currency,
      metrics: {
        productId: topLowMargin.product.id,
        productName: topLowMargin.product.name,
        unitsSold: topLowMargin.units,
        revenue: topLowMargin.revenue,
        marginPct,
        price: topLowMargin.product.price,
        costPrice: topLowMargin.product.costPrice,
        targetPrice: topLowMargin.targetPrice,
      },
      aiContextPrompt: interpolate(dict.engine.lowMarginPrompt, vars),
    });
  } else if (rankedProducts30.length >= 2) {
    const topMissingCost = rankedProducts30
      .slice(0, 5)
      .map((entry) => productById.get(entry.productId))
      .filter(
        (prod): prod is Product =>
          Boolean(prod) && (typeof prod!.costPrice !== 'number' || prod!.costPrice <= 0)
      );

    if (topMissingCost.length >= 2) {
      const vars = {
        count: topMissingCost.length,
        product: topMissingCost[0].name,
      };
      candidates.push({
        fingerprint: 'pricing_margin:missing_costs_top_sellers',
        category: 'profitability',
        insightType: 'pricing_margin',
        priority: 'low',
        title: interpolate(dict.engine.missingCostsTitle, vars),
        finding: interpolate(dict.engine.missingCostsFinding, vars),
        strategy: interpolate(dict.engine.missingCostsStrategy, vars),
        periodLabel: dict.periods.last30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        // Never invent a monetary amount when unit costs are unknown
        impactAmount: null,
        impactLabel: null,
        currency,
        metrics: {
          missingCostCount: topMissingCost.length,
          sampleProduct: topMissingCost[0].name,
        },
        aiContextPrompt: interpolate(dict.engine.missingCostsPrompt, vars),
      });
    }
  }

  // =========================================================================
  // 3. LOW ROTATION INVENTORY (tied capital in unsold stock over 30d)
  // =========================================================================
  const cutoffCreatedKey = addDaysToDateKey(todayKey, -14);
  const slowMovers = activeProducts
    .filter((product) => {
      if (product.stock < 5 || product.price <= 0) return false;
      if (productSales30.has(product.id)) return false;
      if (soldProductNames30.has(product.name.trim().toLowerCase())) return false;
      if (product.createdAt) {
        const created = new Date(product.createdAt);
        if (!Number.isNaN(created.getTime())) {
          const createdKey = getDateKeyInTimezone(created, timezone);
          if (createdKey > cutoffCreatedKey) return false;
        }
      }
      return true;
    })
    .map((product) => {
      const unitBasis =
        typeof product.costPrice === 'number' && product.costPrice > 0
          ? product.costPrice
          : product.price;
      const tiedCapital = roundMoney(product.stock * unitBasis);
      return { product, tiedCapital };
    })
    .filter((entry) => entry.tiedCapital > 0)
    .sort((a, b) => b.tiedCapital - a.tiedCapital);

  // Require real recent sales activity so inactive or freshly loaded catalogs never trigger slow-mover alerts
  if (slowMovers.length > 0 && sales30.length >= 3) {
    const totalTiedCapital = roundMoney(
      slowMovers.reduce((sum, entry) => sum + entry.tiedCapital, 0)
    );
    const totalSlowUnits = roundQuantity(
      slowMovers.reduce((sum, entry) => sum + entry.product.stock, 0)
    );
    const leadSlow = slowMovers[0].product;
    // Conservative 50% liquidity recovery estimate via bundles or limited clearance
    const recoverableLiquidity = roundMoney(totalTiedCapital * 0.5);
    const vars = {
      count: slowMovers.length,
      product: leadSlow.name,
      units: totalSlowUnits,
      tiedCapital: fmtMoney(totalTiedCapital),
    };
    candidates.push({
      fingerprint: 'low_rotation:stagnant_stock_30d',
      category: 'inventory',
      insightType: 'low_rotation',
      priority: slowMovers.length >= 3 || totalTiedCapital >= rev30 * 0.25 ? 'high' : 'medium',
      title: interpolate(dict.engine.lowRotationTitle, vars),
      finding: interpolate(dict.engine.lowRotationFinding, vars),
      strategy: interpolate(dict.engine.lowRotationStrategy, vars),
      periodLabel: dict.periods.last30Days,
      periodStart: last30Start,
      periodEnd: todayKey,
      impactAmount: recoverableLiquidity > 0 ? recoverableLiquidity : null,
      impactLabel: recoverableLiquidity > 0 ? dict.engine.lowRotationImpact : null,
      currency,
      metrics: {
        slowProductsCount: slowMovers.length,
        leadProduct: leadSlow.name,
        totalUnits: totalSlowUnits,
        tiedCapital: totalTiedCapital,
      },
      aiContextPrompt: interpolate(dict.engine.lowRotationPrompt, vars),
    });
  }

  // =========================================================================
  // 4. EXPENSE REDUCTION (category spike OR high expense-to-net-revenue ratio)
  // =========================================================================
  const expensesByCategory30 = new Map<ExpenseCategory, { total: number; count: number }>();
  for (const exp of expenses30) {
    const curr = expensesByCategory30.get(exp.category) ?? { total: 0, count: 0 };
    curr.total = roundMoney(curr.total + exp.amount);
    curr.count += 1;
    expensesByCategory30.set(exp.category, curr);
  }

  const expensesByCategoryPrev30 = new Map<ExpenseCategory, number>();
  for (const exp of expensesPrev30) {
    expensesByCategoryPrev30.set(
      exp.category,
      roundMoney((expensesByCategoryPrev30.get(exp.category) ?? 0) + exp.amount)
    );
  }

  let topExpenseSpike: {
    category: ExpenseCategory;
    current: number;
    previous: number;
    delta: number;
    increasePct: number;
  } | null = null;

  for (const [category, statsCat] of expensesByCategory30.entries()) {
    const prev = expensesByCategoryPrev30.get(category) ?? 0;
    if (prev <= 0) continue;
    const increaseRatio = (statsCat.total - prev) / prev;
    if (increaseRatio >= 0.25 && statsCat.total - prev > 0) {
      const delta = roundMoney(statsCat.total - prev);
      if (!topExpenseSpike || delta > topExpenseSpike.delta) {
        topExpenseSpike = {
          category,
          current: statsCat.total,
          previous: prev,
          delta,
          increasePct: Math.round(increaseRatio * 100),
        };
      }
    }
  }

  if (topExpenseSpike) {
    const categoryLabel =
      EXPENSE_CATEGORY_LABELS[lang][topExpenseSpike.category] ?? topExpenseSpike.category;
    const vars = {
      category: categoryLabel,
      increasePct: topExpenseSpike.increasePct,
      current: fmtMoney(topExpenseSpike.current),
      previous: fmtMoney(topExpenseSpike.previous),
    };
    candidates.push({
      fingerprint: `expense_reduction:spike:${topExpenseSpike.category}`,
      category: 'expenses',
      insightType: 'expense_reduction',
      priority: topExpenseSpike.increasePct >= 40 ? 'high' : 'medium',
      title: interpolate(dict.engine.expenseSpikeTitle, vars),
      finding: interpolate(dict.engine.expenseSpikeFinding, vars),
      strategy: interpolate(dict.engine.expenseSpikeStrategy, vars),
      periodLabel: dict.periods.vsPrevious30Days,
      periodStart: last30Start,
      periodEnd: todayKey,
      impactAmount: topExpenseSpike.delta,
      impactLabel: dict.engine.expenseSpikeImpact,
      currency,
      metrics: {
        category: topExpenseSpike.category,
        currentAmount: topExpenseSpike.current,
        previousAmount: topExpenseSpike.previous,
        increasePct: topExpenseSpike.increasePct,
      },
      aiContextPrompt: interpolate(dict.engine.expenseSpikePrompt, vars),
    });
  }

  const totalExpenses30 = roundMoney(expenses30.reduce((sum, e) => sum + e.amount, 0));
  const taxCollected30 = roundMoney(sales30.reduce((sum, s) => sum + (s.taxAmount ?? 0), 0));
  const netRevenue30 = roundMoney(Math.max(0, rev30 - taxCollected30));

  if (
    sales30.length >= 3 &&
    expenses30.length >= 2 &&
    netRevenue30 > 0 &&
    totalExpenses30 / netRevenue30 >= 0.55
  ) {
    const ratioPct = Math.round((totalExpenses30 / netRevenue30) * 100);
    const rankedCategories = Array.from(expensesByCategory30.entries()).sort(
      (a, b) => b[1].total - a[1].total
    );
    const leadCategory = rankedCategories[0];
    // Avoid semantically duplicate expense suggestions when a single spiking category already explains >=70% of expenses
    const isDuplicateOfSpike = Boolean(
      topExpenseSpike &&
        leadCategory &&
        leadCategory[0] === topExpenseSpike.category &&
        totalExpenses30 > 0 &&
        leadCategory[1].total / totalExpenses30 >= 0.7
    );
    if (leadCategory && !isDuplicateOfSpike) {
      const categoryLabel =
        EXPENSE_CATEGORY_LABELS[lang][leadCategory[0]] ?? leadCategory[0];
      const savings15Pct = roundMoney(totalExpenses30 * 0.15);
      const vars = {
        expenses: fmtMoney(totalExpenses30),
        ratioPct,
        netRevenue: fmtMoney(netRevenue30),
        category: categoryLabel,
        categoryAmount: fmtMoney(leadCategory[1].total),
      };
      candidates.push({
        fingerprint: 'expense_reduction:high_operating_ratio',
        category: 'expenses',
        insightType: 'expense_reduction',
        priority: ratioPct >= 75 ? 'high' : 'medium',
        title: interpolate(dict.engine.expenseRatioTitle, vars),
        finding: interpolate(dict.engine.expenseRatioFinding, vars),
        strategy: interpolate(dict.engine.expenseRatioStrategy, vars),
        periodLabel: dict.periods.last30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        impactAmount: savings15Pct > 0 ? savings15Pct : null,
        impactLabel: savings15Pct > 0 ? dict.engine.expenseRatioImpact : null,
        currency,
        metrics: {
          totalExpenses: totalExpenses30,
          netRevenue: netRevenue30,
          ratioPct,
          leadCategory: leadCategory[0],
          leadCategoryAmount: leadCategory[1].total,
        },
        aiContextPrompt: interpolate(dict.engine.expenseRatioPrompt, vars),
      });
    }
  }

  // =========================================================================
  // 5. CROSS-SELL & PROMOTIONS (co-purchase basket pair OR solo-ticket anchor)
  // =========================================================================
  const pairCounts = new Map<
    string,
    { idA: string; nameA: string; idB: string; nameB: string; count: number; avgCombined: number }
  >();
  const productOrderStats60 = new Map<
    string,
    { id: string; name: string; totalOrders: number; soloOrders: number }
  >();

  for (const sale of sales60) {
    const distinctItems = new Map<string, { id: string; name: string; unitPrice: number }>();
    for (const item of sale.items) {
      const key = item.productId || item.productName;
      if (!distinctItems.has(key)) {
        distinctItems.set(key, {
          id: item.productId || item.productName,
          name: item.productName,
          unitPrice: item.unitPrice,
        });
      }
    }
    const itemsArr = Array.from(distinctItems.values());
    const isSolo = itemsArr.length === 1;

    for (const entry of itemsArr) {
      const curr = productOrderStats60.get(entry.id) ?? {
        id: entry.id,
        name: entry.name,
        totalOrders: 0,
        soloOrders: 0,
      };
      curr.totalOrders += 1;
      if (isSolo) curr.soloOrders += 1;
      productOrderStats60.set(entry.id, curr);
    }

    if (itemsArr.length >= 2) {
      const sorted = [...itemsArr].sort((a, b) => a.id.localeCompare(b.id));
      for (let i = 0; i < sorted.length; i += 1) {
        for (let j = i + 1; j < sorted.length; j += 1) {
          const a = sorted[i];
          const b = sorted[j];
          const pairKey = `${a.id}::${b.id}`;
          const existing = pairCounts.get(pairKey);
          const pairVal = a.unitPrice + b.unitPrice;
          if (existing) {
            existing.count += 1;
            existing.avgCombined = roundMoney(
              (existing.avgCombined * (existing.count - 1) + pairVal) / existing.count
            );
          } else {
            pairCounts.set(pairKey, {
              idA: a.id,
              nameA: a.name,
              idB: b.id,
              nameB: b.name,
              count: 1,
              avgCombined: roundMoney(pairVal),
            });
          }
        }
      }
    }
  }

  const topPair = Array.from(pairCounts.values())
    .filter((pair) => {
      if (pair.count < 3) return false;
      const prodA = productById.get(pair.idA);
      const prodB = productById.get(pair.idB);
      return Boolean(prodA && prodB && prodA.price > 0 && prodB.price > 0);
    })
    .sort((a, b) => b.count - a.count || b.avgCombined - a.avgCombined)[0];

  if (topPair) {
    // Estimate incremental 30-day revenue from bundling 25% of monthly occurrences with a 6% bundle discount
    const monthlyPairRate = topPair.count / 2;
    const incrementalImpact = roundMoney(monthlyPairRate * 0.5 * topPair.avgCombined * 0.94);
    const vars = {
      productA: topPair.nameA,
      productB: topPair.nameB,
      pairCount: topPair.count,
    };
    candidates.push({
      fingerprint: `cross_sell:pair:${slugKey(topPair.idA)}:${slugKey(topPair.idB)}`,
      category: 'sales',
      insightType: 'cross_sell_promo',
      priority: 'medium',
      title: interpolate(dict.engine.crossSellPairTitle, vars),
      finding: interpolate(dict.engine.crossSellPairFinding, vars),
      strategy: interpolate(dict.engine.crossSellPairStrategy, vars),
      periodLabel: dict.periods.last60Days,
      periodStart: last60Start,
      periodEnd: todayKey,
      impactAmount: incrementalImpact > 0 ? incrementalImpact : null,
      impactLabel: incrementalImpact > 0 ? dict.engine.crossSellPairImpact : null,
      currency,
      metrics: {
        productA: topPair.nameA,
        productB: topPair.nameB,
        pairCount: topPair.count,
        avgCombinedPrice: topPair.avgCombined,
      },
      aiContextPrompt: interpolate(dict.engine.crossSellPairPrompt, vars),
    });
  } else if (activeProducts.length >= 2) {
    const soloAnchor = Array.from(productOrderStats60.values())
      .filter(
        (entry) =>
          productById.has(entry.id) &&
          entry.totalOrders >= 5 &&
          entry.soloOrders / entry.totalOrders >= 0.65
      )
      .sort((a, b) => b.soloOrders - a.soloOrders)[0];

    if (soloAnchor) {
      const soloPct = Math.round((soloAnchor.soloOrders / soloAnchor.totalOrders) * 100);
      const pricedOthers = activeProducts
        .filter((p) => p.id !== soloAnchor.id && p.price > 0)
        .map((p) => p.price)
        .sort((a, b) => a - b);
      const complementaryPrice =
        pricedOthers.length > 0 ? pricedOthers[Math.floor(pricedOthers.length / 3)] : 0;
      const monthlySoloOrders = soloAnchor.soloOrders / 2;
      const estimatedLift =
        complementaryPrice > 0 ? roundMoney(monthlySoloOrders * 0.15 * complementaryPrice) : null;
      const vars = {
        product: soloAnchor.name,
        ordersCount: soloAnchor.totalOrders,
        soloPct,
      };
      candidates.push({
        fingerprint: `cross_sell:anchor:${slugKey(soloAnchor.id)}`,
        category: 'sales',
        insightType: 'cross_sell_promo',
        priority: 'low',
        title: interpolate(dict.engine.crossSellAnchorTitle, vars),
        finding: interpolate(dict.engine.crossSellAnchorFinding, vars),
        strategy: interpolate(dict.engine.crossSellAnchorStrategy, vars),
        periodLabel: dict.periods.last60Days,
        periodStart: last60Start,
        periodEnd: todayKey,
        impactAmount: estimatedLift && estimatedLift > 0 ? estimatedLift : null,
        impactLabel: estimatedLift && estimatedLift > 0 ? dict.engine.crossSellAnchorImpact : null,
        currency,
        metrics: {
          productName: soloAnchor.name,
          ordersCount: soloAnchor.totalOrders,
          soloOrders: soloAnchor.soloOrders,
          soloPct,
        },
        aiContextPrompt: interpolate(dict.engine.crossSellAnchorPrompt, vars),
      });
    }
  }

  // =========================================================================
  // 6. STRATEGIC RESTOCK (high-velocity items out of stock or < 10d cover)
  // =========================================================================
  const restockCandidates: Array<{
    product: Product;
    units30: number;
    velocity: number;
    daysLeft: number;
    reorderQty: number;
    revenueAtRisk: number;
  }> = [];

  for (const sold of rankedProducts30) {
    const product = productById.get(sold.productId);
    if (!product || product.price <= 0) continue;
    const velocity = sold.units / 30;
    const isOutOfStock = product.stock <= 0 && sold.units >= 3;
    const daysLeft = velocity > 0 ? product.stock / velocity : Number.POSITIVE_INFINITY;
    const isLowCover = product.stock > 0 && sold.units >= 4 && velocity >= 0.2 && daysLeft <= 10;

    if (!isOutOfStock && !isLowCover) continue;

    const target21Days = Math.ceil(velocity * 21);
    const reorderQty = Math.max(1, target21Days - Math.max(0, Math.floor(product.stock)));
    const uncoveredDays = Math.max(1, 14 - Math.max(0, daysLeft));
    const revenueAtRisk = roundMoney(uncoveredDays * velocity * product.price);

    restockCandidates.push({
      product,
      units30: sold.units,
      velocity,
      daysLeft: Math.max(0, Math.round(daysLeft)),
      reorderQty,
      revenueAtRisk,
    });
  }

  restockCandidates.sort((a, b) => b.revenueAtRisk - a.revenueAtRisk);
  if (restockCandidates.length > 0) {
    const urgent = restockCandidates[0];
    const velocityFormatted =
      urgent.velocity >= 1 ? urgent.velocity.toFixed(1) : urgent.velocity.toFixed(2);
    const vars = {
      product: urgent.product.name,
      stock: urgent.product.stock,
      daysLeft: urgent.daysLeft,
      velocity: velocityFormatted,
      units: urgent.units30,
      reorderQty: urgent.reorderQty,
    };
    const isOut = urgent.product.stock <= 0;
    candidates.push({
      fingerprint: `strategic_restock:${slugKey(urgent.product.id)}`,
      category: 'inventory',
      insightType: 'strategic_restock',
      priority: isOut || urgent.daysLeft <= 4 ? 'high' : 'medium',
      title: interpolate(dict.engine.restockTitle, vars),
      finding: interpolate(
        isOut ? dict.engine.restockOutOfStockFinding : dict.engine.restockLowCoverFinding,
        vars
      ),
      strategy: interpolate(dict.engine.restockStrategy, vars),
      periodLabel: dict.periods.last30Days,
      periodStart: last30Start,
      periodEnd: todayKey,
      impactAmount: urgent.revenueAtRisk > 0 ? urgent.revenueAtRisk : null,
      impactLabel: urgent.revenueAtRisk > 0 ? dict.engine.restockImpact : null,
      currency,
      metrics: {
        productId: urgent.product.id,
        productName: urgent.product.name,
        stock: urgent.product.stock,
        daysLeft: urgent.daysLeft,
        velocityPerDay: Number(velocityFormatted),
        unitsSold30d: urgent.units30,
        suggestedReorderQty: urgent.reorderQty,
      },
      aiContextPrompt: interpolate(dict.engine.restockPrompt, vars),
    });
  }

  // =========================================================================
  // 7. DEMAND TRENDS (weekday concentration over last 60 days)
  // =========================================================================
  if (sales60.length >= 8) {
    // Group revenue by specific business date first so each weekday averages actual active days
    const dailyTotals = new Map<string, number>();
    for (const sale of sales60) {
      const dateKey = getSaleDateKey(sale, timezone);
      if (!dateKey) continue;
      dailyTotals.set(dateKey, roundMoney((dailyTotals.get(dateKey) ?? 0) + sale.total));
    }

    const weekdayStats = new Map<number, { total: number; days: number }>();
    for (const [dateKey, total] of dailyTotals.entries()) {
      const dow = dateKeyToUtcNoon(dateKey).getUTCDay();
      const curr = weekdayStats.get(dow) ?? { total: 0, days: 0 };
      curr.total = roundMoney(curr.total + total);
      curr.days += 1;
      weekdayStats.set(dow, curr);
    }

    if (weekdayStats.size >= 3) {
      const rankedWeekdays = Array.from(weekdayStats.entries())
        .map(([dow, entry]) => ({
          dow,
          avg: roundMoney(entry.total / entry.days),
          days: entry.days,
        }))
        .sort((a, b) => b.avg - a.avg);

      const overallAvg =
        rankedWeekdays.reduce((sum, item) => sum + item.avg, 0) / rankedWeekdays.length;
      const peak = rankedWeekdays[0];
      const slow = rankedWeekdays[rankedWeekdays.length - 1];

      if (
        overallAvg > 0 &&
        peak.avg / overallAvg >= 1.4 &&
        slow.avg > 0 &&
        peak.avg / slow.avg >= 1.6
      ) {
        const ratio = (peak.avg / overallAvg).toFixed(1);
        const peakDay = getWeekdayLabel(peak.dow, locale);
        const slowDay = getWeekdayLabel(slow.dow, locale);
        // 4 occurrences per month * 25% lift on slow day
        const monthlyLift = roundMoney(slow.avg * 0.25 * 4);
        const vars = {
          peakDay,
          slowDay,
          peakAvg: fmtMoney(peak.avg),
          slowAvg: fmtMoney(slow.avg),
          ratio,
        };
        candidates.push({
          fingerprint: `demand_trend:weekday_peak:${peak.dow}`,
          category: 'sales',
          insightType: 'demand_trend',
          priority: 'low',
          title: interpolate(dict.engine.demandPeakTitle, vars),
          finding: interpolate(dict.engine.demandPeakFinding, vars),
          strategy: interpolate(dict.engine.demandPeakStrategy, vars),
          periodLabel: dict.periods.last60Days,
          periodStart: last60Start,
          periodEnd: todayKey,
          impactAmount: monthlyLift > 0 ? monthlyLift : null,
          impactLabel: monthlyLift > 0 ? interpolate(dict.engine.demandPeakImpact, vars) : null,
          currency,
          metrics: {
            peakWeekday: peak.dow,
            peakDay,
            peakAvg: peak.avg,
            slowWeekday: slow.dow,
            slowDay,
            slowAvg: slow.avg,
            ratio: Number(ratio),
          },
          aiContextPrompt: interpolate(dict.engine.demandPeakPrompt, vars),
        });
      }
    }
  }

  // =========================================================================
  // 8. LOSS PREVENTION (voided sales, manual shrinkage removals, discount erosion)
  // =========================================================================
  const voidedSales30 = input.sales.filter((sale) => {
    if (sale.status !== 'voided') return false;
    const key = getSaleDateKey(sale, timezone);
    return key !== null && key >= last30Start && key <= todayKey;
  });

  const totalAllSales30 = sales30.length + voidedSales30.length;
  if (voidedSales30.length >= 2 && sales30.length >= 3 && totalAllSales30 >= 5) {
    const voidRate = voidedSales30.length / totalAllSales30;
    if (voidRate >= 0.05) {
      const voidTotal = roundMoney(voidedSales30.reduce((sum, s) => sum + s.total, 0));
      const voidRatePct = Math.round(voidRate * 100);
      const vars = {
        voidCount: voidedSales30.length,
        voidRatePct,
        voidTotal: fmtMoney(voidTotal),
      };
      candidates.push({
        fingerprint: 'loss_prevention:voided_sales_30d',
        category: 'profitability',
        insightType: 'loss_prevention',
        priority: voidRatePct >= 12 ? 'high' : 'medium',
        title: interpolate(dict.engine.lossVoidTitle, vars),
        finding: interpolate(dict.engine.lossVoidFinding, vars),
        strategy: interpolate(dict.engine.lossVoidStrategy, vars),
        periodLabel: dict.periods.last30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        impactAmount: voidTotal > 0 ? voidTotal : null,
        impactLabel: voidTotal > 0 ? dict.engine.lossVoidImpact : null,
        currency,
        metrics: {
          voidCount: voidedSales30.length,
          totalSalesCount: totalAllSales30,
          voidRatePct,
          voidTotal,
        },
        aiContextPrompt: interpolate(dict.engine.lossVoidPrompt, vars),
      });
    }
  }

  const manualRemovals30 = input.inventoryMovements.filter((movement) => {
    if (movement.type !== 'remove' || movement.source === 'sale') return false;
    const key = getMovementDateKey(movement, timezone);
    return key !== null && key >= last30Start && key <= todayKey;
  });

  if (manualRemovals30.length > 0) {
    const removedUnits = roundQuantity(
      manualRemovals30.reduce((sum, m) => sum + Math.abs(m.quantity), 0)
    );
    if (manualRemovals30.length >= 2 || removedUnits >= 5) {
      let totalLossValue = 0;
      const lossByProduct = new Map<string, { name: string; value: number; units: number }>();

      for (const movement of manualRemovals30) {
        const product = productById.get(movement.productId);
        const unitBasis =
          product && typeof product.costPrice === 'number' && product.costPrice > 0
            ? product.costPrice
            : product?.price ?? 0;
        const qty = Math.abs(movement.quantity);
        const val = roundMoney(qty * unitBasis);
        totalLossValue = roundMoney(totalLossValue + val);
        const existing = lossByProduct.get(movement.productId) ?? {
          name: product?.name ?? movement.reason,
          value: 0,
          units: 0,
        };
        existing.value = roundMoney(existing.value + val);
        existing.units = roundQuantity(existing.units + qty);
        lossByProduct.set(movement.productId, existing);
      }

      const leadShrinkage = Array.from(lossByProduct.values()).sort(
        (a, b) => b.value - a.value || b.units - a.units
      )[0];

      const vars = {
        removalCount: manualRemovals30.length,
        units: removedUnits,
        lossValue: fmtMoney(totalLossValue),
        product: leadShrinkage?.name ?? '',
      };
      candidates.push({
        fingerprint: 'loss_prevention:manual_shrinkage_30d',
        category: 'inventory',
        insightType: 'loss_prevention',
        priority: totalLossValue >= rev30 * 0.05 && totalLossValue > 0 ? 'high' : 'medium',
        title: interpolate(dict.engine.lossShrinkageTitle, vars),
        finding: interpolate(dict.engine.lossShrinkageFinding, vars),
        strategy: interpolate(dict.engine.lossShrinkageStrategy, vars),
        periodLabel: dict.periods.last30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        impactAmount: totalLossValue > 0 ? totalLossValue : null,
        impactLabel: totalLossValue > 0 ? dict.engine.lossShrinkageImpact : null,
        currency,
        metrics: {
          removalCount: manualRemovals30.length,
          removedUnits,
          lossValue: totalLossValue,
          leadProduct: leadShrinkage?.name ?? null,
        },
        aiContextPrompt: interpolate(dict.engine.lossShrinkagePrompt, vars),
      });
    }
  }

  const totalGross30 = roundMoney(
    sales30.reduce((sum, s) => sum + (s.subtotal > 0 ? s.subtotal : s.total), 0)
  );
  const discountedSalesCount30 = sales30.filter((s) => (s.discount ?? 0) > 0).length;
  const totalDiscounts30 = roundMoney(
    sales30.reduce((sum, s) => sum + Math.max(0, s.discount ?? 0), 0)
  );
  if (sales30.length >= 3 && discountedSalesCount30 >= 2 && totalGross30 > 0 && totalDiscounts30 > 0) {
    const discountRate = totalDiscounts30 / totalGross30;
    if (discountRate >= 0.08) {
      const discountPct = Math.round(discountRate * 100);
      const vars = {
        discountTotal: fmtMoney(totalDiscounts30),
        discountPct,
      };
      candidates.push({
        fingerprint: 'loss_prevention:discount_erosion_30d',
        category: 'profitability',
        insightType: 'loss_prevention',
        priority: discountPct >= 15 ? 'high' : 'medium',
        title: interpolate(dict.engine.lossDiscountTitle, vars),
        finding: interpolate(dict.engine.lossDiscountFinding, vars),
        strategy: interpolate(dict.engine.lossDiscountStrategy, vars),
        periodLabel: dict.periods.last30Days,
        periodStart: last30Start,
        periodEnd: todayKey,
        impactAmount: totalDiscounts30,
        impactLabel: dict.engine.lossDiscountImpact,
        currency,
        metrics: {
          discountTotal: totalDiscounts30,
          grossSales: totalGross30,
          discountPct,
        },
        aiContextPrompt: interpolate(dict.engine.lossDiscountPrompt, vars),
      });
    }
  }

  // Deduplicate by fingerprint and order by priority then potential impact
  const uniqueByFingerprint = new Map<string, GrowthInsightCandidate>();
  for (const item of candidates) {
    if (!uniqueByFingerprint.has(item.fingerprint)) {
      uniqueByFingerprint.set(item.fingerprint, item);
    }
  }

  const ordered = Array.from(uniqueByFingerprint.values()).sort((a, b) => {
    const pDiff = priorityRank(b.priority) - priorityRank(a.priority);
    if (pDiff !== 0) return pDiff;
    return (b.impactAmount ?? -1) - (a.impactAmount ?? -1);
  });

  const dataSufficiency =
    ordered.length === 0 && stats.completedSalesLast30d < 5
      ? 'insufficient'
      : stats.completedSalesLast30d < 5
        ? 'limited'
        : 'sufficient';

  return {
    dataSufficiency,
    dataSignature: computeSignificantDataSignature(dataSufficiency, ordered),
    candidates: ordered,
    periodStart: last30Start,
    periodEnd: todayKey,
    stats,
  };
}
