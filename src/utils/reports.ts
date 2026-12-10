import { getActiveLanguage, getLocaleForLanguage, i18n } from '../i18n';
import type {
  AIQueryContext,
  ActivityFeedItem,
  CustomDateRange,
  DashboardPeriod,
  Expense,
  InventoryMovement,
  PaymentMethod,
  PaymentMethodBreakdown,
  PeriodFinancialSummary,
  Product,
  ReportPeriod,
  SalesEvolutionPoint,
  Sale,
  TopProductMetric,
} from '../types/cuadralo';
import { getExpenseCategoryMeta } from './expenses';
import {
  getDateKeyInTimezone,
  getFormattingConfig,
  getHourInTimezone,
} from './format';
import { roundMoney } from './quantity';

export function getReportPeriods(): Array<{
  id: ReportPeriod;
  label: string;
  granularityLabel: string;
}> {
  return [
    {
      id: 'hoy',
      label: i18n.t('reports.periods.hoy.label'),
      granularityLabel: i18n.t('reports.periods.hoy.granularity'),
    },
    {
      id: 'semana',
      label: i18n.t('reports.periods.semana.label'),
      granularityLabel: i18n.t('reports.periods.semana.granularity'),
    },
    {
      id: 'mes',
      label: i18n.t('reports.periods.mes.label'),
      granularityLabel: i18n.t('reports.periods.mes.granularity'),
    },
    {
      id: 'anio',
      label: i18n.t('reports.periods.anio.label'),
      granularityLabel: i18n.t('reports.periods.anio.granularity'),
    },
  ];
}

export const REPORT_PERIODS: Array<{
  id: ReportPeriod;
  label: string;
  granularityLabel: string;
}> = getReportPeriods();

const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Transferencia', 'Tarjeta'];

export interface DateKeyBounds {
  startKey: string; // YYYY-MM-DD
  endKey: string; // YYYY-MM-DD
}

export interface RevenueExpensesPoint {
  key: string;
  label: string;
  shortLabel: string;
  revenue: number;
  expenses: number;
  salesCount: number;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function dateKeyToUtcNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0));
}

export function enumerateDateKeys(startKey: string, endKey: string): string[] {
  const result: string[] = [];
  if (!startKey || !endKey || startKey > endKey) return result;
  let current = startKey;
  let guard = 0;
  while (current <= endKey && guard < 400) {
    result.push(current);
    current = addDaysToDateKey(current, 1);
    guard += 1;
  }
  return result;
}

export function getDashboardPeriodBounds(
  period: DashboardPeriod,
  customRange?: CustomDateRange,
  reference = new Date(),
  timezone?: string
): { current: DateKeyBounds; previous: DateKeyBounds } {
  const tz = timezone || getFormattingConfig().timezone;
  const todayKey = getDateKeyInTimezone(reference, tz);

  if (period === 'hoy') {
    const yesterdayKey = addDaysToDateKey(todayKey, -1);
    return {
      current: { startKey: todayKey, endKey: todayKey },
      previous: { startKey: yesterdayKey, endKey: yesterdayKey },
    };
  }

  if (period === '7d') {
    const startKey = addDaysToDateKey(todayKey, -6);
    const prevEndKey = addDaysToDateKey(startKey, -1);
    const prevStartKey = addDaysToDateKey(prevEndKey, -6);
    return {
      current: { startKey, endKey: todayKey },
      previous: { startKey: prevStartKey, endKey: prevEndKey },
    };
  }

  if (period === '30d') {
    const startKey = addDaysToDateKey(todayKey, -29);
    const prevEndKey = addDaysToDateKey(startKey, -1);
    const prevStartKey = addDaysToDateKey(prevEndKey, -29);
    return {
      current: { startKey, endKey: todayKey },
      previous: { startKey: prevStartKey, endKey: prevEndKey },
    };
  }

  const rawStart = customRange?.startDate || todayKey;
  const rawEnd = customRange?.endDate || todayKey;
  const startKey = rawStart <= rawEnd ? rawStart : rawEnd;
  const endKey = rawStart <= rawEnd ? rawEnd : rawStart;

  const spanDays = Math.max(
    1,
    Math.round(
      (dateKeyToUtcNoon(endKey).getTime() - dateKeyToUtcNoon(startKey).getTime()) /
        (24 * 60 * 60 * 1000)
    ) + 1
  );
  const prevEndKey = addDaysToDateKey(startKey, -1);
  const prevStartKey = addDaysToDateKey(prevEndKey, -(spanDays - 1));

  return {
    current: { startKey, endKey },
    previous: { startKey: prevStartKey, endKey: prevEndKey },
  };
}

export function getPeriodBounds(
  period: ReportPeriod,
  reference = new Date(),
  timezone?: string
): { start: Date; end: Date; startKey: string; endKey: string } {
  const tz = timezone || getFormattingConfig().timezone;
  const todayKey = getDateKeyInTimezone(reference, tz);
  const [y, m] = todayKey.split('-').map(Number);

  let startKey = todayKey;
  let endKey = todayKey;

  switch (period) {
    case 'hoy': {
      startKey = todayKey;
      endKey = todayKey;
      break;
    }
    case 'semana': {
      const utcDate = dateKeyToUtcNoon(todayKey);
      const dayOfWeek = utcDate.getUTCDay(); // 0=Sun..6=Sat
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      startKey = addDaysToDateKey(todayKey, diffToMonday);
      endKey = addDaysToDateKey(startKey, 6);
      break;
    }
    case 'mes': {
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const monthStr = String(m).padStart(2, '0');
      startKey = `${y}-${monthStr}-01`;
      endKey = `${y}-${monthStr}-${String(daysInMonth).padStart(2, '0')}`;
      break;
    }
    case 'anio': {
      startKey = `${y}-01-01`;
      endKey = `${y}-12-31`;
      break;
    }
  }

  const [sy, sm, sd] = startKey.split('-').map(Number);
  const [ey, em, ed] = endKey.split('-').map(Number);
  return {
    start: new Date(sy, sm - 1, sd, 0, 0, 0, 0),
    end: new Date(ey, em - 1, ed, 23, 59, 59, 999),
    startKey,
    endKey,
  };
}

