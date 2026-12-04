begin;
create extension if not exists pg_cron;
create table if not exists private.ai_alert_log(business_id uuid not null references public.businesses(id) on delete cascade, alert_key text not null, created_at timestamptz not null default now(),primary key(business_id,alert_key));
revoke all on private.ai_alert_log from public,anon,authenticated;
create or replace function private.ai_emit(p_business uuid,p_key text,p_type text,p_title text,p_message text) returns void language plpgsql set search_path='' as $$
begin
insert into private.ai_alert_log(business_id,alert_key) values(p_business,p_key) on conflict do nothing;
if found then insert into public.notifications(business_id,type,title,message) values(p_business,p_type,p_title,p_message); end if;
end $$;
revoke all on function private.ai_emit(uuid,text,text,text,text) from public,anon,authenticated;
create or replace function private.ai_proactive_tick() returns void language plpgsql set search_path='' as $$
declare b record; p record; d date; local_now timestamp; revenue numeric; spend numeric; n bigint; prior numeric; baseline numeric; demand numeric; suggested integer;
begin
for b in select id,currency,timezone from public.businesses loop
begin
local_now:=now() at time zone coalesce(b.timezone,'UTC'); d:=local_now::date;
for p in select id,name,stock,min_stock from public.products where business_id=b.id and stock<=min_stock loop
perform private.ai_emit(b.id,'stock:'||p.id||':'||d||':'||case when p.stock=0 then 'zero' else 'low' end,case when p.stock=0 then 'out_of_stock' else 'low_stock' end,'Cuadralo AI: '||case when p.stock=0 then 'Producto agotado' else 'Stock bajo' end,p.name||': '||p.stock||' unidades disponibles.');
end loop;
if extract(hour from local_now)=8 then
select coalesce(sum(total),0),count(*) into revenue,n from public.sales where business_id=b.id and created_at>=(d-1)::timestamp at time zone b.timezone and created_at<d::timestamp at time zone b.timezone;
select coalesce(sum(amount),0) into spend from public.expenses where business_id=b.id and date=d-1;
perform private.ai_emit(b.id,'daily:'||d,'ai_summary','Cuadralo AI: resumen de ayer',n||' ventas; ingresos '||b.currency||' '||revenue||'; gastos '||b.currency||' '||spend||'; diferencia ingresos-gastos '||b.currency||' '||(revenue-spend)||'. No equivale a ganancia contable.');
select coalesce(sum(amount),0)/28 into baseline from public.expenses where business_id=b.id and date>=d-29 and date<d-1;
if baseline>0 and spend>=baseline*2 then perform private.ai_emit(b.id,'expense:'||d,'ai_summary','Cuadralo AI: gastos inusuales','Los gastos de ayer ('||b.currency||' '||spend||') duplicaron o superaron el promedio diario de los 28 días anteriores ('||round(baseline,2)||'). Revisa los comprobantes.'); end if;
for p in select pr.id,pr.name,pr.stock,pr.min_stock,coalesce(sum(si.quantity),0) units from public.products pr join public.sale_items si on si.product_id=pr.id and si.business_id=pr.business_id join public.sales s on s.id=si.sale_id and s.business_id=pr.business_id where pr.business_id=b.id and s.created_at>=(d-30)::timestamp at time zone b.timezone and s.created_at<d::timestamp at time zone b.timezone group by pr.id loop
demand:=p.units/30.0; suggested:=greatest(0,ceil(demand*14)+p.min_stock-p.stock);
if suggested>0 then perform private.ai_emit(b.id,'reorder:'||p.id||':'||d,'ai_summary','Cuadralo AI: reposición sugerida',p.name||': considera reponer '||suggested||' unidades. Estimación de 14 días según ventas de los últimos 30 días y stock mínimo.'); end if;
end loop;
if extract(isodow from d)=1 then
select coalesce(sum(total),0) into revenue from public.sales where business_id=b.id and created_at>=(d-7)::timestamp at time zone b.timezone and created_at<d::timestamp at time zone b.timezone;
select coalesce(sum(total),0) into prior from public.sales where business_id=b.id and created_at>=(d-14)::timestamp at time zone b.timezone and created_at<(d-7)::timestamp at time zone b.timezone;
perform private.ai_emit(b.id,'weekly:'||d,'ai_summary','Cuadralo AI: rendimiento semanal','Ingresos semana anterior: '||b.currency||' '||revenue||'; semana previa: '||b.currency||' '||prior||'. '||case when prior>0 then 'Variación: '||round((revenue-prior)/prior*100,1)||'%.' else 'Sin base previa para calcular porcentaje.' end);
end if;
end if;
exception when others then raise warning 'Cuadralo proactive business %: %',b.id,sqlstate;
end;
end loop;
end $$;
revoke all on function private.ai_proactive_tick() from public,anon,authenticated;
select cron.schedule('cuadralo-ai-proactive','*/30 * * * *','select private.ai_proactive_tick();');
commit;