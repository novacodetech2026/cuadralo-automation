-- ROLLBACK for 20261220000000_decimal_quantities.sql
-- Aborts (changing nothing) if any non-integer quantity already exists: those values cannot be
-- stored as integers without losing information. Resolve them first (or restore from the backup table).
begin;
do $do$ begin
  if exists (select 1 from public.products where stock<>trunc(stock) or min_stock<>trunc(min_stock))
  or exists (select 1 from public.inventory_movements where quantity<>trunc(quantity) or previous_stock<>trunc(previous_stock) or new_stock<>trunc(new_stock))
  or exists (select 1 from public.sale_items where quantity<>trunc(quantity))
  or exists (select 1 from public.ai_import_rows where quantity<>trunc(quantity)) then
    raise exception 'ROLLBACK_BLOCKED: fractional quantities exist';
  end if;
end $do$;
drop view public.products_catalog;
do $do$ declare r record; begin
  for r in select * from (values
  ('public.products','stock'),
  ('public.products','min_stock'),
  ('public.inventory_movements','quantity'),
  ('public.inventory_movements','previous_stock'),
  ('public.inventory_movements','new_stock'),
  ('public.sale_items','quantity'),
  ('public.ai_import_rows','quantity')
  ) v(t,c) loop
    execute format('alter table %s alter column %I type integer using %I::integer', r.t, r.c, r.c);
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

create type pg_temp.edit_t as (o text, n text, c int);
do $do$
declare
  f record; e pg_temp.edit_t; oid_ oid; def text; cnt int; old_args text; new_def text; acl aclitem[]; g record; new_oid oid;
