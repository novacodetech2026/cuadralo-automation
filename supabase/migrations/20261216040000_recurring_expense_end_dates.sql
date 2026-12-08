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
  IF NOT FOUND OR v_rule.status <> 'active' THEN RETURN 0; END IF;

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
