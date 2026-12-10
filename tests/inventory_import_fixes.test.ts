import { beforeAll, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tAi, type SupportedLang } from '../supabase/functions/cuadralo-ai/i18n.ts';

// Regression tests for the inventory import audit (P0-1 re-upload, P1 XLSX / errors / limits / labels).
const root = resolve(import.meta.dir, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const MIGRATION = 'supabase/migrations/20261224000000_inventory_import_reupload_fix.sql';
const LANGS: SupportedLang[] = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];

const BIZ = 'b0000000-0000-4000-8000-0000000000a1';
const USER = 'a0000000-0000-4000-8000-0000000000a1';
const CONV = 'c0000000-0000-4000-8000-0000000000a1';
const HASH = 'f'.repeat(64);
const ROWS = JSON.stringify([{ name: 'Leche', barcode: '', price: '50', quantity: '10' }]);

describe('inventory import — re-uploading a file never returns a previous job (P0-1)', () => {
  let db: PGlite;
  const stage = async (hash = HASH, mode = 'update_stock_delta', rows = ROWS) =>
    (
      await db.query<{ id: string }>(
        `select public.stage_inventory_import($1,$2,$3,$4,$5,$6::jsonb) as id`,
        [BIZ, USER, CONV, hash, mode, rows]
      )
    ).rows[0].id;
  const statusOf = async (id: string) =>
    (await db.query<{ status: string }>(`select status from public.ai_import_jobs where id=$1`, [id])).rows[0]
      .status;

  beforeAll(async () => {
    db = new PGlite();
    // Minimal schema with the same columns and constraints the import functions use.
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create table public.products(id uuid primary key default gen_random_uuid(), business_id uuid not null,
        name text not null, barcode text, archived_at timestamptz);
      create table public.business_members(business_id uuid, user_id uuid, role text);
      create table public.ai_conversations(id uuid primary key, business_id uuid, user_id uuid);
      create table public.ai_import_jobs (
        id uuid primary key default gen_random_uuid(), business_id uuid not null, user_id uuid not null,
        conversation_id uuid, source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
        mode text not null check (mode in ('create_only','update_stock_delta','set_stock_absolute','upsert_catalog')),
        status text not null default 'draft' check (status in ('draft','ready','executed','cancelled','expired')),
        created_at timestamptz not null default now(), expires_at timestamptz not null default (now()+interval '24 hours'),
        unique(business_id,user_id,source_hash,mode));
      create table public.ai_import_rows (
        job_id uuid not null references public.ai_import_jobs(id) on delete cascade,
        row_number integer not null, name text not null, barcode text, price numeric, quantity numeric(14,3),
        matched_product_id uuid references public.products(id) on delete set null,
        errors jsonb not null default '[]'::jsonb, primary key(job_id,row_number));
      -- Previous behaviour (the function the migration replaces): same signature, returns an existing job.
      create function public.stage_inventory_import(p_business uuid,p_user uuid,p_conversation uuid,p_hash text,p_mode text,p_rows jsonb)
      returns uuid language sql as $$ select null::uuid $$;
      insert into public.business_members values ('${BIZ}','${USER}','owner');
      insert into public.ai_conversations values ('${CONV}','${BIZ}','${USER}');
      insert into public.products(business_id,name,barcode) values ('${BIZ}','Leche',null);
    `);
    await db.exec(read(MIGRATION));
  });

  it('replaces the global unique constraint by a unique index over open previews only', async () => {
    const cons = await db.query(
      `select 1 from pg_constraint where conname='ai_import_jobs_business_id_user_id_source_hash_mode_key'`
    );
    expect(cons.rows.length).toBe(0);
    const idx = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes where indexname='ai_import_jobs_open_source_uidx'`
    );
    expect(idx.rows[0].indexdef).toContain("'draft'");
    expect(idx.rows[0].indexdef).toContain("'ready'");
  });

  it('an executed import does not block importing the same file again', async () => {
    const first = await stage();
    expect(await statusOf(first)).toBe('ready');
    await db.query(`update public.ai_import_jobs set status='executed' where id=$1`, [first]);
    const second = await stage();
    expect(second).not.toBe(first);
    expect(await statusOf(second)).toBe('ready');
    expect(await statusOf(first)).toBe('executed');
  });

  it('an expired preview is closed and a new one is created', async () => {
    const h = 'e'.repeat(64);
    const first = await stage(h);
    await db.query(`update public.ai_import_jobs set expires_at=now()-interval '1 minute' where id=$1`, [first]);
    const second = await stage(h);
    expect(second).not.toBe(first);
    expect(await statusOf(first)).toBe('expired');
    expect(await statusOf(second)).toBe('ready');
  });

  it('a cancelled preview does not block the file', async () => {
    const h = 'd'.repeat(64);
    const first = await stage(h);
    await db.query(`update public.ai_import_jobs set status='cancelled' where id=$1`, [first]);
    const second = await stage(h);
    expect(second).not.toBe(first);
    expect(await statusOf(second)).toBe('ready');
  });

  it('uploading again while a preview is open builds a fresh preview and closes the old one', async () => {
    const h = 'c'.repeat(64);
    const rows = JSON.stringify([{ name: 'Pan', barcode: '', price: '20', quantity: '3' }]);
    const first = await stage(h, 'create_only', rows);
    const before = await db.query<{ errors: string[] }>(`select errors from public.ai_import_rows where job_id=$1`, [first]);
    expect(before.rows[0].errors).toEqual([]);
    await db.query(`insert into public.products(business_id,name) values ($1,'Pan')`, [BIZ]);
    const second = await stage(h, 'create_only', rows);
    expect(second).not.toBe(first);
    expect(await statusOf(first)).toBe('cancelled');
    const after = await db.query<{ errors: string[] }>(`select errors from public.ai_import_rows where job_id=$1`, [second]);
    expect(after.rows[0].errors).toContain('EXISTING_PRODUCT');
    const open = await db.query(
      `select 1 from public.ai_import_jobs where source_hash=$1 and status in ('draft','ready')`,
      [h]
    );
    expect(open.rows.length).toBe(1);
  });

  it('still allows only one open preview per file and mode', async () => {
    const h = 'b'.repeat(64);
    await stage(h);
    await expect(
      db.query(`insert into public.ai_import_jobs(business_id,user_id,source_hash,mode) values ($1,$2,$3,'update_stock_delta')`, [
        BIZ,
        USER,
        h,
      ])
    ).rejects.toThrow();
  });

  it('keeps the function private to the service role', () => {
    const sql = read(MIGRATION);
    expect(sql).toContain('from public, anon, authenticated');
    expect(sql).toContain('to service_role');
    // Decimal quantities and 2-decimal prices from 20261220 are preserved.
    expect(sql).toContain("'^([0-9]{1,11}(\\.[0-9]{1,2})?|0\\.[0-9]{1,3})$'");
    expect(sql).toContain("'^[0-9]{1,12}(\\.[0-9]{1,2})?$'");
  });
});

