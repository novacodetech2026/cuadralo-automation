-- ============================================================================
-- Cuadralo Fase 3A — Atomic RPC Transactions, Storage Buckets & Policies, Realtime
-- Incremental & idempotent migration.
-- ============================================================================

-- 1. Transactional Onboarding: Create Business + Owner Membership Atomically
CREATE OR REPLACE FUNCTION public.create_business_with_owner(
  p_name text,
  p_currency text DEFAULT 'DOP',
  p_timezone text DEFAULT 'America/Santo_Domingo',
  p_country text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_business public.businesses%ROWTYPE;
  v_membership public.business_members%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF p_name IS NULL OR char_length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'INVALID_BUSINESS_NAME';
  END IF;

  INSERT INTO public.businesses (name, currency, timezone, country, created_by)
  VALUES (
    trim(p_name),
    COALESCE(NULLIF(trim(p_currency), ''), 'DOP'),
    COALESCE(NULLIF(trim(p_timezone), ''), 'America/Santo_Domingo'),
    NULLIF(trim(COALESCE(p_country, '')), ''),
    v_user_id
  )
  RETURNING * INTO v_business;

  INSERT INTO public.business_members (business_id, user_id, role)
  VALUES (v_business.id, v_user_id, 'owner')
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'business', to_jsonb(v_business),
    'membership', to_jsonb(v_membership)
  );
END;
$$;

-- 2. Atomic Product Creation + Initial Inventory Movement + Low Stock Alert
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
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_product public.products%ROWTYPE;
  v_movement public.inventory_movements%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT public.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS';
  END IF;

  IF p_name IS NULL OR char_length(trim(p_name)) = 0 THEN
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
    trim(p_name),
    p_price,
    p_stock,
    p_min_stock,
    NULLIF(trim(COALESCE(p_unit, '')), ''),
    NULLIF(trim(COALESCE(p_category, '')), ''),
    NULLIF(trim(COALESCE(p_image_url, '')), ''),
    NULLIF(trim(COALESCE(p_image_storage_path, '')), ''),
    NULLIF(trim(COALESCE(p_barcode, '')), ''),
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

  RETURN jsonb_build_object(
    'product', to_jsonb(v_product),
    'movement', CASE WHEN v_movement.id IS NOT NULL THEN to_jsonb(v_movement) ELSE NULL END
  );
END;
$$;

-- 3. CRITICAL: Concurrency-Safe Atomic Sale Transaction (complete_sale RPC)
-- Locks product rows FOR UPDATE in deterministic UUID order, validates real DB stock,
-- creates sale + sale_items historical snapshots, decrements stock, appends inventory_movements,
-- and logs notifications atomically. Full rollback on any failure.
CREATE OR REPLACE FUNCTION public.complete_sale(
  p_business_id uuid,
  p_payment_method text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  -- Create shell sale row first inside this transaction (rolled back on any error)
  INSERT INTO public.sales (business_id, total, payment_method)
  VALUES (p_business_id, 0, p_payment_method)
  RETURNING * INTO v_sale;

  -- Aggregate duplicate product_id entries and lock in deterministic product_id order to avoid deadlocks
  FOR v_item IN
    SELECT
      (elem ->> 'productId')::uuid AS product_id,
      SUM((elem ->> 'quantity')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS elem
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

    v_line_total := ROUND(v_product.price * v_item.qty, 2);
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

    v_sale_items := v_sale_items || jsonb_build_object(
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
    'Venta de RD$' || to_char(v_total, 'FM999G999G990D00') || ' registrada correctamente.'
  );

  RETURN jsonb_build_object(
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

-- 4. Atomic Inventory Adjustment RPC (adjust_inventory)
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
SET search_path = public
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

  v_reason_text := COALESCE(NULLIF(trim(p_reason), ''), 'Corrección');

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

  RETURN jsonb_build_object(
    'product', to_jsonb(v_product),
    'movement', to_jsonb(v_movement)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_business_with_owner(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_product_with_initial_stock(uuid, text, numeric, integer, integer, text, text, text, text, text, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_sale(uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_business_with_owner(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_product_with_initial_stock(uuid, text, numeric, integer, integer, text, text, text, text, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_sale(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text) TO authenticated;

-- ============================================================================
-- Supabase Storage Buckets & Multi-Tenant Policies
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'product-images',
    'product-images',
    true,
    8388608,
    ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
  ),
  (
    'expense-receipts',
    'expense-receipts',
    false,
    8388608,
    ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
  ),
  (
    'ai-attachments',
    'ai-attachments',
    false,
    15728640,
    ARRAY[
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'audio/webm',
      'audio/mp4',
      'audio/mpeg',
      'audio/ogg',
      'application/pdf',
      'text/plain',
      'text/csv'
    ]
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Helper to safely verify path starts with a valid business UUID belonging to auth.uid()
CREATE OR REPLACE FUNCTION public.storage_path_belongs_to_member(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefix text;
  v_business_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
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

REVOKE ALL ON FUNCTION public.storage_path_belongs_to_member(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storage_path_belongs_to_member(text) TO authenticated;

-- Storage Policies (product-images, expense-receipts, ai-attachments)
DROP POLICY IF EXISTS cuadralo_storage_select ON storage.objects;
CREATE POLICY cuadralo_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('product-images', 'expense-receipts', 'ai-attachments')
    AND public.storage_path_belongs_to_member(name)
  );

DROP POLICY IF EXISTS cuadralo_storage_insert ON storage.objects;
CREATE POLICY cuadralo_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('product-images', 'expense-receipts', 'ai-attachments')
    AND public.storage_path_belongs_to_member(name)
  );

DROP POLICY IF EXISTS cuadralo_storage_update ON storage.objects;
CREATE POLICY cuadralo_storage_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('product-images', 'expense-receipts', 'ai-attachments')
    AND public.storage_path_belongs_to_member(name)
  )
  WITH CHECK (
    bucket_id IN ('product-images', 'expense-receipts', 'ai-attachments')
    AND public.storage_path_belongs_to_member(name)
  );

DROP POLICY IF EXISTS cuadralo_storage_delete ON storage.objects;
CREATE POLICY cuadralo_storage_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('product-images', 'expense-receipts', 'ai-attachments')
    AND public.storage_path_belongs_to_member(name)
  );

-- ============================================================================
-- Selective Supabase Realtime (Only products & notifications)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'products'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;
  END IF;
END;
$$;
