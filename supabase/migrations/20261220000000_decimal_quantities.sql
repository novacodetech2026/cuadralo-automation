-- Decimal quantities (up to 3 decimals) for stock, sale items, movements and import rows.
-- Existing integer data is preserved exactly (integer -> numeric(14,3) is lossless).
-- Function bodies are patched from the LIVE definition with exact-match edits; if any
-- expected occurrence count differs (schema drift) the whole migration aborts.
-- Rollback: supabase/rollbacks/20261220000000_decimal_quantities_rollback.sql
begin;

-- 1. Helpers --------------------------------------------------------------
create or replace function private.bad_qty(p numeric) returns boolean
language sql immutable set search_path = '' as
$$ select p is not null and p <> pg_catalog.round(p, 3) $$;

create or replace function private.qty3(p text) returns numeric
language plpgsql immutable set search_path = '' as
$$
declare v numeric;
begin
  if p is null then return null; end if;
  p := pg_catalog.btrim(p);
  if p = '' then return null; end if;
  if p !~ '^-?[0-9]{1,11}(\.[0-9]+)?$' then
    raise exception 'INVALID_QUANTITY' using errcode = '22023';
  end if;
  v := p::numeric;
  if v <> pg_catalog.round(v, 3) then
    raise exception 'INVALID_QUANTITY_PRECISION' using errcode = '22023';
  end if;
  return v;
end $$;

revoke all on function private.bad_qty(numeric), private.qty3(text) from public;
grant execute on function private.bad_qty(numeric), private.qty3(text) to authenticated, service_role;

-- 2. Backup (used by rollback) -------------------------------------------
create schema if not exists private;
create table private.decimal_qty_backup_20261220 as
  select 'products'::text t, id, stock::numeric a, min_stock::numeric b, null::numeric c from public.products
  union all select 'inventory_movements', id, quantity, previous_stock, new_stock from public.inventory_movements
  union all select 'sale_items', id, quantity, null, null from public.sale_items;
revoke all on private.decimal_qty_backup_20261220 from public, anon, authenticated;

-- 3. View + columns --------------------------------------------------------
drop view public.products_catalog;
do $do$
declare r record;
begin
  for r in select * from (values
  ('public.products','stock'),
  ('public.products','min_stock'),
  ('public.inventory_movements','quantity'),
  ('public.inventory_movements','previous_stock'),
  ('public.inventory_movements','new_stock'),
  ('public.sale_items','quantity'),
  ('public.ai_import_rows','quantity')
  ) v(t,c) loop
    execute format('alter table %s alter column %I type numeric(14,3)', r.t, r.c);
  end loop;
end $do$;
create view public.products_catalog with (security_invoker = true) as
  select id, business_id, name, price, stock, min_stock, unit, category, image_url,
         image_storage_path, barcode, sku, description, archived_at, archived_by, created_at, updated_at
  from public.products;
alter view public.products_catalog owner to postgres;
revoke all on public.products_catalog from public, anon, authenticated, service_role;
grant select on public.products_catalog to authenticated;
grant delete, truncate, references, trigger on public.products_catalog to service_role;

-- 4. Function patches --------------------------------------------------------
create type pg_temp.edit_t as (o text, n text, c int);
do $do$
declare
  f record; e pg_temp.edit_t; oid_ oid; def text; cnt int; old_args text; new_def text; acl aclitem[]; g record; new_oid oid;
