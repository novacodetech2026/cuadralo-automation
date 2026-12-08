-- Run inside a transaction and ROLLBACK. Only randomly generated test tenants/users.
DO $$
DECLARE u uuid; b uuid; e uuid; a uuid; foreign_b uuid;
BEGIN
 u:=gen_random_uuid(); e:=gen_random_uuid(); a:=gen_random_uuid(); b:=gen_random_uuid(); foreign_b:=gen_random_uuid();
 INSERT INTO auth.users(id,email,email_confirmed_at,created_at) VALUES(u,u||'@example.invalid',now(),now()),(e,e||'@example.invalid',now(),now()),(a,a||'@example.invalid',now(),now());
 INSERT INTO public.businesses(id,name,created_by) VALUES(b,'QA dashboard reconciliation',u),(foreign_b,'QA isolation',a);
 INSERT INTO public.business_members(business_id,user_id,role) VALUES(b,u,'owner'),(foreign_b,a,'owner') ON CONFLICT DO NOTHING;
 -- Trials allow 2 seats; this fixture needs owner + employee + admin.
 UPDATE public.business_subscriptions SET plan_id=(SELECT id FROM public.subscription_plans WHERE code='business') WHERE business_id=b;
 INSERT INTO public.business_members(business_id,user_id,role) VALUES(b,e,'employee'),(b,a,'admin') ON CONFLICT DO NOTHING;
 PERFORM set_config('qa.owner',u::text,true); PERFORM set_config('qa.employee',e::text,true); PERFORM set_config('qa.admin',a::text,true);
 PERFORM set_config('qa.business',b::text,true); PERFORM set_config('qa.foreign',foreign_b::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE b uuid:=current_setting('qa.business')::uuid; p uuid; s jsonb; s2 jsonb; items jsonb; n integer; nid uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
 SELECT id INTO p FROM public.create_product_with_initial_stock(b,'QA Hammer',100,20,5,'unit','QA',NULL,NULL,NULL,40);
 PERFORM set_config('qa.product',p::text,true);
 IF (SELECT cost_price FROM public.get_business_products(b,false) WHERE id=p)<>40 THEN RAISE EXCEPTION 'owner cost missing'; END IF;
 PERFORM public.update_business_product(b,p,'{"name":"QA Hammer edited","cost_price":45}'::jsonb);
 PERFORM public.adjust_inventory(b,p,'add',2,'QA');
 UPDATE public.businesses SET tax_enabled=true,tax_rate=18,discounts_enabled=true WHERE id=b;
 INSERT INTO public.expenses(business_id,description,amount,category,date) VALUES(b,'QA expense',10,'otros',current_date);
 items:=jsonb_build_array(jsonb_build_object('productId',p,'quantity',2));
 s:=public.complete_manual_sale(b,'Efectivo',items,10,NULL,'qa-manual','fixed');
 s2:=public.complete_manual_sale(b,'Efectivo',items,10,NULL,'qa-manual','fixed');
 IF s->>'id' IS DISTINCT FROM s2->>'id' THEN RAISE EXCEPTION 'idempotency failed'; END IF;
 IF (s->>'total')::numeric<>224.2 THEN RAISE EXCEPTION 'tax discount failed: %',s->>'total'; END IF;
 IF (SELECT stock FROM public.get_business_products(b,false) WHERE id=p)<>20 THEN RAISE EXCEPTION 'stock failed'; END IF;
 PERFORM public.get_sales_with_details(b); PERFORM public.ai_business_metrics(b,current_date,current_date);
 PERFORM public.get_notification_preferences(b);
 n:=public.get_unread_notifications_count(b); IF n<1 THEN RAISE EXCEPTION 'notification not emitted'; END IF;
 SELECT id INTO nid FROM public.get_user_notifications(b,50,0,NULL,false) LIMIT 1;
 PERFORM public.mark_notification_read(b,nid);
 IF public.get_unread_notifications_count(b)<>n-1 THEN RAISE EXCEPTION 'unread count failed'; END IF;
 PERFORM public.void_sale(b,(s->>'id')::uuid,'QA');
 BEGIN PERFORM public.void_sale(b,(s->>'id')::uuid,'QA retry'); RAISE EXCEPTION 'double void accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'SALE_ALREADY_VOIDED' THEN RAISE; END IF; END;
 IF (SELECT stock FROM public.get_business_products(b,false) WHERE id=p)<>22 THEN RAISE EXCEPTION 'void stock failed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',current_setting('qa.admin'),true);
 PERFORM public.update_business_product(b,p,'{"price":100}'::jsonb);
 PERFORM public.get_sales_with_details(b);
 PERFORM set_config('request.jwt.claim.sub',current_setting('qa.employee'),true);
 IF EXISTS(SELECT 1 FROM public.get_business_products(b,false) WHERE cost_price IS NOT NULL) THEN RAISE EXCEPTION 'employee cost leak'; END IF;
 IF EXISTS(SELECT 1 FROM public.product_costs) OR EXISTS(SELECT 1 FROM public.expenses) OR EXISTS(SELECT 1 FROM public.sales) OR EXISTS(SELECT 1 FROM public.sale_items) THEN RAISE EXCEPTION 'employee financial leak'; END IF;
 BEGIN PERFORM public.get_sales_with_details(b); RAISE EXCEPTION 'employee sales report allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.update_business_product(b,p,'{"price":1}'::jsonb); RAISE EXCEPTION 'employee product update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.products SET price=1 WHERE id=p; RAISE EXCEPTION 'direct product write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.get_business_products(current_setting('qa.foreign')::uuid,false); RAISE EXCEPTION 'tenant leak'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 s:=public.complete_manual_sale(b,'Efectivo',items,0,NULL,'qa-employee','fixed');
 IF s->>'id' IS NULL THEN RAISE EXCEPTION 'employee sale failed'; END IF;
 BEGIN PERFORM public.complete_manual_sale(b,'Efectivo',jsonb_build_array(jsonb_build_object('productId',p,'quantity',999)),0,NULL,'qa-overstock','fixed'); RAISE EXCEPTION 'oversale accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'INSUFFICIENT_STOCK:%' THEN RAISE; END IF; END;
 PERFORM public.get_my_recent_sales(b,25);
 PERFORM public.get_user_notifications(b,50,0,NULL,false);
 PERFORM set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
 PERFORM public.set_owner_security_pin(b,'739251',NULL);
 PERFORM public.archive_product(b,p,'739251','QA');
 PERFORM public.restore_archived_product(b,p,'739251','QA');
END $$;
RESET ROLE;
SELECT 'PASS dashboard RPCs, roles, tenant isolation, costs, product CRUD, stock, manual sale, tax/discount, void, idempotency, notifications, PIN' AS result;
