create index if not exists idx_ai_messages_conversation_created on public.ai_messages(conversation_id,created_at desc,id desc);
create index if not exists idx_inventory_movements_business_created on public.inventory_movements(business_id,created_at desc);
create index if not exists idx_products_business_barcode on public.products(business_id,barcode);
create index if not exists idx_products_business_name on public.products(business_id,name);