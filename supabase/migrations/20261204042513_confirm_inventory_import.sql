create or replace function public.confirm_inventory_import(p_job uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.ai_import_jobs; r public.ai_import_rows; prod public.products; ids uuid[]; delta integer; n integer:=0;
begin
 select * into j from public.ai_import_jobs where id=p_job and user_id=auth.uid() for update;
 if not found or auth.uid() is null or not private.can_manage_business(j.business_id) then raise exception 'FORBIDDEN'; end if;
 if j.status='executed' then return jsonb_build_object('status','executed','already_executed',true); end if;
 if j.status<>'ready' or j.expires_at<=now() or exists(select 1 from public.ai_import_rows where job_id=j.id and errors<>'[]'::jsonb) then raise exception 'IMPORT_NOT_READY'; end if;
 lock table public.products in share row exclusive mode;
 for r in select * from public.ai_import_rows where job_id=j.id order by row_number loop
 select array_agg(id) into ids from public.products where business_id=j.business_id and ((r.barcode is not null and barcode=r.barcode) or lower(trim(name))=lower(trim(r.name)));
 if coalesce(cardinality(ids),0)>1 or (case when cardinality(ids)=1 then ids[1] end) is distinct from r.matched_product_id then raise exception 'CATALOG_CHANGED'; end if;
 if r.quantity is null then raise exception 'INVALID_QUANTITY'; end if;
 if r.matched_product_id is null then
 if j.mode not in ('create_only','upsert_catalog') or r.price is null then raise exception 'INVALID_NEW_PRODUCT'; end if;
 perform public.create_product_with_initial_stock(j.business_id,r.name,r.price,r.quantity,0,null,null,null,null,r.barcode,null);
 else
 if j.mode='create_only' then raise exception 'EXISTING_PRODUCT'; end if;
 select * into strict prod from public.products where id=r.matched_product_id and business_id=j.business_id for update;
 delta:=case when j.mode='update_stock_delta' then r.quantity else r.quantity-prod.stock end;
 if j.mode='upsert_catalog' then
 if r.price is null then raise exception 'INVALID_PRICE'; end if;
 update public.products set name=r.name,price=r.price,barcode=coalesce(r.barcode,barcode),updated_at=now() where id=prod.id;
 end if;
 if delta<>0 then perform public.adjust_inventory(j.business_id,prod.id,case when delta>0 then 'add' else 'remove' end,abs(delta),'Importación '||j.id::text); end if;
 end if;
 n:=n+1;
 end loop;
 if n=0 then raise exception 'EMPTY_IMPORT'; end if;
 update public.ai_import_jobs set status='executed' where id=j.id;
 return jsonb_build_object('status','executed','rows',n,'already_executed',false);
end $$;
revoke all on function public.confirm_inventory_import(uuid) from public,anon;
grant execute on function public.confirm_inventory_import(uuid) to authenticated;