export function isActiveSale(sale: Sale): boolean {
  return sale.status !== 'voided';
}

export function filterSalesByDateKeyBounds(
  sales: Sale[],
  bounds: DateKeyBounds,
  timezone?: string
): Sale[] {
  const tz = timezone || getFormattingConfig().timezone;
  return sales.filter((sale) => {
    if (!isActiveSale(sale)) return false;
    const d = new Date(sale.createdAt);
    if (Number.isNaN(d.getTime())) return false;
    const key = getDateKeyInTimezone(d, tz);
    return key >= bounds.startKey && key <= bounds.endKey;
  });
}

export function filterExpensesByDateKeyBounds(
  expenses: Expense[],
  bounds: DateKeyBounds,
  timezone?: string
): Expense[] {
  const tz = timezone || getFormattingConfig().timezone;
  return expenses.filter((expense) => {
    const key =
      expense.date && /^\d{4}-\d{2}-\d{2}$/.test(expense.date)
        ? expense.date
        : getDateKeyInTimezone(new Date(expense.createdAt), tz);
    return key >= bounds.startKey && key <= bounds.endKey;
  });
}

export function filterSalesByPeriod(
  sales: Sale[],
  period: ReportPeriod,
  reference = new Date(),
  timezone?: string
): Sale[] {
  const bounds = getPeriodBounds(period, reference, timezone);
  return filterSalesByDateKeyBounds(sales, bounds, timezone);
}

export function filterExpensesByPeriod(
  expenses: Expense[],
  period: ReportPeriod,
  reference = new Date(),
  timezone?: string
): Expense[] {
  const bounds = getPeriodBounds(period, reference, timezone);
  return filterExpensesByDateKeyBounds(expenses, bounds, timezone);
}

export function computeTrendPercentage(
  currentValue: number,
  previousValue: number
): number | null {
  if (!Number.isFinite(previousValue) || previousValue <= 0) {
    return null;
  }
  if (!Number.isFinite(currentValue)) {
    return null;
  }
  return Math.round(((currentValue - previousValue) / previousValue) * 100);
}

/**
 * Relative change as a fraction (0.125 = +12.5%), unrounded so the UI decides
 * the precision. `null` when there is no comparable base (previous <= 0).
 */
export function computeChangeRatio(currentValue: number, previousValue: number): number | null {
  if (!Number.isFinite(previousValue) || !Number.isFinite(currentValue)) return null;
  if (previousValue <= 0) return null;
  return (currentValue - previousValue) / previousValue;
}

/** Minutes elapsed since local midnight in the business timezone (0–1439). */
export function getMinutesOfDayInTimezone(date: Date, timezone?: string): number {
  const tz = timezone || getFormattingConfig().timezone;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const h = Number(parts.find((p) => p.type === 'hour')?.value);
    const m = Number(parts.find((p) => p.type === 'minute')?.value);
    if (Number.isFinite(h) && Number.isFinite(m)) return (h % 24) * 60 + m;
  } catch {
    /* fall through to the device clock */
  }
  return date.getHours() * 60 + date.getMinutes();
}

export interface PerformanceComparisonWindow {
  current: DateKeyBounds;
  previous: DateKeyBounds;
  /**
   * When the current period ends today it is still in progress, so the last day
   * of the previous period is only counted up to the same time of day. `null`
   * means whole days are compared (periods that already ended).
   */
  cutoffMinutes: number | null;
  spanDays: number;
}

export function getPerformanceComparisonWindow(
  period: DashboardPeriod,
  customRange: CustomDateRange | undefined,
  reference = new Date(),
  timezone?: string
): PerformanceComparisonWindow {
  const tz = timezone || getFormattingConfig().timezone;
  const { current, previous } = getDashboardPeriodBounds(period, customRange, reference, tz);
  const todayKey = getDateKeyInTimezone(reference, tz);
  const spanDays = Math.max(1, daysBetweenKeys(current.startKey, current.endKey) + 1);
  return {
    current,
    previous,
    cutoffMinutes: current.endKey >= todayKey ? getMinutesOfDayInTimezone(reference, tz) : null,
    spanDays,
  };
}

function isBeforeCutoff(
  timestamp: string,
  dayKey: string,
  cutoffMinutes: number,
  tz: string
): boolean {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return true;
  // Records entered on another day (back-dated expenses) carry no usable time.
  if (getDateKeyInTimezone(d, tz) !== dayKey) return true;
  return getMinutesOfDayInTimezone(d, tz) <= cutoffMinutes;
}

/** Active sales of the previous window, cut at the same time of day when needed. */
export function filterPreviousSalesForComparison(
  sales: Sale[],
  window: PerformanceComparisonWindow,
  timezone?: string
): Sale[] {
  const tz = timezone || getFormattingConfig().timezone;
  const inRange = filterSalesByDateKeyBounds(sales, window.previous, tz);
  if (window.cutoffMinutes === null) return inRange;
  const lastDay = window.previous.endKey;
  const cutoff = window.cutoffMinutes;
  return inRange.filter(
    (s) =>
      getDateKeyInTimezone(new Date(s.createdAt), tz) !== lastDay ||
      isBeforeCutoff(s.createdAt, lastDay, cutoff, tz)
  );
}

