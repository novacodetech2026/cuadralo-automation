-- ============================================================================
-- Cuadralo Fase 3A — Core Multi-Tenant Schema, Indexes, Triggers & RLS
-- Incremental & idempotent migration (safe on existing databases).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Profiles (linked 1:1 to auth.users; email stays in Supabase Auth)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  avatar_url text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Multi-tenant Businesses & Memberships
CREATE TABLE IF NOT EXISTS public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  logo_url text NULL,
  currency text NOT NULL DEFAULT 'DOP' CHECK (char_length(trim(currency)) > 0),
  timezone text NOT NULL DEFAULT 'America/Santo_Domingo' CHECK (char_length(trim(timezone)) > 0),
  country text NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.business_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'employee')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_members_unique_member UNIQUE (business_id, user_id)
);

-- 4. Products
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  price numeric NOT NULL CHECK (price >= 0),
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock integer NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  unit text NULL,
  category text NULL,
  image_url text NULL,
  image_storage_path text NULL,
  barcode text NULL,
  cost_price numeric NULL CHECK (cost_price IS NULL OR cost_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Sales & Historical Sale Items
CREATE TABLE IF NOT EXISTS public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  total numeric NOT NULL CHECK (total >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('Efectivo', 'Transferencia', 'Tarjeta')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NULL REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL CHECK (char_length(trim(product_name)) > 0),
  unit text NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price >= 0),
  line_total numeric NOT NULL CHECK (line_total >= 0)
);

-- 6. Expenses
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (char_length(trim(description)) > 0),
  amount numeric NOT NULL CHECK (amount > 0),
  category text NOT NULL CHECK (
    category IN (
      'compras',
      'servicios',
      'transporte',
      'alquiler',
      'nomina',
      'impuestos',
      'marketing',
      'otros'
    )
  ),
  date date NOT NULL,
  note text NULL,
  receipt_image_url text NULL,
  receipt_storage_path text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Inventory Movements (Append-only Audit Log)
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('add', 'remove')),
  quantity integer NOT NULL CHECK (quantity > 0),
  previous_stock integer NOT NULL CHECK (previous_stock >= 0),
  new_stock integer NOT NULL CHECK (new_stock >= 0),
  reason text NOT NULL,
  source text NOT NULL CHECK (
    source IN ('sale', 'manual_adjustment', 'purchase', 'return', 'ai', 'import')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('low_stock', 'out_of_stock', 'sale_completed', 'system')),
  title text NOT NULL,
  message text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Updated-at Triggers & Profile Auto-Creation Trigger
-- ============================================================================

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_businesses_updated_at ON public.businesses;
CREATE TRIGGER trg_businesses_updated_at
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''), split_part(COALESCE(NEW.email, ''), '@', 1)),
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- PostgreSQL Indexes Aligned With Real Application Queries
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_business_members_user_business
  ON public.business_members (user_id, business_id);

