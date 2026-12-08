-- Auth, onboarding and team hardening (audit 2026-12-08). Validated on production inside
-- a rolled-back transaction before being applied.
--
-- 1. Businesses could be created with an invalid currency/timezone/language (only UPDATE was
--    validated), which later made every settings save fail. Validate on INSERT too.
-- 2. Onboarding never stored the business language: new businesses always got 'es'.
--    Use the owner's profile language when the business is first created.
-- 3. accept_pending_invitations accepted invitations for accounts whose email was not verified,
--    and one failing invitation (e.g. the inviter's trial expired) aborted all of them, leaving
--    the invitee without any workspace and sending them to onboarding to create a business.
--    Require a verified email and accept each invitation independently (failures stay pending).
--    Invitees only see pending invitations addressed to a verified mailbox.
-- 4. Owners/admins could insert arbitrary users into business_members directly, without
--    invitation or consent. Memberships are only created by SECURITY DEFINER RPCs (onboarding,
--    invitation acceptance), so direct INSERT is revoked.
-- 5. create_business_with_owner is no longer used by the app and bypassed onboarding
--    idempotency and validation (unlimited extra businesses). Revoke it from API roles.

-- 1) Validate preferences of new businesses -------------------------------------------------
CREATE OR REPLACE FUNCTION private.validate_new_business_preferences()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog'
AS $function$
BEGIN
  IF NEW.language IS NULL OR NEW.language NOT IN ('es','en','pt','fr','it','de','nl','ht')
     OR NEW.currency IS NULL OR NEW.currency !~ '^[A-Z]{3}$'
     OR NEW.timezone IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'Invalid business preferences' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.validate_new_business_preferences() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS validate_new_business_preferences ON public.businesses;
CREATE TRIGGER validate_new_business_preferences
  BEFORE INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION private.validate_new_business_preferences();

