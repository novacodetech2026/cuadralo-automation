begin;
alter table public.ai_actions drop constraint ai_actions_kind_check;
alter table public.ai_actions add constraint ai_actions_kind_check check(kind in ('expense','sale','product','stock','edit_product'));
create function public.cancel_ai_action(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$ begin update public.ai_actions set status='cancelled' where id=p_id and user_id=auth.uid() and private.is_business_member(business_id) and status='pending'; return found; end $$;
revoke all on function public.cancel_ai_action(uuid) from public,anon;
grant execute on function public.cancel_ai_action(uuid) to authenticated;
commit;
CREATE OR REPLACE FUNCTION public.confirm_ai_action(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.ai_actions; v jsonb; r jsonb; b uuid;
begin
select * into a from public.ai_actions where id=p_id and user_id=auth.uid() for update;
if not found or not private.is_business_member(a.business_id) then raise exception 'NOT_AUTHORIZED'; end if;
if a.status='executed' then return a.result; end if;
if a.status<>'pending' or a.created_at<now()-interval '15 minutes' then raise exception 'EXPIRED'; end if;
b:=a.business_id; v:=a.payload;
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b::text,0));
if a.kind='expense' then
if coalesce(trim(v->>'description'),'')='' or coalesce((v->>'amount')::numeric,0)<=0 or v->>'date' is null or coalesce(trim(v->>'category'),'')='' then raise exception 'INVALID_EXPENSE'; end if;
if exists(select 1 from public.expenses where business_id=b and date=(v->>'date')::date and amount=(v->>'amount')::numeric and lower(trim(description))=lower(trim(v->>'description'))) then raise exception 'DUPLICATE_EXPENSE'; end if;
insert into public.expenses(business_id,description,amount,date,category) values(b,v->>'description',(v->>'amount')::numeric,(v->>'date')::date,v->>'category') returning to_jsonb(expenses) into r;
elsif a.kind='sale' then
if exists(select 1 from jsonb_array_elements(v->'items') x group by x->>'productId' having count(*)>1) then raise exception 'DUPLICATE_LINE'; end if;
select to_jsonb(public.complete_sale(b,v->>'payment_method',v->'items')) into r;
elsif a.kind='stock' then
select to_jsonb(public.adjust_inventory(b,(v->>'product_id')::uuid,v->>'type',(v->>'quantity')::integer,v->>'reason')) into r;
elsif a.kind='edit_product' then
if not exists(select 1 from public.products where business_id=b and id=(v->>'product_id')::uuid) then raise exception 'PRODUCT_NOT_FOUND'; end if;
if coalesce(trim(v->>'name'),'')='' or coalesce((v->>'price')::numeric,-1)<0 then raise exception 'INVALID_PRODUCT'; end if;
if exists(select 1 from public.products where business_id=b and id<>(v->>'product_id')::uuid and (lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(v->>'name'),'[[:space:]]+',' ','g')) or (nullif(trim(v->>'barcode'),'') is not null and barcode=trim(v->>'barcode')))) then raise exception 'DUPLICATE_PRODUCT'; end if;
update public.products set name=trim(v->>'name'),price=(v->>'price')::numeric,barcode=nullif(trim(v->>'barcode'),''),updated_at=now() where business_id=b and id=(v->>'product_id')::uuid returning to_jsonb(products) into r;
elsif a.kind='product' then
if coalesce(trim(v->>'name'),'')='' or coalesce((v->>'price')::numeric,-1)<0 or coalesce((v->>'stock')::integer,-1)<0 then raise exception 'INVALID_PRODUCT'; end if;
if exists(select 1 from public.products where business_id=b and (lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(v->>'name'),'[[:space:]]+',' ','g')) or (nullif(trim(v->>'barcode'),'') is not null and barcode=trim(v->>'barcode')))) then raise exception 'DUPLICATE_PRODUCT'; end if;
select to_jsonb(public.create_product_with_initial_stock(b,v->>'name',(v->>'price')::numeric,(v->>'stock')::integer,coalesce((v->>'min_stock')::integer,0),coalesce(v->>'unit','unidad'),coalesce(v->>'category','General'),null,null,nullif(trim(v->>'barcode'),''),(v->>'cost_price')::numeric)) into r;
end if;
update public.ai_actions set status='executed',executed_at=now(),result=r where id=p_id;
return r;
end $function$
