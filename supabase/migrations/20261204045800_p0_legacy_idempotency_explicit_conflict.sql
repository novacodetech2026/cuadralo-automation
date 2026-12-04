CREATE OR REPLACE FUNCTION public.complete_manual_sale(p_business_id uuid, p_payment_method text, p_items jsonb, p_discount numeric DEFAULT 0, p_notes text DEFAULT NULL::text, p_idempotency_key text DEFAULT NULL::text, p_discount_type text DEFAULT 'fixed'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_sale public.sales%ROWTYPE;
  v_existing_sale_id uuid;
  v_next_sale_number bigint;
  v_subtotal numeric := 0;
  v_discount numeric := pg_catalog.round(COALESCE(p_discount, 0), 2);
  v_total numeric := 0;
  v_unit_price numeric;
  v_line_total numeric;
  v_new_stock integer;
  v_clean_notes text := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  v_clean_idempotency text := NULLIF(pg_catalog.btrim(COALESCE(p_idempotency_key, '')), '');
  v_snapshot jsonb;
  v_fingerprint text;
  v_existing_fingerprint text;
  v_settings public.businesses%ROWTYPE;
  v_tax numeric := 0;
  v_rate numeric := 0;
  v_base numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  SELECT * INTO v_settings FROM public.businesses WHERE id=p_business_id;
  IF p_discount_type IS NULL OR p_discount_type NOT IN ('fixed','percentage') OR v_discount::text IN ('NaN','Infinity','-Infinity') OR (p_discount_type='percentage' AND v_discount>100) OR (v_discount>0 AND NOT COALESCE(v_settings.discounts_enabled,false)) THEN RAISE EXCEPTION 'INVALID_DISCOUNT'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::integer<=0 OR e->>'unitPrice' IS NOT NULL) THEN RAISE EXCEPTION 'INVALID_CART_ITEM'; END IF;
  IF v_discount < 0 THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::integer<=0 OR (e->>'productId') IS NULL) THEN RAISE EXCEPTION 'INVALID_CART_ITEM'; END IF;
  v_fingerprint := encode(sha256(convert_to(jsonb_build_array('complete_manual_sale',v_user_id,p_payment_method,p_items,coalesce(p_discount,0),v_clean_notes,p_discount_type)::text,'UTF8')),'hex');
  -- Serialize per-business sale numbering & idempotency checks
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  IF v_clean_idempotency IS NOT NULL THEN
    SELECT s.id,s.request_fingerprint
    INTO v_existing_sale_id,v_existing_fingerprint
    FROM public.sales s
    WHERE s.business_id = p_business_id
      AND s.idempotency_key = v_clean_idempotency
    LIMIT 1;

    IF v_existing_sale_id IS NOT NULL THEN
      IF v_existing_fingerprint IS NULL THEN RAISE EXCEPTION 'LEGACY_IDEMPOTENCY_REVIEW_REQUIRED'; END IF;
      IF v_existing_fingerprint IS DISTINCT FROM v_fingerprint THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
      RETURN public.build_sale_json(v_existing_sale_id);
    END IF;
  END IF;

  SELECT COALESCE(MAX(s.sale_number), 0) + 1
  INTO v_next_sale_number
  FROM public.sales s
  WHERE s.business_id = p_business_id;

  INSERT INTO public.sales (
    business_id,
    sale_number,
    subtotal,
    discount,
    total,
    payment_method,
    status,
    notes,
    created_by,
    updated_by,
    idempotency_key, request_fingerprint
  )
  VALUES (
    p_business_id,
    v_next_sale_number,
    0,
    v_discount,
    0,
    p_payment_method,
    'completed',
    v_clean_notes,
    v_user_id,
    v_user_id,
    v_clean_idempotency, v_fingerprint
  )
  RETURNING * INTO v_sale;

  -- Aggregate duplicate product_id entries and lock in deterministic product_id order
  FOR v_item IN
    SELECT
      (elem ->> 'productId')::uuid AS product_id,
      SUM((elem ->> 'quantity')::integer)::integer AS qty,
      (pg_catalog.array_agg(NULLIF(elem ->> 'unitPrice', '')::numeric) FILTER (WHERE NULLIF(elem ->> 'unitPrice', '') IS NOT NULL))[1] AS custom_unit_price
    FROM pg_catalog.jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'productId')::uuid
    ORDER BY (elem ->> 'productId')::uuid ASC
  LOOP
    IF v_item.qty IS NULL OR v_item.qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    IF v_item.custom_unit_price IS NOT NULL AND (v_item.custom_unit_price < 0 OR v_item.custom_unit_price::text IN ('NaN','Infinity','-Infinity')) THEN
      RAISE EXCEPTION 'INVALID_PRICE';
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

    IF v_item.custom_unit_price IS NOT NULL AND v_item.custom_unit_price <> v_product.price AND NOT private.can_manage_business(p_business_id) THEN
      RAISE EXCEPTION 'FORBIDDEN_PRICE_OVERRIDE' USING ERRCODE = '42501';
    END IF;
    v_unit_price := COALESCE(v_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_new_stock := v_product.stock - v_item.qty;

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
      v_item.qty,
      v_unit_price,
      v_line_total,
      NULLIF(v_product.cost_price, 0)
    );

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
      v_item.qty,
      v_product.stock,
      v_new_stock,
      'Venta #' || v_next_sale_number,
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
  END LOOP;

  IF p_discount_type='percentage' THEN v_discount:=round(v_subtotal*v_discount/100,2); END IF;
  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_base := round(v_subtotal-v_discount,2);
  IF COALESCE(v_settings.tax_enabled,false) THEN
    v_rate:=v_settings.tax_rate;
    IF v_rate IS NULL OR v_rate::text IN ('NaN','Infinity','-Infinity') OR v_rate<0 OR v_rate>100 THEN RAISE EXCEPTION 'INVALID_TAX_RATE'; END IF;
    v_tax:=CASE WHEN v_settings.tax_inclusive THEN round(v_base*v_rate/(100+v_rate),2) ELSE round(v_base*v_rate/100,2) END;
  END IF;
  v_total:=v_base+CASE WHEN COALESCE(v_settings.tax_inclusive,false) THEN 0 ELSE v_tax END;

  UPDATE public.sales
  SET
    subtotal = v_subtotal,
    discount = v_discount,
    total = v_total,
    tax_amount=v_tax,
    tax_rate=v_rate,
    tax_name=CASE WHEN v_settings.tax_enabled THEN v_settings.tax_name ELSE NULL END,
    tax_inclusive=COALESCE(v_settings.tax_enabled AND v_settings.tax_inclusive,false)
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  INSERT INTO public.notifications (business_id, user_id, type, title, message)
  VALUES (
    p_business_id,
    v_user_id,
    'sale_completed',
    'Venta registrada',
    'Venta #' || v_next_sale_number || ' de RD$' || pg_catalog.to_char(v_total, 'FM999G999G990D00') || ' registrada correctamente.'
  );

  v_snapshot := public.build_sale_json(v_sale.id);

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
    'created',
    NULL,
    v_snapshot,
    v_clean_notes,
    v_user_id
  );

  RETURN v_snapshot;