-- 2) Onboarding stores the owner's language on the new business ------------------------------
CREATE OR REPLACE FUNCTION public.upsert_onboarding_business(p_business_id uuid DEFAULT NULL::uuid, p_name text DEFAULT ''::text, p_business_type text DEFAULT NULL::text, p_country text DEFAULT NULL::text, p_currency text DEFAULT 'DOP'::text, p_timezone text DEFAULT 'America/Santo_Domingo'::text, p_focus_areas text[] DEFAULT '{}'::text[], p_display_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_target_business_id uuid := NULL;
  v_draft_business_id_text text;
  v_business public.businesses%ROWTYPE;
  v_membership public.business_members%ROWTYPE;
  v_clean_name text := pg_catalog.btrim(COALESCE(p_name, ''));
  v_clean_currency text := pg_catalog.upper(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_currency, '')), ''), 'DOP'));
  v_clean_timezone text := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_timezone, '')), ''), 'America/Santo_Domingo');
  v_clean_country text := NULLIF(pg_catalog.btrim(COALESCE(p_country, '')), '');
  v_clean_type text := NULLIF(pg_catalog.btrim(COALESCE(p_business_type, '')), '');
  v_clean_focus text[] := COALESCE(p_focus_areas, '{}'::text[]);
  v_clean_display_name text := NULLIF(pg_catalog.btrim(COALESCE(p_display_name, '')), '');
  v_language text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF pg_catalog.char_length(v_clean_name) = 0 OR pg_catalog.char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_BUSINESS_NAME';
  END IF;
  -- Server-side lock shared across devices, tabs and sessions of the same user.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_onboarding_business'),
    pg_catalog.hashtext(v_user_id::text)
  );
  INSERT INTO public.profiles (id, display_name)
  VALUES (v_user_id, COALESCE(v_clean_display_name, ''))
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_user_id FOR UPDATE;
  v_language := CASE
    WHEN v_profile.language IN ('es','en','pt','fr','it','de','nl','ht') THEN v_profile.language
    ELSE 'es'
  END;
  IF p_business_id IS NOT NULL THEN
    -- Explicit business: existence first, then authorization. Never create another one.
    IF NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = p_business_id) THEN
      RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
    END IF;
    IF NOT private.can_manage_business(p_business_id) THEN
      RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
    END IF;
    UPDATE public.businesses
    SET name = v_clean_name,
      business_type = COALESCE(v_clean_type, business_type),
      country = COALESCE(v_clean_country, country),
      currency = v_clean_currency,
      timezone = v_clean_timezone,
      focus_areas = CASE WHEN pg_catalog.cardinality(v_clean_focus) > 0 THEN v_clean_focus ELSE focus_areas END
    WHERE id = p_business_id
    RETURNING * INTO v_business;
    IF NOT FOUND THEN RAISE EXCEPTION 'BUSINESS_NOT_FOUND'; END IF;
    SELECT * INTO v_membership FROM public.business_members WHERE business_id = v_business.id AND user_id = v_user_id LIMIT 1;
  ELSE
    -- Resume the draft saved in onboarding_data.businessId, if any.
    v_draft_business_id_text := NULLIF(pg_catalog.btrim(COALESCE(v_profile.onboarding_data ->> 'businessId', '')), '');
    IF v_draft_business_id_text IS NOT NULL THEN
      IF v_draft_business_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
      END IF;
      v_target_business_id := v_draft_business_id_text::uuid;
      IF NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = v_target_business_id) THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
      END IF;
      IF NOT private.can_manage_business(v_target_business_id) THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
      END IF;
    ELSE
      -- Another concurrent/prior session may already have created it.
      SELECT b.id INTO v_target_business_id FROM public.businesses b WHERE b.onboarding_user_id = v_user_id LIMIT 1;
      IF v_target_business_id IS NULL AND NOT v_profile.onboarding_completed THEN
        SELECT bm.business_id INTO v_target_business_id FROM public.business_members bm
        WHERE bm.user_id = v_user_id AND bm.role = 'owner' ORDER BY bm.created_at ASC LIMIT 1;
      END IF;
      IF v_target_business_id IS NOT NULL AND NOT private.can_manage_business(v_target_business_id) THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
      END IF;
    END IF;
    IF v_target_business_id IS NOT NULL THEN
      PERFORM pg_catalog.set_config('cuadralo.allow_onboarding_link', 'on', true);
      UPDATE public.businesses
      SET name = v_clean_name,
        business_type = COALESCE(v_clean_type, business_type),
        country = COALESCE(v_clean_country, country),
        currency = v_clean_currency,
        timezone = v_clean_timezone,
        focus_areas = CASE WHEN pg_catalog.cardinality(v_clean_focus) > 0 THEN v_clean_focus ELSE focus_areas END,
        onboarding_user_id = CASE WHEN EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = v_target_business_id AND bm.user_id = v_user_id AND bm.role = 'owner') THEN COALESCE(onboarding_user_id, v_user_id) ELSE onboarding_user_id END
      WHERE id = v_target_business_id
      RETURNING * INTO v_business;
      IF NOT FOUND THEN RAISE EXCEPTION 'BUSINESS_NOT_FOUND'; END IF;
      SELECT * INTO v_membership FROM public.business_members WHERE business_id = v_business.id AND user_id = v_user_id LIMIT 1;
    ELSE
      PERFORM pg_catalog.set_config('cuadralo.allow_onboarding_link', 'on', true);
      INSERT INTO public.businesses (name, business_type, country, currency, timezone, language, focus_areas, created_by, onboarding_user_id)
      VALUES (v_clean_name, v_clean_type, v_clean_country, v_clean_currency, v_clean_timezone, v_language, v_clean_focus, v_user_id, v_user_id)
      ON CONFLICT (onboarding_user_id) WHERE onboarding_user_id IS NOT NULL
      DO UPDATE SET
        name = EXCLUDED.name,
        business_type = COALESCE(EXCLUDED.business_type, public.businesses.business_type),
        country = COALESCE(EXCLUDED.country, public.businesses.country),
        currency = EXCLUDED.currency,
        timezone = EXCLUDED.timezone,
        focus_areas = CASE WHEN pg_catalog.cardinality(EXCLUDED.focus_areas) > 0 THEN EXCLUDED.focus_areas ELSE public.businesses.focus_areas END
      RETURNING * INTO v_business;
      INSERT INTO public.business_members (business_id, user_id, role)
      VALUES (v_business.id, v_user_id, 'owner')
      ON CONFLICT (business_id, user_id) DO NOTHING
      RETURNING * INTO v_membership;
      IF v_membership.id IS NULL THEN
        SELECT * INTO v_membership FROM public.business_members WHERE business_id = v_business.id AND user_id = v_user_id LIMIT 1;
      END IF;
    END IF;
  END IF;
  UPDATE public.profiles
  SET display_name = COALESCE(v_clean_display_name, display_name),
    onboarding_step = GREATEST(onboarding_step, 3),
    onboarding_data = COALESCE(onboarding_data, '{}'::jsonb) || pg_catalog.jsonb_build_object(
      'businessId', v_business.id::text, 'businessName', v_business.name, 'businessType', v_business.business_type,
      'country', v_business.country, 'currency', v_business.currency, 'timezone', v_business.timezone)
  WHERE id = v_user_id;
  RETURN pg_catalog.jsonb_build_object('business', pg_catalog.to_jsonb(v_business), 'membership', pg_catalog.to_jsonb(v_membership));
