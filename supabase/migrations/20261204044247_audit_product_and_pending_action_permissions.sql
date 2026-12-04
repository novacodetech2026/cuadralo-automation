CREATE OR REPLACE FUNCTION public.create_product_with_initial_stock(p_business_id uuid, p_name text, p_price numeric, p_stock integer DEFAULT 0, p_min_stock integer DEFAULT 0, p_unit text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_image_url text DEFAULT NULL::text, p_image_storage_path text DEFAULT NULL::text, p_barcode text DEFAULT NULL::text, p_cost_price numeric DEFAULT NULL::numeric)
 RETURNS products
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_product public.products;
begin
  if auth.uid() is null or not private.can_manage_business(p_business_id) then raise exception 'NOT_AUTHORIZED'; end if;
  if p_price::text in ('NaN','Infinity','-Infinity') or p_cost_price::text in ('NaN','Infinity','-Infinity') or p_stock < 0 or p_min_stock < 0 or p_price < 0 or (p_cost_price is not null and p_cost_price < 0) then raise exception 'INVALID_PRODUCT_VALUES'; end if;
  insert into public.products(business_id,name,price,stock,min_stock,unit,category,image_url,image_storage_path,barcode,cost_price)
  values(p_business_id,trim(p_name),p_price,p_stock,p_min_stock,nullif(trim(p_unit),''),nullif(trim(p_category),''),p_image_url,p_image_storage_path,nullif(trim(p_barcode),''),p_cost_price)
  returning * into v_product;
  if p_stock > 0 then
    insert into public.inventory_movements(business_id,product_id,type,quantity,previous_stock,new_stock,reason,source)
    values(p_business_id,v_product.id,'add',p_stock,0,p_stock,'Stock inicial','import');
  end if;
  return v_product;
end $function$;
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
  IF v_action.kind IN ('product','edit_product') AND NOT private.can_manage_business(v_business_id) THEN RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE='42501'; END IF;

  IF v_action.kind = 'expense' THEN
    IF NOT private.can_manage_business(v_business_id) THEN
      RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
    END IF;

    v_amount := NULLIF(p_payload ->> 'amount', '')::numeric;
    IF COALESCE(pg_catalog.btrim(p_payload ->> 'description'), '') = ''
       OR COALESCE(v_amount, 0) <= 0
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