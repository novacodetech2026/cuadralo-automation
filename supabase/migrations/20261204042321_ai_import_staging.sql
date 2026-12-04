create table public.ai_import_jobs (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 conversation_id uuid references public.ai_conversations(id) on delete set null,
 source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
 mode text not null check (mode in ('create_only','update_stock_delta','set_stock_absolute','upsert_catalog')),
 status text not null default 'draft' check (status in ('draft','ready','executed','cancelled','expired')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '24 hours'),
 unique(business_id,user_id,source_hash,mode)
);
create table public.ai_import_rows (
 job_id uuid not null references public.ai_import_jobs(id) on delete cascade,
 row_number integer not null check(row_number between 1 and 2000),
 name text not null check(length(trim(name)) between 1 and 250),
 barcode text check(length(barcode)<=128),
 price numeric check(price>=0 and price::text not in ('NaN','Infinity','-Infinity')),
 quantity integer check(quantity>=0),
 matched_product_id uuid references public.products(id) on delete set null,
 errors jsonb not null default '[]'::jsonb check(jsonb_typeof(errors)='array'),
 primary key(job_id,row_number)
);
alter table public.ai_import_jobs enable row level security;
alter table public.ai_import_rows enable row level security;
revoke all on public.ai_import_jobs,public.ai_import_rows from public,anon,authenticated;
grant select on public.ai_import_jobs,public.ai_import_rows to authenticated;
grant select,insert,update,delete on public.ai_import_jobs,public.ai_import_rows to service_role;
create policy import_jobs_read on public.ai_import_jobs for select to authenticated using (user_id=(select auth.uid()) and private.can_manage_business(business_id));
create policy import_rows_read on public.ai_import_rows for select to authenticated using (exists(select 1 from public.ai_import_jobs j where j.id=job_id and j.user_id=(select auth.uid()) and private.can_manage_business(j.business_id)));
create index ai_import_jobs_owner_idx on public.ai_import_jobs(business_id,user_id,created_at desc);
create index ai_import_rows_barcode_idx on public.ai_import_rows(job_id,barcode);
