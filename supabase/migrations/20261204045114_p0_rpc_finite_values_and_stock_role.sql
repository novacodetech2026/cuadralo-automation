CREATE OR REPLACE FUNCTION public.confirm_ai_action(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  a public.ai_actions%ROWTYPE;
  v jsonb;
  r jsonb;
  b uuid;
  v_expense public.expenses%ROWTYPE;
  v_existing public.products%ROWTYPE;
  v_updated public.products%ROWTYPE;
  v_next_name text;
  v_next_price numeric;
  v_next_min_stock integer;
  v_next_unit text;
  v_next_category text;
  v_next_barcode text;
  v_next_cost_price numeric;
  v_updated_stocks jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO a
  FROM public.ai_actions
  WHERE id = p_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR NOT private.is_business_member(a.business_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF a.status = 'executed' THEN
    RETURN a.result;
  END IF;

  IF a.status <> 'pending' THEN
    RAISE EXCEPTION 'ACTION_NOT_PENDING';
  END IF;

  IF a.created_at < pg_catalog.now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'EXPIRED';
  END IF;

  b := a.business_id;
  v := a.payload;
  IF a.kind IN ('product', 'edit_product') AND NOT private.can_manage_business(b) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b::text, 0));

  IF a.kind = 'expense' THEN
    IF NOT private.can_manage_business(b) THEN
      RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
    END IF;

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
    v_next_cost_price := CASE
      WHEN v ? 'cost_price' THEN NULLIF(v ->> 'cost_price', '')::numeric
      ELSE v_existing.cost_price
    END;

    IF pg_catalog.char_length(v_next_name) = 0
       OR v_next_price < 0
       OR v_next_min_stock < 0
       OR (v_next_cost_price IS NOT NULL AND v_next_cost_price < 0) THEN
      RAISE EXCEPTION 'INVALID_PRODUCT';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.business_id = b
        AND p.id <> v_existing.id
        AND (
          pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p.name), '[[:space:]]+', ' ', 'g')) =
            pg_catalog.lower(pg_catalog.regexp_replace(v_next_name, '[[:space:]]+', ' ', 'g'))
          OR (v_next_barcode IS NOT NULL AND p.barcode = v_next_barcode)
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
      cost_price = v_next_cost_price,
      updated_at = pg_catalog.now()
    WHERE business_id = b
      AND id = v_existing.id
    RETURNING * INTO v_updated;

    r := pg_catalog.to_jsonb(v_updated);

  ELSIF a.kind = 'product' THEN
    v_next_name := pg_catalog.btrim(COALESCE(v ->> 'name', ''));
    v_next_price := COALESCE(NULLIF(v ->> 'price', '')::numeric, -1);
    v_next_min_stock := COALESCE(NULLIF(v ->> 'min_stock', '')::integer, 0);
    v_next_cost_price := NULLIF(v ->> 'cost_price', '')::numeric;
    v_next_barcode := NULLIF(pg_catalog.btrim(COALESCE(v ->> 'barcode', '')), '');

    IF pg_catalog.char_length(v_next_name) = 0
       OR v_next_price < 0
       OR COALESCE(NULLIF(v ->> 'stock', '')::integer, -1) < 0
       OR v_next_min_stock < 0
       OR (v_next_cost_price IS NOT NULL AND v_next_cost_price < 0) THEN
      RAISE EXCEPTION 'INVALID_PRODUCT';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.business_id = b
        AND (
          pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p.name), '[[:space:]]+', ' ', 'g')) =
            pg_catalog.lower(pg_catalog.regexp_replace(v_next_name, '[[:space:]]+', ' ', 'g'))
          OR (v_next_barcode IS NOT NULL AND p.barcode = v_next_barcode)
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

  IF v_action.created_at < pg_catalog.now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'EXPIRED';
  END IF;

  v_business_id := v_action.business_id;
  IF v_action.kind IN ('product','edit_product','stock') AND NOT private.can_manage_business(v_business_id) THEN RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE='42501'; END IF;

  IF v_action.kind = 'expense' THEN
    IF NOT private.can_manage_business(v_business_id) THEN
      RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
    END IF;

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
      IF v_unit_price IS NOT NULL AND (v_unit_price::text IN ('NaN','Infinity','-Infinity') OR (v_unit_price <> v_product.price AND NOT private.can_manage_business(v_business_id))) THEN RAISE EXCEPTION 'FORBIDDEN_PRICE_OVERRIDE'; END IF;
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
       OR v_stock < 0
       OR v_min_stock < 0
       OR (v_cost_price IS NOT NULL AND v_cost_price < 0) THEN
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
    IF (p_payload ? 'name' AND COALESCE(pg_catalog.btrim(p_payload ->> 'name'), '') = '')
       OR (v_price IS NOT NULL AND v_price < 0)
       OR (v_min_stock IS NOT NULL AND v_min_stock < 0)
       OR (v_cost_price IS NOT NULL AND v_cost_price < 0) THEN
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

