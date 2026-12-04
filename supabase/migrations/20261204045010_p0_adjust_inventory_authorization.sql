CREATE OR REPLACE FUNCTION public.adjust_inventory(p_business_id uuid, p_product_id uuid, p_type text, p_quantity integer, p_reason text DEFAULT NULL::text)
 RETURNS products
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare v_product public.products; v_new_stock integer; v_source text;
begin
  if auth.uid() is null or not private.can_manage_business(p_business_id) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if p_type is null or p_type not in ('add','remove') or p_quantity is null or p_quantity <= 0 then raise exception 'INVALID_ADJUSTMENT'; end if;
  select * into v_product from public.products where id=p_product_id and business_id=p_business_id for update;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
  v_new_stock := case when p_type='add' then v_product.stock+p_quantity else v_product.stock-p_quantity end;
  if v_new_stock < 0 then raise exception 'NEGATIVE_STOCK_NOT_ALLOWED'; end if;
  update public.products set stock=v_new_stock,updated_at=now() where id=p_product_id returning * into v_product;
  v_source := case when lower(coalesce(p_reason,'')) like '%repos%' or lower(coalesce(p_reason,'')) like '%compra%' then 'purchase' else 'manual_adjustment' end;
  insert into public.inventory_movements(business_id,product_id,type,quantity,previous_stock,new_stock,reason,source)
  values(p_business_id,p_product_id,p_type,p_quantity,case when p_type='add' then v_new_stock-p_quantity else v_new_stock+p_quantity end,v_new_stock,p_reason,v_source);
  if v_new_stock <= v_product.min_stock then
    insert into public.notifications(business_id,type,title,message)
    values(p_business_id,case when v_new_stock=0 then 'out_of_stock' else 'low_stock' end,
      case when v_new_stock=0 then 'Producto agotado' else 'Stock bajo' end,
      v_product.name || case when v_new_stock=0 then ' está agotado.' else ' tiene '||v_new_stock||' unidades restantes.' end);
  end if;
  return v_product;
end $function$;