alter table public.sale_items add column if not exists unit_cost_at_sale numeric check(unit_cost_at_sale>=0);
CREATE OR REPLACE FUNCTION public.ai_business_metrics(p_business uuid, p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare tz text; result jsonb;
begin
if not exists(select 1 from public.business_members where business_id=p_business and user_id=(select auth.uid())) then raise exception 'Unauthorized' using errcode='42501'; end if;
if p_start is null or p_end is null or p_end<p_start then raise exception 'Invalid period'; end if;
select timezone into tz from public.businesses where id=p_business;
with s as (select * from public.sales where business_id=p_business and status<>'voided' and created_at>=p_start::timestamp at time zone tz and created_at<(p_end+1)::timestamp at time zone tz),
e as (select * from public.expenses where business_id=p_business and date between p_start and p_end),
i as (select si.* from public.sale_items si join s on s.id=si.sale_id where si.business_id=p_business),
p as (select * from public.products where business_id=p_business),
ranked as (select product_id,product_name,sum(quantity) units,sum(line_total) revenue from i group by product_id,product_name order by units desc limit 20),
cats as (select category,sum(amount) amount from e group by category order by amount desc limit 20),
demand as (select si.product_id,sum(si.quantity) units from public.sale_items si join public.sales ss on ss.id=si.sale_id and ss.business_id=p_business where si.business_id=p_business and ss.status<>'voided' and ss.created_at>=((now() at time zone tz)::date-29)::timestamp at time zone tz group by si.product_id), reorder as (select p.name,p.stock, d.units units_sold_30d,round(d.units::numeric/30,2) daily_demand, greatest(0,ceil(d.units::numeric/30*14)+p.min_stock-p.stock) suggested_units from p join demand d on d.product_id=p.id where d.units>0 order by suggested_units desc limit 30), stock as (select name,stock,min_stock,price,cost_price, greatest(0,min_stock-stock) minimum_reorder from p where stock<=min_stock or stock=0 order by stock asc limit 30)
select jsonb_build_object('start',p_start,'end',p_end,'sales_count',(select count(*) from s),'revenue',(select coalesce(sum(total),0) from s),'expenses',(select coalesce(sum(amount),0) from e),'average_ticket',(select round(avg(total),2) from s),'top_products',coalesce((select jsonb_agg(to_jsonb(ranked)) from ranked),'[]'::jsonb),'expense_categories',coalesce((select jsonb_agg(to_jsonb(cats)) from cats),'[]'::jsonb),'inventory',jsonb_build_object('products',(select count(*) from p),'units',(select coalesce(sum(stock),0) from p),'retail_value',(select coalesce(sum(stock*price),0) from p),'out_of_stock',(select count(*) from p where stock=0),'low_stock',(select count(*) from p where stock<=min_stock),'alerts',coalesce((select jsonb_agg(to_jsonb(stock)) from stock),'[]'::jsonb)),'estimated_gross_profit_at_current_cost', (select case when count(*) filter(where p.cost_price is null or p.cost_price<=0)>0 then null else coalesce(sum(i.line_total-i.quantity*p.cost_price),0) end from i left join p on p.id=i.product_id),'historical_cost_available',not exists(select 1 from i where unit_cost_at_sale is null) and not exists(select 1 from s where not exists(select 1 from i where i.sale_id=s.id)), 'gross_profit',(select case when exists(select 1 from i where unit_cost_at_sale is null) or exists(select 1 from s where not exists(select 1 from i where i.sale_id=s.id)) then null else (select coalesce(sum(total),0) from s)-coalesce(sum(quantity*unit_cost_at_sale),0) end from i), 'reorder_14_day_estimate',coalesce((select jsonb_agg(to_jsonb(reorder)) from reorder),'[]'::jsonb)) into result;
return result;
end $function$
;

CREATE OR REPLACE FUNCTION public.complete_sale(p_business_id uuid, p_payment_method text, p_items jsonb)
 RETURNS sales
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_sale public.sales; v_item jsonb; v_product public.products;
  v_total numeric(14,2):=0; v_qty integer; v_product_id uuid; v_line numeric(14,2);
begin
  if auth.uid() is null or not private.is_business_member(p_business_id) then raise exception 'NOT_AUTHORIZED'; end if;
  if p_payment_method not in ('Efectivo','Transferencia','Tarjeta') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items)=0 then raise exception 'EMPTY_SALE'; end if;

  perform 1 from public.products p
   where p.business_id=p_business_id
     and p.id in (select (x->>'productId')::uuid from jsonb_array_elements(p_items) x)
   order by p.id for update;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'productId')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty <= 0 then raise exception 'INVALID_QUANTITY'; end if;
    select * into v_product from public.products where id=v_product_id and business_id=p_business_id;
    if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
    if v_product.stock < v_qty then raise exception 'INSUFFICIENT_STOCK'; end if;
    v_total := v_total + (v_product.price * v_qty);
  end loop;

  insert into public.sales(business_id,total,payment_method) values(p_business_id,v_total,p_payment_method) returning * into v_sale;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'productId')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id=v_product_id and business_id=p_business_id;
    v_line := v_product.price*v_qty;
    insert into public.sale_items(sale_id,business_id,product_id,product_name,unit,quantity,unit_price,line_total,unit_cost_at_sale)
      values(v_sale.id,p_business_id,v_product.id,v_product.name,v_product.unit,v_qty,v_product.price,v_line,nullif(v_product.cost_price,0));
    update public.products set stock=stock-v_qty,updated_at=now() where id=v_product.id;
    insert into public.inventory_movements(business_id,product_id,type,quantity,previous_stock,new_stock,reason,source)
      values(p_business_id,v_product.id,'remove',v_qty,v_product.stock,v_product.stock-v_qty,'Venta','sale');
    if v_product.stock-v_qty <= v_product.min_stock then
      insert into public.notifications(business_id,type,title,message)
      values(p_business_id,case when v_product.stock-v_qty=0 then 'out_of_stock' else 'low_stock' end,
        case when v_product.stock-v_qty=0 then 'Producto agotado' else 'Stock bajo' end,
        v_product.name || case when v_product.stock-v_qty=0 then ' está agotado.' else ' tiene '||(v_product.stock-v_qty)||' unidades restantes.' end);
    end if;
  end loop;
  insert into public.notifications(business_id,type,title,message)
    values(p_business_id,'sale','Venta registrada','Venta registrada por RD$'||to_char(v_total,'FM999999990.00'));
  return v_sale;
end $function$
;
revoke all on function public.ai_business_metrics(uuid,date,date) from public,anon;
grant execute on function public.ai_business_metrics(uuid,date,date) to authenticated;
