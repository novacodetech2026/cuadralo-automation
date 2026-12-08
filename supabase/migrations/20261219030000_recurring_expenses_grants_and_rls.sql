-- ============================================================================
-- Fix 42501 permission denied on public.recurring_expenses
-- Incremental, idempotent migration (preserves all historical migrations).
--
-- Root cause:
--   20261216010000_recurring_expenses.sql created public.recurring_expenses
--   with RLS enabled but omitted explicit table-level GRANTs for role
--   `authenticated`, causing PostgreSQL 42501 (permission denied for table
--   recurring_expenses) even for authorized business owners and admins.
--
-- Safeguards:
--   - Revokes all privileges from PUBLIC, anon, and authenticated first, then
--     grants least-privilege SELECT, INSERT, UPDATE, DELETE strictly to
--     authenticated (no TRUNCATE, TRIGGER, or REFERENCES).
--   - Uses private.can_manage_business(business_id) across all 4 RLS policies
--     so employees and cross-tenant users remain strictly blocked at the DB layer.
-- ============================================================================

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_business(uuid) TO authenticated;

REVOKE ALL ON TABLE public.recurring_expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.recurring_expenses TO authenticated;

ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recurring_expenses_select_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_select_manager ON public.recurring_expenses
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS recurring_expenses_insert_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_insert_manager ON public.recurring_expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND created_by = (SELECT auth.uid())
    AND private.can_manage_business(business_id)
  );

DROP POLICY IF EXISTS recurring_expenses_update_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_update_manager ON public.recurring_expenses
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));

DROP POLICY IF EXISTS recurring_expenses_delete_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_delete_manager ON public.recurring_expenses
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND private.can_manage_business(business_id));
