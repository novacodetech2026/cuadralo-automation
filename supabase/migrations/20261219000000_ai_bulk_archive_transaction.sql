-- FIX 04: atomic owner-authorized archive of a persisted selection.
BEGIN;
ALTER TABLE public.ai_product_selections ADD COLUMN archived_result jsonb;
CREATE OR REPLACE FUNCTION public.archive_ai_product_selection(
 p_business uuid, p_conversation uuid, p_selection uuid, p_pin text, p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 u uuid := auth.uid();
 s public.ai_product_selections%ROWTYPE;
 pin_row private.business_owner_pins%ROWTYPE;
 p public.products%ROWTYPE;
 updated public.products%ROWTYPE;
 n integer := 0;
 attempts integer;
 ts timestamptz := clock_timestamp();
 result jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Lock live membership so concurrent role changes cannot authorize stale operations.
 PERFORM 1 FROM public.business_members m WHERE m.business_id=p_business AND m.user_id=u AND m.role='owner' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.ai_product_selections
 WHERE id=p_selection AND business_id=p_business AND conversation_id=p_conversation AND user_id=u FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN_SELECTION' USING ERRCODE='42501'; END IF;
 IF s.archived_result IS NOT NULL THEN RETURN s.archived_result || jsonb_build_object('alreadyExecuted',true); END IF;
 IF s.expires_at<=ts OR s.stock_filter='archived' THEN RAISE EXCEPTION 'INVALID_OR_EXPIRED_SELECTION'; END IF;
 SELECT * INTO pin_row FROM private.business_owner_pins WHERE business_id=p_business AND user_id=u FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','PIN_NOT_CONFIGURED'); END IF;
 IF pin_row.locked_until>ts THEN RETURN jsonb_build_object('ok',false,'code','PIN_LOCKED','retryAfterSeconds',ceil(extract(epoch FROM pin_row.locked_until-ts))); END IF;
 IF p_pin IS NULL OR p_pin !~ '^[0-9]{4,6}$' OR NOT private.verify_owner_pin(p_pin,pin_row.pin_hash) THEN
   attempts := pin_row.failed_attempts+1;
   UPDATE private.business_owner_pins SET failed_attempts=CASE WHEN attempts>=5 THEN 0 ELSE attempts END,
     locked_until=CASE WHEN attempts>=5 THEN ts+interval '15 minutes' ELSE NULL END,updated_at=ts
     WHERE business_id=p_business AND user_id=u;
   RETURN jsonb_build_object('ok',false,'code',CASE WHEN attempts>=5 THEN 'PIN_LOCKED' ELSE 'INVALID_PIN' END,'remainingAttempts',greatest(0,5-attempts));
 END IF;
 -- Validate and lock every selected row before any mutation.
 FOR p IN SELECT * FROM public.products WHERE business_id=p_business AND id=ANY(s.product_ids) ORDER BY id FOR UPDATE LOOP
   IF p.archived_at IS NOT NULL OR (s.category IS NOT NULL AND p.category IS DISTINCT FROM s.category)
     OR NOT COALESCE(CASE s.stock_filter
       WHEN 'out_of_stock' THEN p.stock=0
       WHEN 'low_stock' THEN p.stock>0 AND p.stock<=p.min_stock
       WHEN 'in_stock' THEN p.stock>0
       WHEN 'attention' THEN p.stock=0 OR (p.stock>0 AND p.stock<=p.min_stock)
       ELSE true END,false)
   THEN RAISE EXCEPTION 'SELECTION_CHANGED'; END IF;
   n:=n+1;
 END LOOP;
 IF n<>cardinality(s.product_ids) THEN RAISE EXCEPTION 'SELECTION_CHANGED'; END IF;
 UPDATE private.business_owner_pins SET failed_attempts=0,locked_until=NULL,updated_at=ts WHERE business_id=p_business AND user_id=u;
 PERFORM set_config('cuadralo.allow_product_archive','on',true);
 FOR p IN SELECT * FROM public.products WHERE business_id=p_business AND id=ANY(s.product_ids) ORDER BY id LOOP
   UPDATE public.products SET archived_at=ts,archived_by=u,updated_at=ts WHERE business_id=p_business AND id=p.id RETURNING * INTO updated;
   INSERT INTO public.product_audit_logs(business_id,product_id,action_type,previous_values,new_values,reason,changed_by)
   VALUES(p_business,p.id,'archived',to_jsonb(p),to_jsonb(updated),coalesce(nullif(btrim(p_reason),''),'Bulk archive'),u);
 END LOOP;
 PERFORM set_config('cuadralo.allow_product_archive','off',true);
 result:=jsonb_build_object('ok',true,'status','archived','selectionId',s.id,'archivedCount',n,'alreadyExecuted',false);
 UPDATE public.ai_product_selections SET archived_result=result WHERE id=s.id;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.archive_ai_product_selection(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.archive_ai_product_selection(uuid,uuid,uuid,text,text) TO authenticated;
COMMIT;
