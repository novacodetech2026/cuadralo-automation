-- ============================================================================
-- Cuadralo — Account Redesign, Per-User Preferences, Email Invitations,
-- Ownership Transfer, Account Deletion Safeguards & Financial Role-Based RLS
-- Incremental & idempotent migration.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Extend public.profiles with per-user language, notification & display prefs
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'es';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_language_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_language_check
  CHECK (language IN ('es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS notification_preference boolean NOT NULL DEFAULT true;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS display_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Update handle_new_user() trigger function while keeping pg_catalog, pg_temp search_path
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_raw_lang text := pg_catalog.lower(pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'language', '')));
  v_lang text := CASE
    WHEN v_raw_lang IN ('es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht') THEN v_raw_lang
    ELSE 'es'
  END;
BEGIN
  INSERT INTO public.profiles (
    id,
    display_name,
    avatar_url,
    onboarding_step,
    onboarding_completed,
    onboarding_data,
    first_steps_dismissed,
    first_steps_explored_ai,
    language,
    notification_preference,
    display_preferences
  )
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'display_name'), ''),
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'name'), ''),
      ''
    ),
    COALESCE(
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'avatar_url'), ''),
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'picture'), '')
    ),
    1,
    false,
    '{}'::jsonb,
    false,
    false,
    v_lang,
    true,
    '{}'::jsonb
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 2. Email Invitations Table
CREATE TABLE IF NOT EXISTS public.business_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (
    pg_catalog.char_length(pg_catalog.btrim(email)) BETWEEN 5 AND 254
    AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  role text NOT NULL CHECK (role IN ('admin', 'employee')),
  invited_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  expires_at timestamptz NOT NULL DEFAULT (pg_catalog.now() + interval '7 days'),
  accepted_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_business_invitations_pending_email
  ON public.business_invitations (business_id, pg_catalog.lower(email))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_business_invitations_business_status
  ON public.business_invitations (business_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_business_invitations_updated_at ON public.business_invitations;
CREATE TRIGGER trg_business_invitations_updated_at
  BEFORE UPDATE ON public.business_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.business_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS business_invitations_select_authorized ON public.business_invitations;
CREATE POLICY business_invitations_select_authorized ON public.business_invitations
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND (
      public.can_manage_business(business_id)
      OR (
        status = 'pending'
        AND pg_catalog.lower(email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
      )
    )
  );

DROP POLICY IF EXISTS business_invitations_no_direct_insert ON public.business_invitations;
CREATE POLICY business_invitations_no_direct_insert ON public.business_invitations
  FOR INSERT TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS business_invitations_no_direct_update ON public.business_invitations;
CREATE POLICY business_invitations_no_direct_update ON public.business_invitations
  FOR UPDATE TO authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS business_invitations_no_direct_delete ON public.business_invitations;
CREATE POLICY business_invitations_no_direct_delete ON public.business_invitations
  FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON TABLE public.business_invitations FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.business_invitations TO authenticated;

-- 3. Strengthen guard_business_members_changes() & business_members RLS for Admin vs Owner Separation
CREATE OR REPLACE FUNCTION public.guard_business_members_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_allow_transfer boolean := COALESCE(pg_catalog.current_setting('cuadralo.allow_ownership_transfer', true), '') = 'on';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.business_id IS DISTINCT FROM OLD.business_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'IMMUTABLE_MEMBERSHIP_FIELDS';
    END IF;

    IF OLD.role = 'owner' AND NEW.role <> 'owner' THEN
      IF NOT v_allow_transfer THEN
        IF v_caller_id IS NOT NULL AND v_caller_id = OLD.user_id THEN
          RAISE EXCEPTION 'CANNOT_SELF_DEMOTE_OWNER';
        END IF;
      END IF;

      IF NOT EXISTS (
        SELECT 1
        FROM public.business_members bm
        WHERE bm.business_id = OLD.business_id
          AND bm.role = 'owner'
          AND bm.id <> OLD.id
      ) THEN
        RAISE EXCEPTION 'CANNOT_DEMOTE_LAST_OWNER';
      END IF;
    END IF;

    -- Prevent non-owners from modifying admin/owner roles even via privileged updates with caller context
    IF v_caller_id IS NOT NULL AND NOT v_allow_transfer THEN
      IF (OLD.role IN ('owner', 'admin') OR NEW.role IN ('owner', 'admin'))
         AND OLD.role IS DISTINCT FROM NEW.role
         AND NOT public.is_business_owner(OLD.business_id) THEN
        RAISE EXCEPTION 'OWNER_REQUIRED_FOR_ADMIN' USING ERRCODE = '42501';
      END IF;
    END IF;

    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    -- Allow ON DELETE CASCADE when the parent business row itself is already deleted
    IF NOT EXISTS (
      SELECT 1
      FROM public.businesses b
      WHERE b.id = OLD.business_id
    ) THEN
      RETURN OLD;
    END IF;

    IF OLD.role = 'owner' THEN
      IF v_caller_id IS NOT NULL AND v_caller_id = OLD.user_id THEN
        RAISE EXCEPTION 'CANNOT_SELF_DELETE_OWNER';
      END IF;

      IF NOT EXISTS (
        SELECT 1
        FROM public.business_members bm
        WHERE bm.business_id = OLD.business_id
          AND bm.role = 'owner'
          AND bm.id <> OLD.id
      ) THEN
        RAISE EXCEPTION 'CANNOT_DELETE_LAST_OWNER';
      END IF;
    END IF;

    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP POLICY IF EXISTS business_members_insert_manager ON public.business_members;
CREATE POLICY business_members_insert_manager ON public.business_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND public.can_manage_business(business_id)
    AND role IN ('owner', 'admin', 'employee')
    AND (role <> 'owner' OR public.is_business_owner(business_id))
    AND (role <> 'admin' OR public.is_business_owner(business_id))
  );

DROP POLICY IF EXISTS business_members_update_manager ON public.business_members;
CREATE POLICY business_members_update_manager ON public.business_members
  FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND public.can_manage_business(business_id)
    AND NOT (role = 'owner' AND user_id = (SELECT auth.uid()))
    AND (role <> 'owner' OR public.is_business_owner(business_id))
    AND (role <> 'admin' OR public.is_business_owner(business_id))
  )
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND public.can_manage_business(business_id)
    AND NOT (user_id = (SELECT auth.uid()) AND public.is_business_owner(business_id) AND role <> 'owner')
    AND (role <> 'owner' OR public.is_business_owner(business_id))
    AND (role <> 'admin' OR public.is_business_owner(business_id))
    AND role IN ('owner', 'admin', 'employee')
  );

