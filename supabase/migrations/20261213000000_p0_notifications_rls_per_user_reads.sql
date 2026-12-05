-- ============================================================================
-- Cuadralo — FASE 1 (P0): Notification Security Hardening, Role-Based RLS,
-- Independent Per-User Read State (`notification_reads`), Exact Server-Side
-- Unread Counter, and Realtime Isolation.
--
-- Incremental, non-destructive, and idempotent migration.
-- Preserves all historical rows in `public.notifications`.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

-- 1. Ensure private RBAC helpers exist with strict search_path
CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = (SELECT auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND bm.role IN ('owner', 'admin')
    );
$$;

CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND bm.role = 'owner'
    );
$$;

-- Default-deny role visibility helper for notifications:
-- - owner / admin: full access to business notifications (operational + financial + system)
-- - employee: strictly limited to operational stock alerts (`low_stock`, `out_of_stock`);
--             NEVER `sale_completed`, `system`, or any future financial/admin notification type.
-- - non-member / anon: denied.
CREATE OR REPLACE FUNCTION private.can_view_notification(
  p_business_id uuid,
  p_type text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND p_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = p_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND (
          bm.role IN ('owner', 'admin')
          OR (
            bm.role = 'employee'
            AND p_type IN ('low_stock', 'out_of_stock')
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION private.is_business_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_manage_business(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_business_owner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_view_notification(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_business_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_business(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_view_notification(uuid, text) TO authenticated;

-- 2. Add composite unique key on public.notifications (id, business_id)
--    so notification_reads enforces tenant consistency at the FK level.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'notifications_id_business_id_key'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_id_business_id_key UNIQUE (id, business_id);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_notifications_business_type_created
  ON public.notifications (business_id, type, created_at DESC, id DESC);

-- 3. Create independent per-user read state table
CREATE TABLE IF NOT EXISTS public.notification_reads (
  notification_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (notification_id, user_id),
  CONSTRAINT notification_reads_notification_tenant_fkey
    FOREIGN KEY (notification_id, business_id)
    REFERENCES public.notifications (id, business_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_user_business
  ON public.notification_reads (user_id, business_id, notification_id);

CREATE INDEX IF NOT EXISTS idx_notification_reads_business_notification
  ON public.notification_reads (business_id, notification_id);

-- 4. Backfill legacy shared `notifications.read = true` rows safely & idempotently
--    ONLY for current business members authorized to view each notification.
--    `public.notifications.read` column is preserved for backward compatibility / safe rollback,
--    but `public.notification_reads` is now the authoritative source of per-user read state.
INSERT INTO public.notification_reads (notification_id, business_id, user_id, read_at)
SELECT
  n.id,
  n.business_id,
  bm.user_id,
  n.created_at
FROM public.notifications n
JOIN public.business_members bm
  ON bm.business_id = n.business_id
WHERE n.read = true
  AND (
    bm.role IN ('owner', 'admin')
    OR (
      bm.role = 'employee'
      AND n.type IN ('low_stock', 'out_of_stock')
    )
  )
ON CONFLICT (notification_id, user_id) DO NOTHING;

-- 5. Harden privileges & RLS on `public.notifications`
--    Eliminates direct UPDATE/INSERT/DELETE/TRUNCATE by authenticated users and
--    replaces permissive member SELECT with strict role-scoped SELECT.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.notifications TO authenticated;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notifications'
  LOOP
    EXECUTE pg_catalog.format(
      'DROP POLICY IF EXISTS %I ON public.notifications;',
      pol.policyname
    );
  END LOOP;
END;
$$;

CREATE POLICY notifications_select_authorized
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (private.can_view_notification(business_id, type));

-- 6. Harden privileges & RLS on `public.notification_reads`
--    Users can only SELECT their own read rows; all mutations go through validated RPCs.
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notification_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.notification_reads TO authenticated;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notification_reads'
  LOOP
    EXECUTE pg_catalog.format(
      'DROP POLICY IF EXISTS %I ON public.notification_reads;',
      pol.policyname
    );
  END LOOP;
END;
$$;

CREATE POLICY notification_reads_select_own
  ON public.notification_reads
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.is_business_member(business_id)
  );

-- 7. Secure RPC: list authorized notifications with caller-specific read state
CREATE OR REPLACE FUNCTION public.get_user_notifications(
  p_business_id uuid,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  user_id uuid,
  type text,
  title text,
  message text,
  read boolean,
  read_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    n.id,
    n.business_id,
    n.user_id,
    n.type,
    n.title,
    n.message,
    (nr.notification_id IS NOT NULL) AS read,
    nr.read_at,
    n.created_at
  FROM public.notifications n
  LEFT JOIN public.notification_reads nr
    ON nr.notification_id = n.id
   AND nr.user_id = v_user_id
  WHERE n.business_id = p_business_id
    AND private.can_view_notification(n.business_id, n.type)
  ORDER BY n.created_at DESC, n.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

-- 8. Secure RPC: exact server-side unread count (no 100-row cap)
CREATE OR REPLACE FUNCTION public.get_unread_notifications_count(
  p_business_id uuid
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*)::integer
  INTO v_count
  FROM public.notifications n
  LEFT JOIN public.notification_reads nr
    ON nr.notification_id = n.id
   AND nr.user_id = v_user_id
  WHERE n.business_id = p_business_id
    AND private.can_view_notification(n.business_id, n.type)
    AND nr.notification_id IS NULL;

  RETURN COALESCE(v_count, 0);
END;
$$;

-- 9. Secure RPC: idempotently mark a single authorized notification as read for auth.uid()
CREATE OR REPLACE FUNCTION public.mark_notification_read(
  p_business_id uuid,
  p_notification_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_notification_type text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_NOTIFICATION_ID' USING ERRCODE = '22023';
  END IF;

  SELECT n.type
  INTO v_notification_type
  FROM public.notifications n
  WHERE n.id = p_notification_id
    AND n.business_id = p_business_id
    AND private.can_view_notification(n.business_id, n.type);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOTIFICATION_NOT_FOUND_OR_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.notification_reads (notification_id, business_id, user_id, read_at)
  VALUES (p_notification_id, p_business_id, v_user_id, pg_catalog.now())
  ON CONFLICT (notification_id, user_id) DO NOTHING;

  RETURN true;
END;
$$;

-- 10. Secure RPC: idempotently mark all visible notifications as read for auth.uid()
CREATE OR REPLACE FUNCTION public.mark_all_notifications_read(
  p_business_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_marked_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  WITH inserted AS (
    INSERT INTO public.notification_reads (notification_id, business_id, user_id, read_at)
    SELECT
      n.id,
      n.business_id,
      v_user_id,
      pg_catalog.now()
    FROM public.notifications n
    WHERE n.business_id = p_business_id
      AND private.can_view_notification(n.business_id, n.type)
      AND NOT EXISTS (
        SELECT 1
        FROM public.notification_reads nr
        WHERE nr.notification_id = n.id
          AND nr.user_id = v_user_id
      )
    ON CONFLICT (notification_id, user_id) DO NOTHING
    RETURNING 1
  )
  SELECT pg_catalog.count(*)::integer
  INTO v_marked_count
  FROM inserted;

  RETURN COALESCE(v_marked_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_notifications(uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_unread_notifications_count(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_notification_read(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_all_notifications_read(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_user_notifications(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_unread_notifications_count(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read(uuid) TO authenticated;

-- 11. Realtime publication: keep `public.notifications` (now protected by
--     `notifications_select_authorized`) and add `public.notification_reads`
--     (protected by `notification_reads_select_own`).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'notification_reads'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notification_reads;
    END IF;
  END IF;
END;
$$;