export function filterPreviousExpensesForComparison(
  expenses: Expense[],
  window: PerformanceComparisonWindow,
  timezone?: string
): Expense[] {
  const tz = timezone || getFormattingConfig().timezone;
  const inRange = filterExpensesByDateKeyBounds(expenses, window.previous, tz);
  if (window.cutoffMinutes === null) return inRange;
  const lastDay = window.previous.endKey;
  const cutoff = window.cutoffMinutes;
  return inRange.filter(
    (e) => e.date !== lastDay || isBeforeCutoff(e.createdAt, lastDay, cutoff, tz)
  );
}

export interface PerformanceMetrics {
  /** Total collected from active sales (discounts applied, taxes included). */
  revenue: number;
  previousRevenue: number;
  revenueChange: number | null;
  salesCount: number;
  previousSalesCount: number;
  salesCountChange: number | null;
  averageTicket: number | null;
  expenses: number;
  previousExpenses: number;
  expensesChange: number | null;
  expensesCount: number;
  taxCollected: number;
  /** Revenue without collected taxes (taxes are owed, not earned). */
  netRevenue: number;
  /** netRevenue − expenses. Same definition as Reportes. */
  operatingBalance: number;
  /** operatingBalance / netRevenue; null without net revenue. */
  operatingMargin: number | null;
}

const sumMoney = (values: number[]) =>
  roundMoney(values.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0));

export function computePerformanceMetrics(input: {
  currentSales: Sale[];
  previousSales: Sale[];
  currentExpenses: Expense[];
  previousExpenses: Expense[];
}): PerformanceMetrics {
  const current = input.currentSales.filter(isActiveSale);
  const previous = input.previousSales.filter(isActiveSale);
  const revenue = sumMoney(current.map((s) => s.total));
  const previousRevenue = sumMoney(previous.map((s) => s.total));
  const taxCollected = sumMoney(current.map((s) => s.taxAmount ?? 0));
  const expenses = sumMoney(input.currentExpenses.map((e) => e.amount));
  const previousExpenses = sumMoney(input.previousExpenses.map((e) => e.amount));
  const netRevenue = roundMoney(revenue - taxCollected);
  const operatingBalance = roundMoney(netRevenue - expenses);
  return {
    revenue,
    previousRevenue,
    revenueChange: computeChangeRatio(revenue, previousRevenue),
    salesCount: current.length,
    previousSalesCount: previous.length,
    salesCountChange: computeChangeRatio(current.length, previous.length),
    averageTicket: current.length > 0 ? roundMoney(revenue / current.length) : null,
    expenses,
    previousExpenses,
    expensesChange: computeChangeRatio(expenses, previousExpenses),
    expensesCount: input.currentExpenses.length,
    taxCollected,
    netRevenue,
    operatingBalance,
    operatingMargin: netRevenue > 0 ? operatingBalance / netRevenue : null,
  };
}

/** Whole days from `startKey` to `endKey` (0 when equal, negative if reversed). */
export function daysBetweenKeys(startKey: string, endKey: string): number {
  return Math.round(
    (dateKeyToUtcNoon(endKey).getTime() - dateKeyToUtcNoon(startKey).getTime()) / 86_400_000
  );
}

export type ChartGranularity = 'hour' | 'day' | 'week' | 'month';

/** One day → hours, up to a month → days, up to ~6 months → weeks, longer → months. */
export function chooseChartGranularity(spanDays: number): ChartGranularity {
  if (spanDays <= 1) return 'hour';
  if (spanDays <= 31) return 'day';
  if (spanDays <= 182) return 'week';
  return 'month';
}

export interface PerformanceChartPoint {
  key: string;
  /** First and last business date covered by the bucket (clipped to the range). */
  startKey: string;
  endKey: string;
  /** Hour of day (0–23) for hourly buckets. */
  hour?: number;
  /** Amounts in this bucket (or running totals up to it when `cumulative`). */
  revenue: number;
  expenses: number;
  salesCount: number;
  /** Bucket starts after "now": not plotted, kept so the axis shows the whole day. */
  isFuture: boolean;
}

export interface PerformanceChartSeries {
  granularity: ChartGranularity;
  /** Hourly view shows running totals for the day (Stripe-style "today" chart). */
  cumulative: boolean;
  points: PerformanceChartPoint[];
  totals: { revenue: number; expenses: number; salesCount: number };
}

function addMonthsToKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function lastDayOfMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthKey}-${String(last).padStart(2, '0')}`;
}

/** Monday of the ISO week containing `dateKey`. */
function weekStartKey(dateKey: string): string {
  const dow = dateKeyToUtcNoon(dateKey).getUTCDay(); // 0=Sun
  return addDaysToDateKey(dateKey, dow === 0 ? -6 : 1 - dow);
}

function expenseDateKey(expense: Expense, tz: string): string {
  return expense.date && /^\d{4}-\d{2}-\d{2}$/.test(expense.date)
    ? expense.date
    : getDateKeyInTimezone(new Date(expense.createdAt), tz);
}

/**
 * Revenue vs. expenses series for the Home chart. Revenue is the collected total
 * of active sales (taxes included, voids excluded) and expenses use their business
 * date: the same definitions as the Performance Bar, so bucket sums equal its totals.
 */
export function computePerformanceChartSeries(input: {
  sales: Sale[];
  expenses: Expense[];
  bounds: DateKeyBounds;
  timezone?: string;
  now?: Date;
}): PerformanceChartSeries {
  const tz = input.timezone || getFormattingConfig().timezone;
  const now = input.now ?? new Date();
  const todayKey = getDateKeyInTimezone(now, tz);
  const { startKey, endKey } = input.bounds;
  const inRange = (key: string) => key >= startKey && key <= endKey;
  const sales = input.sales.filter(isActiveSale);
  const granularity = chooseChartGranularity(daysBetweenKeys(startKey, endKey) + 1);

  type Acc = { revenue: number; expenses: number; salesCount: number };
  let points: PerformanceChartPoint[] = [];
  const indexOf = new Map<string, number>();
  const bucketKeyForDate = (dateKey: string): string =>
    granularity === 'day'
      ? dateKey
      : granularity === 'week'
        ? weekStartKey(dateKey)
        : dateKey.slice(0, 7);

  if (granularity === 'hour') {
    const currentHour = startKey === todayKey ? getHourInTimezone(now, tz) : 23;
    const isFutureDay = startKey > todayKey;
    points = Array.from({ length: 24 }, (_, hour) => ({
      key: `${startKey}T${String(hour).padStart(2, '0')}`,
      startKey,
      endKey: startKey,
      hour,
      revenue: 0,
      expenses: 0,
      salesCount: 0,
      isFuture: isFutureDay || hour > currentHour,
    }));
  } else {
    let cursor = startKey;
    let guard = 0;
    while (cursor <= endKey && guard < 4000) {
      const key = bucketKeyForDate(cursor);
      let bucketEnd: string;
      if (granularity === 'day') bucketEnd = cursor;
      else if (granularity === 'week') bucketEnd = addDaysToDateKey(key, 6);
      else bucketEnd = lastDayOfMonthKey(key);
      if (bucketEnd > endKey) bucketEnd = endKey;
      indexOf.set(key, points.length);
      points.push({
        key,
        startKey: cursor,
        endKey: bucketEnd,
        revenue: 0,
        expenses: 0,
        salesCount: 0,
        isFuture: cursor > todayKey,
      });
      cursor =
        granularity === 'month'
          ? `${addMonthsToKey(key, 1)}-01`
          : addDaysToDateKey(bucketEnd, 1);
      guard += 1;
    }
  }

  const raw: Acc[] = points.map(() => ({ revenue: 0, expenses: 0, salesCount: 0 }));

  for (const sale of sales) {
    const d = new Date(sale.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const dateKey = getDateKeyInTimezone(d, tz);
    if (!inRange(dateKey)) continue;
    const idx =
      granularity === 'hour' ? getHourInTimezone(d, tz) : indexOf.get(bucketKeyForDate(dateKey));
    if (idx === undefined || !raw[idx]) continue;
    raw[idx].revenue += Number.isFinite(sale.total) ? sale.total : 0;
    raw[idx].salesCount += 1;
  }

  for (const expense of input.expenses) {
    const dateKey = expenseDateKey(expense, tz);
    if (!inRange(dateKey)) continue;
    let idx: number | undefined;
    if (granularity === 'hour') {
      // Expenses are dated by day. Use the registration time when it was entered
      // that same day; otherwise it counts from the start of the day.
      const created = new Date(expense.createdAt);
      idx =
        !Number.isNaN(created.getTime()) && getDateKeyInTimezone(created, tz) === dateKey
          ? getHourInTimezone(created, tz)
          : 0;
    } else {
      idx = indexOf.get(bucketKeyForDate(dateKey));
    }
    if (idx === undefined || !raw[idx]) continue;
    raw[idx].expenses += Number.isFinite(expense.amount) ? expense.amount : 0;
  }

  const cumulative = granularity === 'hour';
  let runRevenue = 0;
  let runExpenses = 0;
  let runCount = 0;
  points = points.map((p, i) => {
    const r = raw[i];
    if (cumulative) {
      runRevenue += r.revenue;
      runExpenses += r.expenses;
      runCount += r.salesCount;
      return { ...p, revenue: roundMoney(runRevenue), expenses: roundMoney(runExpenses), salesCount: runCount };
    }
    return { ...p, revenue: roundMoney(r.revenue), expenses: roundMoney(r.expenses), salesCount: r.salesCount };
  });

  return {
    granularity,
    cumulative,
    points,
    totals: {
      revenue: sumMoney(raw.map((r) => r.revenue)),
      expenses: sumMoney(raw.map((r) => r.expenses)),
      salesCount: raw.reduce((acc, r) => acc + r.salesCount, 0),
    },
  };
}

/** Rounded axis maximum and evenly spaced ticks (1, 2, 2.5, 5 × 10ⁿ steps). */
export function computeNiceScale(maxValue: number, targetTicks = 4): { max: number; ticks: number[] } {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return { max: 1, ticks: [0, 1] };
  const rough = maxValue / targetTicks;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const max = Number((Math.ceil(maxValue / step - 1e-9) * step).toPrecision(12));
  const ticks: number[] = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return { max, ticks };
}

export function computePeriodFinancialSummary(
  sales: Sale[],
  expenses: Expense[],
  period: ReportPeriod,
  reference = new Date(),
  timezone?: string
): PeriodFinancialSummary {
  const periodSales = filterSalesByPeriod(sales, period, reference, timezone);
  const periodExpenses = filterExpensesByPeriod(expenses, period, reference, timezone);

  const salesTotal = sumMoney(periodSales.map((s) => s.total));
  const expensesTotal = sumMoney(periodExpenses.map((e) => e.amount));
  const taxTotal = sumMoney(periodSales.map((s) => s.taxAmount ?? 0));
  const salesCount = periodSales.length;
  const expensesCount = periodExpenses.length;
  const averageTicket = salesCount > 0 ? roundMoney(salesTotal / salesCount) : 0;

  return {
    period,
    salesTotal,
    expensesTotal,
    estimatedResult: roundMoney(salesTotal - taxTotal - expensesTotal),
    salesCount,
    expensesCount,
    averageTicket,
  };
}

export function computeRevenueVsExpensesSeries(
  periodSales: Sale[],
  periodExpenses: Expense[],
  bounds: DateKeyBounds,
  period: DashboardPeriod,
  timezone?: string
): RevenueExpensesPoint[] {
  const activeSales = periodSales.filter(isActiveSale);
  const tz = timezone || getFormattingConfig().timezone;
  const locale = getLocaleForLanguage(getActiveLanguage());

  if (period === 'hoy' || bounds.startKey === bounds.endKey) {
    const buckets: RevenueExpensesPoint[] = Array.from({ length: 24 }, (_, hour) => {
      const padded = String(hour).padStart(2, '0');
      return {
        key: `h-${hour}`,
        label: `${padded}:00`,
        shortLabel: hour % 6 === 0 || hour === 23 ? `${padded}h` : '',
        revenue: 0,
        expenses: 0,
        salesCount: 0,
      };
    });

    for (const sale of activeSales) {
      const d = new Date(sale.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const hour = getHourInTimezone(d, tz);
      if (buckets[hour]) {
        buckets[hour].revenue += sale.total;
        buckets[hour].salesCount += 1;
      }
    }

    for (const expense of periodExpenses) {
      const d = new Date(expense.createdAt);
      const hour = Number.isNaN(d.getTime()) ? 12 : getHourInTimezone(d, tz);
      if (buckets[hour]) {
        buckets[hour].expenses += expense.amount;
      }
    }

    return buckets;
  }

  const keys = enumerateDateKeys(bounds.startKey, bounds.endKey);
  if (keys.length <= 45) {
    const indexByKey = new Map<string, number>();
    const buckets: RevenueExpensesPoint[] = keys.map((dateKey, idx) => {
      indexByKey.set(dateKey, idx);
      const utcNoon = dateKeyToUtcNoon(dateKey);
      const fullLabel = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(utcNoon);
      const shortDay = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        day: 'numeric',
        month: keys.length <= 10 ? 'short' : undefined,
      }).format(utcNoon);
      const step = keys.length <= 7 ? 1 : keys.length <= 15 ? 3 : 5;
      const showTick = idx === 0 || idx === keys.length - 1 || idx % step === 0;
      return {
        key: dateKey,
        label: fullLabel,
        shortLabel: showTick ? shortDay : '',
        revenue: 0,
        expenses: 0,
        salesCount: 0,
      };
    });

    for (const sale of activeSales) {
      const d = new Date(sale.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const idx = indexByKey.get(getDateKeyInTimezone(d, tz));
      if (idx !== undefined && buckets[idx]) {
        buckets[idx].revenue += sale.total;
        buckets[idx].salesCount += 1;
      }
    }

    for (const expense of periodExpenses) {
      const key =
        expense.date && /^\d{4}-\d{2}-\d{2}$/.test(expense.date)
          ? expense.date
          : getDateKeyInTimezone(new Date(expense.createdAt), tz);
      const idx = indexByKey.get(key);
      if (idx !== undefined && buckets[idx]) {
        buckets[idx].expenses += expense.amount;
      }
    }

    return buckets;
  }

  // Monthly grouping for long custom ranges (> 45 days)
  const monthBuckets = new Map<string, RevenueExpensesPoint>();
  for (const key of keys) {
    const ym = key.slice(0, 7);
    if (!monthBuckets.has(ym)) {
      const [y, m] = ym.split('-').map(Number);
      const label = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        month: 'short',
        year: '2-digit',
      }).format(new Date(Date.UTC(y, m - 1, 15)));
      monthBuckets.set(ym, {
        key: ym,
        label,
        shortLabel: label,
        revenue: 0,
        expenses: 0,
        salesCount: 0,
      });
    }
  }

  for (const sale of activeSales) {
    const d = new Date(sale.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    const ym = getDateKeyInTimezone(d, tz).slice(0, 7);
    const entry = monthBuckets.get(ym);
    if (entry) {
      entry.revenue += sale.total;
      entry.salesCount += 1;
    }
  }

  for (const expense of periodExpenses) {
    const key =
      expense.date && /^\d{4}-\d{2}-\d{2}$/.test(expense.date)
        ? expense.date
        : getDateKeyInTimezone(new Date(expense.createdAt), tz);
    const entry = monthBuckets.get(key.slice(0, 7));
    if (entry) {
      entry.expenses += expense.amount;
    }
  }

  return Array.from(monthBuckets.values());
}

export function computeSalesEvolution(
  periodSales: Sale[],
  period: ReportPeriod,
  reference = new Date(),
  timezone?: string
): SalesEvolutionPoint[] {
  const activeSales = periodSales.filter(isActiveSale);
  if (activeSales.length === 0) return [];
  const tz = timezone || getFormattingConfig().timezone;
  const locale = getLocaleForLanguage(getActiveLanguage());

  switch (period) {
    case 'hoy': {
      const buckets: SalesEvolutionPoint[] = Array.from({ length: 24 }, (_, hour) => {
        const padded = String(hour).padStart(2, '0');
        return {
          key: `h-${hour}`,
          label: `${padded}:00`,
          shortLabel: hour % 6 === 0 || hour === 23 ? `${padded}h` : '',
          total: 0,
          count: 0,
        };
      });

      for (const sale of activeSales) {
        const date = new Date(sale.createdAt);
        if (Number.isNaN(date.getTime())) continue;
        const hour = getHourInTimezone(date, tz);
        buckets[hour].total += sale.total;
        buckets[hour].count += 1;
      }

      return buckets;
    }

    case 'semana': {
      const { startKey } = getPeriodBounds('semana', reference, tz);
      const keyToIndex = new Map<string, number>();
      const buckets: SalesEvolutionPoint[] = Array.from({ length: 7 }, (_, idx) => {
        const dateKey = addDaysToDateKey(startKey, idx);
        keyToIndex.set(dateKey, idx);
        const utcNoon = dateKeyToUtcNoon(dateKey);
        const weekdayShort = new Intl.DateTimeFormat(locale, {
          timeZone: 'UTC',
          weekday: 'short',
        }).format(utcNoon);
        const dayNum = utcNoon.getUTCDate();
        return {
          key: `w-${idx}`,
          label: `${weekdayShort} ${dayNum}`,
          shortLabel: weekdayShort,
          total: 0,
          count: 0,
        };
      });

      for (const sale of activeSales) {
        const date = new Date(sale.createdAt);
        if (Number.isNaN(date.getTime())) continue;
        const idx = keyToIndex.get(getDateKeyInTimezone(date, tz));
        if (idx !== undefined && buckets[idx]) {
          buckets[idx].total += sale.total;
          buckets[idx].count += 1;
        }
      }

      return buckets;
    }

    case 'mes': {
      const { startKey, endKey } = getPeriodBounds('mes', reference, tz);
      const keys = enumerateDateKeys(startKey, endKey);
      const keyToIndex = new Map<string, number>();
      const monthName = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        month: 'short',
      }).format(dateKeyToUtcNoon(startKey));

      const buckets: SalesEvolutionPoint[] = keys.map((key, idx) => {
        keyToIndex.set(key, idx);
        const dayNum = idx + 1;
        const showTick =
          dayNum === 1 ||
          dayNum === 8 ||
          dayNum === 15 ||
          dayNum === 22 ||
          dayNum === keys.length;
        return {
          key: `m-${dayNum}`,
          label: `${dayNum} ${monthName}`,
          shortLabel: showTick ? String(dayNum) : '',
          total: 0,
          count: 0,
        };
      });

      for (const sale of activeSales) {
        const date = new Date(sale.createdAt);
        if (Number.isNaN(date.getTime())) continue;
        const idx = keyToIndex.get(getDateKeyInTimezone(date, tz));
        if (idx !== undefined && buckets[idx]) {
          buckets[idx].total += sale.total;
          buckets[idx].count += 1;
        }
      }

      return buckets;
    }

    case 'anio': {
      const todayKey = getDateKeyInTimezone(reference, tz);
      const year = Number(todayKey.slice(0, 4)) || reference.getFullYear();
      const buckets: SalesEvolutionPoint[] = Array.from({ length: 12 }, (_, idx) => {
        const monthLabel = new Intl.DateTimeFormat(locale, {
          timeZone: 'UTC',
          month: 'short',
        }).format(new Date(Date.UTC(year, idx, 15)));
        return {
          key: `y-${idx}`,
          label: monthLabel,
          shortLabel: monthLabel,
          total: 0,
          count: 0,
        };
      });

      for (const sale of activeSales) {
        const date = new Date(sale.createdAt);
        if (Number.isNaN(date.getTime())) continue;
        const key = getDateKeyInTimezone(date, tz);
        const monthIndex = Number(key.slice(5, 7)) - 1;
        if (buckets[monthIndex]) {
          buckets[monthIndex].total += sale.total;
          buckets[monthIndex].count += 1;
        }
      }

      return buckets;
    }
  }
}

export function computeTopProducts(periodSales: Sale[]): TopProductMetric[] {
  const map = new Map<string, TopProductMetric>();

  for (const sale of periodSales.filter(isActiveSale)) {
    for (const item of sale.items) {
      const key = item.productId || item.productName;
      const existing = map.get(key);
      if (existing) {
        existing.unitsSold += item.quantity;
        existing.revenue += item.lineTotal;
      } else {
        map.set(key, {
          productId: item.productId,
          productName: item.productName,
          unitsSold: item.quantity,
          revenue: item.lineTotal,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
    return b.revenue - a.revenue;
  });
}

export function computePaymentMethodBreakdown(
  periodSales: Sale[]
): PaymentMethodBreakdown[] {
  const totals = new Map<PaymentMethod, { total: number; count: number }>(
    PAYMENT_METHODS.map((method) => [method, { total: 0, count: 0 }])
  );

  const activeSales = periodSales.filter(isActiveSale);
  for (const sale of activeSales) {
    const entry = totals.get(sale.paymentMethod);
    if (entry) {
      entry.total += sale.total;
      entry.count += 1;
    }
  }

  const grandTotal = activeSales.reduce((acc, s) => acc + s.total, 0);

  return PAYMENT_METHODS.map((method) => {
    const entry = totals.get(method) ?? { total: 0, count: 0 };
    return {
      method,
      total: entry.total,
      count: entry.count,
      percentage: grandTotal > 0 ? (entry.total / grandTotal) * 100 : 0,
    };
  });
}

export function buildRecentActivityFeed(params: {
  sales: Sale[];
  expenses: Expense[];
  products: Product[];
  movements: InventoryMovement[];
  includeFinancials: boolean;
  limit?: number;
}): ActivityFeedItem[] {
  const {
    sales,
    expenses,
    products,
    movements,
    includeFinancials,
    limit = 8,
  } = params;
  const productById = new Map(products.map((p) => [p.id, p]));
  const items: ActivityFeedItem[] = [];

  if (includeFinancials) {
    for (const sale of sales.filter(isActiveSale).slice(0, 10)) {
      const methodLabel = i18n.t(`pos.methods.${sale.paymentMethod}`, {
        defaultValue: sale.paymentMethod,
      });
      items.push({
        id: `sale-${sale.id}`,
        kind: 'sale',
        title: i18n.t('dashboard.activitySale', { method: methodLabel }),
        subtitle:
          sale.itemCount === 1
            ? `1 ${i18n.t('common.productSingular')}`
            : `${sale.itemCount} ${i18n.t('common.productPlural')}`,
        amount: sale.total,
        amountTone: 'positive',
        createdAt: sale.createdAt,
        targetRoute: 'reportes',
        targetId: sale.id,
      });
    }

    for (const expense of expenses.slice(0, 10)) {
      const cat = getExpenseCategoryMeta(expense.category);
      items.push({
        id: `expense-${expense.id}`,
        kind: 'expense',
        title: i18n.t('dashboard.activityExpense', { category: cat.shortLabel }),
        subtitle: expense.description,
        amount: expense.amount,
        amountTone: 'negative',
        createdAt: expense.createdAt,
        targetRoute: 'gasto-detalle',
        targetId: expense.id,
      });
    }
  }

  for (const movement of movements.slice(0, 10)) {
    if (movement.source === 'sale') continue;
    const product = productById.get(movement.productId);
    const productName = product?.name || i18n.t('common.productSingular');
    const isAdd = movement.type === 'add';
    items.push({
      id: `mov-${movement.id}`,
      kind: isAdd ? 'stock_add' : 'stock_remove',
      title: i18n.t(
        isAdd ? 'dashboard.activityStockAdd' : 'dashboard.activityStockRemove',
        { product: productName }
      ),
      subtitle: `${isAdd ? '+' : '-'}${movement.quantity} ${i18n.t('common.units')} · ${movement.reason}`,
      createdAt: movement.createdAt,
      targetRoute: product ? 'producto-detalle' : 'inventario',
      targetId: movement.productId,
    });
  }

  for (const product of products.slice(0, 8)) {
    if (!product.createdAt) continue;
    items.push({
      id: `prod-${product.id}`,
      kind: 'product_created',
      title: i18n.t('dashboard.activityNewProduct', { product: product.name }),
      subtitle: `${product.stock} ${product.unit || i18n.t('common.units')}`,
      createdAt: product.createdAt,
      targetRoute: 'producto-detalle',
      targetId: product.id,
    });
  }

  return items
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);
}

export function buildAIQueryContext(
  sales: Sale[],
  expenses: Expense[],
  products: Product[],
  reference = new Date(),
  timezone?: string,
  includeFinancials = true
): AIQueryContext {
  const periods: ReportPeriod[] = ['hoy', 'semana', 'mes', 'anio'];
  const effectiveSales = includeFinancials ? sales : [];
  const effectiveExpenses = includeFinancials ? expenses : [];
  const sanitizedProducts: Product[] = includeFinancials
    ? products
    : products.map((product) => ({
        ...product,
        costPrice: undefined,
      }));

  const periodSummaries = {} as Record<ReportPeriod, PeriodFinancialSummary>;
  const topProductsByPeriod = {} as Record<ReportPeriod, TopProductMetric[]>;
  const paymentBreakdownByPeriod = {} as Record<ReportPeriod, PaymentMethodBreakdown[]>;

  for (const period of periods) {
    const periodSales = filterSalesByPeriod(effectiveSales, period, reference, timezone);
    periodSummaries[period] = computePeriodFinancialSummary(
      effectiveSales,
      effectiveExpenses,
      period,
      reference,
      timezone
    );
    topProductsByPeriod[period] = computeTopProducts(periodSales);
    paymentBreakdownByPeriod[period] = computePaymentMethodBreakdown(periodSales);
  }

  const totalUnits = sanitizedProducts.reduce((sum, p) => sum + p.stock, 0);
  const totalInventoryValue = includeFinancials
    ? sanitizedProducts.reduce((sum, p) => sum + p.price * p.stock, 0)
    : 0;
  const outOfStockProducts = sanitizedProducts.filter((p) => p.stock <= 0);
  const lowStockProducts = sanitizedProducts.filter(
    (p) => p.stock > 0 && p.stock <= p.minStock
  );

  return {
    periodSummaries,
    topProductsByPeriod,
    paymentBreakdownByPeriod,
    inventory: {
      totalProducts: sanitizedProducts.length,
      totalUnits,
      totalInventoryValue,
      lowStockProducts,
      outOfStockProducts,
      allProducts: sanitizedProducts,
    },
    recentExpenses: effectiveExpenses.slice(0, 20),
  };
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export interface FinancialReportCsvInput {
  businessName: string;
  period: ReportPeriod;
  periodLabel: string;
  currency: string;
  summary: PeriodFinancialSummary;
  paymentBreakdown: PaymentMethodBreakdown[];
  topProducts: TopProductMetric[];
  periodSales: Sale[];
  periodExpenses: Expense[];
  timezone?: string;
  authorized?: boolean;
}

export function buildFinancialReportCsv(input: FinancialReportCsvInput): string {
  if (input.authorized === false) {
    throw new Error('FORBIDDEN_FINANCIAL_EXPORT');
  }
  const {
    businessName,
    period,
    periodLabel,
    currency,
    summary,
    paymentBreakdown,
    topProducts,
    periodSales,
    periodExpenses,
    timezone,
  } = input;

  const tz = timezone || getFormattingConfig().timezone;
  const bounds = getPeriodBounds(period, new Date(), tz);

  const rows: Array<Array<string | number>> = [
    [
      i18n.t('reports.exportSectionHeader'),
      i18n.t('reports.exportDateHeader'),
      i18n.t('reports.exportMetricHeader'),
      i18n.t('reports.exportDetailHeader'),
      i18n.t('reports.exportAmountHeader'),
      i18n.t('reports.exportNoteHeader'),
    ],
    [
      i18n.t('reports.title'),
      bounds.startKey,
      i18n.t('reports.exportBusinessLabel'),
      businessName,
      '',
      currency,
    ],
    [
      i18n.t('reports.title'),
      `${bounds.startKey}..${bounds.endKey}`,
      i18n.t('reports.exportPeriodLabel'),
      periodLabel,
      '',
      '',
    ],
    [
      i18n.t('reports.title'),
      '',
      i18n.t('reports.incomeTitle'),
      i18n.t('reports.salesCountLabel', { count: summary.salesCount }),
      roundMoney(summary.salesTotal),
      currency,
    ],
    [
      i18n.t('reports.title'),
      '',
      i18n.t('reports.expensesTitle'),
      String(summary.expensesCount),
      roundMoney(summary.expensesTotal),
      currency,
    ],
    [
      i18n.t('reports.title'),
      '',
      i18n.t('reports.balanceTitle'),
      i18n.t('reports.balanceHint'),
      roundMoney(summary.estimatedResult),
      currency,
    ],
    [
      i18n.t('reports.title'),
      '',
      i18n.t('reports.avgTicketTitle'),
      '',
      roundMoney(summary.averageTicket),
      currency,
    ],
  ];

  const active = periodSales.filter(isActiveSale);
  const taxTotal=active.reduce((sum,s)=>sum+(s.taxAmount??0),0);
  const discountTotal=active.reduce((sum,s)=>sum+(s.discount??0),0);
  rows.push([i18n.t('financial.summary'),'',i18n.t('financial.collected'),'',roundMoney(taxTotal),currency],[i18n.t('financial.summary'),'',i18n.t('financial.discounts'),'',roundMoney(discountTotal),currency],[i18n.t('financial.summary'),'',i18n.t('financial.net'),'',roundMoney((summary.salesTotal-taxTotal)),currency]);
  for (const entry of paymentBreakdown) {
    const methodLabel = i18n.t(`pos.methods.${entry.method}`, {
      defaultValue: entry.method,
    });
    rows.push([
      i18n.t('reports.paymentTitle'),
      '',
      methodLabel,
      `${Math.round(entry.percentage)}% (${entry.count})`,
      roundMoney(entry.total),
      currency,
    ]);
  }

  for (const item of topProducts) {
    const unitLabel =
      item.unitsSold === 1 ? i18n.t('common.unitSingular') : i18n.t('common.unitPlural');
    rows.push([
      i18n.t('reports.topProductsTitle'),
      '',
      item.productName,
      `${item.unitsSold} ${unitLabel}`,
      roundMoney(item.revenue),
      currency,
    ]);
  }

  for (const sale of periodSales.filter(isActiveSale)) {
    const parsed = new Date(sale.createdAt);
    const dateKey = Number.isNaN(parsed.getTime())
      ? ''
      : getDateKeyInTimezone(parsed, tz);
    const methodLabel = i18n.t(`pos.methods.${sale.paymentMethod}`, {
      defaultValue: sale.paymentMethod,
    });
    const detail =
      sale.items.length > 0
        ? sale.items.map((item) => `${item.productName} x${item.quantity}`).join('; ')
        : `${sale.itemCount} ${
            sale.itemCount === 1
              ? i18n.t('common.productSingular')
              : i18n.t('common.productPlural')
          }`;
    rows.push([
      i18n.t('reports.recentSalesTitle'),
      dateKey,
      methodLabel,
      detail,
      roundMoney(sale.total),
      currency,
    ]);
    rows.push([i18n.t('financial.sale'),dateKey,'Subtotal',sale.id,sale.subtotal,currency],[i18n.t('financial.sale'),dateKey,i18n.t('financial.discount'),sale.id,sale.discount??0,currency],[i18n.t('financial.sale'),dateKey,sale.taxName??i18n.t('financial.tax'),sale.id,sale.taxAmount??0,currency],[i18n.t('financial.sale'),dateKey,'Ingreso sin impuestos',sale.id,roundMoney((sale.total-(sale.taxAmount??0))),currency]);
  }

  for (const expense of periodExpenses) {
    const parsed = new Date(expense.createdAt);
    const dateKey =
      expense.date && /^\d{4}-\d{2}-\d{2}$/.test(expense.date)
        ? expense.date
        : Number.isNaN(parsed.getTime())
          ? ''
          : getDateKeyInTimezone(parsed, tz);
    const categoryLabel = getExpenseCategoryMeta(expense.category).shortLabel;
    rows.push([
      i18n.t('reports.recentExpensesTitle'),
      dateKey,
      categoryLabel,
      expense.description,
      roundMoney(expense.amount),
      expense.note || '',
    ]);
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadReportCsv(filename: string, csvContent: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob(['\uFEFF', csvContent], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

