import { describe, expect, test } from 'bun:test';
import type { Expense, Sale } from '../src/types/cuadralo';
import {
  chooseChartGranularity,
  computeNiceScale,
  computePerformanceChartSeries,
  computePerformanceMetrics,
  filterExpensesByDateKeyBounds,
  filterPreviousExpensesForComparison,
  filterPreviousSalesForComparison,
  filterSalesByDateKeyBounds,
  getPerformanceComparisonWindow,
} from '../src/utils/reports';

const TZ = 'America/Santo_Domingo'; // UTC-4, no DST
const NOW = new Date('2026-12-08T15:00:00Z'); // 11:00 local

let seq = 0;
function sale(createdAt: string, total: number, opts: { tax?: number; status?: Sale['status'] } = {}): Sale {
  seq += 1;
  return {
    id: `s${seq}`, createdAt, items: [], itemCount: 1, subtotal: total - (opts.tax ?? 0), discount: 0,
    taxAmount: opts.tax ?? 0, total, paymentMethod: 'Efectivo', status: opts.status ?? 'completed',
  };
}
function expense(date: string, amount: number, createdAt = `${date}T15:00:00Z`): Expense {
  seq += 1;
  return { id: `e${seq}`, description: 'x', amount, category: 'otros' as Expense['category'], date, createdAt };
}

describe('granularity by range length', () => {
  test.each([
    [1, 'hour'], [2, 'day'], [7, 'day'], [30, 'day'], [31, 'day'],
    [32, 'week'], [90, 'week'], [182, 'week'], [183, 'month'], [800, 'month'],
  ] as const)('%i days → %s', (days, g) => {
    expect(chooseChartGranularity(days)).toBe(g);
  });
});

describe('today: hourly running totals', () => {
  const bounds = { startKey: '2026-12-08', endKey: '2026-12-08' };
  const sales = [
    sale('2026-12-08T13:10:00Z', 1180, { tax: 180 }), // 09:10
    sale('2026-12-08T14:20:00Z', 531, { tax: 81 }), // 10:20
    sale('2026-12-08T14:40:00Z', 300, { status: 'voided' }), // voided
    sale('2026-12-08T03:30:00Z', 999), // 23:30 Dec 7 local → other day
  ];
  const expenses = [
    expense('2026-12-08', 750, '2026-12-08T13:00:00Z'), // registered 09:00 today
    expense('2026-12-08', 200, '2026-12-05T15:00:00Z'), // dated today, entered earlier → 00:00
  ];
  const s = computePerformanceChartSeries({ sales, expenses, bounds, timezone: TZ, now: NOW });

  test('24 hourly buckets, future hours flagged and never plotted as zero sales', () => {
    expect(s.granularity).toBe('hour');
    expect(s.cumulative).toBe(true);
    expect(s.points).toHaveLength(24);
    expect(s.points.filter((p) => !p.isFuture).map((p) => p.hour)).toEqual(
      Array.from({ length: 12 }, (_, i) => i)
    );
  });

  test('running totals by local hour (voids and other days excluded)', () => {
    expect(s.points[8].revenue).toBe(0);
    expect(s.points[9].revenue).toBe(1180);
    expect(s.points[10].revenue).toBe(1711);
    expect(s.points[11].revenue).toBe(1711);
    expect(s.points[10].salesCount).toBe(2);
    expect(s.points[0].expenses).toBe(200);
    expect(s.points[9].expenses).toBe(950);
    expect(s.totals).toEqual({ revenue: 1711, expenses: 950, salesCount: 2 });
  });

  test('a past single day is fully drawn', () => {
    const past = computePerformanceChartSeries({
      sales, expenses: [], bounds: { startKey: '2026-12-01', endKey: '2026-12-01' }, timezone: TZ, now: NOW,
    });
    expect(past.points.every((p) => !p.isFuture)).toBe(true);
  });
});

