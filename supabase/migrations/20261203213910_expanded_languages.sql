BEGIN;
ALTER TABLE public.businesses DROP CONSTRAINT businesses_language_check;
ALTER TABLE public.businesses ADD CONSTRAINT businesses_language_check CHECK (language IN ('es','en','pt','fr','it','de','nl','ht'));
CREATE OR REPLACE FUNCTION private.guard_business_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$
BEGIN
 IF auth.uid() IS NOT NULL AND NOT private.is_business_owner(OLD.id) THEN
   RAISE EXCEPTION 'Only the business owner can edit business settings' USING ERRCODE = '42501';
 END IF;
 IF NEW.language NOT IN ('es','en','pt','fr','it','de','nl','ht') OR NEW.currency !~ '^[A-Z]{3}$'
 OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone) THEN
   RAISE EXCEPTION 'Invalid business preferences' USING ERRCODE = '22023';
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_business_settings() FROM PUBLIC, anon, authenticated;
COMMIT;
