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
  v_tax numeric := 0;
  v_clean_notes text := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  v_clean_reason text := NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta') THEN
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
  IF coalesce(v_sale.tax_rate,0)>0 THEN
    v_tax := CASE WHEN v_sale.tax_inclusive THEN round(v_total*v_sale.tax_rate/(100+v_sale.tax_rate),2) ELSE round(v_total*v_sale.tax_rate/100,2) END;
    IF NOT coalesce(v_sale.tax_inclusive,false) THEN v_total := v_total+v_tax; END IF;
  END IF;

  UPDATE public.sales
  SET
    payment_method = p_payment_method,
    subtotal = v_subtotal,
    discount = v_discount,
    total = v_total,
    tax_amount = v_tax,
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