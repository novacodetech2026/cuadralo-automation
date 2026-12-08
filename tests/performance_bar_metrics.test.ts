import { describe, expect, test } from 'bun:test';
import type { Expense, Sale } from '../src/types/cuadralo';
import {
  computeChangeRatio,
  computePerformanceMetrics,
  computePeriodFinancialSummary,
  filterExpensesByDateKeyBounds,
  filterPreviousExpensesForComparison,
  filterPreviousSalesForComparison,
  filterSalesByDateKeyBounds,
  getMinutesOfDayInTimezone,
  getPerformanceComparisonWindow,
} from '../src/utils/reports';

const TZ = 'America/Santo_Domingo'; // UTC-4, no DST
const NOW = new Date('2026-12-08T15:00:00Z'); // 11:00 local

let seq = 0;
function sale(createdAt: string, subtotal: number, opts: { tax?: number; discount?: number; status?: Sale['status'] } = {}): Sale {
  seq += 1;
  const tax = opts.tax ?? 0;
  const discount = opts.discount ?? 0;
  return {
    id: `s${seq}`,
    createdAt,
    items: [],
    itemCount: 1,
    subtotal,
    discount,
    taxAmount: tax,
    total: Number((subtotal - discount + tax).toFixed(2)),
    paymentMethod: 'Efectivo',
    status: opts.status ?? 'completed',
  };
}
function expense(date: string, amount: number, createdAt = `${date}T15:00:00Z`): Expense {
  seq += 1;
  return { id: `e${seq}`, description: 'x', amount, category: 'otros' as Expense['category'], date, createdAt };
}

function metricsFor(period: 'hoy' | '7d' | '30d', sales: Sale[], expenses: Expense[], now = NOW) {
  const w = getPerformanceComparisonWindow(period, undefined, now, TZ);
  return {
    w,
    m: computePerformanceMetrics({
      currentSales: filterSalesByDateKeyBounds(sales, w.current, TZ),
      previousSales: filterPreviousSalesForComparison(sales, w, TZ),
      currentExpenses: filterExpensesByDateKeyBounds(expenses, w.current, TZ),
      previousExpenses: filterPreviousExpensesForComparison(expenses, w, TZ),
    }),
  };
}

const SALES = [
  sale('2026-12-08T13:10:00Z', 1000, { tax: 180 }), // today 09:10 → 1180
  sale('2026-12-08T14:20:00Z', 500, { tax: 81, discount: 50 }), // today 10:20 → 531
  sale('2026-12-08T14:40:00Z', 300, { status: 'voided' }), // voided → excluded
  sale('2026-12-07T13:30:00Z', 800, { tax: 144 }), // yesterday 09:30 → 944
  sale('2026-12-07T15:00:00Z', 200), // yesterday 11:00 exactly → included (≤ cutoff)
  sale('2026-12-07T20:00:00Z', 2500, { tax: 450 }), // yesterday 16:00 → after cutoff
  sale('2026-12-07T23:00:00Z', 1500), // yesterday 19:00 → after cutoff
];
const EXPENSES = [
  expense('2026-12-08', 750, '2026-12-08T13:00:00Z'),
  expense('2026-12-07', 5556, '2026-12-07T21:00:00Z'), // 17:00 yesterday → after cutoff
  expense('2026-12-07', 100, '2026-12-07T12:00:00Z'), // 08:00 yesterday → before cutoff
];

describe('Performance Bar — period windows', () => {
  test('today compares against yesterday up to the same local time', () => {
    const w = getPerformanceComparisonWindow('hoy', undefined, NOW, TZ);
    expect(w.current).toEqual({ startKey: '2026-12-08', endKey: '2026-12-08' });
    expect(w.previous).toEqual({ startKey: '2026-12-07', endKey: '2026-12-07' });
    expect(w.cutoffMinutes).toBe(11 * 60);
    expect(w.spanDays).toBe(1);
  });

  test('7 and 30 days use equal-length previous windows', () => {
    const w7 = getPerformanceComparisonWindow('7d', undefined, NOW, TZ);
    expect(w7.current).toEqual({ startKey: '2026-12-02', endKey: '2026-12-08' });
    expect(w7.previous).toEqual({ startKey: '2026-11-25', endKey: '2026-12-01' });
    expect(w7.spanDays).toBe(7);
    const w30 = getPerformanceComparisonWindow('30d', undefined, NOW, TZ);
    expect(w30.current.startKey).toBe('2026-11-09');
    expect(w30.previous).toEqual({ startKey: '2026-10-10', endKey: '2026-11-08' });
    expect(w30.spanDays).toBe(30);
  });

  test('a custom range that already ended compares whole days', () => {
    const w = getPerformanceComparisonWindow(
      'custom',
      { startDate: '2026-11-01', endDate: '2026-11-10' },
      NOW,
      TZ
    );
    expect(w.cutoffMinutes).toBeNull();
    expect(w.spanDays).toBe(10);
    expect(w.previous).toEqual({ startKey: '2026-10-22', endKey: '2026-10-31' });
  });

  test('day boundaries follow the business timezone, not UTC', () => {
    // 2026-12-08T03:30Z is 23:30 on Dec 7 in Santo Domingo.
    const late = sale('2026-12-08T03:30:00Z', 100);
    const w = getPerformanceComparisonWindow('hoy', undefined, NOW, TZ);
    expect(filterSalesByDateKeyBounds([late], w.current, TZ)).toHaveLength(0);
    expect(getMinutesOfDayInTimezone(new Date('2026-12-08T03:30:00Z'), TZ)).toBe(23 * 60 + 30);
  });
});

