import { describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  coerceQuantity,
  normalizeImportMonetaryValue,
  normalizeImportQuantityValue,
  parseExplicitSaleRequest,
  parsePendingActionQuickRevision,
  parseQuantityText,
  parseSpokenQuantityToken,
} from '../supabase/functions/cuadralo-ai/nlu.ts';
import {
  formatQuantity,
  normalizePriceCell,
  normalizeQuantityCell,
  parseQuantityInput,
  roundMoney,
  roundQuantity,
} from '../src/utils/quantity';

const products: any[] = [
  { id: 'p1', name: 'Camisa', price: 290.25, stock: 100, min_stock: 5, barcode: null, cost_price: null, archived_at: null, is_active: true },
];
const sale = (t: string, cur = 'DOP') => parseExplicitSaleRequest(t, products as any, 'es' as any, null, cur) as any;

describe('decimal quantities — AI parsing (never turns 1.5 into 15)', () => {
  it('keeps decimals in spoken/typed quantity tokens', () => {
    expect(parseSpokenQuantityToken('1.5')).toBe(1.5);
    expect(parseSpokenQuantityToken('1,5')).toBe(1.5);
    expect(parseSpokenQuantityToken('0.5')).toBe(0.5);
    expect(parseSpokenQuantityToken('1.50')).toBe(1.5);
    expect(parseSpokenQuantityToken('2.25')).toBe(2.25);
    expect(parseSpokenQuantityToken('15')).toBe(15);
    expect(parseSpokenQuantityToken('1/2')).toBeNull();
    expect(parseSpokenQuantityToken('siete')).toBe(7);
  });

  it('flags >3 decimals and thousands-vs-decimal ambiguity instead of guessing', () => {
    expect(parseQuantityText('1.2345')).toEqual({ kind: 'precision' });
    expect(parseQuantityText('1.250')).toEqual({ kind: 'ambiguous' });
    expect(parseQuantityText('0.250')).toEqual({ kind: 'ok', value: 0.25 });
    expect(parseQuantityText('1,250.5')).toEqual({ kind: 'ok', value: 1250.5 });
    expect(parseQuantityText('1.250,5')).toEqual({ kind: 'ok', value: 1250.5 });
    expect(parseQuantityText('1,250,000')).toEqual({ kind: 'ok', value: 1250000 });
    expect(coerceQuantity('1,5')).toBe(1.5);
    expect(coerceQuantity(1.0005)).toBeNaN();
  });

  it('sale requests keep the exact decimal quantity', () => {
    expect(sale('vendí 1.5 camisa').quantity).toBe(1.5);
    expect(sale('vendí 1,5 camisa').quantity).toBe(1.5);
    expect(sale('vendí 0.125 camisa').quantity).toBe(0.125);
    expect(sale('vendí 100.5 camisa').stockError).toBeTruthy(); // exceeds stock 100: reported, not truncated
    expect(sale('vendí 100.5 camisa').quantity).toBe(100.5);
  });

  it('sale requests with unreadable quantity/price ask instead of silently changing values', () => {
    expect(sale('vendí 1.2345 camisa').stockError).toContain('3 decimales');
    expect(sale('vendí 1.250 camisa').stockError).toBeTruthy();
    expect(sale('vendí 2 camisa a 290.255').stockError).toBeTruthy();
    expect(sale('vendí 2 camisa a 290.255').unitPrice).toBeUndefined();
  });

  it('parses prices with either decimal separator and thousands grouping', () => {
    expect(sale('vendí 2 camisa a 290.25').unitPrice).toBe(290.25);
    expect(sale('vendí 2 camisa a 290,25').unitPrice).toBe(290.25);
    expect(sale('vendí 2 camisa a 1,250').unitPrice).toBe(1250);
    expect(sale('vendí 2 camisa a 1.250,50').unitPrice).toBe(1250.5);
    expect(sale('vendí 2 camisa a 1.250').stockError).toBeTruthy(); // ambiguous in DOP
    expect(sale('vendí 2 camisa a 1.250', 'EUR').unitPrice).toBe(1250); // grouping in comma-decimal currencies
  });

  it('quick revisions never apply a guessed amount', () => {
    expect(parsePendingActionQuickRevision('mejor a 290,25', 'product' as any)).toEqual({ price: 290.25 });
    expect(parsePendingActionQuickRevision('mejor a 300.', 'product' as any)).toEqual({ price: 300 });
    expect(parsePendingActionQuickRevision('mejor a 290.255', 'product' as any)).toBeNull();
    expect(parsePendingActionQuickRevision('mejor a 1.250', 'product' as any)).toBeNull();
  });
});

