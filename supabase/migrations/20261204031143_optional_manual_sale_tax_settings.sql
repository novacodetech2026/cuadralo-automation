ALTER TABLE public.businesses
 ADD COLUMN IF NOT EXISTS tax_enabled boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS tax_name text NOT NULL DEFAULT 'ITBIS' CHECK (char_length(trim(tax_name)) BETWEEN 1 AND 40),
 ADD COLUMN IF NOT EXISTS tax_rate numeric(7,4) NOT NULL DEFAULT 18 CHECK (tax_rate BETWEEN 0 AND 100),
 ADD COLUMN IF NOT EXISTS tax_inclusive boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS discounts_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.sales
 ADD COLUMN IF NOT EXISTS tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
 ADD COLUMN IF NOT EXISTS tax_rate numeric(7,4) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
 ADD COLUMN IF NOT EXISTS tax_name text,
 ADD COLUMN IF NOT EXISTS tax_inclusive boolean NOT NULL DEFAULT false;
