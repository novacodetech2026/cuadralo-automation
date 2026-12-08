/**
 * Decimal quantity helpers (stock, sale quantities, movements): up to 3 decimals,
 * stored as numeric(14,3). Never alters a value silently: ambiguous or over-precise
 * input is reported so the caller can ask the person to correct it.
 *
 * Keep the parsing rules in sync with supabase/functions/cuadralo-ai/nlu.ts (parseQuantityText).
 */
import { getActiveLanguage, getLocaleForLanguage } from '../i18n';

export const MAX_QUANTITY_DECIMALS = 3;

export type QuantityInputResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'invalid' | 'precision' | 'ambiguous' };

export function roundQuantity(n: number): number {
  return Math.round((n + Number.EPSILON * Math.sign(n)) * 1000) / 1000;
}

export function isValidQuantity(n: unknown, opts: { allowZero?: boolean } = {}): n is number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return false;
  if (n < 0 || (n === 0 && !opts.allowZero)) return false;
  if (n > 99999999999) return false;
  return Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;
}

/** Parses what a person typed in a quantity field ("2", "1.5", "1,5", "0.125"). */
export function parseQuantityInput(raw: string): QuantityInputResult {
  const t = String(raw ?? '').trim();
  if (!t) return { ok: false, reason: 'empty' };
  if (/^\d{1,11}$/.test(t)) return { ok: true, value: Number(t) };
  let m = t.match(/^(\d{1,11})([.,])(\d+)$/);
  if (m) {
    const [, int, , frac] = m;
    if (frac.length > MAX_QUANTITY_DECIMALS) return { ok: false, reason: 'precision' };
    if (frac.length === 3 && int !== '0') return { ok: false, reason: 'ambiguous' };
    return { ok: true, value: Number(`${int}.${frac}`) };
  }
  m = t.match(/^(\d{1,3}(?:,\d{3})+)\.(\d+)$/) || t.match(/^(\d{1,3}(?:\.\d{3})+),(\d+)$/);
  if (m) {
    if (m[2].length > MAX_QUANTITY_DECIMALS) return { ok: false, reason: 'precision' };
    return { ok: true, value: Number(`${m[1].replace(/[.,]/g, '')}.${m[2]}`) };
  }
  if (/^\d{1,3}(?:,\d{3}){2,}$/.test(t) || /^\d{1,3}(?:\.\d{3}){2,}$/.test(t)) {
    return { ok: true, value: Number(t.replace(/[.,]/g, '')) };
  }
  return { ok: false, reason: 'invalid' };
}

/** Shows a quantity without trailing zeros (1.5, 12, 0.125) using the active locale's decimal mark. */
export function formatQuantity(value: number | string | null | undefined, locale?: string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat(locale ?? getLocaleForLanguage(getActiveLanguage()), {
    minimumFractionDigits: 0,
    maximumFractionDigits: MAX_QUANTITY_DECIMALS,
    useGrouping: false,
  }).format(roundQuantity(n));
}

/**
 * Money rounding to 2 decimals, half away from zero, without binary float artifacts
 * (1.005 -> 1.01, 290.255 -> 290.26), matching PostgreSQL round(numeric, 2).
 */
export function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(n);
  return sign * Number(`${Math.round(Number(`${abs}e2`))}e-2`);
}

/** Value of an already-validated quantity field (0 when it cannot be parsed). */
export function quantityOrZero(raw: string): number {
  const r = parseQuantityInput(raw);
  return r.ok ? r.value : 0;
}

/**
 * Import preview cells: converts a typed quantity ("1,5") into the strict decimal string the
 * database accepts ("1.5"). Anything ambiguous/over-precise is returned untouched so the server
 * flags the row (INVALID_QUANTITY) instead of storing a guessed value.
 */
export function normalizeQuantityCell(value: string | number | null | undefined): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  const t = value.trim();
  if (!t) return '';
  const r = parseQuantityInput(t);
  return r.ok ? String(r.value) : value;
}

/** Same for prices: only unambiguous formats with at most 2 decimals are converted. */
export function normalizePriceCell(value: string | number | null | undefined): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  const t = value.trim();
  if (!t) return '';
  let m = t.match(/^(\d{1,12})[.,](\d{1,2})$/);
  if (m) return `${m[1]}.${m[2]}`;
  m = t.match(/^(\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/) || t.match(/^(\d{1,3}(?:\.\d{3})+),(\d{1,2})$/);
  if (m) return `${m[1].replace(/[.,]/g, '')}.${m[2]}`;
  if (/^\d{1,12}$/.test(t)) return t;
  return value;
}
