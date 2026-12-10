-- Restore the business default payment preference expected by the current app.
-- Nullable by design: existing businesses keep no preset until an owner chooses one.
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS default_payment_method text
  CHECK (default_payment_method IN ('Efectivo', 'Transferencia', 'Tarjeta'));
