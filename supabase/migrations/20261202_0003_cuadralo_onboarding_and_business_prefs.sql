-- ============================================================================
-- Cuadralo — Onboarding Progress, Business Preferences, Security & RLS Hardening
-- Incremental & idempotent migration (safe to run on existing databases).
-- Requires 0001 and 0002 to have been applied beforehand.
-- ============================================================================

-- 1. Extend public.profiles with persistent onboarding & dashboard checklist state
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_step integer NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'profiles_onboarding_step_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_onboarding_step_check
      CHECK (onboarding_step BETWEEN 1 AND 5);
  END IF;
END;
$$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_data jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_steps_dismissed boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_steps_explored_ai boolean NOT NULL DEFAULT false;

-- 2. Extend public.businesses with business_type, focus_areas & unique onboarding owner guard
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS business_type text NULL;

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS focus_areas text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS onboarding_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_businesses_unique_onboarding_user
  ON public.businesses (onboarding_user_id)
  WHERE onboarding_user_id IS NOT NULL;

-- 3. Backfill existing users & their primary onboarding business idempotently
UPDATE public.profiles p
SET
  onboarding_completed = true,
  onboarding_step = 5,
  first_steps_dismissed = CASE
    WHEN EXISTS (
      SELECT 1
      FROM public.business_members bm
      LEFT JOIN public.products pr ON pr.business_id = bm.business_id
      LEFT JOIN public.sales sa ON sa.business_id = bm.business_id
      WHERE bm.user_id = p.id
        AND (pr.id IS NOT NULL OR sa.id IS NOT NULL)
    ) THEN true
    ELSE p.first_steps_dismissed
  END
WHERE p.onboarding_completed = false
  AND EXISTS (
    SELECT 1
    FROM public.business_members bm
    WHERE bm.user_id = p.id
  );

DO $$
BEGIN
  PERFORM pg_catalog.set_config('cuadralo.allow_onboarding_link', 'on', true);

  UPDATE public.businesses b
  SET onboarding_user_id = first_owner.user_id
  FROM (
    SELECT DISTINCT ON (bm.user_id)
      bm.business_id,
      bm.user_id
    FROM public.business_members bm
    WHERE bm.role = 'owner'
    ORDER BY bm.user_id, bm.created_at ASC, bm.business_id ASC
  ) AS first_owner
  WHERE b.id = first_owner.business_id
    AND b.onboarding_user_id IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.businesses existing_b
      WHERE existing_b.onboarding_user_id = first_owner.user_id
    );
END;
$$;

-- 4. Harden trigger helpers with safe search_path & explicit schema references
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_immutable_business_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'IMMUTABLE_BUSINESS_ID';
  END IF;

  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'IMMUTABLE_CREATED_BY';
  END IF;

  IF NEW.onboarding_user_id IS DISTINCT FROM OLD.onboarding_user_id
     AND COALESCE(pg_catalog.current_setting('cuadralo.allow_onboarding_link', true), '') <> 'on' THEN
    RAISE EXCEPTION 'IMMUTABLE_ONBOARDING_OWNER';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_businesses_immutable_fields ON public.businesses;
CREATE TRIGGER trg_businesses_immutable_fields
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_business_fields();

CREATE OR REPLACE FUNCTION public.guard_business_members_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.business_id IS DISTINCT FROM OLD.business_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'IMMUTABLE_MEMBERSHIP_FIELDS';
    END IF;

    IF OLD.role = 'owner' AND NEW.role <> 'owner' THEN
      IF v_caller_id IS NOT NULL AND v_caller_id = OLD.user_id THEN
        RAISE EXCEPTION 'CANNOT_SELF_DEMOTE_OWNER';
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

