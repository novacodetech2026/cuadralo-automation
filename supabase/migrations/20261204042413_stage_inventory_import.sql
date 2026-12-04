create or replace function public.stage_inventory_import(p_business uuid,p_user uuid,p_conversation uuid,p_hash text,p_mode text,p_rows jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare j uuid; r jsonb; n text; b text; pr numeric; q integer; e jsonb; ids uuid[]; idx integer:=0;
begin
 if not exists(select 1 from public.business_members where business_id=p_business and user_id=p_user and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.ai_conversations where id=p_conversation and business_id=p_business and user_id=p_user) then raise exception 'INVALID_CONVERSATION'; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then raise exception 'INVALID_ROWS'; end if;
 insert into public.ai_import_jobs(business_id,user_id,conversation_id,source_hash,mode) values(p_business,p_user,p_conversation,p_hash,p_mode) on conflict(business_id,user_id,source_hash,mode) do nothing returning id into j;
 if j is null then select id into j from public.ai_import_jobs where business_id=p_business and user_id=p_user and source_hash=p_hash and mode=p_mode; return j; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
 idx:=idx+1; e:='[]'; n:=trim(coalesce(r->>'name','')); b:=nullif(trim(r->>'barcode'),''); pr:=null; q:=null;
 if length(n) not between 1 and 250 then e:=e||jsonb_build_array('INVALID_NAME'); n:=left(coalesce(nullif(n,''),'[missing name]'),250); end if;
 if length(b)>128 then e:=e||jsonb_build_array('INVALID_BARCODE'); b:=null; end if;
 if coalesce(r->>'price','') ~ '^[0-9]{1,12}(\.[0-9]{1,4})?$' then pr:=(r->>'price')::numeric; elsif coalesce(r->>'price','')<>'' or p_mode in ('create_only','upsert_catalog') then e:=e||jsonb_build_array('INVALID_PRICE'); end if;
 if coalesce(r->>'quantity','') ~ '^[0-9]{1,9}$' then q:=(r->>'quantity')::integer; else e:=e||jsonb_build_array('INVALID_QUANTITY'); end if;
 select array_agg(id) into ids from public.products where business_id=p_business and ((b is not null and barcode=b) or lower(trim(name))=lower(n));
 if coalesce(cardinality(ids),0)>1 then e:=e||jsonb_build_array('AMBIGUOUS_MATCH'); end if;
 if p_mode='create_only' and cardinality(ids)>0 then e:=e||jsonb_build_array('EXISTING_PRODUCT'); end if;
 if p_mode in ('update_stock_delta','set_stock_absolute') and coalesce(cardinality(ids),0)=0 then e:=e||jsonb_build_array('PRODUCT_NOT_FOUND'); end if;
 insert into public.ai_import_rows(job_id,row_number,name,barcode,price,quantity,matched_product_id,errors) values(j,idx,n,b,pr,q,case when cardinality(ids)=1 then ids[1] end,e);
 end loop;
 update public.ai_import_rows a set errors=a.errors||jsonb_build_array('DUPLICATE_ROW') where a.job_id=j and exists(select 1 from public.ai_import_rows b where b.job_id=j and b.row_number<>a.row_number and (lower(trim(b.name))=lower(trim(a.name)) or (a.barcode is not null and a.barcode=b.barcode) or (a.matched_product_id is not null and a.matched_product_id=b.matched_product_id)));
 update public.ai_import_jobs set status=case when exists(select 1 from public.ai_import_rows where job_id=j and errors<>'[]'::jsonb) then 'draft' else 'ready' end where id=j;
 return j;
end $$;
revoke all on function public.stage_inventory_import(uuid,uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.stage_inventory_import(uuid,uuid,uuid,text,text,jsonb) to service_role;