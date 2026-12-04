-- Cuadralo AI Final Stabilization Migration (FIX 06 & FIX 08)
-- Idempotent migration: never modifies historical migrations.
--   FIX 06: Revoke residual PUBLIC/anon EXECUTE privileges on SECURITY DEFINER
--           functions `create_product_with_initial_stock` and `adjust_inventory`,
--           and pin `search_path = pg_catalog, pg_temp`.
--   FIX 08: Return explicit `already_executed: true` flag on idempotent / concurrent
--           re-confirmation of `confirm_ai_action` and `complete_owner_pin_ai_action`
--           so the Edge Function never emits duplicate confirmation messages.

-- 1. FIX 06: Harden `public.create_product_with_initial_stock` with pinned search_path
CREATE OR REPLACE FUNCTION public.create_product_with_initial_stock(
  p_business_id uuid,
  p_name text,
  p_price numeric,
  p_stock integer DEFAULT 0,
  p_min_stock integer DEFAULT 0,
  p_unit text DEFAULT NULL::text,
  p_category text DEFAULT NULL::text,
  p_image_url text DEFAULT NULL::text,
  p_image_storage_path text DEFAULT NULL::text,
  p_barcode text DEFAULT NULL::text,
  p_cost_price numeric DEFAULT NULL::numeric
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF p_price::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_cost_price::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_stock < 0
     OR p_min_stock < 0
     OR p_price < 0
     OR (p_cost_price IS NOT NULL AND p_cost_price < 0) THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_VALUES';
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
    pg_catalog.btrim(p_name),
    p_price,
    p_stock,
    p_min_stock,
    NULLIF(pg_catalog.btrim(p_unit), ''),
    NULLIF(pg_catalog.btrim(p_category), ''),
    p_image_url,
    p_image_storage_path,
    NULLIF(pg_catalog.btrim(p_barcode), ''),
    p_cost_price
  )
  RETURNING * INTO v_product;

  IF p_stock > 0 THEN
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
      p_stock,
      0,
      p_stock,
      'Stock inicial',
      'import'
    );
  END IF;

  RETURN v_product;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_product_with_initial_stock(
  uuid, text, numeric, integer, integer, text, text, text, text, text, numeric
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_product_with_initial_stock(
  uuid, text, numeric, integer, integer, text, text, text, text, text, numeric
) TO authenticated;

-- 2. FIX 06: Revoke residual PUBLIC/anon EXECUTE on `public.adjust_inventory`
ALTER FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text)
  SET search_path TO 'pg_catalog', 'pg_temp';

REVOKE ALL ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text)
  TO authenticated;

-- 3. FIX 08: Return explicit `already_executed: true` on re-confirmation / race in `confirm_ai_action`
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

  IF a.created_at < pg_catalog.now() - interval '15 minutes' THEN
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
      ELSE v_existing.cost_price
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
      cost_price = v_next_cost_price,
      updated_at = pg_catalog.now()
    WHERE business_id = b
      AND id = v_existing.id
    RETURNING * INTO v_updated;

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
        'cost_price', v_existing.cost_price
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
        'cost_price', v_updated.cost_price
      ),
      'Cuadralo AI',
      u
    );

    r := pg_catalog.to_jsonb(v_updated);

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
          r := pg_catalog.jsonb_set(r, '{product}', pg_catalog.to_jsonb(v_updated));
        ELSIF FOUND THEN
          r := pg_catalog.to_jsonb(v_updated);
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

-- 4. FIX 08: Return explicit `already_executed: true` on idempotent re-completion in `complete_owner_pin_ai_action`
CREATE OR REPLACE FUNCTION public.complete_owner_pin_ai_action(p_action_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_action public.ai_actions%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_product_id uuid;
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_action
  FROM public.ai_actions
  WHERE id = p_action_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR NOT private.is_business_owner(v_action.business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_action.kind NOT IN ('archive_product', 'restore_product') THEN
    RAISE EXCEPTION 'INVALID_ACTION_KIND';
  END IF;

  IF v_action.status = 'executed' THEN
    RETURN CASE
      WHEN pg_catalog.jsonb_typeof(v_action.result) = 'object'
        THEN v_action.result || pg_catalog.jsonb_build_object('already_executed', true)
      ELSE pg_catalog.jsonb_build_object('already_executed', true, 'result', v_action.result)
    END;
  END IF;

  IF v_action.status <> 'pending' THEN
    RAISE EXCEPTION 'ACTION_NOT_PENDING';
  END IF;

  v_product_id := (v_action.payload ->> 'product_id')::uuid;
  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = v_product_id
    AND business_id = v_action.business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND';
  END IF;

  IF v_action.kind = 'archive_product' AND v_product.archived_at IS NULL THEN
    RAISE EXCEPTION 'PRODUCT_NOT_ARCHIVED_YET';
  END IF;

  IF v_action.kind = 'restore_product' AND v_product.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'PRODUCT_STILL_ARCHIVED';
  END IF;

  v_result := pg_catalog.jsonb_build_object(
    'productId', v_product.id,
    'productName', v_product.name,
    'stock', v_product.stock,
    'archivedAt', v_product.archived_at,
    'status', CASE WHEN v_action.kind = 'archive_product' THEN 'archived' ELSE 'restored' END
  );

  UPDATE public.ai_actions
  SET
    status = 'executed',
    executed_at = pg_catalog.now(),
    updated_at = pg_catalog.now(),
    result = v_result
  WHERE id = p_action_id;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_owner_pin_ai_action(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_owner_pin_ai_action(uuid) TO authenticated;