DROP TRIGGER IF EXISTS trg_business_members_guard ON public.business_members;
CREATE TRIGGER trg_business_members_guard
  BEFORE UPDATE OR DELETE ON public.business_members
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_members_changes();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    display_name,
    avatar_url,
    onboarding_step,
    onboarding_completed,
    onboarding_data,
    first_steps_dismissed,
    first_steps_explored_ai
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
    false
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 5. Harden ALL SECURITY DEFINER helpers and RPCs with explicit schemas & pg_catalog, pg_temp search_path
CREATE OR REPLACE FUNCTION public.is_business_owner(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = auth.uid()
        AND bm.role = 'owner'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_business_member(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND target_business_id IS NOT NULL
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
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = auth.uid()
        AND bm.role IN ('owner', 'admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.storage_path_belongs_to_member(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_prefix text;
  v_business_id uuid;
BEGIN
  IF auth.uid() IS NULL OR object_name IS NULL THEN
    RETURN false;
  END IF;

  v_prefix := (storage.foldername(object_name))[1];
  IF v_prefix IS NULL OR v_prefix !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN false;
  END IF;

  v_business_id := v_prefix::uuid;
  RETURN public.is_business_member(v_business_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_business_with_owner(
  p_name text,
  p_currency text DEFAULT 'DOP',
  p_timezone text DEFAULT 'America/Santo_Domingo',
  p_country text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_name text := pg_catalog.btrim(COALESCE(p_name, ''));
  v_business public.businesses%ROWTYPE;
  v_membership public.business_members%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF pg_catalog.char_length(v_clean_name) = 0 OR pg_catalog.char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_BUSINESS_NAME';
  END IF;

  INSERT INTO public.businesses (name, currency, timezone, country, created_by)
  VALUES (
    v_clean_name,
    pg_catalog.upper(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_currency, '')), ''), 'DOP')),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_timezone, '')), ''), 'America/Santo_Domingo'),
    NULLIF(pg_catalog.btrim(COALESCE(p_country, '')), ''),
    v_user_id
  )
  RETURNING * INTO v_business;

  INSERT INTO public.business_members (business_id, user_id, role)
  VALUES (v_business.id, v_user_id, 'owner')
  RETURNING * INTO v_membership;

  RETURN pg_catalog.jsonb_build_object(
    'business', pg_catalog.to_jsonb(v_business),
    'membership', pg_catalog.to_jsonb(v_membership)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_product_with_initial_stock(
  p_business_id uuid,
  p_name text DEFAULT '',
  p_price numeric DEFAULT 0,
  p_stock integer DEFAULT 0,
  p_min_stock integer DEFAULT 0,
  p_unit text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_image_url text DEFAULT NULL,
  p_image_storage_path text DEFAULT NULL,
  p_barcode text DEFAULT NULL,
  p_cost_price numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_name text := pg_catalog.btrim(COALESCE(p_name, ''));
  v_product public.products%ROWTYPE;
  v_movement public.inventory_movements%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT public.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
  END IF;

  IF pg_catalog.char_length(v_clean_name) = 0 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_NAME';
  END IF;

  IF p_price < 0 OR p_stock < 0 OR p_min_stock < 0 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_NUMBERS';
  END IF;

  INSERT INTO public.products (
    business_id,
    name,
    price,
    stock,
    min_stock,
    unit,
    category,
    image_url,
    image_storage_path,
    barcode,
    cost_price
  )
  VALUES (
    p_business_id,
    v_clean_name,
    p_price,
    p_stock,
    p_min_stock,
    NULLIF(pg_catalog.btrim(COALESCE(p_unit, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_category, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_image_url, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_image_storage_path, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_barcode, '')), ''),
    p_cost_price
  )
  RETURNING * INTO v_product;

  IF v_product.stock > 0 THEN
    INSERT INTO public.inventory_movements (
      business_id,
      product_id,
      type,
      quantity,
      previous_stock,
      new_stock,
      reason,
      source
    )
    VALUES (
      p_business_id,
      v_product.id,
      'add',
      v_product.stock,
      0,
      v_product.stock,
      'Stock inicial',
      'manual_adjustment'
    )
    RETURNING * INTO v_movement;
  END IF;

  IF v_product.stock <= v_product.min_stock THEN
    INSERT INTO public.notifications (business_id, user_id, type, title, message)
    VALUES (
      p_business_id,
      v_user_id,
      CASE WHEN v_product.stock = 0 THEN 'out_of_stock' ELSE 'low_stock' END,
      CASE WHEN v_product.stock = 0 THEN 'Producto agotado' ELSE 'Stock bajo' END,
      CASE
        WHEN v_product.stock = 0 THEN v_product.name || ' fue creado sin unidades disponibles.'
        ELSE v_product.name || ' tiene solamente ' || v_product.stock || CASE WHEN v_product.stock = 1 THEN ' unidad.' ELSE ' unidades.' END
      END
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'product', pg_catalog.to_jsonb(v_product),
    'movement', CASE WHEN v_movement.id IS NOT NULL THEN pg_catalog.to_jsonb(v_movement) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_sale(
  p_business_id uuid,
  p_payment_method text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_sale public.sales%ROWTYPE;
  v_total numeric := 0;
  v_line_total numeric;
  v_new_stock integer;
  v_sale_items jsonb := '[]'::jsonb;
  v_item_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT public.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
  END IF;

  IF p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  INSERT INTO public.sales (business_id, total, payment_method)
  VALUES (p_business_id, 0, p_payment_method)
  RETURNING * INTO v_sale;

  FOR v_item IN
    SELECT
      (elem ->> 'productId')::uuid AS product_id,
      pg_catalog.sum((elem ->> 'quantity')::integer)::integer AS qty
    FROM pg_catalog.jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'productId')::uuid
    ORDER BY (elem ->> 'productId')::uuid ASC
  LOOP
    IF v_item.qty IS NULL OR v_item.qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    SELECT *
    INTO v_product
    FROM public.products p
    WHERE p.id = v_item.product_id
      AND p.business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', v_item.product_id;
    END IF;

    IF v_product.stock < v_item.qty THEN
      IF v_product.stock <= 0 THEN
        RAISE EXCEPTION 'OUT_OF_STOCK:%', v_product.name;
      ELSE
        RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', v_product.name, v_product.stock;
      END IF;
    END IF;

    v_line_total := pg_catalog.round(v_product.price * v_item.qty, 2);
    v_total := v_total + v_line_total;
    v_item_count := v_item_count + v_item.qty;
    v_new_stock := v_product.stock - v_item.qty;

    INSERT INTO public.sale_items (
      sale_id,
      business_id,
      product_id,
      product_name,
      unit,
      quantity,
      unit_price,
      line_total
    )
    VALUES (
      v_sale.id,
      p_business_id,
      v_product.id,
      v_product.name,
      v_product.unit,
      v_item.qty,
      v_product.price,
      v_line_total
    );

    UPDATE public.products
    SET stock = v_new_stock
    WHERE id = v_product.id;

    INSERT INTO public.inventory_movements (
      business_id,
      product_id,
      type,
      quantity,
      previous_stock,
      new_stock,
      reason,
      source
    )
    VALUES (
      p_business_id,
      v_product.id,
      'remove',
      v_item.qty,
      v_product.stock,
      v_new_stock,
      'Venta',
      'sale'
    );

    IF v_new_stock = 0 AND v_product.stock > 0 THEN
      INSERT INTO public.notifications (business_id, user_id, type, title, message)
      VALUES (
        p_business_id,
        v_user_id,
        'out_of_stock',
        'Producto agotado',
        v_product.name || ' se quedó sin unidades disponibles.'
      );
    ELSIF v_new_stock <= v_product.min_stock AND v_product.stock > v_product.min_stock THEN
      INSERT INTO public.notifications (business_id, user_id, type, title, message)
      VALUES (
        p_business_id,
        v_user_id,
        'low_stock',
        'Stock bajo',
        v_product.name || ' tiene solamente ' || v_new_stock || CASE WHEN v_new_stock = 1 THEN ' unidad.' ELSE ' unidades.' END
      );
    END IF;

    v_sale_items := v_sale_items || pg_catalog.jsonb_build_object(
      'productId', v_product.id,
      'productName', v_product.name,
      'unitPrice', v_product.price,
      'unit', v_product.unit,
      'quantity', v_item.qty,
      'lineTotal', v_line_total
    );
  END LOOP;

  UPDATE public.sales
  SET total = v_total
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  INSERT INTO public.notifications (business_id, user_id, type, title, message)
  VALUES (
    p_business_id,
    v_user_id,
    'sale_completed',
    'Venta registrada',
    'Venta de RD$' || pg_catalog.to_char(v_total, 'FM999G999G990D00') || ' registrada correctamente.'
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_sale.id,
    'businessId', v_sale.business_id,
    'createdAt', v_sale.created_at,
    'paymentMethod', v_sale.payment_method,
    'subtotal', v_sale.total,
    'total', v_sale.total,
    'itemCount', v_item_count,
    'items', v_sale_items
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_inventory(
  p_business_id uuid,
  p_product_id uuid,
  p_type text,
  p_quantity integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_product public.products%ROWTYPE;
  v_movement public.inventory_movements%ROWTYPE;
  v_new_stock integer;
  v_reason_text text;
  v_source text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT public.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
  END IF;

  IF p_type NOT IN ('add', 'remove') THEN
    RAISE EXCEPTION 'INVALID_ADJUSTMENT_TYPE';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'INVALID_QUANTITY';
  END IF;

  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
    AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  v_new_stock := CASE
    WHEN p_type = 'add' THEN v_product.stock + p_quantity
    ELSE v_product.stock - p_quantity
  END;

  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'NEGATIVE_STOCK_NOT_ALLOWED:%:%', v_product.stock, p_quantity;
  END IF;

  v_reason_text := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Corrección');

  v_source := CASE
    WHEN p_reason = 'Compra / Reposición' THEN 'purchase'
    ELSE 'manual_adjustment'
  END;

  UPDATE public.products
  SET stock = v_new_stock
  WHERE id = v_product.id
  RETURNING * INTO v_product;

  INSERT INTO public.inventory_movements (
    business_id,
    product_id,
    type,
    quantity,
    previous_stock,
    new_stock,
    reason,
    source
  )
  VALUES (
    p_business_id,
    v_product.id,
    p_type,
    p_quantity,
    CASE WHEN p_type = 'add' THEN v_new_stock - p_quantity ELSE v_new_stock + p_quantity END,
    v_new_stock,
    v_reason_text,
    v_source
  )
  RETURNING * INTO v_movement;

  IF v_new_stock = 0 AND v_movement.previous_stock > 0 THEN
    INSERT INTO public.notifications (business_id, user_id, type, title, message)
    VALUES (
      p_business_id,
      v_user_id,
      'out_of_stock',
      'Producto agotado',
      v_product.name || ' se quedó sin unidades disponibles.'
    );
  ELSIF v_new_stock <= v_product.min_stock AND v_movement.previous_stock > v_product.min_stock THEN
    INSERT INTO public.notifications (business_id, user_id, type, title, message)
    VALUES (
      p_business_id,
      v_user_id,
      'low_stock',
      'Stock bajo',
      v_product.name || ' tiene solamente ' || v_new_stock || CASE WHEN v_new_stock = 1 THEN ' unidad.' ELSE ' unidades.' END
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'product', pg_catalog.to_jsonb(v_product),
    'movement', pg_catalog.to_jsonb(v_movement)
  );
END;
$$;

-- 6. Concurrency-Safe (Across Devices/Tabs/Sessions), Strictly Authorized Onboarding Upsert
CREATE OR REPLACE FUNCTION public.upsert_onboarding_business(
  p_business_id uuid DEFAULT NULL,
  p_name text DEFAULT '',
  p_business_type text DEFAULT NULL,
  p_country text DEFAULT NULL,
  p_currency text DEFAULT 'DOP',
  p_timezone text DEFAULT 'America/Santo_Domingo',
  p_focus_areas text[] DEFAULT '{}'::text[],
  p_display_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_target_business_id uuid := NULL;
  v_draft_business_id_text text;
  v_business public.businesses%ROWTYPE;
  v_membership public.business_members%ROWTYPE;
  v_clean_name text := pg_catalog.btrim(COALESCE(p_name, ''));
  v_clean_currency text := pg_catalog.upper(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_currency, '')), ''), 'DOP'));
  v_clean_timezone text := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_timezone, '')), ''), 'America/Santo_Domingo');
  v_clean_country text := NULLIF(pg_catalog.btrim(COALESCE(p_country, '')), '');
  v_clean_type text := NULLIF(pg_catalog.btrim(COALESCE(p_business_type, '')), '');
  v_clean_focus text[] := COALESCE(p_focus_areas, '{}'::text[]);
  v_clean_display_name text := NULLIF(pg_catalog.btrim(COALESCE(p_display_name, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF pg_catalog.char_length(v_clean_name) = 0 OR pg_catalog.char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_BUSINESS_NAME';
  END IF;

  -- Server-side transaction lock shared across all devices, tabs, and independent DB sessions
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('cuadralo_onboarding_business'),
    pg_catalog.hashtext(v_user_id::text)
  );

  INSERT INTO public.profiles (id, display_name)
  VALUES (v_user_id, COALESCE(v_clean_display_name, ''))
  ON CONFLICT (id) DO NOTHING;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  IF p_business_id IS NOT NULL THEN
    -- Explicit business_id supplied: check existence first (BUSINESS_NOT_FOUND), then authorization (FORBIDDEN_BUSINESS).
    -- Never fall back to creating another business.
    IF NOT EXISTS (
      SELECT 1
      FROM public.businesses b
      WHERE b.id = p_business_id
    ) THEN
      RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
    END IF;

    IF NOT public.can_manage_business(p_business_id) THEN
      RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
    END IF;

    UPDATE public.businesses
    SET
      name = v_clean_name,
      business_type = COALESCE(v_clean_type, business_type),
      country = COALESCE(v_clean_country, country),
      currency = v_clean_currency,
      timezone = v_clean_timezone,
      focus_areas = CASE
        WHEN pg_catalog.cardinality(v_clean_focus) > 0 THEN v_clean_focus
        ELSE focus_areas
      END
    WHERE id = p_business_id
    RETURNING * INTO v_business;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
    END IF;

    SELECT *
    INTO v_membership
    FROM public.business_members
    WHERE business_id = v_business.id
      AND user_id = v_user_id
    LIMIT 1;
  ELSE
    -- No explicit business_id: first inspect saved onboarding_data.businessId
    v_draft_business_id_text := NULLIF(pg_catalog.btrim(COALESCE(v_profile.onboarding_data ->> 'businessId', '')), '');

    IF v_draft_business_id_text IS NOT NULL THEN
      IF v_draft_business_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
      END IF;

      v_target_business_id := v_draft_business_id_text::uuid;

      -- If the business previously saved during onboarding no longer exists, fail explicitly with BUSINESS_NOT_FOUND
      IF NOT EXISTS (
        SELECT 1
        FROM public.businesses b
        WHERE b.id = v_target_business_id
      ) THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
      END IF;

      IF NOT public.can_manage_business(v_target_business_id) THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
      END IF;
    ELSE
      -- Check if another concurrent/prior session already created the onboarding business for this user
      SELECT b.id
      INTO v_target_business_id
      FROM public.businesses b
      WHERE b.onboarding_user_id = v_user_id
      LIMIT 1;

      IF v_target_business_id IS NULL AND NOT v_profile.onboarding_completed THEN
        SELECT bm.business_id
        INTO v_target_business_id
        FROM public.business_members bm
        WHERE bm.user_id = v_user_id
          AND bm.role = 'owner'
        ORDER BY bm.created_at ASC
        LIMIT 1;
      END IF;

      IF v_target_business_id IS NOT NULL AND NOT public.can_manage_business(v_target_business_id) THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
      END IF;
    END IF;

    IF v_target_business_id IS NOT NULL THEN
      PERFORM pg_catalog.set_config('cuadralo.allow_onboarding_link', 'on', true);

      UPDATE public.businesses
      SET
        name = v_clean_name,
        business_type = COALESCE(v_clean_type, business_type),
        country = COALESCE(v_clean_country, country),
        currency = v_clean_currency,
        timezone = v_clean_timezone,
        focus_areas = CASE
          WHEN pg_catalog.cardinality(v_clean_focus) > 0 THEN v_clean_focus
          ELSE focus_areas
        END,
        onboarding_user_id = COALESCE(onboarding_user_id, v_user_id)
      WHERE id = v_target_business_id
      RETURNING * INTO v_business;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
      END IF;

      SELECT *
      INTO v_membership
      FROM public.business_members
      WHERE business_id = v_business.id
        AND user_id = v_user_id
      LIMIT 1;
    ELSE
      PERFORM pg_catalog.set_config('cuadralo.allow_onboarding_link', 'on', true);

      INSERT INTO public.businesses (
        name,
        business_type,
        country,
        currency,
        timezone,
        focus_areas,
        created_by,
        onboarding_user_id
      )
      VALUES (
        v_clean_name,
        v_clean_type,
        v_clean_country,
        v_clean_currency,
        v_clean_timezone,
        v_clean_focus,
        v_user_id,
        v_user_id
      )
      ON CONFLICT (onboarding_user_id) WHERE onboarding_user_id IS NOT NULL
      DO UPDATE SET
        name = EXCLUDED.name,
        business_type = COALESCE(EXCLUDED.business_type, public.businesses.business_type),
        country = COALESCE(EXCLUDED.country, public.businesses.country),
        currency = EXCLUDED.currency,
        timezone = EXCLUDED.timezone,
        focus_areas = CASE
          WHEN pg_catalog.cardinality(EXCLUDED.focus_areas) > 0 THEN EXCLUDED.focus_areas
          ELSE public.businesses.focus_areas
        END
      RETURNING * INTO v_business;

      INSERT INTO public.business_members (business_id, user_id, role)
      VALUES (v_business.id, v_user_id, 'owner')
      ON CONFLICT (business_id, user_id) DO NOTHING
      RETURNING * INTO v_membership;

      IF v_membership.id IS NULL THEN
        SELECT *
        INTO v_membership
        FROM public.business_members
        WHERE business_id = v_business.id
          AND user_id = v_user_id
        LIMIT 1;
      END IF;
    END IF;
  END IF;

  UPDATE public.profiles
  SET
    display_name = COALESCE(v_clean_display_name, display_name),
    onboarding_step = GREATEST(onboarding_step, 3),
    onboarding_data = COALESCE(onboarding_data, '{}'::jsonb) || pg_catalog.jsonb_build_object(
      'businessId', v_business.id::text,
      'businessName', v_business.name,
      'businessType', v_business.business_type,
      'country', v_business.country,
      'currency', v_business.currency,
      'timezone', v_business.timezone
    )
  WHERE id = v_user_id;

  RETURN pg_catalog.jsonb_build_object(
    'business', pg_catalog.to_jsonb(v_business),
    'membership', pg_catalog.to_jsonb(v_membership)
  );
END;
$$;

-- 7. Purge ALL pre-existing policies on profiles, businesses & business_members before recreating strict RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_pol record;
BEGIN
  FOR v_pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles', 'businesses', 'business_members')
  LOOP
    EXECUTE pg_catalog.format(
      'DROP POLICY IF EXISTS %I ON %I.%I',
      v_pol.policyname,
      v_pol.schemaname,
      v_pol.tablename
    );
  END LOOP;
END;
$$;

-- Profiles: strictly authenticated owner access
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND id = (SELECT auth.uid()));

CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND id = (SELECT auth.uid()));

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND id = (SELECT auth.uid()))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND id = (SELECT auth.uid()));