begin
  for f in select * from (values
    ($q$private$q$,$q$sync_product_stock_alert$q$,true,array[row($q$p_previous_stock integer, p_new_stock integer, p_min_stock integer$q$,$q$p_previous_stock numeric, p_new_stock numeric, p_min_stock numeric$q$,1),
      row($q$p_product_name || ' tiene ' || p_new_stock || CASE WHEN p_new_stock = 1 THEN ' unidad disponible (mínimo ' ELSE ' unidades disponibles (mínimo ' END || p_min_stock || ').'$q$,$q$p_product_name || ' tiene ' || pg_catalog.trim_scale(p_new_stock) || CASE WHEN p_new_stock = 1 THEN ' unidad disponible (mínimo ' ELSE ' unidades disponibles (mínimo ' END || pg_catalog.trim_scale(p_min_stock) || ').'$q$,1)]::edit_t[]),
    ($q$public$q$,$q$adjust_inventory$q$,true,array[row($q$p_quantity integer$q$,$q$p_quantity numeric$q$,1),
      row($q$v_previous_stock integer;$q$,$q$v_previous_stock numeric;$q$,1),
      row($q$v_new_stock integer;$q$,$q$v_new_stock numeric;$q$,1),
      row($q$p_quantity IS NULL OR p_quantity <= 0 THEN$q$,$q$p_quantity IS NULL OR p_quantity <= 0 OR private.bad_qty(p_quantity) THEN$q$,1),
      row($q$CASE WHEN p_type = 'add' THEN '+' ELSE '-' END || p_quantity || ' (' || v_previous_stock || ' → ' || v_new_stock || '). Motivo: '$q$,$q$CASE WHEN p_type = 'add' THEN '+' ELSE '-' END || pg_catalog.trim_scale(p_quantity) || ' (' || pg_catalog.trim_scale(v_previous_stock) || ' → ' || pg_catalog.trim_scale(v_new_stock) || '). Motivo: '$q$,1)]::edit_t[]),
    ($q$public$q$,$q$create_product_with_initial_stock$q$,true,array[row($q$p_stock integer DEFAULT 0, p_min_stock integer DEFAULT 0$q$,$q$p_stock numeric DEFAULT 0, p_min_stock numeric DEFAULT 0$q$,1),
      row($q$OR p_stock < 0$q$,$q$OR p_stock < 0 OR private.bad_qty(p_stock)$q$,1),
      row($q$OR p_min_stock < 0$q$,$q$OR p_min_stock < 0 OR private.bad_qty(p_min_stock)$q$,1)]::edit_t[]),
    ($q$public$q$,$q$ai_inventory_alerts$q$,true,array[row($q$RETURNS TABLE(id uuid, name text, stock integer, min_stock integer)$q$,$q$RETURNS TABLE(id uuid, name text, stock numeric, min_stock numeric)$q$,1)]::edit_t[]),
    ($q$public$q$,$q$get_business_products$q$,true,array[row($q$stock integer, min_stock integer, unit text$q$,$q$stock numeric, min_stock numeric, unit text$q$,1)]::edit_t[]),
    ($q$public$q$,$q$stage_inventory_import$q$,false,array[row($q$q integer;$q$,$q$q numeric;$q$,1),
      row($q$'^[0-9]{1,9}$'$q$,$q$'^([0-9]{1,11}(\.[0-9]{1,2})?|0\.[0-9]{1,3})$'$q$,1),
      row($q$q := (r->>'quantity')::integer;$q$,$q$q := (r->>'quantity')::numeric;$q$,1),
      row($q$'^[0-9]{1,12}(\.[0-9]{1,4})?$'$q$,$q$'^[0-9]{1,12}(\.[0-9]{1,2})?$'$q$,1)]::edit_t[]),
    ($q$public$q$,$q$confirm_inventory_import$q$,false,array[row($q$delta integer;$q$,$q$delta numeric;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$complete_manual_sale$q$,false,array[row($q$v_total_units integer := 0;$q$,$q$v_total_units numeric := 0;$q$,1),
      row($q$v_new_stock integer;$q$,$q$v_new_stock numeric;$q$,1),
      row($q$(e->>'quantity')::integer <= 0$q$,$q$private.qty3(e->>'quantity') <= 0$q$,2),
      row($q$SUM((elem ->> 'quantity')::integer)::integer AS qty$q$,$q$SUM(private.qty3(elem ->> 'quantity'))::numeric AS qty$q$,1),
      row($q$v_total_units || CASE WHEN v_total_units = 1$q$,$q$pg_catalog.trim_scale(v_total_units) || CASE WHEN v_total_units = 1$q$,1)]::edit_t[]),
    ($q$public$q$,$q$complete_sale$q$,false,array[row($q$v_total_units integer := 0;$q$,$q$v_total_units numeric := 0;$q$,1),
      row($q$v_new_stock integer;$q$,$q$v_new_stock numeric;$q$,1),
      row($q$(e->>'quantity')::integer <= 0$q$,$q$private.qty3(e->>'quantity') <= 0$q$,1),
      row($q$SUM((elem ->> 'quantity')::integer)::integer AS qty$q$,$q$SUM(private.qty3(elem ->> 'quantity'))::numeric AS qty$q$,1),
      row($q$v_total_units || CASE WHEN v_total_units = 1$q$,$q$pg_catalog.trim_scale(v_total_units) || CASE WHEN v_total_units = 1$q$,1)]::edit_t[]),
    ($q$public$q$,$q$update_sale$q$,false,array[row($q$v_delta integer;$q$,$q$v_delta numeric;$q$,1),
      row($q$v_new_stock integer;$q$,$q$v_new_stock numeric;$q$,1),
      row($q$SUM((elem ->> 'quantity')::integer)::integer AS$q$,$q$SUM(private.qty3(elem ->> 'quantity'))::numeric AS$q$,2),
      row($q$(elem ->> 'quantity')::integer AS qty,$q$,$q$private.qty3(elem ->> 'quantity') AS qty,$q$,1),
      row($q$SUM(si.quantity)::integer AS old_qty$q$,$q$SUM(si.quantity)::numeric AS old_qty$q$,1)]::edit_t[]),
    ($q$public$q$,$q$void_sale$q$,false,array[row($q$v_new_stock integer;$q$,$q$v_new_stock numeric;$q$,1),
      row($q$SUM(si.quantity)::integer AS qty$q$,$q$SUM(si.quantity)::numeric AS qty$q$,1)]::edit_t[]),
    ($q$public$q$,$q$build_sale_json$q$,false,array[row($q$v_item_count integer := 0;$q$,$q$v_item_count numeric := 0;$q$,1),
      row($q$COALESCE(pg_catalog.sum(si.quantity), 0)::integer$q$,$q$COALESCE(pg_catalog.sum(si.quantity), 0)::numeric$q$,1)]::edit_t[]),
    ($q$public$q$,$q$confirm_ai_action$q$,false,array[row($q$v_next_min_stock integer;$q$,$q$v_next_min_stock numeric;$q$,1),
      row($q$(v ->> 'quantity')::integer$q$,$q$private.qty3(v ->> 'quantity')$q$,1),
      row($q$NULLIF(v ->> 'min_stock', '')::integer$q$,$q$private.qty3(NULLIF(v ->> 'min_stock', ''))$q$,2),
      row($q$NULLIF(v ->> 'stock', '')::integer$q$,$q$private.qty3(NULLIF(v ->> 'stock', ''))$q$,1),
      row($q$(v ->> 'stock')::integer$q$,$q$private.qty3(v ->> 'stock')$q$,1)]::edit_t[]),
    ($q$public$q$,$q$update_ai_action_payload$q$,false,array[row($q$v_qty integer;$q$,$q$v_qty numeric;$q$,1),
      row($q$v_stock integer;$q$,$q$v_stock numeric;$q$,1),
      row($q$v_min_stock integer;$q$,$q$v_min_stock numeric;$q$,1),
      row($q$(v_item ->> 'quantity')::integer$q$,$q$private.qty3(v_item ->> 'quantity')$q$,1),
      row($q$(p_payload ->> 'quantity')::integer$q$,$q$private.qty3(p_payload ->> 'quantity')$q$,1),
      row($q$NULLIF(p_payload ->> 'stock', '')::integer$q$,$q$private.qty3(NULLIF(p_payload ->> 'stock', ''))$q$,1),
      row($q$NULLIF(p_payload ->> 'min_stock', '')::integer$q$,$q$private.qty3(NULLIF(p_payload ->> 'min_stock', ''))$q$,2)]::edit_t[]),
    ($q$public$q$,$q$update_business_product$q$,false,array[row($q$v_next_min_stock integer;$q$,$q$v_next_min_stock numeric;$q$,1),
      row($q$NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'min_stock', '')), '')::integer$q$,$q$private.qty3(NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'min_stock', '')), ''))$q$,1)]::edit_t[]),
    ($q$private$q$,$q$ai_proactive_tick$q$,false,array[row($q$suggested integer;$q$,$q$suggested numeric;$q$,1),
      row($q$suggested:=greatest(0,ceil(demand*14)+p.min_stock-p.stock);$q$,$q$suggested:=greatest(0,ceil(demand*14+p.min_stock-p.stock));$q$,1),
      row($q$p.name||': '||p.stock||' unidades disponibles.'$q$,$q$p.name||': '||pg_catalog.trim_scale(p.stock)||' unidades disponibles.'$q$,1)]::edit_t[]),
    ($q$public$q$,$q$ai_inventory_summary$q$,false,array[row($q$v_total_units bigint := 0;$q$,$q$v_total_units numeric := 0;$q$,1),
      row($q$COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)), 0)::bigint,$q$,$q$COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)), 0)::numeric,$q$,1)]::edit_t[]),
    ($q$public$q$,$q$ai_business_metrics$q$,false,array[row($q$GREATEST(0, pg_catalog.ceil(d.units::numeric / 30 * 14) + p.min_stock - p.stock) suggested_units$q$,$q$GREATEST(0, pg_catalog.ceil(d.units::numeric / 30 * 14 + p.min_stock - p.stock)) suggested_units$q$,1)]::edit_t[])
  ) v(sch,name,drop_old,edits) loop
    select p.oid, p.proacl into oid_, acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname=f.sch and p.proname=f.name;
    if oid_ is null then
      -- ai_proactive_tick is deployed from supabase/sql/ai_proactive.sql, not a migration.
      if f.sch = 'private' and f.name = 'ai_proactive_tick' then continue; end if;
      raise exception 'function %.% not found', f.sch, f.name;
    end if;
    def := pg_get_functiondef(oid_);
    foreach e in array f.edits loop
      cnt := (length(def) - length(replace(def, e.o, ''))) / length(e.o);
      if cnt <> e.c then
        raise exception 'drift in %.%: expected % occurrence(s) of [%], found %', f.sch, f.name, e.c, e.o, cnt;
      end if;
      def := replace(def, e.o, e.n);
    end loop;
    if f.drop_old then
      execute format('drop function %s', oid_::regprocedure);
    end if;
    execute def;
    if f.drop_old then
      select p.oid into new_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=f.sch and p.proname=f.name;
      if acl is not null then
      execute format('revoke all on function %s from public, anon, authenticated, service_role', new_oid::regprocedure);
      end if;
      for g in select grantee, privilege_type from aclexplode(acl) loop
        execute format('grant %s on function %s to %s', g.privilege_type, new_oid::regprocedure,
          case when g.grantee = 0 then 'public' else (select rolname from pg_roles where oid=g.grantee) end);
      end loop;
    end if;
  end loop;
end $do$;

commit;
