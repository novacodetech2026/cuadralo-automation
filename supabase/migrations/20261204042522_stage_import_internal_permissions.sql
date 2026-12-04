alter function public.stage_inventory_import(uuid,uuid,uuid,text,text,jsonb) security definer;
revoke all on function public.stage_inventory_import(uuid,uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.stage_inventory_import(uuid,uuid,uuid,text,text,jsonb) to service_role;