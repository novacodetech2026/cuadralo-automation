CREATE OR REPLACE FUNCTION public.ai_business_metrics(p_business uuid, p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  tz text;
  result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.business_members
    WHERE business_id = p_business
      AND user_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start THEN
    RAISE EXCEPTION 'Invalid period';
  END IF;
  SELECT timezone INTO tz FROM public.businesses WHERE id = p_business;

  WITH s AS (
    SELECT *
    FROM public.sales
    WHERE business_id = p_business
      AND status <> 'voided'
      AND created_at >= p_start::timestamp AT TIME ZONE tz
      AND created_at < (p_end + 1)::timestamp AT TIME ZONE tz
  ),
  e AS (
    SELECT *
    FROM public.expenses
    WHERE business_id = p_business
      AND date BETWEEN p_start AND p_end
  ),
  i AS (
    SELECT si.*
    FROM public.sale_items si
    JOIN s ON s.id = si.sale_id
    WHERE si.business_id = p_business
  ),
  p AS (
    SELECT *
    FROM public.products
    WHERE business_id = p_business
  ),
  ranked AS (
    SELECT product_id, product_name, sum(quantity) units, sum(line_total) revenue
    FROM i
    GROUP BY product_id, product_name
    ORDER BY units DESC
    LIMIT 20
  ),
  cats AS (
    SELECT category, sum(amount) amount
    FROM e
    GROUP BY category
    ORDER BY amount DESC
    LIMIT 20
  ),
  demand AS (
    SELECT si.product_id, sum(si.quantity) units
    FROM public.sale_items si
    JOIN public.sales ss ON ss.id = si.sale_id AND ss.business_id = p_business
    WHERE si.business_id = p_business
      AND ss.status <> 'voided'
      AND ss.created_at >= ((pg_catalog.now() AT TIME ZONE tz)::date - 29)::timestamp AT TIME ZONE tz
    GROUP BY si.product_id
  ),
  reorder AS (
    SELECT
      p.name,
      p.stock,
      d.units units_sold_30d,
      pg_catalog.round(d.units::numeric / 30, 2) daily_demand,
      GREATEST(0, pg_catalog.ceil(d.units::numeric / 30 * 14) + p.min_stock - p.stock) suggested_units
    FROM p
    JOIN demand d ON d.product_id = p.id
    WHERE d.units > 0
    ORDER BY suggested_units DESC
    LIMIT 30
  ),
  stock AS (
    SELECT name, stock, min_stock, price, cost_price, GREATEST(0, min_stock - stock) minimum_reorder
    FROM p
    WHERE stock <= min_stock OR stock = 0
    ORDER BY stock ASC
    LIMIT 30
  )
  SELECT pg_catalog.jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'sales_count', (SELECT count(*) FROM s),
    'revenue', (SELECT COALESCE(sum(total), 0) FROM s),
    'expenses', (SELECT COALESCE(sum(amount), 0) FROM e),
    'average_ticket', (SELECT pg_catalog.round(avg(total), 2) FROM s),
    'top_products', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ranked)) FROM ranked), '[]'::jsonb),
    'expense_categories', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(cats)) FROM cats), '[]'::jsonb),
    'inventory', pg_catalog.jsonb_build_object(
      'products', (SELECT count(*) FROM p),
      'units', (SELECT COALESCE(sum(stock), 0) FROM p),
      'retail_value', (SELECT COALESCE(sum(stock * price), 0) FROM p),
      'out_of_stock', (SELECT count(*) FROM p WHERE stock = 0),
      'low_stock', (SELECT count(*) FROM p WHERE stock <= min_stock),
      'alerts', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(stock)) FROM stock), '[]'::jsonb)
    ),
    'estimated_gross_profit_at_current_cost', (
      SELECT CASE
        WHEN count(*) FILTER (WHERE p.cost_price IS NULL OR p.cost_price <= 0) > 0 THEN NULL
        ELSE COALESCE(sum(i.line_total - i.quantity * p.cost_price), 0)
      END
      FROM i
      LEFT JOIN p ON p.id = i.product_id
    ),
    'historical_cost_available',
      NOT EXISTS (SELECT 1 FROM i WHERE unit_cost_at_sale IS NULL)
      AND NOT EXISTS (SELECT 1 FROM s WHERE NOT EXISTS (SELECT 1 FROM i WHERE i.sale_id = s.id)),
    'gross_profit', (
      SELECT CASE
        WHEN EXISTS (SELECT 1 FROM i WHERE unit_cost_at_sale IS NULL)
          OR EXISTS (SELECT 1 FROM s WHERE NOT EXISTS (SELECT 1 FROM i WHERE i.sale_id = s.id))
        THEN NULL
        ELSE (SELECT COALESCE(sum(total), 0) FROM s) - COALESCE(sum(quantity * unit_cost_at_sale), 0)
      END
      FROM i
    ),
    'reorder_14_day_estimate', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(reorder)) FROM reorder), '[]'::jsonb)
  )
  INTO result;

  IF NOT private.can_manage_business(p_business) THEN
    result := pg_catalog.jsonb_build_object(
      'start', p_start, 'end', p_end,
      'inventory', (result->'inventory' - 'retail_value' - 'alerts') ||
        pg_catalog.jsonb_build_object('alerts', COALESCE(
          (SELECT pg_catalog.jsonb_agg(x - 'cost_price' - 'price')
           FROM pg_catalog.jsonb_array_elements(result->'inventory'->'alerts') AS t(x)), '[]'::jsonb))
    );
  END IF;
  RETURN result;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.build_sale_json(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_items jsonb := '[]'::jsonb;
  v_item_count integer := 0;
  v_created_by_name text;
  v_updated_by_name text;
  v_voided_by_name text;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NULL OR NOT private.is_business_member(v_sale.business_id) THEN RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE='42501'; END IF;

  SELECT
    COALESCE(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', si.id,
          'saleId', si.sale_id,
          'businessId', si.business_id,
          'productId', COALESCE(si.product_id::text, ''),
          'productName', si.product_name,
          'unit', si.unit,
          'unitPrice', si.unit_price,
          'quantity', si.quantity,
          'lineTotal', si.line_total,
          'imageUrl', p.image_url
        )
        ORDER BY si.product_name ASC, si.id ASC
      ),
      '[]'::jsonb
    ),
    COALESCE(pg_catalog.sum(si.quantity), 0)::integer
  INTO v_items, v_item_count
  FROM public.sale_items si
  LEFT JOIN public.products p ON p.id = si.product_id AND p.business_id = si.business_id
  WHERE si.sale_id = v_sale.id;

  IF v_sale.created_by IS NOT NULL THEN
    SELECT NULLIF(pg_catalog.btrim(pr.display_name), '')
    INTO v_created_by_name
    FROM public.profiles pr
    WHERE pr.id = v_sale.created_by;
  END IF;

  IF v_sale.updated_by IS NOT NULL THEN
    SELECT NULLIF(pg_catalog.btrim(pr.display_name), '')
    INTO v_updated_by_name
    FROM public.profiles pr
    WHERE pr.id = v_sale.updated_by;
  END IF;

  IF v_sale.voided_by IS NOT NULL THEN
    SELECT NULLIF(pg_catalog.btrim(pr.display_name), '')
    INTO v_voided_by_name
    FROM public.profiles pr
    WHERE pr.id = v_sale.voided_by;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_sale.id,
    'businessId', v_sale.business_id,
    'saleNumber', v_sale.sale_number,
    'createdAt', v_sale.created_at,
    'updatedAt', v_sale.updated_at,
    'paymentMethod', v_sale.payment_method,
    'subtotal', v_sale.subtotal,
    'discount', v_sale.discount,
    'total', v_sale.total,
    'taxAmount', v_sale.tax_amount,
    'taxRate', v_sale.tax_rate,
    'taxName', v_sale.tax_name,
    'taxInclusive', v_sale.tax_inclusive,
    'status', v_sale.status,
    'notes', v_sale.notes,
    'createdBy', v_sale.created_by,
    'createdByName', v_created_by_name,
    'updatedBy', v_sale.updated_by,
    'updatedByName', v_updated_by_name,
    'voidedAt', v_sale.voided_at,
    'voidedBy', v_sale.voided_by,
    'voidedByName', v_voided_by_name,
    'voidReason', v_sale.void_reason,
    'externalPaymentRef', v_sale.external_payment_ref,
    'fiscalDocumentNumber', v_sale.fiscal_document_number,
    'itemCount', v_item_count,
    'items', v_items
  );
