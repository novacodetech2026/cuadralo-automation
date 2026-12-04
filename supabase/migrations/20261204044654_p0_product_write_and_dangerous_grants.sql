revoke truncate, trigger, references on public.products, public.expenses from authenticated, anon, public;
alter policy products_insert_member on public.products with check (private.can_manage_business(business_id));
alter policy products_update_member on public.products using (private.can_manage_business(business_id)) with check (private.can_manage_business(business_id));