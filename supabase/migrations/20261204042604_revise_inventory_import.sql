create or replace function public.revise_inventory_import(p_job uuid,p_rows jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare j public.ai_import_jobs; tmp uuid; h text;
begin
 select * into j from public.ai_import_jobs where id=p_job and user_id=auth.uid() for update;
 if not found or auth.uid() is null or not private.can_manage_business(j.business_id) then raise exception 'FORBIDDEN'; end if;
 if j.status not in ('draft','ready') or j.expires_at<=now() then raise exception 'IMPORT_NOT_EDITABLE'; end if;
 h:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 tmp:=public.stage_inventory_import(j.business_id,j.user_id,j.conversation_id,h,j.mode,p_rows);
 delete from public.ai_import_rows where job_id=j.id;
 update public.ai_import_rows set job_id=j.id where job_id=tmp;
 update public.ai_import_jobs set status=(select status from public.ai_import_jobs where id=tmp) where id=j.id;
 delete from public.ai_import_jobs where id=tmp;
 return j.id;
end $$;
revoke all on function public.revise_inventory_import(uuid,jsonb) from public,anon;
grant execute on function public.revise_inventory_import(uuid,jsonb) to authenticated;