describe('inventory import — edge function parsing and limits (P1)', () => {
  const src = read('supabase/functions/cuadralo-ai/index.ts');

  it('loads exceljs through its CommonJS default export', () => {
    expect(src).toContain('exceljs.Workbook ?? exceljs.default?.Workbook');
    expect(src).not.toContain("const { Workbook } = await import('npm:exceljs");
  });

  it('counts product rows without the header and reports limits with a specific message', () => {
    expect(src).toContain('const MAX_IMPORT_ROWS = 2000;');
    expect(src).toContain('parsed.rows.length - 1 > MAX_IMPORT_ROWS');
    expect(src).toContain("decoded.length > 150000 && body.importMode === undefined");
    expect(src).toContain("tAi(lang, 'error.importTooLarge')");
    expect(src).toContain("tAi(lang, 'error.importUnreadable')");
  });

  it('asks for a column assignment in the manual panel instead of failing', () => {
    expect(src).toContain('needsColumns: true');
    expect(src).toContain('parseImportColumnMap(body.importColumns)');
  });

  it('has the new import messages in all 8 languages', () => {
    for (const lang of LANGS) {
      for (const key of ['error.importTooLarge', 'error.importColumns', 'error.importUnreadable'] as const) {
        const text = tAi(lang, key as any);
        expect(text).toBeTruthy();
        expect(text).not.toBe(key);
      }
      expect(tAi(lang, 'error.importTooLarge' as any)).toMatch(/2[.,  ]?000/);
    }
  });
});

describe('inventory import — panel messages (P1)', () => {
  const ui = read('src/components/InventoryImport.tsx');
  const fixLabels = JSON.parse(ui.match(/const fixLabels: Record<string,string\[\]> = (\{.*\});\n/)![1]) as Record<
    string,
    string[]
  >;

  it('has every new label in the 8 languages', () => {
    for (const lang of LANGS) {
      expect(fixLabels[lang]).toHaveLength(fixLabels.es.length);
      expect(fixLabels[lang].every((v) => v.trim().length > 0)).toBe(true);
    }
  });

  it('labels every row error code instead of the generic "Revisar producto"', () => {
    for (const code of ['PRODUCT_NOT_FOUND', 'DUPLICATE_ROW', 'AMBIGUOUS_MATCH', 'INVALID_NAME', 'INVALID_BARCODE', 'INVALID_PRICE', 'INVALID_QUANTITY']) {
      expect(ui).toContain(`${code}:fx(`);
    }
  });

  it('shows the real limits and specific errors instead of the generic fallback', () => {
    expect(ui).not.toContain('CSV / XLSX · 10 MB max.');
    expect(ui).toContain('e instanceof ImportNotice');
    expect(ui).toMatch(/IMPORT_NOT_READY\|IMPORT_NOT_EDITABLE/);
    expect(ui).toContain("m.includes('CATALOG_CHANGED')");
  });

  it('never shows a closed job as the result of a new upload', () => {
    expect(ui).toContain("if(!['draft','ready'].includes(staged.status))");
  });
});
