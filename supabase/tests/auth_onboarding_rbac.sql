-- Auth / onboarding / team RBAC regression (audit 2026-12-08).
-- Safe on any environment: the block always ends with RAISE EXCEPTION, so the whole
-- transaction (users, businesses, memberships, invitations, notifications) is rolled back.
-- Success is reported as: ERROR: AUTH_ONBOARDING_RBAC_PASS
DO $probe$
DECLARE
  a uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e uuid := gen_random_uuid();
  ea text := 'qa-owner-'||a||'@example.invalid'; ea2 text := 'qa-owner2-'||a2||'@example.invalid';
  eb text := 'qa-out-'||b||'@example.invalid'; ec text := 'qa-emp-'||c||'@example.invalid';
  ed text := 'qa-adm-'||d||'@example.invalid'; ee text := 'qa-unv-'||e||'@example.invalid';
  biz uuid; biz2 uuid; res jsonb; n int; mem_c uuid; mem_d uuid; ok boolean;

BEGIN
  INSERT INTO auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) VALUES
   (a,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ea,'',now(),'{}','{"display_name":"QA Owner","language":"fr"}',now(),now()),
   (a2,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ea2,'',now(),'{}','{}',now(),now()),
   (b,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',eb,'',now(),'{}','{"language":"xx"}',now(),now()),
   (c,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ec,'',now(),'{}','{}',now(),now()),
   (d,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ed,'',now(),'{}','{}',now(),now()),
   (e,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',ee,'',NULL,'{}','{}',now(),now());

  -- Sign-up trigger creates one profile per user with a validated language.
  IF (SELECT count(*) FROM public.profiles WHERE id IN (a,a2,b,c,d,e)) <> 6 THEN RAISE EXCEPTION 'FAIL profiles not created'; END IF;
  IF (SELECT language FROM public.profiles WHERE id=b) <> 'es' THEN RAISE EXCEPTION 'FAIL invalid language not normalized'; END IF;

  -- Onboarding is idempotent and stores name/country/currency/timezone/language.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',a,'email',ea,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', a::text, true);
  biz := (public.upsert_onboarding_business(NULL,'QA Colmado','colmado','Francia','eur','Europe/Paris','{}',NULL)->'business'->>'id')::uuid;
  IF (public.upsert_onboarding_business(NULL,'QA Colmado','colmado','Francia','EUR','Europe/Paris','{}',NULL)->'business'->>'id')::uuid <> biz THEN RAISE EXCEPTION 'FAIL onboarding retry created another business'; END IF;
  BEGIN PERFORM public.create_business_with_owner('QA extra','DOP','America/Santo_Domingo',NULL); RAISE EXCEPTION 'FAIL legacy create_business_with_owner callable';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'reset role';
  IF (SELECT count(*) FROM public.businesses WHERE created_by=a) <> 1 THEN RAISE EXCEPTION 'FAIL duplicate businesses'; END IF;
  SELECT (name='QA Colmado' AND country='Francia' AND currency='EUR' AND timezone='Europe/Paris' AND language='fr') INTO ok FROM public.businesses WHERE id=biz;
  IF NOT ok THEN RAISE EXCEPTION 'FAIL business preferences not saved'; END IF;
  IF (SELECT status FROM public.business_subscriptions WHERE business_id=biz) <> 'trialing' THEN RAISE EXCEPTION 'FAIL trial not assigned'; END IF;
  IF (SELECT count(*) FROM public.subscription_trial_ledger WHERE owner_user_id=a) <> 1 THEN RAISE EXCEPTION 'FAIL trial ledger'; END IF;
  UPDATE public.business_subscriptions SET plan_id=(SELECT id FROM public.subscription_plans WHERE code='business') WHERE business_id=biz;

  -- Invalid preferences are rejected on creation.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',b,'email',eb,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', b::text, true);
  BEGIN PERFORM public.upsert_onboarding_business(NULL,'QA Bad',NULL,NULL,'dollars','Mars/Phobos','{}',NULL); RAISE EXCEPTION 'FAIL invalid preferences accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Outsider isolation.
  IF (SELECT count(*) FROM public.businesses WHERE id=biz) <> 0 OR (SELECT count(*) FROM public.business_members WHERE business_id=biz) <> 0 THEN RAISE EXCEPTION 'FAIL tenant leak'; END IF;
  BEGIN INSERT INTO public.business_members(business_id,user_id,role) VALUES (biz,b,'owner'); RAISE EXCEPTION 'FAIL outsider self-insert';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.upsert_onboarding_business(biz,'hijack',NULL,NULL,'DOP','America/Santo_Domingo','{}',NULL); RAISE EXCEPTION 'FAIL outsider upsert';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'FORBIDDEN_BUSINESS%' THEN RAISE; END IF; END;
  EXECUTE 'reset role';

  -- Invitations: owner invites; no direct membership inserts.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',a,'email',ea,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', a::text, true);
  PERFORM public.invite_business_member(biz, upper(ec), 'employee');
  PERFORM public.invite_business_member(biz, ed, 'admin');
  PERFORM public.invite_business_member(biz, ee, 'employee');
  BEGIN INSERT INTO public.business_members(business_id,user_id,role) VALUES (biz,b,'employee'); RAISE EXCEPTION 'FAIL direct member insert';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'reset role';

  -- Second workspace (expired) also invites C: it must not block C from joining biz.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',a2,'email',ea2,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', a2::text, true);
  biz2 := (public.upsert_onboarding_business(NULL,'QA Expired',NULL,NULL,'DOP','America/Santo_Domingo','{}',NULL)->'business'->>'id')::uuid;
  PERFORM public.invite_business_member(biz2, ec, 'employee');
  EXECUTE 'reset role';
  UPDATE public.business_subscriptions SET status='expired', trial_ends_at=now()-interval '1 hour', current_period_end=now()-interval '1 hour' WHERE business_id=biz2;

  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',c,'email',ec,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', c::text, true);
  res := public.accept_pending_invitations();
  IF (res->>'acceptedCount')::int <> 1 OR (res->>'failedCount')::int <> 1 THEN RAISE EXCEPTION 'FAIL per-invitation acceptance: %', res; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub',d,'email',ed,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', d::text, true);
  PERFORM public.accept_pending_invitations();
  PERFORM set_config('request.jwt.claims', json_build_object('sub',e,'email',ee,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', e::text, true);
  IF (SELECT count(*) FROM public.business_invitations) <> 0 THEN RAISE EXCEPTION 'FAIL unverified mailbox sees invitations'; END IF;
  IF (public.accept_pending_invitations()->>'acceptedCount')::int <> 0 THEN RAISE EXCEPTION 'FAIL unverified mailbox accepted invitation'; END IF;
  EXECUTE 'reset role';
  IF (SELECT count(*) FROM public.businesses WHERE created_by IN (c,d,e)) <> 0 THEN RAISE EXCEPTION 'FAIL invitation created a business'; END IF;
  SELECT id INTO mem_c FROM public.business_members WHERE business_id=biz AND user_id=c AND role='employee';
  SELECT id INTO mem_d FROM public.business_members WHERE business_id=biz AND user_id=d AND role='admin';
  IF mem_c IS NULL OR mem_d IS NULL THEN RAISE EXCEPTION 'FAIL invited roles'; END IF;

  -- Employee cannot escalate or read finances.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',c,'email',ec,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', c::text, true);
  UPDATE public.business_members SET role='admin' WHERE id=mem_c; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'FAIL employee self-promotion'; END IF;
  BEGIN PERFORM public.get_sales_with_details(biz); RAISE EXCEPTION 'FAIL employee reads sales';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.invite_business_member(biz,'y@example.invalid','employee'); RAISE EXCEPTION 'FAIL employee invites';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  EXECUTE 'reset role';

  -- Admin cannot become owner, promote to admin or transfer ownership; can invite employees.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',d,'email',ed,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', d::text, true);
  UPDATE public.business_members SET role='owner' WHERE id=mem_d; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'FAIL admin self-promotion'; END IF;
  BEGIN UPDATE public.business_members SET role='admin' WHERE id=mem_c; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'FAIL admin promoted to admin'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.transfer_business_ownership(biz, mem_d); RAISE EXCEPTION 'FAIL admin transferred ownership';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.invite_business_member(biz,'w@example.invalid','employee');
  EXECUTE 'reset role';

  -- Owner keeps full team management.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub',a,'email',ea,'role','authenticated')::text, true); PERFORM set_config('request.jwt.claim.sub', a::text, true);
  UPDATE public.businesses SET currency='USD', timezone='America/New_York', language='en' WHERE id=biz; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'FAIL owner settings'; END IF;
  UPDATE public.business_members SET role='admin' WHERE id=mem_c; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'FAIL owner role change'; END IF;
  DELETE FROM public.business_members WHERE id=mem_c; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'FAIL owner removes member'; END IF;
  IF NOT (public.transfer_business_ownership(biz, mem_d)->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL owner transfer'; END IF;
  EXECUTE 'reset role';

  RAISE EXCEPTION 'AUTH_ONBOARDING_RBAC_PASS';
END
$probe$;
