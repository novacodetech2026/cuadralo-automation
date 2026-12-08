CREATE TABLE IF NOT EXISTS public.recurring_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  amount numeric NOT NULL CHECK (amount > 0),
  category text NOT NULL CHECK (category IN ('compras','servicios','transporte','alquiler','nomina','impuestos','marketing','otros')),
  note text,
  frequency text NOT NULL CHECK (frequency IN ('daily','weekly','biweekly','monthly','quarterly','yearly')),
  start_date date NOT NULL,
  end_date date,
  next_run_date date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled','completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recurring_expenses_valid_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_recurring_expenses_due
  ON public.recurring_expenses (next_run_date, business_id)
  WHERE status = 'active';

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS recurring_expense_id uuid
    REFERENCES public.recurring_expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recurrence_date date;

CREATE UNIQUE INDEX IF NOT EXISTS expenses_recurring_occurrence_unique
  ON public.expenses (recurring_expense_id, recurrence_date)
  WHERE recurring_expense_id IS NOT NULL;

ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS recurring_expenses_select_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_select_manager ON public.recurring_expenses
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));
DROP POLICY IF EXISTS recurring_expenses_insert_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_insert_manager ON public.recurring_expenses
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND created_by = (SELECT auth.uid()) AND public.can_manage_business(business_id));
DROP POLICY IF EXISTS recurring_expenses_update_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_update_manager ON public.recurring_expenses
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));
DROP POLICY IF EXISTS recurring_expenses_delete_manager ON public.recurring_expenses;
CREATE POLICY recurring_expenses_delete_manager ON public.recurring_expenses
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(business_id));

CREATE OR REPLACE FUNCTION private.process_recurring_expense(p_recurring_expense_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rule public.recurring_expenses%ROWTYPE;
  v_local_today date;
  v_inserted integer := 0;
  v_count integer := 0;
  v_next date;
BEGIN
  SELECT * INTO v_rule
  FROM public.recurring_expenses
  WHERE id = p_recurring_expense_id
  FOR UPDATE;

  IF NOT FOUND OR v_rule.status <> 'active' THEN
    RETURN 0;
  END IF;

  SELECT (pg_catalog.now() AT TIME ZONE COALESCE(NULLIF(b.timezone, ''), 'UTC'))::date
  INTO v_local_today
  FROM public.businesses b
  WHERE b.id = v_rule.business_id;
  IF v_local_today IS NULL THEN RETURN 0; END IF;

  IF v_rule.end_date IS NOT NULL AND v_rule.next_run_date > v_rule.end_date THEN
    UPDATE public.recurring_expenses
    SET status = 'completed', updated_at = pg_catalog.now()
    WHERE id = v_rule.id;
    RETURN 0;
  END IF;

  WHILE v_rule.next_run_date <= v_local_today
    AND (v_rule.end_date IS NULL OR v_rule.next_run_date <= v_rule.end_date)
  LOOP
    INSERT INTO public.expenses (
      business_id, description, amount, category, date, note,
      recurring_expense_id, recurrence_date
    ) VALUES (
      v_rule.business_id, v_rule.description, v_rule.amount, v_rule.category,
      v_rule.next_run_date, v_rule.note, v_rule.id, v_rule.next_run_date
    )
    ON CONFLICT (recurring_expense_id, recurrence_date)
      WHERE recurring_expense_id IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    v_count := v_count + v_inserted;

    v_next := CASE v_rule.frequency
      WHEN 'daily' THEN v_rule.next_run_date + 1
      WHEN 'weekly' THEN v_rule.next_run_date + 7
      WHEN 'biweekly' THEN v_rule.next_run_date + 14
      WHEN 'monthly' THEN (v_rule.next_run_date + interval '1 month')::date
      WHEN 'quarterly' THEN (v_rule.next_run_date + interval '3 months')::date
      WHEN 'yearly' THEN (v_rule.next_run_date + interval '1 year')::date
    END;

    UPDATE public.recurring_expenses
    SET next_run_date = v_next,
        status = CASE WHEN end_date IS NOT NULL AND v_next > end_date THEN 'completed' ELSE 'active' END,
        updated_at = pg_catalog.now()
    WHERE id = v_rule.id;
    v_rule.next_run_date := v_next;
    IF v_rule.end_date IS NOT NULL AND v_next > v_rule.end_date THEN
      v_rule.status := 'completed';
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION private.process_recurring_expense(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.process_due_recurring_expenses()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_total integer := 0;
BEGIN
  FOR v_id IN
    SELECT re.id
    FROM public.recurring_expenses re
    JOIN public.businesses b ON b.id = re.business_id
    WHERE re.status = 'active'
      AND re.next_run_date <= (pg_catalog.now() AT TIME ZONE COALESCE(NULLIF(b.timezone, ''), 'UTC'))::date
      AND (re.end_date IS NULL OR re.next_run_date <= re.end_date)
    ORDER BY re.next_run_date, re.id
  LOOP
    v_total := v_total + private.process_recurring_expense(v_id);
  END LOOP;
  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION private.process_due_recurring_expenses() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.recurring_expenses_resume_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.frequency IS DISTINCT FROM OLD.frequency OR NEW.start_date IS DISTINCT FROM OLD.start_date) THEN
    NEW.next_run_date := GREATEST(NEW.start_date,
      (pg_catalog.now() AT TIME ZONE COALESCE(NULLIF((SELECT b.timezone FROM public.businesses b WHERE b.id = NEW.business_id), ''), 'UTC'))::date);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'paused' AND NEW.status = 'active' THEN
    NEW.next_run_date := GREATEST(NEW.next_run_date,
      (pg_catalog.now() AT TIME ZONE COALESCE(NULLIF((SELECT b.timezone FROM public.businesses b WHERE b.id = NEW.business_id), ''), 'UTC'))::date);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.recurring_expenses_process_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'active' THEN PERFORM private.process_recurring_expense(NEW.id); END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.recurring_expenses_resume_trigger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.recurring_expenses_process_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS recurring_expenses_resume_on_change ON public.recurring_expenses;
CREATE TRIGGER recurring_expenses_resume_on_change
  BEFORE UPDATE OF status, frequency, start_date ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION private.recurring_expenses_resume_trigger();

DROP TRIGGER IF EXISTS recurring_expenses_process_on_change ON public.recurring_expenses;
CREATE TRIGGER recurring_expenses_process_on_change
  AFTER INSERT OR UPDATE OF status, frequency, start_date, end_date, amount, description, category, note
  ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION private.recurring_expenses_process_trigger();

DO $recurring_cron$
DECLARE v_job_id bigint;
BEGIN
  -- Unit-test databases may not install pg_cron; production Supabase does.
  IF pg_catalog.to_regclass('cron.job') IS NOT NULL THEN
    SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'cuadralo-recurring-expenses';
    IF v_job_id IS NOT NULL THEN PERFORM cron.unschedule(v_job_id); END IF;
    PERFORM cron.schedule(
      'cuadralo-recurring-expenses',
      '*/15 * * * *',
      'select private.process_due_recurring_expenses();'
    );
  END IF;
END;
$recurring_cron$;
