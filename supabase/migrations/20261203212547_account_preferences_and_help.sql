-- Adds a business-wide language without renaming any existing columns.
BEGIN;
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'es'
  CHECK (language IN ('es', 'en', 'pt'));
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT EXISTS (SELECT 1 FROM public.business_members bm
 WHERE bm.business_id = target_business_id AND bm.user_id = (SELECT auth.uid()) AND bm.role = 'owner') $$;
REVOKE ALL ON FUNCTION private.is_business_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;

DROP POLICY IF EXISTS business_settings_owner_guard ON public.businesses;
CREATE POLICY business_settings_owner_guard ON public.businesses AS RESTRICTIVE
 FOR UPDATE TO authenticated USING (private.is_business_owner(id)) WITH CHECK (private.is_business_owner(id));

-- Also guard SECURITY DEFINER onboarding RPCs, which bypass RLS.
CREATE OR REPLACE FUNCTION private.guard_business_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$
BEGIN
 IF auth.uid() IS NOT NULL AND NOT private.is_business_owner(OLD.id) THEN
   RAISE EXCEPTION 'Only the business owner can edit business settings' USING ERRCODE = '42501';
 END IF;
 IF NEW.language NOT IN ('es','en','pt') OR NEW.currency !~ '^[A-Z]{3}$'
 OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone) THEN
   RAISE EXCEPTION 'Invalid business preferences' USING ERRCODE = '22023';
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_business_settings() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_business_settings ON public.businesses;
CREATE TRIGGER guard_business_settings BEFORE UPDATE ON public.businesses
 FOR EACH ROW EXECUTE FUNCTION private.guard_business_settings();

-- Durable quota: one row per user, atomic across Edge Function instances.
CREATE TABLE IF NOT EXISTS private.help_request_limits (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 window_start timestamptz NOT NULL,
 requests integer NOT NULL CHECK (requests BETWEEN 1 AND 30)
);
ALTER TABLE private.help_request_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.help_request_limits FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION private.consume_help_request()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE v_user uuid := auth.uid(); v_count integer;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
 INSERT INTO private.help_request_limits AS limits (user_id, window_start, requests)
 VALUES (v_user, clock_timestamp(), 1)
 ON CONFLICT (user_id) DO UPDATE SET
  window_start = CASE WHEN limits.window_start < clock_timestamp() - interval '1 hour' THEN clock_timestamp() ELSE limits.window_start END,
  requests = CASE WHEN limits.window_start < clock_timestamp() - interval '1 hour' THEN 1 ELSE limits.requests + 1 END
 WHERE limits.window_start < clock_timestamp() - interval '1 hour' OR limits.requests < 30
 RETURNING requests INTO v_count;
 RETURN v_count IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.consume_help_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.consume_help_request() TO authenticated;
CREATE OR REPLACE FUNCTION public.consume_help_request()
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog
AS $$ SELECT private.consume_help_request() $$;
REVOKE ALL ON FUNCTION public.consume_help_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_help_request() TO authenticated;
COMMIT;