describe('decimal values — import normalization', () => {
  it('normalizes quantity cells with dot or comma decimals', () => {
    expect(normalizeImportQuantityValue('1,5')).toBe('1.5');
    expect(normalizeImportQuantityValue('1.5')).toBe('1.5');
    expect(normalizeImportQuantityValue(' 0,125 ')).toBe('0.125');
    expect(normalizeImportQuantityValue('12')).toBe('12');
    expect(normalizeImportQuantityValue(2.5)).toBe('2.5');
    expect(normalizeImportQuantityValue('1.250')).toBe('1.250'); // ambiguous -> left raw so the row is flagged
    expect(normalizeImportQuantityValue('1.2345')).toBe('1.2345'); // >3 decimals -> flagged
    expect(normalizeImportQuantityValue('')).toBe('');
  });

  it('keeps ambiguous 3-digit decimal groups from passing the SQL import validator', () => {
    const sqlImportQuantityPattern = /^([0-9]{1,11}(\.[0-9]{1,2})?|0\.[0-9]{1,3})$/;
    expect(sqlImportQuantityPattern.test('1.5')).toBe(true);
    expect(sqlImportQuantityPattern.test('0.125')).toBe(true);
    expect(sqlImportQuantityPattern.test('1.250')).toBe(false);
    expect(sqlImportQuantityPattern.test('1.234')).toBe(false);
    const migration = readFileSync(
      resolve(import.meta.dir, '..', 'supabase/migrations/20261220000000_decimal_quantities.sql'),
      'utf8'
    );
    expect(migration).toContain("'^([0-9]{1,11}(\\.[0-9]{1,2})?|0\\.[0-9]{1,3})$'");
  });

  it('prices keep up to 2 real decimals and flag extra precision instead of rounding silently', () => {
    expect(normalizeImportMonetaryValue('290.25').normalized).toBe('290.25');
    expect(normalizeImportMonetaryValue('290,25').normalized).toBe('290.25');
    expect(normalizeImportMonetaryValue('1,250.50').normalized).toBe('1250.5');
    expect(normalizeImportMonetaryValue('1.250,50', 'DOP').normalized).toBe('1250.5');
    expect(normalizeImportMonetaryValue('12.3456')).toMatchObject({ ok: false, reason: 'too_many_decimals' });
    expect(normalizeImportMonetaryValue('1.250', 'DOP')).toMatchObject({ ok: false, reason: 'ambiguous' });
  });
});