END;
$function$;

-- 3) Invitations: verified mailbox only, each invitation independent --------------------------
CREATE OR REPLACE FUNCTION public.accept_pending_invitations()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_email_confirmed boolean;
  v_inv public.business_invitations%ROWTYPE;
  v_accepted_count integer := 0;
  v_failed_count integer := 0;
  v_failures jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT pg_catalog.lower(email), (email_confirmed_at IS NOT NULL) INTO v_user_email, v_email_confirmed FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL OR pg_catalog.char_length(v_user_email) = 0 THEN
    RETURN pg_catalog.jsonb_build_object('acceptedCount', 0, 'failedCount', 0);
  END IF;
  -- Only the verified owner of the mailbox may claim invitations sent to it.
  IF NOT COALESCE(v_email_confirmed, false) THEN
    RETURN pg_catalog.jsonb_build_object('acceptedCount', 0, 'failedCount', 0, 'emailUnverified', true);
  END IF;
  UPDATE public.business_invitations SET status = 'expired'
  WHERE pg_catalog.lower(email) = v_user_email AND status = 'pending' AND expires_at <= pg_catalog.now();
  FOR v_inv IN
    SELECT * FROM public.business_invitations
    WHERE pg_catalog.lower(email) = v_user_email AND status = 'pending' AND expires_at > pg_catalog.now()
    ORDER BY created_at
    FOR UPDATE
  LOOP
    -- One blocked workspace (expired trial, full plan) must not prevent joining the others.
    BEGIN
      INSERT INTO public.business_members (business_id, user_id, role)
      VALUES (v_inv.business_id, v_user_id, v_inv.role)
      ON CONFLICT (business_id, user_id) DO NOTHING;
      UPDATE public.business_invitations SET status = 'accepted', accepted_by = v_user_id, accepted_at = pg_catalog.now() WHERE id = v_inv.id;
      v_accepted_count := v_accepted_count + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed_count := v_failed_count + 1;
      v_failures := v_failures || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('invitationId', v_inv.id, 'code', pg_catalog.split_part(SQLERRM, ':', 1)));
    END;
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('acceptedCount', v_accepted_count, 'failedCount', v_failed_count, 'failures', v_failures);
END;
$function$;

CREATE OR REPLACE FUNCTION private.current_user_verified_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT pg_catalog.lower(u.email) FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL;
$function$;
REVOKE ALL ON FUNCTION private.current_user_verified_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_user_verified_email() TO authenticated;
DROP POLICY IF EXISTS business_invitations_select_authorized ON public.business_invitations;
CREATE POLICY business_invitations_select_authorized ON public.business_invitations
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND (public.can_manage_business(business_id)
    OR (status = 'pending' AND pg_catalog.lower(email) = (SELECT private.current_user_verified_email()))));

-- 4) No direct membership inserts from the API -----------------------------------------------
DROP POLICY IF EXISTS business_members_insert_manager ON public.business_members;
DROP POLICY IF EXISTS team_insert_role_guard ON public.business_members;
REVOKE INSERT ON public.business_members FROM authenticated, anon;
-- Trigger-only function that an earlier migration left executable by API roles.
REVOKE ALL ON FUNCTION public.guard_business_members_changes() FROM PUBLIC, anon, authenticated;

-- 5) Legacy business-creation RPC ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_business_with_owner(text, text, text, text) FROM PUBLIC, anon, authenticated;