DROP POLICY IF EXISTS business_members_delete_manager ON public.business_members;
CREATE POLICY business_members_delete_manager ON public.business_members
  FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND user_id <> (SELECT auth.uid())
    AND role <> 'owner'
    AND public.can_manage_business(business_id)
    AND (role <> 'admin' OR public.is_business_owner(business_id))
  );

-- 4. Role-Based Financial RLS Hardening (sales, sale_items, expenses)
-- Employees operate POS & inventory catalog, but historical financial totals are restricted to owner/admin.
DROP POLICY IF EXISTS sales_select_member ON public.sales;
DROP POLICY IF EXISTS sales_select_manager ON public.sales;
CREATE POLICY sales_select_manager ON public.sales
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

DROP POLICY IF EXISTS sale_items_select_member ON public.sale_items;
DROP POLICY IF EXISTS sale_items_select_manager ON public.sale_items;
CREATE POLICY sale_items_select_manager ON public.sale_items
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

DROP POLICY IF EXISTS expenses_select_member ON public.expenses;
DROP POLICY IF EXISTS expenses_select_manager ON public.expenses;
CREATE POLICY expenses_select_manager ON public.expenses
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

DROP POLICY IF EXISTS expenses_insert_member ON public.expenses;
DROP POLICY IF EXISTS expenses_insert_manager ON public.expenses;
CREATE POLICY expenses_insert_manager ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

DROP POLICY IF EXISTS expenses_update_member ON public.expenses;
DROP POLICY IF EXISTS expenses_update_manager ON public.expenses;
CREATE POLICY expenses_update_manager ON public.expenses
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

DROP POLICY IF EXISTS expenses_delete_member ON public.expenses;
DROP POLICY IF EXISTS expenses_delete_manager ON public.expenses;
CREATE POLICY expenses_delete_manager ON public.expenses
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

REVOKE ALL ON TABLE public.sales FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.sale_items FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.expenses FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.products FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.inventory_movements FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon;

GRANT SELECT ON TABLE public.sales TO authenticated;
GRANT SELECT ON TABLE public.sale_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expenses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.products TO authenticated;
GRANT SELECT ON TABLE public.inventory_movements TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;

