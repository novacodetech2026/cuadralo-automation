-- Compatibility prerequisite: run before pending account/AI/notification chain on production.
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;
CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.business_members bm WHERE bm.business_id=target_business_id AND bm.user_id=(SELECT auth.uid())); $$;
REVOKE ALL ON FUNCTION private.is_business_member(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.is_business_member(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.business_members bm WHERE bm.business_id=target_business_id AND bm.user_id=(SELECT auth.uid()) AND bm.role IN ('owner','admin')); $$;
REVOKE ALL ON FUNCTION private.can_manage_business(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_manage_business(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.business_members bm WHERE bm.business_id=target_business_id AND bm.user_id=(SELECT auth.uid()) AND bm.role='owner'); $$;
REVOKE ALL ON FUNCTION private.is_business_owner(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$ BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END; $$;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.can_manage_business(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$ SELECT private.can_manage_business(target_business_id); $$;
REVOKE ALL ON FUNCTION public.can_manage_business(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_business(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.is_business_owner(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$ SELECT private.is_business_owner(target_business_id); $$;
REVOKE ALL ON FUNCTION public.is_business_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_business_owner(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.is_business_member(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$ SELECT private.is_business_member(target_business_id); $$;
REVOKE ALL ON FUNCTION public.is_business_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_business_member(uuid) TO authenticated;

-- Preserve legacy AI summaries under the existing system event type.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS event_key text;
UPDATE public.notifications SET metadata=metadata || jsonb_build_object('legacy_type',type), type='system'
WHERE type='ai_summary';
CREATE OR REPLACE FUNCTION private.ai_emit(p_business uuid,p_key text,p_type text,p_title text,p_message text)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
INSERT INTO private.ai_alert_log(business_id,alert_key) VALUES(p_business,p_key) ON CONFLICT DO NOTHING;
IF FOUND THEN
INSERT INTO public.notifications(business_id,type,title,message,metadata)
VALUES(p_business,CASE WHEN p_type='ai_summary' THEN 'system' ELSE p_type END,p_title,p_message,
CASE WHEN p_type='ai_summary' THEN jsonb_build_object('legacy_type',p_type) ELSE '{}'::jsonb END);
END IF;
END; $$;
REVOKE ALL ON FUNCTION private.ai_emit(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
