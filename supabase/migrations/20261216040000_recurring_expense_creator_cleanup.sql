ALTER TABLE public.recurring_expenses
  ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE public.recurring_expenses
  DROP CONSTRAINT IF EXISTS recurring_expenses_created_by_fkey;
ALTER TABLE public.recurring_expenses
  ADD CONSTRAINT recurring_expenses_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