-- Businesses: block direct INSERT; allow member SELECT, manager UPDATE, owner DELETE
CREATE POLICY businesses_select_member ON public.businesses
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.is_business_member(id));

CREATE POLICY businesses_insert_creator ON public.businesses
  FOR INSERT TO authenticated
  WITH CHECK (false);

CREATE POLICY businesses_update_manager ON public.businesses
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(id))
  WITH CHECK ((SELECT auth.uid()) IS NOT NULL AND public.can_manage_business(id));

CREATE POLICY businesses_delete_owner ON public.businesses
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL AND public.is_business_owner(id));

-- Business Members: strict conjunctions with zero OR bypasses for owner self-demotion/self-deletion or admin escalation
CREATE POLICY business_members_select_member ON public.business_members
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND (user_id = (SELECT auth.uid()) OR public.is_business_member(business_id))
  );

CREATE POLICY business_members_insert_manager ON public.business_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND public.can_manage_business(business_id)
    AND role IN ('owner', 'admin', 'employee')
    AND (role <> 'owner' OR public.is_business_owner(business_id))
  );

CREATE POLICY business_members_update_manager ON public.business_members
  FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND public.can_manage_business(business_id)
    AND NOT (role = 'owner' AND user_id = (SELECT auth.uid()))
    AND (role <> 'owner' OR public.is_business_owner(business_id))
  )
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND public.can_manage_business(business_id)
    AND NOT (user_id = (SELECT auth.uid()) AND public.is_business_owner(business_id) AND role <> 'owner')
    AND (role <> 'owner' OR public.is_business_owner(business_id))
    AND role IN ('owner', 'admin', 'employee')
  );

CREATE POLICY business_members_delete_manager ON public.business_members
  FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND user_id <> (SELECT auth.uid())
    AND role <> 'owner'
    AND public.can_manage_business(business_id)
  );

-- 8. Explicit Table & Function Least-Privilege Permissions (Revoke anon & PUBLIC)
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.businesses FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.business_members FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.businesses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.business_members TO authenticated;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_immutable_business_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_business_members_changes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_business_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_business(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_business_owner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.storage_path_belongs_to_member(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_business_with_owner(text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_product_with_initial_stock(uuid, text, numeric, integer, integer, text, text, text, text, text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_sale(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_onboarding_business(uuid, text, text, text, text, text, text[], text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_business_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_business(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_business_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.storage_path_belongs_to_member(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_business_with_owner(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_product_with_initial_stock(uuid, text, numeric, integer, integer, text, text, text, text, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_sale(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_onboarding_business(uuid, text, text, text, text, text, text[], text) TO authenticated;
