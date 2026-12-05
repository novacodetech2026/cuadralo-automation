CREATE SCHEMA IF NOT EXISTS private;
CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT public.is_business_member(target_business_id); $$;
CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT public.can_manage_business(target_business_id); $$;
CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT public.is_business_owner(target_business_id); $$;
REVOKE ALL ON FUNCTION private.is_business_member(uuid), private.can_manage_business(uuid), private.is_business_owner(uuid) FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_business_member(uuid), private.can_manage_business(uuid), private.is_business_owner(uuid) TO authenticated;