CREATE OR REPLACE FUNCTION public.update_sale(p_business_id uuid, p_sale_id uuid, p_payment_method text, p_items jsonb, p_discount numeric DEFAULT 0, p_notes text DEFAULT NULL::text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_sale public.sales%ROWTYPE;
  v_previous_snapshot jsonb;
  v_new_snapshot jsonb;
  v_diff RECORD;
  v_new_item RECORD;
  v_product public.products%ROWTYPE;
  v_delta integer;
  v_new_stock integer;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
  v_discount numeric := pg_catalog.round(COALESCE(p_discount, 0), 2);
  v_total numeric := 0;
  v_clean_notes text := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  v_clean_reason text := NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  IF v_discount < 0 OR v_discount::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  SELECT *
  INTO v_sale
  FROM public.sales s
  WHERE s.id = p_sale_id
    AND s.business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALE_NOT_FOUND';
  END IF;

  IF v_sale.status = 'voided' THEN
    RAISE EXCEPTION 'SALE_ALREADY_VOIDED';
  END IF;

  IF v_sale.external_payment_ref IS NOT NULL OR v_sale.fiscal_document_number IS NOT NULL THEN
    RAISE EXCEPTION 'SALE_LOCKED_EXTERNAL_OR_FISCAL';
  END IF;

  v_previous_snapshot := public.build_sale_json(v_sale.id);

  -- Validate every incoming line before mutating
  FOR v_new_item IN
    SELECT
      (elem ->> 'productId')::uuid AS product_id,
      (elem ->> 'quantity')::integer AS qty,
      NULLIF(elem ->> 'unitPrice', '')::numeric AS custom_unit_price
    FROM pg_catalog.jsonb_array_elements(p_items) AS elem
  LOOP
    IF v_new_item.product_id IS NULL THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:null';
    END IF;
    IF v_new_item.qty IS NULL OR v_new_item.qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;
    IF v_new_item.custom_unit_price IS NOT NULL AND (v_new_item.custom_unit_price < 0 OR v_new_item.custom_unit_price::text IN ('NaN','Infinity','-Infinity')) THEN
      RAISE EXCEPTION 'INVALID_PRICE';
    END IF;
  END LOOP;

  -- Compute exact net stock delta per affected product in deterministic UUID ASC order
  FOR v_diff IN
    WITH old_agg AS (
      SELECT si.product_id, SUM(si.quantity)::integer AS old_qty
      FROM public.sale_items si
      WHERE si.sale_id = v_sale.id
        AND si.product_id IS NOT NULL
      GROUP BY si.product_id
    ),
    new_agg AS (
      SELECT
        (elem ->> 'productId')::uuid AS product_id,
        SUM((elem ->> 'quantity')::integer)::integer AS new_qty
      FROM pg_catalog.jsonb_array_elements(p_items) AS elem
      GROUP BY (elem ->> 'productId')::uuid
    )
    SELECT
      COALESCE(o.product_id, n.product_id) AS product_id,
      COALESCE(o.old_qty, 0) AS old_qty,
      COALESCE(n.new_qty, 0) AS new_qty
    FROM old_agg o
    FULL OUTER JOIN new_agg n ON n.product_id = o.product_id
    ORDER BY COALESCE(o.product_id, n.product_id) ASC
  LOOP
    SELECT *
    INTO v_product
    FROM public.products p
    WHERE p.id = v_diff.product_id
      AND p.business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
      IF v_diff.new_qty > 0 THEN
        RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', v_diff.product_id;
      ELSE
        -- Product was previously deleted from catalog and is being removed from sale; nothing to restore
        CONTINUE;
      END IF;
    END IF;

    v_delta := v_diff.new_qty - v_diff.old_qty;

    IF v_delta > 0 THEN
      IF v_product.stock < v_delta THEN
        IF v_product.stock <= 0 THEN
          RAISE EXCEPTION 'OUT_OF_STOCK:%', v_product.name;
        ELSE
          RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', v_product.name, v_product.stock;
        END IF;
      END IF;

      v_new_stock := v_product.stock - v_delta;

      UPDATE public.products
      SET stock = v_new_stock, updated_at = pg_catalog.now()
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
        v_delta,
        v_product.stock,
        v_new_stock,
        'Edición de venta #' || v_sale.sale_number,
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

    ELSIF v_delta < 0 THEN
      v_new_stock := v_product.stock + pg_catalog.abs(v_delta);

      UPDATE public.products
      SET stock = v_new_stock, updated_at = pg_catalog.now()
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
        'add',
        pg_catalog.abs(v_delta),
        v_product.stock,
        v_new_stock,
        'Edición de venta #' || v_sale.sale_number,
        'return'
      );
    END IF;
  END LOOP;

  -- Replace sale_items cleanly with aggregated lines & recalculated totals
  DELETE FROM public.sale_items WHERE sale_id = v_sale.id;

  FOR v_new_item IN
    SELECT
      (elem ->> 'productId')::uuid AS product_id,
      SUM((elem ->> 'quantity')::integer)::integer AS qty,
      (pg_catalog.array_agg(NULLIF(elem ->> 'unitPrice', '')::numeric) FILTER (WHERE NULLIF(elem ->> 'unitPrice', '') IS NOT NULL))[1] AS custom_unit_price
    FROM pg_catalog.jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'productId')::uuid
    ORDER BY (elem ->> 'productId')::uuid ASC
  LOOP
    SELECT *
    INTO v_product
    FROM public.products p
    WHERE p.id = v_new_item.product_id
      AND p.business_id = p_business_id;

    v_unit_price := COALESCE(v_new_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_new_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.sale_items (
      sale_id,
      business_id,
      product_id,
      product_name,
      unit,
      quantity,
      unit_price,
      line_total,
      unit_cost_at_sale
    )
    VALUES (
      v_sale.id,
      p_business_id,
      v_product.id,
      v_product.name,
      v_product.unit,
      v_new_item.qty,
      v_unit_price,
      v_line_total,
      NULLIF(v_product.cost_price, 0)
    );
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_total := pg_catalog.round(v_subtotal - v_discount, 2);

  UPDATE public.sales
  SET
    payment_method = p_payment_method,
    subtotal = v_subtotal,
    discount = v_discount,
    total = v_total,
    status = 'edited',
    notes = v_clean_notes,
    updated_by = v_user_id,
    updated_at = pg_catalog.now()
  WHERE id = v_sale.id;

  v_new_snapshot := public.build_sale_json(v_sale.id);

  INSERT INTO public.sale_audit_logs (
    business_id,
    sale_id,
    action_type,
    previous_values,
    new_values,
    reason,
    changed_by
  )
  VALUES (
    p_business_id,
    v_sale.id,
    'edited',
    v_previous_snapshot,
    v_new_snapshot,
    COALESCE(v_clean_reason, v_clean_notes),
    v_user_id
  );

  RETURN v_new_snapshot;
END;
$function$;