END;
$function$
;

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

  IF p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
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

  -- Serialize per-business sale numbering & idempotency checks
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  IF v_clean_idempotency IS NOT NULL THEN
    SELECT s.id
    INTO v_existing_sale_id
    FROM public.sales s
    WHERE s.business_id = p_business_id
      AND s.idempotency_key = v_clean_idempotency
    LIMIT 1;

    IF v_existing_sale_id IS NOT NULL THEN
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
    idempotency_key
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
    v_clean_idempotency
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
$function$
;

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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  IF v_discount <> 0 OR v_discount::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  -- Serialize per-business sale numbering & idempotency checks
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  IF v_clean_idempotency IS NOT NULL THEN
    SELECT s.id
    INTO v_existing_sale_id
    FROM public.sales s
    WHERE s.business_id = p_business_id
      AND s.idempotency_key = v_clean_idempotency
    LIMIT 1;

    IF v_existing_sale_id IS NOT NULL THEN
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
    idempotency_key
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
    v_clean_idempotency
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
$function$
;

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
$function$
;

REVOKE INSERT, UPDATE ON public.ai_messages FROM authenticated, anon, PUBLIC;
REVOKE INSERT ON public.ai_actions FROM authenticated, anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.ai_messages TO service_role;
GRANT SELECT, INSERT ON public.ai_actions TO service_role;