-- 5. Hardened Team Directory, Email Invitation, Ownership Transfer & Account Deletion RPCs
CREATE OR REPLACE FUNCTION public.list_business_team(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_members jsonb := '[]'::jsonb;
  v_invitations jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT public.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', bm.id,
        'businessId', bm.business_id,
        'userId', bm.user_id,
        'role', bm.role,
        'createdAt', bm.created_at,
        'displayName', COALESCE(NULLIF(pg_catalog.btrim(p.display_name), ''), pg_catalog.split_part(COALESCE(au.email, ''), '@', 1)),
        'avatarUrl', p.avatar_url,
        'email', COALESCE(au.email, ''),
        'status', 'active'
      )
      ORDER BY
        CASE bm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
        bm.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.business_members bm
  LEFT JOIN public.profiles p ON p.id = bm.user_id
  LEFT JOIN auth.users au ON au.id = bm.user_id
  WHERE bm.business_id = p_business_id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', bi.id,
        'businessId', bi.business_id,
        'email', bi.email,
        'role', bi.role,
        'status', CASE WHEN bi.status = 'pending' AND bi.expires_at <= pg_catalog.now() THEN 'expired' ELSE bi.status END,
        'expiresAt', bi.expires_at,
        'createdAt', bi.created_at,
        'updatedAt', bi.updated_at
      )
      ORDER BY bi.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_invitations
  FROM public.business_invitations bi
  WHERE bi.business_id = p_business_id
    AND bi.status = 'pending';

  RETURN pg_catalog.jsonb_build_object(
    'members', v_members,
    'invitations', v_invitations
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_business_member(
  p_business_id uuid,
  p_email text,
  p_role text DEFAULT 'employee'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_clean_role text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_role, 'employee')));
  v_inviter_email text;
  v_existing_member_id uuid;
  v_invitation public.business_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT public.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_clean_role NOT IN ('admin', 'employee') THEN
    RAISE EXCEPTION 'INVALID_INVITATION_ROLE' USING ERRCODE = '22023';
  END IF;

  IF v_clean_role = 'admin' AND NOT public.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'OWNER_REQUIRED_FOR_ADMIN' USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.char_length(v_clean_email) < 5
     OR pg_catalog.char_length(v_clean_email) > 254
     OR v_clean_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'INVALID_INVITATION_EMAIL' USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.lower(email)
  INTO v_inviter_email
  FROM auth.users
  WHERE id = v_user_id;

  IF v_inviter_email IS NOT NULL AND v_clean_email = v_inviter_email THEN
    RAISE EXCEPTION 'CANNOT_INVITE_SELF' USING ERRCODE = '22023';
  END IF;

  SELECT bm.id
  INTO v_existing_member_id
  FROM public.business_members bm
  JOIN auth.users au ON au.id = bm.user_id
  WHERE bm.business_id = p_business_id
    AND pg_catalog.lower(au.email) = v_clean_email
  LIMIT 1;

  IF v_existing_member_id IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_BUSINESS_MEMBER';
  END IF;

  -- Expire stale pending invites for this email so a fresh one can be sent
  UPDATE public.business_invitations
  SET status = 'expired'
  WHERE business_id = p_business_id
    AND pg_catalog.lower(email) = v_clean_email
    AND status = 'pending'
    AND expires_at <= pg_catalog.now();

  IF EXISTS (
    SELECT 1
    FROM public.business_invitations
    WHERE business_id = p_business_id
      AND pg_catalog.lower(email) = v_clean_email
      AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'INVITATION_ALREADY_PENDING';
  END IF;

  INSERT INTO public.business_invitations (
    business_id,
    email,
    role,
    invited_by,
    status,
    expires_at
  )
  VALUES (
    p_business_id,
    v_clean_email,
    v_clean_role,
    v_user_id,
    'pending',
    pg_catalog.now() + interval '7 days'
  )
  RETURNING * INTO v_invitation;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_invitation.id,
    'businessId', v_invitation.business_id,
    'email', v_invitation.email,
    'role', v_invitation.role,
    'status', v_invitation.status,
    'expiresAt', v_invitation.expires_at,
    'createdAt', v_invitation.created_at,
    'updatedAt', v_invitation.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.resend_business_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_invitation public.business_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_invitation
  FROM public.business_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND';
  END IF;

  IF NOT public.can_manage_business(v_invitation.business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_invitation.role = 'admin' AND NOT public.is_business_owner(v_invitation.business_id) THEN
    RAISE EXCEPTION 'OWNER_REQUIRED_FOR_ADMIN' USING ERRCODE = '42501';
  END IF;

  IF v_invitation.status NOT IN ('pending', 'expired') THEN
    RAISE EXCEPTION 'INVITATION_NOT_RESENDABLE';
  END IF;

  UPDATE public.business_invitations
  SET
    status = 'pending',
    invited_by = v_user_id,
    expires_at = pg_catalog.now() + interval '7 days',
    updated_at = pg_catalog.now()
  WHERE id = p_invitation_id
  RETURNING * INTO v_invitation;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_invitation.id,
    'businessId', v_invitation.business_id,
    'email', v_invitation.email,
    'role', v_invitation.role,
    'status', v_invitation.status,
    'expiresAt', v_invitation.expires_at,
    'createdAt', v_invitation.created_at,
    'updatedAt', v_invitation.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_business_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_invitation public.business_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_invitation
  FROM public.business_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND';
  END IF;

  IF NOT public.can_manage_business(v_invitation.business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_invitation.role = 'admin' AND NOT public.is_business_owner(v_invitation.business_id) THEN
    RAISE EXCEPTION 'OWNER_REQUIRED_FOR_ADMIN' USING ERRCODE = '42501';
  END IF;

  IF v_invitation.status <> 'pending' THEN
    RAISE EXCEPTION 'INVITATION_NOT_PENDING';
  END IF;

  UPDATE public.business_invitations
  SET
    status = 'cancelled',
    updated_at = pg_catalog.now()
  WHERE id = p_invitation_id
  RETURNING * INTO v_invitation;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_invitation.id,
    'status', v_invitation.status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_pending_invitations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_inv public.business_invitations%ROWTYPE;
  v_accepted_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.lower(email)
  INTO v_user_email
  FROM auth.users
  WHERE id = v_user_id;

  IF v_user_email IS NULL OR pg_catalog.char_length(v_user_email) = 0 THEN
    RETURN pg_catalog.jsonb_build_object('acceptedCount', 0);
  END IF;

  UPDATE public.business_invitations
  SET status = 'expired'
  WHERE pg_catalog.lower(email) = v_user_email
    AND status = 'pending'
    AND expires_at <= pg_catalog.now();

  FOR v_inv IN
    SELECT *
    FROM public.business_invitations
    WHERE pg_catalog.lower(email) = v_user_email
      AND status = 'pending'
      AND expires_at > pg_catalog.now()
    FOR UPDATE
  LOOP
    INSERT INTO public.business_members (business_id, user_id, role)
    VALUES (v_inv.business_id, v_user_id, v_inv.role)
    ON CONFLICT (business_id, user_id) DO NOTHING;

    UPDATE public.business_invitations
    SET
      status = 'accepted',
      accepted_by = v_user_id,
      accepted_at = pg_catalog.now()
    WHERE id = v_inv.id;

    v_accepted_count := v_accepted_count + 1;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object('acceptedCount', v_accepted_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_business_ownership(
  p_business_id uuid,
  p_new_owner_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_target public.business_members%ROWTYPE;
  v_current_owner public.business_members%ROWTYPE;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_current_owner
  FROM public.business_members
  WHERE business_id = p_business_id
    AND user_id = v_caller_id
    AND role = 'owner'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_target
  FROM public.business_members
  WHERE id = p_new_owner_member_id
    AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND';
  END IF;

  IF v_target.user_id = v_caller_id THEN
    RAISE EXCEPTION 'CANNOT_TRANSFER_TO_SELF' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('cuadralo.allow_ownership_transfer', 'on', true);

  -- Promote target first so the business always has at least one owner at every instant
  UPDATE public.business_members
  SET role = 'owner'
  WHERE id = v_target.id;

  UPDATE public.business_members
  SET role = 'admin'
  WHERE id = v_current_owner.id;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'businessId', p_business_id,
    'newOwnerMemberId', v_target.id,
    'newOwnerUserId', v_target.user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_account_deletion_eligibility()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_blocking jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', b.id,
        'name', b.name,
        'otherMembersCount', other_counts.cnt
      )
      ORDER BY b.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_blocking
  FROM public.business_members bm
  JOIN public.businesses b ON b.id = bm.business_id
  JOIN LATERAL (
    SELECT COUNT(*)::integer AS cnt
    FROM public.business_members bm2
    WHERE bm2.business_id = bm.business_id
      AND bm2.user_id <> v_user_id
  ) other_counts ON other_counts.cnt > 0
  WHERE bm.user_id = v_user_id
    AND bm.role = 'owner';

  RETURN pg_catalog.jsonb_build_object(
    'canDelete', pg_catalog.jsonb_array_length(v_blocking) = 0,
    'blockingBusinesses', v_blocking
  );
END;
$$;

-- Server-only helper invoked exclusively by delete-account Edge Function (service_role)
CREATE OR REPLACE FUNCTION private.prepare_account_deletion(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_blocking_count integer := 0;
  v_sole_business_ids uuid[] := '{}'::uuid[];
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  -- Serialize onboarding/deletion locks for this user
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_account_deletion'),
    pg_catalog.hashtext(p_user_id::text)
  );

  SELECT COUNT(*)::integer
  INTO v_blocking_count
  FROM public.business_members bm
  WHERE bm.user_id = p_user_id
    AND bm.role = 'owner'
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm2
      WHERE bm2.business_id = bm.business_id
        AND bm2.user_id <> p_user_id
    );

  IF v_blocking_count > 0 THEN
    RAISE EXCEPTION 'OWNER_HAS_OTHER_MEMBERS';
  END IF;

  -- Businesses where user is the sole owner (zero other members): safe to cascade delete
  SELECT COALESCE(pg_catalog.array_agg(bm.business_id), '{}'::uuid[])
  INTO v_sole_business_ids
  FROM public.business_members bm
  WHERE bm.user_id = p_user_id
    AND bm.role = 'owner'
    AND NOT EXISTS (
      SELECT 1
      FROM public.business_members bm2
      WHERE bm2.business_id = bm.business_id
        AND bm2.user_id <> p_user_id
    );

  IF pg_catalog.cardinality(v_sole_business_ids) > 0 THEN
    DELETE FROM public.businesses
    WHERE id = ANY(v_sole_business_ids);
  END IF;

  -- Remove remaining non-owner memberships cleanly so shared businesses stay intact
  DELETE FROM public.business_members
  WHERE user_id = p_user_id
    AND role <> 'owner';

  -- Clear user's personal profile
  DELETE FROM public.profiles
  WHERE id = p_user_id;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'deletedBusinessIds', v_sole_business_ids
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_business_team(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invite_business_member(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resend_business_invitation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_business_invitation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_pending_invitations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_business_ownership(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_account_deletion_eligibility() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.prepare_account_deletion(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.list_business_team(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invite_business_member(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resend_business_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_business_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_pending_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_business_ownership(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_account_deletion_eligibility() TO authenticated;

-- 6. Storage Bucket & Policies for User Avatars and Business Logos (account-assets)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'account-assets',
  'account-assets',
  true,
  4194304,
  ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.storage_account_asset_write_allowed(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_parts text[];
  v_scope text;
  v_target text;
BEGIN
  IF v_uid IS NULL OR object_name IS NULL THEN
    RETURN false;
  END IF;

  v_parts := storage.foldername(object_name);
  v_scope := v_parts[1];
  v_target := v_parts[2];

  IF v_scope = 'users' AND v_target = v_uid::text THEN
    RETURN true;
  END IF;

  IF v_scope = 'businesses'
     AND v_target IS NOT NULL
     AND v_target ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN public.is_business_owner(v_target::uuid);
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.storage_account_asset_write_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_account_asset_write_allowed(text) TO authenticated;

DROP POLICY IF EXISTS cuadralo_account_assets_select ON storage.objects;
CREATE POLICY cuadralo_account_assets_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'account-assets');

DROP POLICY IF EXISTS cuadralo_account_assets_insert ON storage.objects;
CREATE POLICY cuadralo_account_assets_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'account-assets'
    AND public.storage_account_asset_write_allowed(name)
  );

DROP POLICY IF EXISTS cuadralo_account_assets_update ON storage.objects;
CREATE POLICY cuadralo_account_assets_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'account-assets'
    AND public.storage_account_asset_write_allowed(name)
  )
  WITH CHECK (
    bucket_id = 'account-assets'
    AND public.storage_account_asset_write_allowed(name)
  );

DROP POLICY IF EXISTS cuadralo_account_assets_delete ON storage.objects;
CREATE POLICY cuadralo_account_assets_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'account-assets'
    AND public.storage_account_asset_write_allowed(name)
  );