describe('Performance Bar — metric math', () => {
  const { m } = metricsFor('hoy', SALES, EXPENSES);

  test('revenue = collected total of active sales (discount applied, tax included)', () => {
    expect(m.revenue).toBe(1711);
    expect(m.salesCount).toBe(2);
    expect(m.taxCollected).toBe(261);
    expect(m.averageTicket).toBe(855.5);
  });

  test('previous period is cut at the same time of day', () => {
    expect(m.previousRevenue).toBe(1144);
    expect(m.previousSalesCount).toBe(2);
    expect(m.revenueChange).toBeCloseTo((1711 - 1144) / 1144, 10); // +49.56 %, not −69 %
    expect(m.salesCountChange).toBe(0);
    expect(m.previousExpenses).toBe(100);
    expect(m.expensesChange).toBeCloseTo(6.5, 10);
  });

  test('operating balance excludes collected taxes (same rule as Reportes)', () => {
    expect(m.netRevenue).toBe(1450);
    expect(m.operatingBalance).toBe(700);
    expect(m.operatingMargin).toBeCloseTo(700 / 1450, 10);
    const reportes = computePeriodFinancialSummary(SALES, EXPENSES, 'hoy', NOW, TZ);
    expect(reportes.salesTotal).toBe(m.revenue);
    expect(reportes.expensesTotal).toBe(m.expenses);
    expect(reportes.estimatedResult).toBeCloseTo(m.operatingBalance, 10);
    expect(reportes.salesCount).toBe(m.salesCount);
  });

  test('negative balance yields a negative margin', () => {
    const r = metricsFor('hoy', [sale('2026-12-08T13:00:00Z', 100)], [expense('2026-12-08', 250)]).m;
    expect(r.operatingBalance).toBe(-150);
    expect(r.operatingMargin).toBeCloseTo(-1.5, 10);
  });

  test('money sums are rounded to cents without float artifacts', () => {
    const r = metricsFor(
      'hoy',
      [sale('2026-12-08T13:00:00Z', 0.1), sale('2026-12-08T13:01:00Z', 0.2)],
      [expense('2026-12-08', 0.1), expense('2026-12-08', 0.2)]
    ).m;
    expect(r.revenue).toBe(0.3);
    expect(r.expenses).toBe(0.3);
    expect(r.averageTicket).toBe(0.15);
  });
});

describe('Performance Bar — empty periods and division by zero', () => {
  test('no activity at all', () => {
    const { m } = metricsFor('hoy', [], []);
    expect(m.revenue).toBe(0);
    expect(m.revenueChange).toBeNull();
    expect(m.salesCountChange).toBeNull();
    expect(m.expensesChange).toBeNull();
    expect(m.averageTicket).toBeNull();
    expect(m.operatingMargin).toBeNull();
    expect(Number.isNaN(m.operatingBalance)).toBe(false);
  });

  test('activity now but none before has no growth percentage', () => {
    const { m } = metricsFor('hoy', [sale('2026-12-08T13:00:00Z', 100)], []);
    expect(m.revenueChange).toBeNull();
  });

  test('activity before but none now is −100 %', () => {
    const { m } = metricsFor('hoy', [sale('2026-12-07T13:00:00Z', 100)], []);
    expect(m.revenueChange).toBe(-1);
  });

  test('computeChangeRatio guards non-finite and zero bases', () => {
    expect(computeChangeRatio(5, 0)).toBeNull();
    expect(computeChangeRatio(5, -2)).toBeNull();
    expect(computeChangeRatio(Number.NaN, 2)).toBeNull();
    expect(computeChangeRatio(3, 2)).toBe(0.5);
  });

  test('voided sales never count in either period', () => {
    const { m } = metricsFor('hoy', [
      sale('2026-12-08T13:00:00Z', 100, { status: 'voided' }),
      sale('2026-12-07T13:00:00Z', 100, { status: 'voided' }),
    ], []);
    expect(m.revenue).toBe(0);
    expect(m.previousRevenue).toBe(0);
  });
});
