-- ============================================================================
-- FASE 4: Cuadralo AI Conversational Intelligence, Hybrid Memory,
--         Server-Side Period Comparisons, Expense Queries, 15-Min Inactivity
--         Expiration & Role-Safe Memory Invalidation
-- Incremental, idempotent migration. Zero modifications to prior migrations.
-- Preserves all FASE 1-3, FIX 01-10, and P0 security invariants.
-- ============================================================================

-- 1. Optional business-level default payment method (NULL by default; never reuses prior sales)
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS default_payment_method text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'businesses_default_payment_method_check'
      AND conrelid = 'public.businesses'::regclass
  ) THEN
    ALTER TABLE public.businesses
      ADD CONSTRAINT businesses_default_payment_method_check
      CHECK (
        default_payment_method IS NULL
        OR default_payment_method IN ('Efectivo', 'Transferencia', 'Tarjeta')
      );
  END IF;
END;
$$;

-- 2. Performance indexes for large catalogs (>20,000 products) and long conversations (50+ turns)
CREATE INDEX IF NOT EXISTS idx_products_business_active_stock
  ON public.products (business_id, stock, min_stock)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv_created_id
  ON public.ai_messages (conversation_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_ai_actions_conv_user_status_updated
  ON public.ai_actions (business_id, user_id, conversation_id, status, updated_at DESC);

-- 3. Ensure ai_actions supports updated_at and 'expired' status cleanly
ALTER TABLE public.ai_actions
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT pg_catalog.now();

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.ai_actions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.ai_actions DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.ai_actions
    ADD CONSTRAINT ai_actions_status_check
    CHECK (status IN ('pending', 'executed', 'cancelled', 'expired'));
END;
$$;

-- 4. Update confirm_ai_action: 15-minute INACTIVITY expiration via COALESCE(updated_at, created_at)
--    Preserves FASE 2 product_costs vault, FIX 08 idempotency, owner PIN guard, and employee RBAC.
CREATE OR REPLACE FUNCTION public.confirm_ai_action(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  u uuid := auth.uid();
  a public.ai_actions%ROWTYPE;
  b uuid;
  v jsonb;
  r jsonb;
  v_expense public.expenses%ROWTYPE;
  v_existing public.products%ROWTYPE;
  v_existing_cost numeric;
  v_updated public.products%ROWTYPE;
  v_created_product_id uuid;
  v_next_name text;
  v_next_price numeric;
  v_next_min_stock integer;
  v_next_unit text;
  v_next_category text;
  v_next_barcode text;
  v_next_sku text;
  v_next_description text;
  v_next_cost_price numeric;
  v_updated_stocks jsonb;
  v_last_activity timestamptz;
BEGIN
  IF u IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO a
  FROM public.ai_actions
  WHERE id = p_id
    AND user_id = u
  FOR UPDATE;

  IF NOT FOUND OR NOT private.is_business_member(a.business_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF a.status = 'executed' THEN
    RETURN CASE
      WHEN pg_catalog.jsonb_typeof(a.result) = 'object'
        THEN a.result || pg_catalog.jsonb_build_object('already_executed', true)
      ELSE pg_catalog.jsonb_build_object('already_executed', true, 'result', a.result)
    END;
  END IF;

  IF a.status <> 'pending' THEN
    RAISE EXCEPTION 'ACTION_NOT_PENDING';
  END IF;

  v_last_activity := GREATEST(a.created_at, COALESCE(a.updated_at, a.created_at));
  IF v_last_activity < pg_catalog.now() - interval '15 minutes' THEN
    UPDATE public.ai_actions
    SET status = 'expired', updated_at = pg_catalog.now()
    WHERE id = p_id;
    RAISE EXCEPTION 'EXPIRED';
  END IF;

  b := a.business_id;
  v := a.payload;

  IF a.kind IN ('archive_product', 'restore_product') THEN
    RAISE EXCEPTION 'PIN_REQUIRED_IN_UI' USING ERRCODE = '42501';
  END IF;

  IF a.kind IN ('expense', 'product', 'edit_product', 'stock') AND NOT private.can_manage_business(b) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF a.kind = 'expense' THEN
    IF COALESCE(pg_catalog.btrim(v ->> 'description'), '') = ''
       OR COALESCE(NULLIF(v ->> 'amount', '')::numeric, 0) <= 0
       OR (v ->> 'amount')::numeric::text IN ('NaN','Infinity','-Infinity')
       OR COALESCE(pg_catalog.btrim(v ->> 'date'), '') = ''
       OR COALESCE(pg_catalog.btrim(v ->> 'category'), '') NOT IN (
         'compras', 'servicios', 'transporte', 'alquiler', 'nomina', 'impuestos', 'marketing', 'otros'
       ) THEN
      RAISE EXCEPTION 'INVALID_EXPENSE';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.expenses e
      WHERE e.business_id = b
        AND e.date = (v ->> 'date')::date
        AND e.amount = (v ->> 'amount')::numeric
        AND pg_catalog.lower(pg_catalog.btrim(e.description)) = pg_catalog.lower(pg_catalog.btrim(v ->> 'description'))
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_EXPENSE';
    END IF;

    INSERT INTO public.expenses (business_id, description, amount, date, category, note)
    VALUES (
      b,
      pg_catalog.btrim(v ->> 'description'),
      (v ->> 'amount')::numeric,
      (v ->> 'date')::date,
      pg_catalog.btrim(v ->> 'category'),
      NULLIF(pg_catalog.btrim(COALESCE(v ->> 'note', '')), '')
    )
    RETURNING * INTO v_expense;

    r := pg_catalog.to_jsonb(v_expense);

  ELSIF a.kind = 'sale' THEN
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(v -> 'items') AS x
      GROUP BY x ->> 'productId'
      HAVING pg_catalog.count(*) > 1
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_LINE';
    END IF;

    SELECT public.complete_sale(
      b,
      v ->> 'payment_method',
      v -> 'items',
      COALESCE(NULLIF(v ->> 'discount', '')::numeric, 0),
      NULLIF(pg_catalog.btrim(COALESCE(v ->> 'notes', '')), ''),
      'ai-action:' || a.id::text
    )
    INTO r;

    SELECT COALESCE(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'productId', p.id,
          'productName', p.name,
          'remainingStock', p.stock,
          'unit', p.unit
        )
      ),
      '[]'::jsonb
    )
    INTO v_updated_stocks
    FROM public.products p
    WHERE p.business_id = b
      AND p.archived_at IS NULL
      AND p.id IN (
        SELECT (elem ->> 'productId')::uuid
        FROM pg_catalog.jsonb_array_elements(v -> 'items') AS elem
      );

    r := r || pg_catalog.jsonb_build_object('updatedStocks', v_updated_stocks);

  ELSIF a.kind = 'stock' THEN
    SELECT pg_catalog.to_jsonb(
      public.adjust_inventory(
        b,
        (v ->> 'product_id')::uuid,
        v ->> 'type',
        (v ->> 'quantity')::integer,
        COALESCE(NULLIF(pg_catalog.btrim(v ->> 'reason'), ''), 'Corrección')
      )
    )
    INTO r;

  ELSIF a.kind = 'edit_product' THEN
    SELECT *
    INTO v_existing
    FROM public.products
    WHERE business_id = b
      AND id = (v ->> 'product_id')::uuid
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', (v ->> 'product_id');
    END IF;

    IF v_existing.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_existing.name;
    END IF;

    SELECT COALESCE(pc.cost_price, v_existing.cost_price)
    INTO v_existing_cost
    FROM public.product_costs pc
    WHERE pc.product_id = v_existing.id
      AND pc.business_id = b;

    v_next_name := COALESCE(NULLIF(pg_catalog.btrim(v ->> 'name'), ''), v_existing.name);
    v_next_price := COALESCE(NULLIF(v ->> 'price', '')::numeric, v_existing.price);
    v_next_min_stock := COALESCE(NULLIF(v ->> 'min_stock', '')::integer, v_existing.min_stock);
    v_next_unit := CASE
      WHEN v ? 'unit' THEN NULLIF(pg_catalog.btrim(COALESCE(v ->> 'unit', '')), '')
      ELSE v_existing.unit
    END;
    v_next_category := CASE
      WHEN v ? 'category' THEN NULLIF(pg_catalog.btrim(COALESCE(v ->> 'category', '')), '')
      ELSE v_existing.category
    END;
    v_next_barcode := CASE
      WHEN v ? 'barcode' THEN NULLIF(pg_catalog.btrim(COALESCE(v ->> 'barcode', '')), '')
      ELSE v_existing.barcode
    END;
    v_next_sku := CASE
      WHEN v ? 'sku' THEN NULLIF(pg_catalog.btrim(COALESCE(v ->> 'sku', '')), '')
      ELSE v_existing.sku
    END;
    v_next_description := CASE
      WHEN v ? 'description' THEN NULLIF(pg_catalog.btrim(COALESCE(v ->> 'description', '')), '')
      ELSE v_existing.description
    END;
    v_next_cost_price := CASE
      WHEN v ? 'cost_price' THEN NULLIF(v ->> 'cost_price', '')::numeric
      ELSE v_existing_cost
    END;

    IF pg_catalog.char_length(v_next_name) = 0
       OR v_next_price < 0
       OR v_next_price::text IN ('NaN','Infinity','-Infinity')
       OR v_next_min_stock < 0
       OR (v_next_cost_price IS NOT NULL AND (v_next_cost_price < 0 OR v_next_cost_price::text IN ('NaN','Infinity','-Infinity'))) THEN
      RAISE EXCEPTION 'INVALID_PRODUCT';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.business_id = b
        AND p.archived_at IS NULL
        AND p.id <> v_existing.id
        AND (
          pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p.name), '[[:space:]]+', ' ', 'g')) =
            pg_catalog.lower(pg_catalog.regexp_replace(v_next_name, '[[:space:]]+', ' ', 'g'))
          OR (v_next_barcode IS NOT NULL AND p.barcode = v_next_barcode)
          OR (v_next_sku IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(p.sku)) = pg_catalog.lower(v_next_sku))
        )
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_PRODUCT';
    END IF;

    UPDATE public.products
    SET
      name = v_next_name,
      price = v_next_price,
      min_stock = v_next_min_stock,
      unit = v_next_unit,
      category = v_next_category,
      barcode = v_next_barcode,
      sku = v_next_sku,
      description = v_next_description,
      updated_at = pg_catalog.now()
    WHERE business_id = b
      AND id = v_existing.id
    RETURNING * INTO v_updated;

    IF v ? 'cost_price' THEN
      IF v_next_cost_price IS NULL THEN
        DELETE FROM public.product_costs
        WHERE product_id = v_existing.id
          AND business_id = b;
      ELSE
        INSERT INTO public.product_costs (product_id, business_id, cost_price, updated_at)
        VALUES (v_existing.id, b, v_next_cost_price, pg_catalog.now())
        ON CONFLICT (product_id) DO UPDATE
          SET cost_price = EXCLUDED.cost_price,
              updated_at = EXCLUDED.updated_at;
      END IF;
    END IF;

    INSERT INTO public.product_audit_logs (
      business_id,
      product_id,
      action_type,
      previous_values,
      new_values,
      reason,
      changed_by
    )
    VALUES (
      b,
      v_updated.id,
      'updated',
      pg_catalog.jsonb_build_object(
        'name', v_existing.name,
        'price', v_existing.price,
        'min_stock', v_existing.min_stock,
        'unit', v_existing.unit,
        'category', v_existing.category,
        'barcode', v_existing.barcode,
        'sku', v_existing.sku,
        'description', v_existing.description,
        'cost_price', v_existing_cost
      ),
      pg_catalog.jsonb_build_object(
        'name', v_updated.name,
        'price', v_updated.price,
        'min_stock', v_updated.min_stock,
        'unit', v_updated.unit,
        'category', v_updated.category,
        'barcode', v_updated.barcode,
        'sku', v_updated.sku,
        'description', v_updated.description,
        'cost_price', v_next_cost_price
      ),
      'Cuadralo AI',
      u
    );

    r := pg_catalog.to_jsonb(v_updated) || pg_catalog.jsonb_build_object('cost_price', v_next_cost_price);

  ELSIF a.kind = 'product' THEN
    v_next_name := pg_catalog.btrim(COALESCE(v ->> 'name', ''));
    v_next_price := COALESCE(NULLIF(v ->> 'price', '')::numeric, -1);
    v_next_min_stock := COALESCE(NULLIF(v ->> 'min_stock', '')::integer, 0);
    v_next_cost_price := NULLIF(v ->> 'cost_price', '')::numeric;
    v_next_barcode := NULLIF(pg_catalog.btrim(COALESCE(v ->> 'barcode', '')), '');
    v_next_sku := NULLIF(pg_catalog.btrim(COALESCE(v ->> 'sku', '')), '');
    v_next_description := NULLIF(pg_catalog.btrim(COALESCE(v ->> 'description', '')), '');

    IF pg_catalog.char_length(v_next_name) = 0
       OR v_next_price < 0
       OR v_next_price::text IN ('NaN','Infinity','-Infinity')
       OR COALESCE(NULLIF(v ->> 'stock', '')::integer, -1) < 0
       OR v_next_min_stock < 0
       OR (v_next_cost_price IS NOT NULL AND (v_next_cost_price < 0 OR v_next_cost_price::text IN ('NaN','Infinity','-Infinity'))) THEN
      RAISE EXCEPTION 'INVALID_PRODUCT';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.business_id = b
        AND p.archived_at IS NULL
        AND (
          pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p.name), '[[:space:]]+', ' ', 'g')) =
            pg_catalog.lower(pg_catalog.regexp_replace(v_next_name, '[[:space:]]+', ' ', 'g'))
          OR (v_next_barcode IS NOT NULL AND p.barcode = v_next_barcode)
          OR (v_next_sku IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(p.sku)) = pg_catalog.lower(v_next_sku))
        )
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_PRODUCT';
    END IF;

    SELECT pg_catalog.to_jsonb(
      public.create_product_with_initial_stock(
        b,
        v_next_name,
        v_next_price,
        (v ->> 'stock')::integer,
        v_next_min_stock,
        COALESCE(NULLIF(pg_catalog.btrim(v ->> 'unit'), ''), 'unidad'),
        COALESCE(NULLIF(pg_catalog.btrim(v ->> 'category'), ''), 'General'),
        NULL,
        NULL,
        v_next_barcode,
        v_next_cost_price
      )
    )
    INTO r;

    IF v_next_sku IS NOT NULL OR v_next_description IS NOT NULL THEN
      v_created_product_id := COALESCE((r -> 'product' ->> 'id')::uuid, (r ->> 'id')::uuid);
      IF v_created_product_id IS NOT NULL THEN
        UPDATE public.products
        SET
          sku = COALESCE(v_next_sku, sku),
          description = COALESCE(v_next_description, description),
          updated_at = pg_catalog.now()
        WHERE id = v_created_product_id
          AND business_id = b
        RETURNING * INTO v_updated;

        IF FOUND AND r ? 'product' THEN
          r := pg_catalog.jsonb_set(r, '{product}', pg_catalog.to_jsonb(v_updated) || pg_catalog.jsonb_build_object('cost_price', v_next_cost_price));
        ELSIF FOUND THEN
          r := pg_catalog.to_jsonb(v_updated) || pg_catalog.jsonb_build_object('cost_price', v_next_cost_price);
        END IF;
      END IF;
    END IF;
  END IF;

  UPDATE public.ai_actions
  SET
    status = 'executed',
    executed_at = pg_catalog.now(),
    updated_at = pg_catalog.now(),
    result = r
  WHERE id = p_id;

  RETURN r;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_ai_action(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_ai_action(uuid) TO authenticated;

-- 5. Update update_ai_action_payload: 15-minute INACTIVITY expiration & activity timestamp refresh
CREATE OR REPLACE FUNCTION public.update_ai_action_payload(p_id uuid, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_action public.ai_actions%ROWTYPE;
  v_business_id uuid;
  v_item jsonb;
  v_product public.products%ROWTYPE;
  v_qty integer;
  v_unit_price numeric;
  v_product_id uuid;
  v_price numeric;
  v_stock integer;
  v_min_stock integer;
  v_cost_price numeric;
  v_amount numeric;
  v_last_activity timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_action
  FROM public.ai_actions
  WHERE id = p_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR NOT private.is_business_member(v_action.business_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF v_action.status <> 'pending' THEN
    RAISE EXCEPTION 'ACTION_NOT_PENDING';
  END IF;

  v_last_activity := GREATEST(v_action.created_at, COALESCE(v_action.updated_at, v_action.created_at));
  IF v_last_activity < pg_catalog.now() - interval '15 minutes' THEN
    UPDATE public.ai_actions
    SET status = 'expired', updated_at = pg_catalog.now()
    WHERE id = p_id;
    RAISE EXCEPTION 'EXPIRED';
  END IF;

  v_business_id := v_action.business_id;

  IF v_action.kind IN ('archive_product', 'restore_product') THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_action.kind IN ('expense', 'product', 'edit_product', 'stock') AND NOT private.can_manage_business(v_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_action.kind = 'expense' THEN
    v_amount := NULLIF(p_payload ->> 'amount', '')::numeric;
    IF COALESCE(pg_catalog.btrim(p_payload ->> 'description'), '') = ''
       OR COALESCE(v_amount, 0) <= 0
       OR v_amount::text IN ('NaN','Infinity','-Infinity')
       OR COALESCE(pg_catalog.btrim(p_payload ->> 'date'), '') = ''
       OR COALESCE(pg_catalog.btrim(p_payload ->> 'category'), '') NOT IN (
         'compras', 'servicios', 'transporte', 'alquiler', 'nomina', 'impuestos', 'marketing', 'otros'
       ) THEN
      RAISE EXCEPTION 'INVALID_EXPENSE';
    END IF;

  ELSIF v_action.kind = 'sale' THEN
    IF COALESCE(p_payload ->> 'payment_method', '') NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
      RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
    END IF;

    IF p_payload -> 'items' IS NULL
       OR pg_catalog.jsonb_typeof(p_payload -> 'items') <> 'array'
       OR pg_catalog.jsonb_array_length(p_payload -> 'items') = 0 THEN
      RAISE EXCEPTION 'EMPTY_CART';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(p_payload -> 'items') AS x
      GROUP BY x ->> 'productId'
      HAVING pg_catalog.count(*) > 1
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_LINE';
    END IF;

    FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_payload -> 'items')
    LOOP
      v_product_id := (v_item ->> 'productId')::uuid;
      v_qty := (v_item ->> 'quantity')::integer;
      v_unit_price := NULLIF(v_item ->> 'unitPrice', '')::numeric;
      IF v_qty IS NULL OR v_qty <= 0 THEN
        RAISE EXCEPTION 'INVALID_QUANTITY';
      END IF;
      IF v_unit_price IS NOT NULL AND v_unit_price < 0 THEN
        RAISE EXCEPTION 'INVALID_PRICE';
      END IF;
      SELECT *
      INTO v_product
      FROM public.products
      WHERE id = v_product_id
        AND business_id = v_business_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', v_product_id;
      END IF;
      IF v_product.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
      END IF;
      IF v_unit_price IS NOT NULL AND (v_unit_price::text IN ('NaN','Infinity','-Infinity') OR (v_unit_price <> v_product.price AND NOT private.can_manage_business(v_business_id))) THEN
        RAISE EXCEPTION 'FORBIDDEN_PRICE_OVERRIDE' USING ERRCODE = '42501';
      END IF;
      IF v_product.stock < v_qty THEN
        IF v_product.stock <= 0 THEN
          RAISE EXCEPTION 'OUT_OF_STOCK:%', v_product.name;
        END IF;
        RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', v_product.name, v_product.stock;
      END IF;
    END LOOP;

  ELSIF v_action.kind = 'stock' THEN
    v_product_id := (p_payload ->> 'product_id')::uuid;
    v_qty := (p_payload ->> 'quantity')::integer;
    IF COALESCE(p_payload ->> 'type', '') NOT IN ('add', 'remove') THEN
      RAISE EXCEPTION 'INVALID_ADJUSTMENT_TYPE';
    END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;
    SELECT *
    INTO v_product
    FROM public.products
    WHERE id = v_product_id
      AND business_id = v_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', v_product_id;
    END IF;
    IF v_product.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
    END IF;
    IF (p_payload ->> 'type') = 'remove' AND v_product.stock < v_qty THEN
      RAISE EXCEPTION 'NEGATIVE_STOCK_NOT_ALLOWED:%:%', v_product.stock, v_qty;
    END IF;

  ELSIF v_action.kind = 'product' THEN
    v_price := COALESCE(NULLIF(p_payload ->> 'price', '')::numeric, -1);
    v_stock := COALESCE(NULLIF(p_payload ->> 'stock', '')::integer, 0);
    v_min_stock := COALESCE(NULLIF(p_payload ->> 'min_stock', '')::integer, 0);
    v_cost_price := NULLIF(p_payload ->> 'cost_price', '')::numeric;
    IF COALESCE(pg_catalog.btrim(p_payload ->> 'name'), '') = ''
       OR v_price < 0
       OR v_price::text IN ('NaN','Infinity','-Infinity')
       OR v_stock < 0
       OR v_min_stock < 0
       OR (v_cost_price IS NOT NULL AND (v_cost_price < 0 OR v_cost_price::text IN ('NaN','Infinity','-Infinity'))) THEN
      RAISE EXCEPTION 'INVALID_PRODUCT';
    END IF;

  ELSIF v_action.kind = 'edit_product' THEN
    v_product_id := (p_payload ->> 'product_id')::uuid;
    v_price := NULLIF(p_payload ->> 'price', '')::numeric;
    v_min_stock := NULLIF(p_payload ->> 'min_stock', '')::integer;
    v_cost_price := NULLIF(p_payload ->> 'cost_price', '')::numeric;
    SELECT *
    INTO v_product
    FROM public.products
    WHERE id = v_product_id
      AND business_id = v_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', v_product_id;
    END IF;
    IF v_product.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
    END IF;
    IF (p_payload ? 'name' AND COALESCE(pg_catalog.btrim(p_payload ->> 'name'), '') = '')
       OR (v_price IS NOT NULL AND (v_price < 0 OR v_price::text IN ('NaN','Infinity','-Infinity')))
       OR (v_min_stock IS NOT NULL AND v_min_stock < 0)
       OR (v_cost_price IS NOT NULL AND (v_cost_price < 0 OR v_cost_price::text IN ('NaN','Infinity','-Infinity'))) THEN
      RAISE EXCEPTION 'INVALID_PRODUCT';
    END IF;
  END IF;

  UPDATE public.ai_actions
  SET
    payload = p_payload,
    updated_at = pg_catalog.now()
  WHERE id = p_id
  RETURNING * INTO v_action;

  RETURN pg_catalog.to_jsonb(v_action);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_ai_action_payload(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_ai_action_payload(uuid, jsonb) TO authenticated;

-- 6. Manager-only server-side RPC: public.ai_get_expenses
CREATE OR REPLACE FUNCTION public.ai_get_expenses(
  p_business uuid,
  p_start date,
  p_end date,
  p_category text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_cat text := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_category, ''))), '');
  v_total_count integer := 0;
  v_total_amount numeric := 0;
  v_by_category jsonb := '[]'::jsonb;
  v_expenses jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR (p_end - p_start) > 366 THEN
    RAISE EXCEPTION 'INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  SELECT
    pg_catalog.count(*)::integer,
    COALESCE(pg_catalog.sum(e.amount), 0)
  INTO v_total_count, v_total_amount
  FROM public.expenses e
  WHERE e.business_id = p_business
    AND e.date BETWEEN p_start AND p_end
    AND (v_cat IS NULL OR pg_catalog.lower(COALESCE(e.category, '')) = v_cat);

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'category', grp.category,
        'count', grp.cnt,
        'amount', grp.amt
      )
      ORDER BY grp.amt DESC
    ),
    '[]'::jsonb
  )
  INTO v_by_category
  FROM (
    SELECT
      COALESCE(NULLIF(pg_catalog.btrim(e.category), ''), 'otros') AS category,
      pg_catalog.count(*)::integer AS cnt,
      COALESCE(pg_catalog.sum(e.amount), 0) AS amt
    FROM public.expenses e
    WHERE e.business_id = p_business
      AND e.date BETWEEN p_start AND p_end
      AND (v_cat IS NULL OR pg_catalog.lower(COALESCE(e.category, '')) = v_cat)
    GROUP BY 1
  ) grp;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', sub.id,
        'description', sub.description,
        'amount', sub.amount,
        'category', sub.category,
        'date', sub.date,
        'note', sub.note,
        'created_at', sub.created_at
      )
      ORDER BY sub.date DESC, sub.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_expenses
  FROM (
    SELECT e.id, e.description, e.amount, e.category, e.date, e.note, e.created_at
    FROM public.expenses e
    WHERE e.business_id = p_business
      AND e.date BETWEEN p_start AND p_end
      AND (v_cat IS NULL OR pg_catalog.lower(COALESCE(e.category, '')) = v_cat)
    ORDER BY e.date DESC, e.created_at DESC
    LIMIT v_limit
    OFFSET v_offset
  ) sub;

  RETURN pg_catalog.jsonb_build_object(
    'start_date', p_start,
    'end_date', p_end,
    'category_filter', v_cat,
    'total_count', v_total_count,
    'total_amount', v_total_amount,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', (v_offset + v_limit) < v_total_count,
    'by_category', v_by_category,
    'expenses', v_expenses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_get_expenses(uuid, date, date, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_get_expenses(uuid, date, date, text, integer, integer) TO authenticated;

-- 7. Manager-only server-side RPC: public.ai_compare_periods
--    Computes exact deltas and percentage changes on the database side (zero LLM arithmetic error).
CREATE OR REPLACE FUNCTION public.ai_compare_periods(
  p_business uuid,
  p_current_start date,
  p_current_end date,
  p_previous_start date,
  p_previous_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_curr jsonb;
  v_prev jsonb;
  v_curr_rev numeric;
  v_prev_rev numeric;
  v_curr_exp numeric;
  v_prev_exp numeric;
  v_curr_sales integer;
  v_prev_sales integer;
  v_curr_ticket numeric;
  v_prev_ticket numeric;
  v_curr_gp numeric;
  v_prev_gp numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_current_start IS NULL OR p_current_end IS NULL OR p_current_end < p_current_start
     OR p_previous_start IS NULL OR p_previous_end IS NULL OR p_previous_end < p_previous_start
     OR (p_current_end - p_current_start) > 366 OR (p_previous_end - p_previous_start) > 366 THEN
    RAISE EXCEPTION 'INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  v_curr := public.ai_business_metrics(p_business, p_current_start, p_current_end);
  v_prev := public.ai_business_metrics(p_business, p_previous_start, p_previous_end);

  v_curr_rev := COALESCE((v_curr ->> 'revenue')::numeric, 0);
  v_prev_rev := COALESCE((v_prev ->> 'revenue')::numeric, 0);
  v_curr_exp := COALESCE((v_curr ->> 'expenses')::numeric, 0);
  v_prev_exp := COALESCE((v_prev ->> 'expenses')::numeric, 0);
  v_curr_sales := COALESCE((v_curr ->> 'sales_count')::integer, 0);
  v_prev_sales := COALESCE((v_prev ->> 'sales_count')::integer, 0);
  v_curr_ticket := NULLIF(v_curr ->> 'average_ticket', '')::numeric;
  v_prev_ticket := NULLIF(v_prev ->> 'average_ticket', '')::numeric;
  v_curr_gp := NULLIF(v_curr ->> 'gross_profit', '')::numeric;
  v_prev_gp := NULLIF(v_prev ->> 'gross_profit', '')::numeric;

  RETURN pg_catalog.jsonb_build_object(
    'current', v_curr,
    'previous', v_prev,
    'comparison', pg_catalog.jsonb_build_object(
      'revenue_delta', pg_catalog.round(v_curr_rev - v_prev_rev, 2),
      'revenue_pct_change', CASE
        WHEN v_prev_rev > 0 THEN pg_catalog.round(((v_curr_rev - v_prev_rev) / v_prev_rev) * 100.0, 1)
        WHEN v_curr_rev = 0 THEN 0
        ELSE NULL
      END,
      'sales_count_delta', v_curr_sales - v_prev_sales,
      'sales_count_pct_change', CASE
        WHEN v_prev_sales > 0 THEN pg_catalog.round(((v_curr_sales - v_prev_sales)::numeric / v_prev_sales::numeric) * 100.0, 1)
        WHEN v_curr_sales = 0 THEN 0
        ELSE NULL
      END,
      'expenses_delta', pg_catalog.round(v_curr_exp - v_prev_exp, 2),
      'expenses_pct_change', CASE
        WHEN v_prev_exp > 0 THEN pg_catalog.round(((v_curr_exp - v_prev_exp) / v_prev_exp) * 100.0, 1)
        WHEN v_curr_exp = 0 THEN 0
        ELSE NULL
      END,
      'average_ticket_delta', CASE
        WHEN v_curr_ticket IS NOT NULL AND v_prev_ticket IS NOT NULL
          THEN pg_catalog.round(v_curr_ticket - v_prev_ticket, 2)
        ELSE NULL
      END,
      'gross_profit_delta', CASE
        WHEN v_curr_gp IS NOT NULL AND v_prev_gp IS NOT NULL
          THEN pg_catalog.round(v_curr_gp - v_prev_gp, 2)
        ELSE NULL
      END
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_compare_periods(uuid, date, date, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_compare_periods(uuid, date, date, date, date) TO authenticated;

-- 8. Upgrade role-downgrade AI state invalidation trigger to scrub ALL FASE 4 manager memory fields
CREATE OR REPLACE FUNCTION private.invalidate_ai_state_on_membership_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.ai_actions
    SET status = 'cancelled',
        updated_at = pg_catalog.now()
    WHERE business_id = OLD.business_id
      AND user_id = OLD.user_id
      AND status = 'pending';

    UPDATE public.ai_import_jobs
    SET status = 'cancelled'
    WHERE business_id = OLD.business_id
      AND user_id = OLD.user_id
      AND status IN ('draft', 'ready');

    UPDATE public.ai_conversations
    SET memory = '{}'::jsonb,
        updated_at = pg_catalog.now()
    WHERE business_id = OLD.business_id
      AND user_id = OLD.user_id;

    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    IF NEW.role = 'employee' THEN
      UPDATE public.ai_actions
      SET status = 'cancelled',
          updated_at = pg_catalog.now()
      WHERE business_id = NEW.business_id
        AND user_id = NEW.user_id
        AND status = 'pending'
        AND kind <> 'sale';

      UPDATE public.ai_import_jobs
      SET status = 'cancelled'
      WHERE business_id = NEW.business_id
        AND user_id = NEW.user_id
        AND status IN ('draft', 'ready');

      UPDATE public.ai_conversations
      SET memory = COALESCE(memory, '{}'::jsonb)
            - 'pendingImport'
            - 'lastArchivedProduct'
            - 'conversationSummary'
            - 'lastPeriod'
            - 'previousPeriod'
            - 'lastComparison'
            - 'lastResultSnapshots'
            - 'lastTools'
            - 'pendingDraft'
            - 'activeTopic'
            - 'lastQueryTopic',
          updated_at = pg_catalog.now()
      WHERE business_id = NEW.business_id
        AND user_id = NEW.user_id;

    ELSIF OLD.role = 'owner' AND NEW.role <> 'owner' THEN
      UPDATE public.ai_actions
      SET status = 'cancelled',
          updated_at = pg_catalog.now()
      WHERE business_id = NEW.business_id
        AND user_id = NEW.user_id
        AND status = 'pending'
        AND kind IN ('archive_product', 'restore_product');

      UPDATE public.ai_conversations
      SET memory = COALESCE(memory, '{}'::jsonb) - 'lastArchivedProduct',
          updated_at = pg_catalog.now()
      WHERE business_id = NEW.business_id
        AND user_id = NEW.user_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.invalidate_ai_state_on_membership_change() FROM PUBLIC, anon, authenticated;