begin
  for f in select * from (values
    ($q$private$q$,$q$sync_product_stock_alert$q$,true,array[row($q$p_product_name || ' tiene ' || pg_catalog.trim_scale(p_new_stock) || CASE WHEN p_new_stock = 1 THEN ' unidad disponible (mínimo ' ELSE ' unidades disponibles (mínimo ' END || pg_catalog.trim_scale(p_min_stock) || ').'$q$,$q$p_product_name || ' tiene ' || p_new_stock || CASE WHEN p_new_stock = 1 THEN ' unidad disponible (mínimo ' ELSE ' unidades disponibles (mínimo ' END || p_min_stock || ').'$q$,1),
      row($q$p_previous_stock numeric, p_new_stock numeric, p_min_stock numeric$q$,$q$p_previous_stock integer, p_new_stock integer, p_min_stock integer$q$,1)]::edit_t[]),
    ($q$public$q$,$q$adjust_inventory$q$,true,array[row($q$CASE WHEN p_type = 'add' THEN '+' ELSE '-' END || pg_catalog.trim_scale(p_quantity) || ' (' || pg_catalog.trim_scale(v_previous_stock) || ' → ' || pg_catalog.trim_scale(v_new_stock) || '). Motivo: '$q$,$q$CASE WHEN p_type = 'add' THEN '+' ELSE '-' END || p_quantity || ' (' || v_previous_stock || ' → ' || v_new_stock || '). Motivo: '$q$,1),
      row($q$p_quantity IS NULL OR p_quantity <= 0 OR private.bad_qty(p_quantity) THEN$q$,$q$p_quantity IS NULL OR p_quantity <= 0 THEN$q$,1),
      row($q$v_new_stock numeric;$q$,$q$v_new_stock integer;$q$,1),
      row($q$v_previous_stock numeric;$q$,$q$v_previous_stock integer;$q$,1),
      row($q$p_quantity numeric$q$,$q$p_quantity integer$q$,1)]::edit_t[]),
    ($q$public$q$,$q$create_product_with_initial_stock$q$,true,array[row($q$OR p_min_stock < 0 OR private.bad_qty(p_min_stock)$q$,$q$OR p_min_stock < 0$q$,1),
      row($q$OR p_stock < 0 OR private.bad_qty(p_stock)$q$,$q$OR p_stock < 0$q$,1),
      row($q$p_stock numeric DEFAULT 0, p_min_stock numeric DEFAULT 0$q$,$q$p_stock integer DEFAULT 0, p_min_stock integer DEFAULT 0$q$,1)]::edit_t[]),
    ($q$public$q$,$q$ai_inventory_alerts$q$,true,array[row($q$RETURNS TABLE(id uuid, name text, stock numeric, min_stock numeric)$q$,$q$RETURNS TABLE(id uuid, name text, stock integer, min_stock integer)$q$,1)]::edit_t[]),
    ($q$public$q$,$q$get_business_products$q$,true,array[row($q$stock numeric, min_stock numeric, unit text$q$,$q$stock integer, min_stock integer, unit text$q$,1)]::edit_t[]),
    ($q$public$q$,$q$stage_inventory_import$q$,false,array[row($q$'^[0-9]{1,12}(\.[0-9]{1,2})?$'$q$,$q$'^[0-9]{1,12}(\.[0-9]{1,4})?$'$q$,1),
      row($q$q := (r->>'quantity')::numeric;$q$,$q$q := (r->>'quantity')::integer;$q$,1),
      row($q$'^([0-9]{1,11}(\.[0-9]{1,2})?|0\.[0-9]{1,3})$'$q$,$q$'^[0-9]{1,9}$'$q$,1),
      row($q$q numeric;$q$,$q$q integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$confirm_inventory_import$q$,false,array[row($q$delta numeric;$q$,$q$delta integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$complete_manual_sale$q$,false,array[row($q$pg_catalog.trim_scale(v_total_units) || CASE WHEN v_total_units = 1$q$,$q$v_total_units || CASE WHEN v_total_units = 1$q$,1),
      row($q$SUM(private.qty3(elem ->> 'quantity'))::numeric AS qty$q$,$q$SUM((elem ->> 'quantity')::integer)::integer AS qty$q$,1),
      row($q$private.qty3(e->>'quantity') <= 0$q$,$q$(e->>'quantity')::integer <= 0$q$,2),
      row($q$v_new_stock numeric;$q$,$q$v_new_stock integer;$q$,1),
      row($q$v_total_units numeric := 0;$q$,$q$v_total_units integer := 0;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$complete_sale$q$,false,array[row($q$pg_catalog.trim_scale(v_total_units) || CASE WHEN v_total_units = 1$q$,$q$v_total_units || CASE WHEN v_total_units = 1$q$,1),
      row($q$SUM(private.qty3(elem ->> 'quantity'))::numeric AS qty$q$,$q$SUM((elem ->> 'quantity')::integer)::integer AS qty$q$,1),
      row($q$private.qty3(e->>'quantity') <= 0$q$,$q$(e->>'quantity')::integer <= 0$q$,1),
      row($q$v_new_stock numeric;$q$,$q$v_new_stock integer;$q$,1),
      row($q$v_total_units numeric := 0;$q$,$q$v_total_units integer := 0;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$update_sale$q$,false,array[row($q$SUM(si.quantity)::numeric AS old_qty$q$,$q$SUM(si.quantity)::integer AS old_qty$q$,1),
      row($q$private.qty3(elem ->> 'quantity') AS qty,$q$,$q$(elem ->> 'quantity')::integer AS qty,$q$,1),
      row($q$SUM(private.qty3(elem ->> 'quantity'))::numeric AS$q$,$q$SUM((elem ->> 'quantity')::integer)::integer AS$q$,2),
      row($q$v_new_stock numeric;$q$,$q$v_new_stock integer;$q$,1),
      row($q$v_delta numeric;$q$,$q$v_delta integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$void_sale$q$,false,array[row($q$SUM(si.quantity)::numeric AS qty$q$,$q$SUM(si.quantity)::integer AS qty$q$,1),
      row($q$v_new_stock numeric;$q$,$q$v_new_stock integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$build_sale_json$q$,false,array[row($q$COALESCE(pg_catalog.sum(si.quantity), 0)::numeric$q$,$q$COALESCE(pg_catalog.sum(si.quantity), 0)::integer$q$,1),
      row($q$v_item_count numeric := 0;$q$,$q$v_item_count integer := 0;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$confirm_ai_action$q$,false,array[row($q$private.qty3(v ->> 'stock')$q$,$q$(v ->> 'stock')::integer$q$,1),
      row($q$private.qty3(NULLIF(v ->> 'stock', ''))$q$,$q$NULLIF(v ->> 'stock', '')::integer$q$,1),
      row($q$private.qty3(NULLIF(v ->> 'min_stock', ''))$q$,$q$NULLIF(v ->> 'min_stock', '')::integer$q$,2),
      row($q$private.qty3(v ->> 'quantity')$q$,$q$(v ->> 'quantity')::integer$q$,1),
      row($q$v_next_min_stock numeric;$q$,$q$v_next_min_stock integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$update_ai_action_payload$q$,false,array[row($q$private.qty3(NULLIF(p_payload ->> 'min_stock', ''))$q$,$q$NULLIF(p_payload ->> 'min_stock', '')::integer$q$,2),
      row($q$private.qty3(NULLIF(p_payload ->> 'stock', ''))$q$,$q$NULLIF(p_payload ->> 'stock', '')::integer$q$,1),
      row($q$private.qty3(p_payload ->> 'quantity')$q$,$q$(p_payload ->> 'quantity')::integer$q$,1),
      row($q$private.qty3(v_item ->> 'quantity')$q$,$q$(v_item ->> 'quantity')::integer$q$,1),
      row($q$v_min_stock numeric;$q$,$q$v_min_stock integer;$q$,1),
      row($q$v_stock numeric;$q$,$q$v_stock integer;$q$,1),
      row($q$v_qty numeric;$q$,$q$v_qty integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$update_business_product$q$,false,array[row($q$private.qty3(NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'min_stock', '')), ''))$q$,$q$NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'min_stock', '')), '')::integer$q$,1),
      row($q$v_next_min_stock numeric;$q$,$q$v_next_min_stock integer;$q$,1)]::edit_t[]),
    ($q$private$q$,$q$ai_proactive_tick$q$,false,array[row($q$p.name||': '||pg_catalog.trim_scale(p.stock)||' unidades disponibles.'$q$,$q$p.name||': '||p.stock||' unidades disponibles.'$q$,1),
      row($q$suggested:=greatest(0,ceil(demand*14+p.min_stock-p.stock));$q$,$q$suggested:=greatest(0,ceil(demand*14)+p.min_stock-p.stock);$q$,1),
      row($q$suggested numeric;$q$,$q$suggested integer;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$ai_inventory_summary$q$,false,array[row($q$COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)), 0)::numeric,$q$,$q$COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)), 0)::bigint,$q$,1),
      row($q$v_total_units numeric := 0;$q$,$q$v_total_units bigint := 0;$q$,1)]::edit_t[]),
    ($q$public$q$,$q$ai_business_metrics$q$,false,array[row($q$GREATEST(0, pg_catalog.ceil(d.units::numeric / 30 * 14 + p.min_stock - p.stock)) suggested_units$q$,$q$GREATEST(0, pg_catalog.ceil(d.units::numeric / 30 * 14) + p.min_stock - p.stock) suggested_units$q$,1)]::edit_t[])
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

drop function private.qty3(text);
drop function private.bad_qty(numeric);
-- backup table private.decimal_qty_backup_20261220 is kept; drop manually when no longer needed.
commit;