END;
$function$;
CREATE OR REPLACE FUNCTION public.complete_sale(p_business_id uuid, p_payment_method text, p_items jsonb, p_discount numeric DEFAULT 0, p_notes text DEFAULT NULL::text, p_idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_sale public.sales%ROWTYPE;
  v_existing_sale_id uuid;
  v_next_sale_number bigint;
  v_subtotal numeric := 0;
  v_discount numeric := pg_catalog.round(COALESCE(p_discount, 0), 2);
  v_total numeric := 0;
  v_unit_price numeric;
  v_line_total numeric;
  v_new_stock integer;
  v_clean_notes text := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  v_clean_idempotency text := NULLIF(pg_catalog.btrim(COALESCE(p_idempotency_key, '')), '');
  v_snapshot jsonb;
  v_fingerprint text;
  v_existing_fingerprint text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  IF v_discount <> 0 OR v_discount::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::integer<=0 OR (e->>'productId') IS NULL) THEN RAISE EXCEPTION 'INVALID_CART_ITEM'; END IF;
  v_fingerprint := encode(sha256(convert_to(jsonb_build_array('complete_sale',v_user_id,p_payment_method,p_items,coalesce(p_discount,0),v_clean_notes)::text,'UTF8')),'hex');
  -- Serialize per-business sale numbering & idempotency checks
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  IF v_clean_idempotency IS NOT NULL THEN
    SELECT s.id,s.request_fingerprint
    INTO v_existing_sale_id,v_existing_fingerprint
    FROM public.sales s
    WHERE s.business_id = p_business_id
      AND s.idempotency_key = v_clean_idempotency
    LIMIT 1;

    IF v_existing_sale_id IS NOT NULL THEN
      IF v_existing_fingerprint IS NULL THEN RAISE EXCEPTION 'LEGACY_IDEMPOTENCY_REVIEW_REQUIRED'; END IF;
      IF v_existing_fingerprint IS DISTINCT FROM v_fingerprint THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
      RETURN public.build_sale_json(v_existing_sale_id);
    END IF;
  END IF;

  SELECT COALESCE(MAX(s.sale_number), 0) + 1
  INTO v_next_sale_number
  FROM public.sales s
  WHERE s.business_id = p_business_id;

  INSERT INTO public.sales (
    business_id,
    sale_number,
    subtotal,
    discount,
    total,
    payment_method,
    status,
    notes,
    created_by,
    updated_by,
    idempotency_key, request_fingerprint
  )
  VALUES (
    p_business_id,
    v_next_sale_number,
    0,
    v_discount,
    0,
    p_payment_method,
    'completed',
    v_clean_notes,
    v_user_id,
    v_user_id,
    v_clean_idempotency, v_fingerprint
  )
  RETURNING * INTO v_sale;

  -- Aggregate duplicate product_id entries and lock in deterministic product_id order
  FOR v_item IN
    SELECT
      (elem ->> 'productId')::uuid AS product_id,
      SUM((elem ->> 'quantity')::integer)::integer AS qty,
      (pg_catalog.array_agg(NULLIF(elem ->> 'unitPrice', '')::numeric) FILTER (WHERE NULLIF(elem ->> 'unitPrice', '') IS NOT NULL))[1] AS custom_unit_price
    FROM pg_catalog.jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'productId')::uuid
    ORDER BY (elem ->> 'productId')::uuid ASC
  LOOP
    IF v_item.qty IS NULL OR v_item.qty <= 0 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    IF v_item.custom_unit_price IS NOT NULL AND (v_item.custom_unit_price < 0 OR v_item.custom_unit_price::text IN ('NaN','Infinity','-Infinity')) THEN
      RAISE EXCEPTION 'INVALID_PRICE';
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

    IF v_item.custom_unit_price IS NOT NULL AND v_item.custom_unit_price <> v_product.price AND NOT private.can_manage_business(p_business_id) THEN
      RAISE EXCEPTION 'FORBIDDEN_PRICE_OVERRIDE' USING ERRCODE = '42501';
    END IF;
    v_unit_price := COALESCE(v_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_new_stock := v_product.stock - v_item.qty;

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
      v_item.qty,
      v_unit_price,
      v_line_total,
      NULLIF(v_product.cost_price, 0)
    );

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
      v_item.qty,
      v_product.stock,
      v_new_stock,
      'Venta #' || v_next_sale_number,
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
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_total := pg_catalog.round(v_subtotal - v_discount, 2);

  UPDATE public.sales
  SET
    subtotal = v_subtotal,
    discount = v_discount,
    total = v_total
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  INSERT INTO public.notifications (business_id, user_id, type, title, message)
  VALUES (
    p_business_id,
    v_user_id,
    'sale_completed',
    'Venta registrada',
    'Venta #' || v_next_sale_number || ' de RD$' || pg_catalog.to_char(v_total, 'FM999G999G990D00') || ' registrada correctamente.'
  );

  v_snapshot := public.build_sale_json(v_sale.id);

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
    'created',
    NULL,
    v_snapshot,
    v_clean_notes,
    v_user_id
  );

  RETURN v_snapshot;
END;
$function$;