describe('daily, weekly and monthly buckets', () => {
  test('7 days → 7 daily points; expenses use their business date', () => {
    const s = computePerformanceChartSeries({
      sales: [sale('2026-12-02T16:00:00Z', 100), sale('2026-12-08T04:30:00Z', 50)], // 00:30 Dec 8 local
      expenses: [expense('2026-12-07', 40, '2026-12-08T03:36:00Z')], // dated 7th, entered 23:36 local
      bounds: { startKey: '2026-12-02', endKey: '2026-12-08' }, timezone: TZ, now: NOW,
    });
    expect(s.granularity).toBe('day');
    expect(s.points.map((p) => p.key)).toEqual([
      '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08',
    ]);
    expect(s.points[0].revenue).toBe(100);
    expect(s.points[6].revenue).toBe(50);
    expect(s.points[5].expenses).toBe(40);
    expect(s.points.every((p) => !p.isFuture)).toBe(true);
  });

  test('weeks start on Monday and are clipped to the range', () => {
    const s = computePerformanceChartSeries({
      sales: [sale('2026-10-01T16:00:00Z', 10), sale('2026-10-05T16:00:00Z', 20), sale('2026-11-15T16:00:00Z', 30)],
      expenses: [],
      bounds: { startKey: '2026-10-01', endKey: '2026-11-15' }, // Thu → Sun, 46 days
      timezone: TZ, now: NOW,
    });
    expect(s.granularity).toBe('week');
    expect(s.points[0]).toMatchObject({ key: '2026-09-28', startKey: '2026-10-01', endKey: '2026-10-04', revenue: 10 });
    expect(s.points[1]).toMatchObject({ key: '2026-10-05', startKey: '2026-10-05', endKey: '2026-10-11', revenue: 20 });
    const last = s.points[s.points.length - 1];
    expect(last).toMatchObject({ startKey: '2026-11-09', endKey: '2026-11-15', revenue: 30 });
    expect(s.points).toHaveLength(7);
  });

  test('long ranges group by month and are not truncated after 400 days', () => {
    const s = computePerformanceChartSeries({
      sales: [sale('2024-06-10T16:00:00Z', 5), sale('2026-12-01T16:00:00Z', 7)],
      expenses: [expense('2025-02-28', 3)],
      bounds: { startKey: '2024-06-10', endKey: '2026-12-08' },
      timezone: TZ, now: NOW,
    });
    expect(s.granularity).toBe('month');
    expect(s.points[0]).toMatchObject({ key: '2024-06', startKey: '2024-06-10', endKey: '2024-06-30', revenue: 5 });
    expect(s.points.find((p) => p.key === '2025-02')).toMatchObject({ endKey: '2025-02-28', expenses: 3 });
    expect(s.points[s.points.length - 1]).toMatchObject({ key: '2026-12', endKey: '2026-12-08', revenue: 7 });
    expect(s.points).toHaveLength(31);
    expect(s.totals).toEqual({ revenue: 12, expenses: 3, salesCount: 2 });
  });
});

describe('consistency with the Performance Bar', () => {
  const sales: Sale[] = [];
  const expenses: Expense[] = [];
  for (let d = 0; d < 70; d++) {
    const day = new Date(Date.UTC(2026, 11, 8 - d, 14, 7));
    sales.push(sale(day.toISOString(), 100.1 + d * 0.37, { tax: d % 3 ? 0 : 15.27 }));
    if (d % 4 === 0) sales.push(sale(new Date(day.getTime() + 3600e3).toISOString(), 50, { status: 'voided' }));
    if (d % 3 === 0) expenses.push(expense(day.toISOString().slice(0, 10), 33.33));
  }
  for (const period of ['hoy', '7d', '30d'] as const) {
    test(`${period}: chart totals equal KPI revenue, expenses and sales count`, () => {
      const w = getPerformanceComparisonWindow(period, undefined, NOW, TZ);
      const curSales = filterSalesByDateKeyBounds(sales, w.current, TZ);
      const curExp = filterExpensesByDateKeyBounds(expenses, w.current, TZ);
      const m = computePerformanceMetrics({
        currentSales: curSales,
        previousSales: filterPreviousSalesForComparison(sales, w, TZ),
        currentExpenses: curExp,
        previousExpenses: filterPreviousExpensesForComparison(expenses, w, TZ),
      });
      const s = computePerformanceChartSeries({ sales: curSales, expenses: curExp, bounds: w.current, timezone: TZ, now: NOW });
      expect(s.totals.revenue).toBe(m.revenue);
      expect(s.totals.expenses).toBe(m.expenses);
      expect(s.totals.salesCount).toBe(m.salesCount);
    });
  }
  test('custom 90 days (weekly) keeps the same totals', () => {
    const w = getPerformanceComparisonWindow('custom', { startDate: '2026-09-10', endDate: '2026-12-08' }, NOW, TZ);
    const curSales = filterSalesByDateKeyBounds(sales, w.current, TZ);
    const curExp = filterExpensesByDateKeyBounds(expenses, w.current, TZ);
    const s = computePerformanceChartSeries({ sales: curSales, expenses: curExp, bounds: w.current, timezone: TZ, now: NOW });
    expect(s.granularity).toBe('week');
    expect(s.totals.revenue).toBe(
      computePerformanceMetrics({ currentSales: curSales, previousSales: [], currentExpenses: curExp, previousExpenses: [] }).revenue
    );
    expect(s.points.reduce((a, p) => a + p.salesCount, 0)).toBe(curSales.length);
  });
});

describe('nice axis scale', () => {
  test.each([
    [1180, 1500, [0, 500, 1000, 1500]],
    [5594, 6000, [0, 2000, 4000, 6000]],
    [99, 100, [0, 25, 50, 75, 100]],
    [1_234_567, 1_500_000, [0, 500_000, 1_000_000, 1_500_000]],
    [0.3, 0.3, [0, 0.1, 0.2, 0.3]],
    [2000, 2000, [0, 500, 1000, 1500, 2000]],
  ])('max %p → %p', (value, max, ticks) => {
    const s = computeNiceScale(value);
    expect(s.max).toBe(max);
    expect(s.ticks).toEqual(ticks);
    expect(s.max).toBeGreaterThanOrEqual(value);
  });
  test('empty data still yields a valid scale', () => {
    expect(computeNiceScale(0)).toEqual({ max: 1, ticks: [0, 1] });
  });
});