CREATE INDEX IF NOT EXISTS idx_products_business_created
  ON public.products (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_business_created
  ON public.sales (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sale_items_business_sale
  ON public.sale_items (business_id, sale_id);

CREATE INDEX IF NOT EXISTS idx_expenses_business_date
  ON public.expenses (business_id, date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_business_product_created
  ON public.inventory_movements (business_id, product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_business_created
  ON public.notifications (business_id, created_at DESC);

-- ============================================================================
-- Multi-Tenant RLS Security Helpers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_business_member(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_business(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = auth.uid()
        AND bm.role IN ('owner', 'admin')
    );
$$;

REVOKE ALL ON FUNCTION public.is_business_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_business(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_business_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_business(uuid) TO authenticated;

-- ============================================================================
-- Row Level Security (RLS) Enabled & Enforced on ALL Operational Tables
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (id = auth.uid());

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Businesses
DROP POLICY IF EXISTS businesses_select_member ON public.businesses;
CREATE POLICY businesses_select_member ON public.businesses
  FOR SELECT USING (public.is_business_member(id));

DROP POLICY IF EXISTS businesses_insert_creator ON public.businesses;
CREATE POLICY businesses_insert_creator ON public.businesses
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND created_by = auth.uid());

DROP POLICY IF EXISTS businesses_update_manager ON public.businesses;
CREATE POLICY businesses_update_manager ON public.businesses
  FOR UPDATE USING (public.can_manage_business(id))
  WITH CHECK (public.can_manage_business(id));

DROP POLICY IF EXISTS businesses_delete_owner ON public.businesses;
CREATE POLICY businesses_delete_owner ON public.businesses
  FOR DELETE USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = id
        AND bm.user_id = auth.uid()
        AND bm.role = 'owner'
    )
  );

-- Business Members
DROP POLICY IF EXISTS business_members_select_member ON public.business_members;
CREATE POLICY business_members_select_member ON public.business_members
  FOR SELECT USING (user_id = auth.uid() OR public.is_business_member(business_id));

DROP POLICY IF EXISTS business_members_insert_manager ON public.business_members;
CREATE POLICY business_members_insert_manager ON public.business_members
  FOR INSERT WITH CHECK (public.can_manage_business(business_id));

DROP POLICY IF EXISTS business_members_update_manager ON public.business_members;
CREATE POLICY business_members_update_manager ON public.business_members
  FOR UPDATE USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

DROP POLICY IF EXISTS business_members_delete_manager ON public.business_members;
CREATE POLICY business_members_delete_manager ON public.business_members
  FOR DELETE USING (public.can_manage_business(business_id));

-- Products (members can operate catalog; stock changes use atomic RPCs)
DROP POLICY IF EXISTS products_select_member ON public.products;
CREATE POLICY products_select_member ON public.products
  FOR SELECT USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS products_insert_member ON public.products;
CREATE POLICY products_insert_member ON public.products
  FOR INSERT WITH CHECK (public.is_business_member(business_id));

DROP POLICY IF EXISTS products_update_member ON public.products;
CREATE POLICY products_update_member ON public.products
  FOR UPDATE USING (public.is_business_member(business_id))
  WITH CHECK (public.is_business_member(business_id));

DROP POLICY IF EXISTS products_delete_manager ON public.products;
CREATE POLICY products_delete_manager ON public.products
  FOR DELETE USING (public.can_manage_business(business_id));

-- Sales & Sale Items (Read-only via PostgREST; created atomically via complete_sale RPC)
DROP POLICY IF EXISTS sales_select_member ON public.sales;
CREATE POLICY sales_select_member ON public.sales
  FOR SELECT USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS sale_items_select_member ON public.sale_items;
CREATE POLICY sale_items_select_member ON public.sale_items
  FOR SELECT USING (public.is_business_member(business_id));

-- Expenses
DROP POLICY IF EXISTS expenses_select_member ON public.expenses;
CREATE POLICY expenses_select_member ON public.expenses
  FOR SELECT USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS expenses_insert_member ON public.expenses;
CREATE POLICY expenses_insert_member ON public.expenses
  FOR INSERT WITH CHECK (public.is_business_member(business_id));

DROP POLICY IF EXISTS expenses_update_member ON public.expenses;
CREATE POLICY expenses_update_member ON public.expenses
  FOR UPDATE USING (public.is_business_member(business_id))
  WITH CHECK (public.is_business_member(business_id));

DROP POLICY IF EXISTS expenses_delete_member ON public.expenses;
CREATE POLICY expenses_delete_member ON public.expenses
  FOR DELETE USING (public.is_business_member(business_id));

-- Inventory Movements (Append-only audit log: SELECT for members; written strictly via RPCs)
DROP POLICY IF EXISTS inventory_movements_select_member ON public.inventory_movements;
CREATE POLICY inventory_movements_select_member ON public.inventory_movements
  FOR SELECT USING (public.is_business_member(business_id));

-- Notifications
DROP POLICY IF EXISTS notifications_select_member ON public.notifications;
CREATE POLICY notifications_select_member ON public.notifications
  FOR SELECT USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS notifications_update_member ON public.notifications;
CREATE POLICY notifications_update_member ON public.notifications
  FOR UPDATE USING (public.is_business_member(business_id))
  WITH CHECK (public.is_business_member(business_id));
