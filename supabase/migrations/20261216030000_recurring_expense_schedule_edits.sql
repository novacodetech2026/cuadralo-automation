DROP TRIGGER IF EXISTS recurring_expenses_resume_on_change ON public.recurring_expenses;
CREATE TRIGGER recurring_expenses_resume_on_change
  BEFORE UPDATE OF status, frequency, start_date ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION private.recurring_expenses_resume_trigger();