describe('decimal quantities — migration (PGlite for SQL helpers, static checks for the rest)', () => {
  const root = resolve(import.meta.dir, '..');
  const mig = readFileSync(resolve(root, 'supabase/migrations/20261220000000_decimal_quantities.sql'), 'utf8');
  const rb = readFileSync(resolve(root, 'supabase/rollbacks/20261220000000_decimal_quantities_rollback.sql'), 'utf8');

  it('converts exactly the quantity/stock columns and nothing else', () => {
    for (const c of ['products','stock','min_stock','inventory_movements','previous_stock','new_stock','sale_items','ai_import_rows']) {
      expect(mig).toContain(c);
    }
    expect(mig).toContain('numeric(14,3)');
    expect(mig).not.toMatch(/ai_messages|row_number/);
    expect(mig).toContain('security_invoker = true');
    expect(mig).toMatch(/drift in/); // aborts on schema drift
    expect(mig).toContain("if f.sch = 'private' and f.name = 'ai_proactive_tick' then continue;");
    expect(rb).toContain("if f.sch = 'private' and f.name = 'ai_proactive_tick' then continue;");
    expect(rb).toContain('ROLLBACK_BLOCKED');
  });

  it('qty3/bad_qty accept ≤3 decimals, reject more, and keep integer data unchanged on ALTER', async () => {
    const db = new PGlite();
    await db.exec('create schema private;');
    const fn = (name: string) => {
      const m = mig.match(new RegExp(`create or replace function private\\.${name}[\\s\\S]*?(?:\\$\\$\\s*;|end \\$\\$;)`));
      if (!m) throw new Error(`missing ${name}`);
      return m[0];
    };
    await db.exec(fn('bad_qty'));
    await db.exec(fn('qty3'));
    const q = async (sql: string) => (await db.query<any>(sql)).rows[0];
    expect((await q("select private.qty3('1.5') v")).v).toBe('1.5');
    expect((await q("select private.qty3('0.125') v")).v).toBe('0.125');
    expect((await q("select private.qty3(null) v")).v).toBeNull();
    await expect(db.query("select private.qty3('1.2345')")).rejects.toThrow('INVALID_QUANTITY_PRECISION');
    await expect(db.query("select private.qty3('1,5')")).rejects.toThrow('INVALID_QUANTITY');
    await expect(db.query("select private.qty3('abc')")).rejects.toThrow('INVALID_QUANTITY');
    expect((await q('select private.bad_qty(1.5) v')).v).toBe(false);
    expect((await q('select private.bad_qty(1.5555) v')).v).toBe(true);

    await db.exec('create table t(id int, stock integer check (stock >= 0)); insert into t values (1,0),(2,7),(3,2147483647);');
    await db.exec('alter table t alter column stock type numeric(14,3);');
    await db.exec('insert into t values (4, 1.5);');
    const rows = (await db.query<any>('select id, stock::text s from t order by id')).rows;
    expect(rows.map((r) => r.s)).toEqual(['0.000', '7.000', '2147483647.000', '1.500']);
    await expect(db.query('insert into t values (5, -1)')).rejects.toThrow();
  });
});

describe('decimal quantities — app utilities', () => {
  it('app and AI parsers agree on every input', () => {
    for (const raw of ['2','1.5','1,5','0.125','0,125','1.250','1,250','1.2345','1,250.5','1.250,5','1,250,000','abc','1/2','','0']) {
      const app = parseQuantityInput(raw);
      const ai = parseQuantityText(raw);
      if (app.ok) expect(ai).toEqual({ kind: 'ok', value: app.value });
      else if (app.reason !== 'empty') expect(ai.kind).toBe(app.reason);
    }
  });

  it('formats without trailing zeros and keeps exact values', () => {
    expect(formatQuantity(1.5, 'en-US')).toBe('1.5');
    expect(formatQuantity('1.500', 'en-US')).toBe('1.5');
    expect(formatQuantity(12, 'en-US')).toBe('12');
    expect(formatQuantity(0.125, 'en-US')).toBe('0.125');
    expect(formatQuantity(1.5, 'es-ES')).toBe('1,5');
    expect(formatQuantity(1234.5, 'en-US')).toBe('1234.5');
    expect(roundQuantity(0.1 + 0.2)).toBe(0.3);
  });

  it('rounds money like PostgreSQL round(numeric, 2) (half away from zero, no float artifacts)', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(290.255)).toBe(290.26);
    expect(roundMoney(435.375)).toBe(435.38);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(290.25 * 1.5)).toBe(435.38);
  });

  it('import preview cells: accept comma decimals, never guess ambiguous values', () => {
    expect(normalizeQuantityCell('1,5')).toBe('1.5');
    expect(normalizeQuantityCell('1.250')).toBe('1.250');
    expect(normalizePriceCell('290,25')).toBe('290.25');
    expect(normalizePriceCell('1,250.50')).toBe('1250.50');
    expect(normalizePriceCell('1.250,50')).toBe('1250.50');
    expect(normalizePriceCell('290.255')).toBe('290.255');
    expect(normalizePriceCell('1.250')).toBe('1.250');
  });
});
