-- ============================================================================
-- FASE 2 — Blindaje P0 de permisos de empleados e información financiera
-- Incremental, idempotent migration (never modifies historical migrations).
--
-- Security guarantees enforced strictly at the PostgreSQL / PostgREST layer:
--   1. Confidential product acquisition costs moved into manager-only vault
--      `public.product_costs` (NOT published to `supabase_realtime`, RLS
--      strictly `private.can_manage_business(business_id)`).
--   2. `public.products.cost_price` backfilled into `public.product_costs`,
--      scrubbed to NULL on disk (eliminating Realtime WAL leakage), and
--      auto-vaulted via trigger if any legacy/service path writes it.
--   3. Column-level privilege lockdown on `public.products`:
--      - `SELECT * FROM public.products` -> 42501 permission denied
--      - `SELECT cost_price FROM public.products` -> 42501 permission denied
--      - Direct `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE` -> 42501 permission denied
--      - Operational columns remain readable via PostgREST/RLS and safe view
--        `public.products_catalog` (`security_invoker = true`).
--   4. Audited manager RPCs (`get_business_products`, `update_business_product`,
--      `create_product_with_initial_stock`, `confirm_ai_action`,
--      `complete_manual_sale`, `complete_sale`, `update_sale`,
--      `ai_search_products`, `ai_list_products`, `ai_inventory_summary`,
--      `ai_business_metrics`) read/write `public.product_costs` seamlessly.
--   5. `public.ai_business_metrics` strictly rejects employees (`FORBIDDEN_BUSINESS`).
--   6. New `public.get_my_recent_sales` returns ONLY the authenticated caller's
--      own completed sales (`created_by = auth.uid()`), zero costs/margins.
--   7. Automatic invalidation trigger on `public.business_members` cancels
--      unauthorized pending AI actions, staged imports, and manager memory
--      immediately upon role downgrade or membership revocation.
-- ============================================================================

-- 1. Composite unique constraint on public.products (id, business_id) for tenant-safe FK
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND conname = 'products_id_business_id_key'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_id_business_id_key UNIQUE (id, business_id);
  END IF;
END;
$$;

-- 2. Manager-only confidential cost vault (never added to supabase_realtime)
CREATE TABLE IF NOT EXISTS public.product_costs (
  product_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  cost_price numeric(12, 2) NULL CHECK (cost_price IS NULL OR cost_price >= 0),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT product_costs_product_tenant_fkey
    FOREIGN KEY (product_id, business_id)
    REFERENCES public.products (id, business_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_product_costs_business_product
  ON public.product_costs (business_id, product_id);

ALTER TABLE public.product_costs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_costs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_costs TO authenticated;

DROP POLICY IF EXISTS product_costs_select_manager ON public.product_costs;
CREATE POLICY product_costs_select_manager
  ON public.product_costs
  FOR SELECT
  TO authenticated
  USING (private.can_manage_business(business_id));

-- 3. Update archive integrity guard so cost-vault zeroing works on archived rows too
CREATE OR REPLACE FUNCTION private.guard_product_archive_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = OLD.business_id) THEN
      RAISE EXCEPTION 'PRODUCT_PHYSICAL_DELETE_FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id THEN
      RAISE EXCEPTION 'IMMUTABLE_PRODUCT_IDENTITY' USING ERRCODE = '42501';
    END IF;

    -- Allow controlled restoration strictly inside public.restore_archived_product RPC
    IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN
      IF COALESCE(pg_catalog.current_setting('cuadralo.allow_product_restore', true), '') = 'on' THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'PRODUCT_ARCHIVE_IMMUTABLE' USING ERRCODE = '42501';
    END IF;

    IF (NEW.archived_at IS DISTINCT FROM OLD.archived_at OR NEW.archived_by IS DISTINCT FROM OLD.archived_by)
       AND COALESCE(pg_catalog.current_setting('cuadralo.allow_product_archive', true), '') <> 'on' THEN
      RAISE EXCEPTION 'FORBIDDEN_ARCHIVE_MUTATION' USING ERRCODE = '42501';
    END IF;

    IF OLD.archived_at IS NOT NULL THEN
      -- Allow controlled cost-vault scrub (setting products.cost_price -> NULL only)
      IF COALESCE(pg_catalog.current_setting('cuadralo.allow_cost_vault_sync', true), '') = 'on'
         AND OLD.cost_price IS NOT NULL
         AND NEW.cost_price IS NULL
         AND NEW.name IS NOT DISTINCT FROM OLD.name
         AND NEW.price IS NOT DISTINCT FROM OLD.price
         AND NEW.stock IS NOT DISTINCT FROM OLD.stock
         AND NEW.min_stock IS NOT DISTINCT FROM OLD.min_stock
         AND NEW.unit IS NOT DISTINCT FROM OLD.unit
         AND NEW.category IS NOT DISTINCT FROM OLD.category
         AND NEW.image_url IS NOT DISTINCT FROM OLD.image_url
         AND NEW.image_storage_path IS NOT DISTINCT FROM OLD.image_storage_path
         AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode
         AND NEW.sku IS NOT DISTINCT FROM OLD.sku
         AND NEW.description IS NOT DISTINCT FROM OLD.description
         AND NEW.archived_at IS NOT DISTINCT FROM OLD.archived_at
         AND NEW.archived_by IS NOT DISTINCT FROM OLD.archived_by THEN
        RETURN NEW;
      END IF;

      IF COALESCE(pg_catalog.current_setting('cuadralo.allow_archived_stock_restore', true), '') <> 'on' THEN
        RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', OLD.name;
      END IF;

      IF NEW.name IS DISTINCT FROM OLD.name
         OR NEW.price IS DISTINCT FROM OLD.price
         OR NEW.min_stock IS DISTINCT FROM OLD.min_stock
         OR NEW.unit IS DISTINCT FROM OLD.unit
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.image_url IS DISTINCT FROM OLD.image_url
         OR NEW.image_storage_path IS DISTINCT FROM OLD.image_storage_path
         OR NEW.barcode IS DISTINCT FROM OLD.barcode
         OR NEW.sku IS DISTINCT FROM OLD.sku
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.cost_price IS DISTINCT FROM OLD.cost_price
         OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
         OR NEW.archived_by IS DISTINCT FROM OLD.archived_by THEN
        RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', OLD.name;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_product_archive_integrity() FROM PUBLIC, anon, authenticated;

-- 4. Backfill existing product acquisition costs into vault and scrub public.products.cost_price
DO $$
BEGIN
  PERFORM pg_catalog.set_config('cuadralo.allow_cost_vault_sync', 'on', true);

  INSERT INTO public.product_costs (product_id, business_id, cost_price, updated_at)
  SELECT p.id, p.business_id, p.cost_price, COALESCE(p.updated_at, pg_catalog.now())
  FROM public.products p
  WHERE p.cost_price IS NOT NULL
  ON CONFLICT (product_id) DO UPDATE
    SET cost_price = EXCLUDED.cost_price,
        updated_at = EXCLUDED.updated_at;

  UPDATE public.products
  SET cost_price = NULL
  WHERE cost_price IS NOT NULL;
END;
$$;

-- 5. Defense-in-depth trigger: if any legacy/service path writes products.cost_price,
--    immediately vault it into product_costs and zero products.cost_price so WAL never retains it.
CREATE OR REPLACE FUNCTION private.sync_product_cost_to_vault()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.cost_price IS NOT NULL THEN
    INSERT INTO public.product_costs (product_id, business_id, cost_price, updated_at)
    VALUES (NEW.id, NEW.business_id, NEW.cost_price, pg_catalog.now())
    ON CONFLICT (product_id) DO UPDATE
      SET cost_price = EXCLUDED.cost_price,
          updated_at = EXCLUDED.updated_at;

    PERFORM pg_catalog.set_config('cuadralo.allow_cost_vault_sync', 'on', true);

    UPDATE public.products
    SET cost_price = NULL
    WHERE id = NEW.id
      AND cost_price IS NOT NULL;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_product_cost_to_vault() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_product_cost_to_vault ON public.products;
CREATE TRIGGER trg_sync_product_cost_to_vault
  AFTER INSERT OR UPDATE OF cost_price ON public.products
  FOR EACH ROW
  WHEN (NEW.cost_price IS NOT NULL)
  EXECUTE FUNCTION private.sync_product_cost_to_vault();

-- 6. Column-level privilege lockdown on public.products (blocks SELECT * and SELECT cost_price)
REVOKE ALL ON TABLE public.products FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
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
  sku,
  description,
  archived_at,
  archived_by,
  created_at,
  updated_at
) ON TABLE public.products TO authenticated;

-- 7. Safe operational catalog view (never contains cost_price, respects caller RLS)
CREATE OR REPLACE VIEW public.products_catalog
WITH (security_invoker = true)
AS
SELECT
  id,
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
  sku,
  description,
  archived_at,
  archived_by,
  created_at,
  updated_at
FROM public.products;

REVOKE ALL ON public.products_catalog FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.products_catalog TO authenticated;

-- 8. Update private.get_product_cost_price to read from confidential vault
CREATE OR REPLACE FUNCTION private.get_product_cost_price(p_business_id uuid, p_product_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
    WHEN private.can_manage_business(p_business_id) THEN (
      SELECT COALESCE(pc.cost_price, p.cost_price)
      FROM public.products p
      LEFT JOIN public.product_costs pc
        ON pc.product_id = p.id
       AND pc.business_id = p.business_id
      WHERE p.id = p_product_id
        AND p.business_id = p_business_id
      LIMIT 1
    )
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.get_product_cost_price(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_product_cost_price(uuid, uuid) TO authenticated;

-- 9. Role-aware catalog fetch RPC for application screens (replaces direct SELECT cost_price)
CREATE OR REPLACE FUNCTION public.get_business_products(
  p_business_id uuid,
  p_include_archived boolean DEFAULT false
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  name text,
  price numeric,
  stock integer,
  min_stock integer,
  unit text,
  category text,
  image_url text,
  image_storage_path text,
  barcode text,
  sku text,
  description text,
  cost_price numeric,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_can_manage boolean;
  v_is_owner boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  v_can_manage := private.can_manage_business(p_business_id);
  v_is_owner := private.is_business_owner(p_business_id);

  IF COALESCE(p_include_archived, false) AND NOT v_is_owner THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.business_id,
    p.name,
    p.price,
    p.stock,
    p.min_stock,
    p.unit,
    p.category,
    p.image_url,
    p.image_storage_path,
    p.barcode,
    p.sku,
    p.description,
    CASE WHEN v_can_manage THEN COALESCE(pc.cost_price, p.cost_price) ELSE NULL::numeric END AS cost_price,
    p.archived_at,
    p.archived_by,
    p.created_at,
    p.updated_at
  FROM public.products p
  LEFT JOIN public.product_costs pc
    ON pc.product_id = p.id
   AND pc.business_id = p.business_id
  WHERE p.business_id = p_business_id
    AND (
      (COALESCE(p_include_archived, false) AND p.archived_at IS NOT NULL)
      OR (NOT COALESCE(p_include_archived, false) AND p.archived_at IS NULL)
    )
  ORDER BY p.created_at DESC, p.id DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_business_products(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_business_products(uuid, boolean) TO authenticated;

-- 10. Audited, manager-only partial product update RPC (replaces direct UPDATE on public.products)
CREATE OR REPLACE FUNCTION public.update_business_product(
  p_business_id uuid,
  p_product_id uuid,
  p_patch jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing public.products%ROWTYPE;
  v_existing_cost numeric;
  v_updated public.products%ROWTYPE;
  v_next_name text;
  v_next_price numeric;
  v_next_min_stock integer;
  v_next_unit text;
  v_next_category text;
  v_next_image_url text;
  v_next_image_storage_path text;
  v_next_barcode text;
  v_next_sku text;
  v_next_description text;
  v_next_cost_price numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.products p
  WHERE p.id = p_product_id
    AND p.business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  IF v_existing.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_existing.name;
  END IF;

  SELECT COALESCE(pc.cost_price, v_existing.cost_price)
  INTO v_existing_cost
  FROM public.product_costs pc
  WHERE pc.product_id = v_existing.id
    AND pc.business_id = p_business_id;

  v_next_name := CASE
    WHEN p_patch ? 'name' THEN pg_catalog.btrim(COALESCE(p_patch ->> 'name', ''))
    ELSE v_existing.name
  END;

  v_next_price := CASE
    WHEN p_patch ? 'price' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'price', '')), '')::numeric
    ELSE v_existing.price
  END;

  v_next_min_stock := CASE
    WHEN p_patch ? 'min_stock' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'min_stock', '')), '')::integer
    ELSE v_existing.min_stock
  END;

  v_next_unit := CASE
    WHEN p_patch ? 'unit' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'unit', '')), '')
    ELSE v_existing.unit
  END;

  v_next_category := CASE
    WHEN p_patch ? 'category' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'category', '')), '')
    ELSE v_existing.category
  END;

  v_next_image_url := CASE
    WHEN p_patch ? 'image_url' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'image_url', '')), '')
    ELSE v_existing.image_url
  END;

  v_next_image_storage_path := CASE
    WHEN p_patch ? 'image_storage_path' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'image_storage_path', '')), '')
    ELSE v_existing.image_storage_path
  END;

  v_next_barcode := CASE
    WHEN p_patch ? 'barcode' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'barcode', '')), '')
    ELSE v_existing.barcode
  END;

  v_next_sku := CASE
    WHEN p_patch ? 'sku' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'sku', '')), '')
    ELSE v_existing.sku
  END;

  v_next_description := CASE
    WHEN p_patch ? 'description' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'description', '')), '')
    ELSE v_existing.description
  END;

  v_next_cost_price := CASE
    WHEN p_patch ? 'cost_price' THEN NULLIF(pg_catalog.btrim(COALESCE(p_patch ->> 'cost_price', '')), '')::numeric
    ELSE v_existing_cost
  END;

  IF pg_catalog.char_length(COALESCE(v_next_name, '')) = 0
     OR v_next_price IS NULL
     OR v_next_price < 0
     OR v_next_price::text IN ('NaN', 'Infinity', '-Infinity')
     OR v_next_min_stock IS NULL
     OR v_next_min_stock < 0
     OR (v_next_cost_price IS NOT NULL AND (v_next_cost_price < 0 OR v_next_cost_price::text IN ('NaN', 'Infinity', '-Infinity'))) THEN
    RAISE EXCEPTION 'INVALID_PRODUCT';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.business_id = p_business_id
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
    image_url = v_next_image_url,
    image_storage_path = v_next_image_storage_path,
    barcode = v_next_barcode,
    sku = v_next_sku,
    description = v_next_description,
    updated_at = pg_catalog.now()
  WHERE id = v_existing.id
    AND business_id = p_business_id
  RETURNING * INTO v_updated;

  IF p_patch ? 'cost_price' THEN
    IF v_next_cost_price IS NULL THEN
      DELETE FROM public.product_costs
      WHERE product_id = v_existing.id
        AND business_id = p_business_id;
    ELSE
      INSERT INTO public.product_costs (product_id, business_id, cost_price, updated_at)
      VALUES (v_existing.id, p_business_id, v_next_cost_price, pg_catalog.now())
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
    p_business_id,
    v_updated.id,
    'updated',
    pg_catalog.jsonb_build_object(
      'name', v_existing.name,
      'price', v_existing.price,
      'min_stock', v_existing.min_stock,
      'unit', v_existing.unit,
      'category', v_existing.category,
      'image_url', v_existing.image_url,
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
      'image_url', v_updated.image_url,
      'barcode', v_updated.barcode,
      'sku', v_updated.sku,
      'description', v_updated.description,
      'cost_price', v_next_cost_price
    ),
    'Edición de producto',
    v_user_id
  );

  RETURN pg_catalog.to_jsonb(v_updated) || pg_catalog.jsonb_build_object('cost_price', v_next_cost_price);
END;
$$;

REVOKE ALL ON FUNCTION public.update_business_product(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_business_product(uuid, uuid, jsonb) TO authenticated;

-- 11. Update create_product_with_initial_stock to store cost_price strictly in product_costs vault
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
    NULL
  )
  RETURNING * INTO v_product;

  IF p_cost_price IS NOT NULL THEN
    INSERT INTO public.product_costs (product_id, business_id, cost_price, updated_at)
    VALUES (v_product.id, p_business_id, p_cost_price, pg_catalog.now())
    ON CONFLICT (product_id) DO UPDATE
      SET cost_price = EXCLUDED.cost_price,
          updated_at = EXCLUDED.updated_at;
  END IF;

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

  -- Return in-memory cost_price to the authorized manager caller while keeping products.cost_price NULL on disk
  v_product.cost_price := p_cost_price;
  RETURN v_product;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_product_with_initial_stock(
  uuid, text, numeric, integer, integer, text, text, text, text, text, numeric
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_product_with_initial_stock(
  uuid, text, numeric, integer, integer, text, text, text, text, text, numeric
) TO authenticated;

-- 12. Update complete_manual_sale to snapshot unit_cost_at_sale from confidential vault
CREATE OR REPLACE FUNCTION public.complete_manual_sale(
  p_business_id uuid,
  p_payment_method text,
  p_items jsonb,
  p_discount numeric DEFAULT 0,
  p_notes text DEFAULT NULL::text,
  p_idempotency_key text DEFAULT NULL::text,
  p_discount_type text DEFAULT 'fixed'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_product_cost numeric;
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

  SELECT * INTO v_settings FROM public.businesses WHERE id = p_business_id;
  IF p_discount_type IS NULL OR p_discount_type NOT IN ('fixed','percentage') OR v_discount::text IN ('NaN','Infinity','-Infinity') OR (p_discount_type = 'percentage' AND v_discount > 100) OR (v_discount > 0 AND NOT COALESCE(v_settings.discounts_enabled, false)) THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_items) e WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::integer <= 0 OR e->>'unitPrice' IS NOT NULL) THEN
    RAISE EXCEPTION 'INVALID_CART_ITEM';
  END IF;
  IF v_discount < 0 THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_items) e WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::integer <= 0 OR (e->>'productId') IS NULL) THEN
    RAISE EXCEPTION 'INVALID_CART_ITEM';
  END IF;

  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array('complete_manual_sale', v_user_id, p_payment_method, p_items, COALESCE(p_discount, 0), v_clean_notes, p_discount_type)::text, 'UTF8')), 'hex');

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  IF v_clean_idempotency IS NOT NULL THEN
    SELECT s.id, s.request_fingerprint
    INTO v_existing_sale_id, v_existing_fingerprint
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
    business_id, sale_number, subtotal, discount, total,
    payment_method, status, notes, created_by, updated_by,
    idempotency_key, request_fingerprint
  )
  VALUES (
    p_business_id, v_next_sale_number, 0, v_discount, 0,
    p_payment_method, 'completed', v_clean_notes, v_user_id, v_user_id,
    v_clean_idempotency, v_fingerprint
  )
  RETURNING * INTO v_sale;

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

    IF v_product.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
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

    SELECT COALESCE(pc.cost_price, v_product.cost_price)
    INTO v_product_cost
    FROM public.product_costs pc
    WHERE pc.product_id = v_product.id
      AND pc.business_id = p_business_id;

    v_unit_price := COALESCE(v_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_new_stock := v_product.stock - v_item.qty;

    INSERT INTO public.sale_items (
      sale_id, business_id, product_id, product_name, unit,
      quantity, unit_price, line_total, unit_cost_at_sale
    )
    VALUES (
      v_sale.id, p_business_id, v_product.id, v_product.name, v_product.unit,
      v_item.qty, v_unit_price, v_line_total, NULLIF(v_product_cost, 0)
    );

    UPDATE public.products
    SET stock = v_new_stock, updated_at = pg_catalog.now()
    WHERE id = v_product.id;

    INSERT INTO public.inventory_movements (
      business_id, product_id, type, quantity, previous_stock, new_stock, reason, source
    )
    VALUES (
      p_business_id, v_product.id, 'remove', v_item.qty,
      v_product.stock, v_new_stock, 'Venta #' || v_next_sale_number, 'sale'
    );

    IF v_new_stock = 0 AND v_product.stock > 0 THEN
      INSERT INTO public.notifications (business_id, user_id, type, title, message)
      VALUES (p_business_id, v_user_id, 'out_of_stock', 'Producto agotado', v_product.name || ' se quedó sin unidades disponibles.');
    ELSIF v_new_stock <= v_product.min_stock AND v_product.stock > v_product.min_stock THEN
      INSERT INTO public.notifications (business_id, user_id, type, title, message)
      VALUES (p_business_id, v_user_id, 'low_stock', 'Stock bajo', v_product.name || ' tiene solamente ' || v_new_stock || CASE WHEN v_new_stock = 1 THEN ' unidad.' ELSE ' unidades.' END);
    END IF;
  END LOOP;

  IF p_discount_type = 'percentage' THEN
    v_discount := pg_catalog.round(v_subtotal * v_discount / 100, 2);
  END IF;
  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_base := pg_catalog.round(v_subtotal - v_discount, 2);
  IF COALESCE(v_settings.tax_enabled, false) THEN
    v_rate := v_settings.tax_rate;
    IF v_rate IS NULL OR v_rate::text IN ('NaN','Infinity','-Infinity') OR v_rate < 0 OR v_rate > 100 THEN
      RAISE EXCEPTION 'INVALID_TAX_RATE';
    END IF;
    v_tax := CASE
      WHEN v_settings.tax_inclusive THEN pg_catalog.round(v_base * v_rate / (100 + v_rate), 2)
      ELSE pg_catalog.round(v_base * v_rate / 100, 2)
    END;
  END IF;
  v_total := v_base + CASE WHEN COALESCE(v_settings.tax_inclusive, false) THEN 0 ELSE v_tax END;

  UPDATE public.sales
  SET
    subtotal = v_subtotal,
    discount = v_discount,
    total = v_total,
    tax_amount = v_tax,
    tax_rate = v_rate,
    tax_name = CASE WHEN v_settings.tax_enabled THEN v_settings.tax_name ELSE NULL END,
    tax_inclusive = COALESCE(v_settings.tax_enabled AND v_settings.tax_inclusive, false)
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  INSERT INTO public.notifications (business_id, user_id, type, title, message)
  VALUES (
    p_business_id, v_user_id, 'sale_completed', 'Venta registrada',
    'Venta #' || v_next_sale_number || ' de RD$' || pg_catalog.to_char(v_total, 'FM999G999G990D00') || ' registrada correctamente.'
  );

  v_snapshot := public.build_sale_json(v_sale.id);

  INSERT INTO public.sale_audit_logs (
    business_id, sale_id, action_type, previous_values, new_values, reason, changed_by
  )
  VALUES (
    p_business_id, v_sale.id, 'created', NULL, v_snapshot, v_clean_notes, v_user_id
  );

  RETURN v_snapshot;
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_manual_sale(uuid, text, jsonb, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_manual_sale(uuid, text, jsonb, numeric, text, text, text) TO authenticated;

-- 13. Update complete_sale (AI / RPC sales) to snapshot unit_cost_at_sale from confidential vault
CREATE OR REPLACE FUNCTION public.complete_sale(
  p_business_id uuid,
  p_payment_method text,
  p_items jsonb,
  p_discount numeric DEFAULT 0,
  p_notes text DEFAULT NULL::text,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_product_cost numeric;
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

  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_items) e WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::integer <= 0 OR (e->>'productId') IS NULL) THEN
    RAISE EXCEPTION 'INVALID_CART_ITEM';
  END IF;

  v_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array('complete_sale', v_user_id, p_payment_method, p_items, COALESCE(p_discount, 0), v_clean_notes)::text, 'UTF8')), 'hex');

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sales:' || p_business_id::text, 0));

  IF v_clean_idempotency IS NOT NULL THEN
    SELECT s.id, s.request_fingerprint
    INTO v_existing_sale_id, v_existing_fingerprint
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
    business_id, sale_number, subtotal, discount, total,
    payment_method, status, notes, created_by, updated_by,
    idempotency_key, request_fingerprint
  )
  VALUES (
    p_business_id, v_next_sale_number, 0, v_discount, 0,
    p_payment_method, 'completed', v_clean_notes, v_user_id, v_user_id,
    v_clean_idempotency, v_fingerprint
  )
  RETURNING * INTO v_sale;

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

    IF v_product.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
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

    SELECT COALESCE(pc.cost_price, v_product.cost_price)
    INTO v_product_cost
    FROM public.product_costs pc
    WHERE pc.product_id = v_product.id
      AND pc.business_id = p_business_id;

    v_unit_price := COALESCE(v_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_new_stock := v_product.stock - v_item.qty;

    INSERT INTO public.sale_items (
      sale_id, business_id, product_id, product_name, unit,
      quantity, unit_price, line_total, unit_cost_at_sale
    )
    VALUES (
      v_sale.id, p_business_id, v_product.id, v_product.name, v_product.unit,
      v_item.qty, v_unit_price, v_line_total, NULLIF(v_product_cost, 0)
    );

    UPDATE public.products
    SET stock = v_new_stock, updated_at = pg_catalog.now()
    WHERE id = v_product.id;

    INSERT INTO public.inventory_movements (
      business_id, product_id, type, quantity, previous_stock, new_stock, reason, source
    )
    VALUES (
      p_business_id, v_product.id, 'remove', v_item.qty,
      v_product.stock, v_new_stock, 'Venta #' || v_next_sale_number, 'sale'
    );

    IF v_new_stock = 0 AND v_product.stock > 0 THEN
      INSERT INTO public.notifications (business_id, user_id, type, title, message)
      VALUES (p_business_id, v_user_id, 'out_of_stock', 'Producto agotado', v_product.name || ' se quedó sin unidades disponibles.');
    ELSIF v_new_stock <= v_product.min_stock AND v_product.stock > v_product.min_stock THEN
      INSERT INTO public.notifications (business_id, user_id, type, title, message)
      VALUES (p_business_id, v_user_id, 'low_stock', 'Stock bajo', v_product.name || ' tiene solamente ' || v_new_stock || CASE WHEN v_new_stock = 1 THEN ' unidad.' ELSE ' unidades.' END);
    END IF;
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_total := pg_catalog.round(v_subtotal - v_discount, 2);

  UPDATE public.sales
  SET subtotal = v_subtotal, discount = v_discount, total = v_total
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  INSERT INTO public.notifications (business_id, user_id, type, title, message)
  VALUES (
    p_business_id, v_user_id, 'sale_completed', 'Venta registrada',
    'Venta #' || v_next_sale_number || ' de RD$' || pg_catalog.to_char(v_total, 'FM999G999G990D00') || ' registrada correctamente.'
  );

  v_snapshot := public.build_sale_json(v_sale.id);

  INSERT INTO public.sale_audit_logs (
    business_id, sale_id, action_type, previous_values, new_values, reason, changed_by
  )
  VALUES (
    p_business_id, v_sale.id, 'created', NULL, v_snapshot, v_clean_notes, v_user_id
  );

  RETURN v_snapshot;
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_sale(uuid, text, jsonb, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale(uuid, text, jsonb, numeric, text, text) TO authenticated;

-- 14. Update update_sale to snapshot unit_cost_at_sale from confidential vault
CREATE OR REPLACE FUNCTION public.update_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_payment_method text,
  p_items jsonb,
  p_discount numeric DEFAULT 0,
  p_notes text DEFAULT NULL::text,
  p_reason text DEFAULT NULL::text
)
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
  v_product_cost numeric;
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
        CONTINUE;
      END IF;
    END IF;

    v_delta := v_diff.new_qty - v_diff.old_qty;

    IF v_delta > 0 THEN
      IF v_product.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
      END IF;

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
        business_id, product_id, type, quantity, previous_stock, new_stock, reason, source
      )
      VALUES (
        p_business_id, v_product.id, 'remove', v_delta,
        v_product.stock, v_new_stock, 'Edición de venta #' || v_sale.sale_number, 'sale'
      );

      IF v_new_stock = 0 AND v_product.stock > 0 THEN
        INSERT INTO public.notifications (business_id, user_id, type, title, message)
        VALUES (p_business_id, v_user_id, 'out_of_stock', 'Producto agotado', v_product.name || ' se quedó sin unidades disponibles.');
      ELSIF v_new_stock <= v_product.min_stock AND v_product.stock > v_product.min_stock THEN
        INSERT INTO public.notifications (business_id, user_id, type, title, message)
        VALUES (p_business_id, v_user_id, 'low_stock', 'Stock bajo', v_product.name || ' tiene solamente ' || v_new_stock || CASE WHEN v_new_stock = 1 THEN ' unidad.' ELSE ' unidades.' END);
      END IF;

    ELSIF v_delta < 0 THEN
      IF v_product.archived_at IS NOT NULL THEN
        PERFORM pg_catalog.set_config('cuadralo.allow_archived_stock_restore', 'on', true);
      END IF;

      v_new_stock := v_product.stock + pg_catalog.abs(v_delta);

      UPDATE public.products
      SET stock = v_new_stock, updated_at = pg_catalog.now()
      WHERE id = v_product.id;

      INSERT INTO public.inventory_movements (
        business_id, product_id, type, quantity, previous_stock, new_stock, reason, source
      )
      VALUES (
        p_business_id, v_product.id, 'add', pg_catalog.abs(v_delta),
        v_product.stock, v_new_stock, 'Edición de venta #' || v_sale.sale_number, 'return'
      );
    END IF;
  END LOOP;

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

    SELECT COALESCE(pc.cost_price, v_product.cost_price)
    INTO v_product_cost
    FROM public.product_costs pc
    WHERE pc.product_id = v_product.id
      AND pc.business_id = p_business_id;

    v_unit_price := COALESCE(v_new_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_new_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.sale_items (
      sale_id, business_id, product_id, product_name, unit,
      quantity, unit_price, line_total, unit_cost_at_sale
    )
    VALUES (
      v_sale.id, p_business_id, v_product.id, v_product.name, v_product.unit,
      v_new_item.qty, v_unit_price, v_line_total, NULLIF(v_product_cost, 0)
    );
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_total := pg_catalog.round(v_subtotal - v_discount, 2);
  IF COALESCE(v_sale.tax_rate, 0) > 0 THEN
    v_tax := CASE
      WHEN v_sale.tax_inclusive THEN pg_catalog.round(v_total * v_sale.tax_rate / (100 + v_sale.tax_rate), 2)
      ELSE pg_catalog.round(v_total * v_sale.tax_rate / 100, 2)
    END;
    IF NOT COALESCE(v_sale.tax_inclusive, false) THEN
      v_total := v_total + v_tax;
    END IF;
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
    business_id, sale_id, action_type, previous_values, new_values, reason, changed_by
  )
  VALUES (
    p_business_id, v_sale.id, 'edited', v_previous_snapshot, v_new_snapshot,
    COALESCE(v_clean_reason, v_clean_notes), v_user_id
  );

  RETURN v_new_snapshot;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_sale(uuid, uuid, text, jsonb, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sale(uuid, uuid, text, jsonb, numeric, text, text) TO authenticated;

-- 15. Harden public.ai_business_metrics: SECURITY DEFINER + manager-only + vault costs
CREATE OR REPLACE FUNCTION public.ai_business_metrics(p_business uuid, p_start date, p_end date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  tz text;
  result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start THEN
    RAISE EXCEPTION 'Invalid period';
  END IF;

  SELECT COALESCE(NULLIF(pg_catalog.btrim(timezone), ''), 'UTC')
  INTO tz
  FROM public.businesses
  WHERE id = p_business;

  IF tz IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;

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
    SELECT
      prod.id,
      prod.business_id,
      prod.name,
      prod.price,
      prod.stock,
      prod.min_stock,
      COALESCE(pc.cost_price, prod.cost_price) AS cost_price
    FROM public.products prod
    LEFT JOIN public.product_costs pc
      ON pc.product_id = prod.id
     AND pc.business_id = prod.business_id
    WHERE prod.business_id = p_business
      AND prod.archived_at IS NULL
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
      'cost_value', (SELECT COALESCE(sum(stock * COALESCE(cost_price, 0)), 0) FROM p),
      'out_of_stock', (SELECT count(*) FROM p WHERE stock = 0),
      'low_stock', (SELECT count(*) FROM p WHERE stock <= min_stock),
      'alerts', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(stock)) FROM stock), '[]'::jsonb)
    ),
    'estimated_gross_profit_at_current_cost', (
      SELECT CASE
        WHEN count(*) FILTER (WHERE COALESCE(p.cost_price, private.get_product_cost_price(p_business, i.product_id)) IS NULL OR COALESCE(p.cost_price, private.get_product_cost_price(p_business, i.product_id)) <= 0) > 0 THEN NULL
        ELSE COALESCE(sum(i.line_total - i.quantity * COALESCE(p.cost_price, private.get_product_cost_price(p_business, i.product_id))), 0)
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

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.ai_business_metrics(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_business_metrics(uuid, date, date) TO authenticated;

-- 16. Update ai_search_products, ai_list_products, ai_inventory_summary to read costs from product_costs vault (manager-only)
CREATE OR REPLACE FUNCTION public.ai_search_products(
  p_business uuid,
  p_query text,
  p_limit integer DEFAULT 20,
  p_include_archived boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_can_manage boolean;
  v_is_owner boolean;
  v_raw text := pg_catalog.btrim(COALESCE(p_query, ''));
  v_norm text;
  v_tokens text[];
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 60);
  v_rows jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  v_can_manage := private.can_manage_business(p_business);
  v_is_owner := private.is_business_owner(p_business);

  IF p_include_archived AND NOT v_is_owner THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  v_norm := pg_catalog.btrim(private.normalize_search_text(v_raw));
  IF v_norm = '' THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT ARRAY(
    SELECT tok
    FROM pg_catalog.unnest(pg_catalog.string_to_array(v_norm, ' ')) AS tok
    WHERE pg_catalog.length(tok) >= 2
    LIMIT 6
  ) INTO v_tokens;

  WITH candidates AS (
    SELECT
      p.id,
      p.name,
      p.stock,
      p.min_stock,
      p.price,
      CASE WHEN v_can_manage THEN COALESCE(pc.cost_price, p.cost_price) ELSE NULL END AS cost_price,
      p.unit,
      p.category,
      p.barcode,
      p.sku,
      p.description,
      p.image_url,
      p.archived_at,
      private.normalize_search_text(p.name) AS norm_name,
      private.normalize_search_text(COALESCE(p.category, '')) AS norm_category,
      private.normalize_search_text(COALESCE(p.description, '')) AS norm_desc
    FROM public.products p
    LEFT JOIN public.product_costs pc
      ON pc.product_id = p.id
     AND pc.business_id = p.business_id
    WHERE p.business_id = p_business
      AND (
        (p_include_archived AND p.archived_at IS NOT NULL)
        OR (NOT p_include_archived AND p.archived_at IS NULL)
      )
  ),
  scored AS (
    SELECT
      c.*,
      (
        (c.barcode IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(c.barcode)) = pg_catalog.lower(v_raw))
        OR (c.sku IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(c.sku)) = pg_catalog.lower(v_raw))
      ) AS is_exact_code,
      (
        CASE WHEN c.barcode IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(c.barcode)) = pg_catalog.lower(v_raw) THEN 100 ELSE 0 END
        + CASE WHEN c.sku IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(c.sku)) = pg_catalog.lower(v_raw) THEN 100 ELSE 0 END
        + CASE WHEN pg_catalog.btrim(c.norm_name) = v_norm THEN 95 ELSE 0 END
        + CASE WHEN c.norm_name LIKE '%' || v_norm || '%' THEN 70 ELSE 0 END
        + CASE WHEN v_norm LIKE '%' || pg_catalog.btrim(c.norm_name) || '%' AND pg_catalog.length(pg_catalog.btrim(c.norm_name)) >= 3 THEN 65 ELSE 0 END
        + COALESCE((
            SELECT SUM(
              CASE
                WHEN c.norm_name LIKE '%' || tok || '%' THEN 35
                WHEN pg_catalog.length(tok) >= 4
                     AND c.norm_name LIKE '%' || pg_catalog.left(tok, GREATEST(3, pg_catalog.length(tok) - 2)) || '%' THEN 22
                WHEN pg_catalog.length(tok) >= 5
                     AND c.norm_name LIKE '%' || pg_catalog.left(tok, 4) || '%' THEN 14
                WHEN c.norm_category LIKE '%' || tok || '%' THEN 10
                WHEN c.norm_desc LIKE '%' || tok || '%' THEN 8
                WHEN c.sku IS NOT NULL AND pg_catalog.lower(c.sku) LIKE '%' || tok || '%' THEN 28
                WHEN c.barcode IS NOT NULL AND pg_catalog.lower(c.barcode) LIKE '%' || tok || '%' THEN 28
                ELSE 0
              END
            )
            FROM pg_catalog.unnest(v_tokens) AS tok
          ), 0)
      ) AS match_score
    FROM candidates c
  ),
  filtered AS (
    SELECT *
    FROM scored
    WHERE match_score > 0
      AND (
        NOT EXISTS (SELECT 1 FROM scored sx WHERE sx.is_exact_code)
        OR is_exact_code
      )
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'stock', s.stock,
        'min_stock', s.min_stock,
        'price', s.price,
        'cost_price', s.cost_price,
        'unit', s.unit,
        'category', s.category,
        'barcode', s.barcode,
        'sku', s.sku,
        'description', s.description,
        'image_url', s.image_url,
        'archived_at', s.archived_at
      )
      ORDER BY s.match_score DESC, pg_catalog.length(s.name) ASC, s.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT *
    FROM filtered
    ORDER BY match_score DESC, pg_catalog.length(name) ASC, name ASC
    LIMIT v_limit
  ) s;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.ai_search_products(uuid, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_search_products(uuid, text, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_list_products(
  p_business uuid,
  p_category text DEFAULT NULL,
  p_stock_filter text DEFAULT 'all',
  p_min_price numeric DEFAULT NULL,
  p_max_price numeric DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_include_archived boolean DEFAULT false,
  p_limit integer DEFAULT 25,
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
  v_can_manage boolean;
  v_is_owner boolean;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_stock_filter text := COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(p_stock_filter)), ''), 'all');
  v_cat_norm text := NULLIF(pg_catalog.btrim(private.normalize_search_text(p_category)), '');
  v_search_norm text := NULLIF(pg_catalog.btrim(private.normalize_search_text(p_search)), '');
  v_total integer;
  v_items jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  v_can_manage := private.can_manage_business(p_business);
  v_is_owner := private.is_business_owner(p_business);

  IF p_include_archived AND NOT v_is_owner THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_stock_filter NOT IN ('all', 'low_stock', 'out_of_stock', 'in_stock', 'attention') THEN
    RAISE EXCEPTION 'INVALID_STOCK_FILTER' USING ERRCODE = '22023';
  END IF;

  WITH filtered AS (
    SELECT
      p.id,
      p.name,
      p.stock,
      p.min_stock,
      p.price,
      CASE WHEN v_can_manage THEN COALESCE(pc.cost_price, p.cost_price) ELSE NULL END AS cost_price,
      p.unit,
      p.category,
      p.barcode,
      p.sku,
      p.description,
      p.image_url,
      p.archived_at
    FROM public.products p
    LEFT JOIN public.product_costs pc
      ON pc.product_id = p.id
     AND pc.business_id = p.business_id
    WHERE p.business_id = p_business
      AND (
        (p_include_archived AND p.archived_at IS NOT NULL)
        OR (NOT p_include_archived AND p.archived_at IS NULL)
      )
      AND (v_cat_norm IS NULL OR private.normalize_search_text(COALESCE(p.category, '')) LIKE '%' || v_cat_norm || '%')
      AND (p_min_price IS NULL OR p.price >= p_min_price)
      AND (p_max_price IS NULL OR p.price <= p_max_price)
      AND (
        v_search_norm IS NULL
        OR private.normalize_search_text(p.name) LIKE '%' || v_search_norm || '%'
        OR (p.barcode IS NOT NULL AND pg_catalog.lower(p.barcode) LIKE '%' || pg_catalog.lower(pg_catalog.btrim(p_search)) || '%')
        OR (p.sku IS NOT NULL AND pg_catalog.lower(p.sku) LIKE '%' || pg_catalog.lower(pg_catalog.btrim(p_search)) || '%')
      )
      AND (
        v_stock_filter = 'all'
        OR (v_stock_filter = 'out_of_stock' AND p.stock = 0)
        OR (v_stock_filter = 'low_stock' AND p.stock > 0 AND p.stock <= COALESCE(p.min_stock, 0))
        OR (v_stock_filter = 'attention' AND p.stock <= COALESCE(p.min_stock, 0))
        OR (v_stock_filter = 'in_stock' AND p.stock > 0)
      )
  )
  SELECT
    (SELECT pg_catalog.count(*)::integer FROM filtered),
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', f.id,
          'name', f.name,
          'stock', f.stock,
          'min_stock', f.min_stock,
          'price', f.price,
          'cost_price', f.cost_price,
          'unit', f.unit,
          'category', f.category,
          'barcode', f.barcode,
          'sku', f.sku,
          'description', f.description,
          'image_url', f.image_url,
          'archived_at', f.archived_at
        )
        ORDER BY f.name ASC, f.id ASC
      )
      FROM (
        SELECT *
        FROM filtered
        ORDER BY name ASC, id ASC
        LIMIT v_limit
        OFFSET v_offset
      ) f
    ), '[]'::jsonb)
  INTO v_total, v_items;

  RETURN pg_catalog.jsonb_build_object(
    'products', v_items,
    'total_count', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', (v_offset + v_limit) < v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_list_products(uuid, text, text, numeric, numeric, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_list_products(uuid, text, text, numeric, numeric, text, boolean, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_inventory_summary(
  p_business uuid,
  p_category text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_can_manage boolean;
  v_is_owner boolean;
  v_cat_clean text := NULLIF(pg_catalog.btrim(COALESCE(p_category, '')), '');
  v_cat_norm text;
  v_registered integer := 0;
  v_total_units bigint := 0;
  v_in_stock integer := 0;
  v_out_of_stock integer := 0;
  v_low_stock integer := 0;
  v_attention integer := 0;
  v_categories integer := 0;
  v_archived integer := NULL;
  v_retail_value numeric := NULL;
  v_cost_value numeric := NULL;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  v_can_manage := private.can_manage_business(p_business);
  v_is_owner := private.is_business_owner(p_business);

  IF v_cat_clean IS NOT NULL THEN
    v_cat_norm := NULLIF(pg_catalog.btrim(private.normalize_search_text(v_cat_clean)), '');
  END IF;

  SELECT
    pg_catalog.count(*)::integer,
    COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)), 0)::bigint,
    pg_catalog.count(*) FILTER (WHERE p.stock > 0)::integer,
    pg_catalog.count(*) FILTER (WHERE p.stock <= 0)::integer,
    pg_catalog.count(*) FILTER (WHERE p.stock > 0 AND p.stock <= COALESCE(p.min_stock, 0))::integer,
    pg_catalog.count(*) FILTER (WHERE p.stock <= COALESCE(p.min_stock, 0))::integer,
    pg_catalog.count(DISTINCT NULLIF(pg_catalog.btrim(COALESCE(p.category, '')), ''))::integer,
    CASE
      WHEN v_can_manage THEN COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)::numeric * COALESCE(p.price, 0)), 0)
      ELSE NULL
    END,
    CASE
      WHEN v_can_manage THEN COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)::numeric * COALESCE(pc.cost_price, p.cost_price, 0)), 0)
      ELSE NULL
    END
  INTO
    v_registered,
    v_total_units,
    v_in_stock,
    v_out_of_stock,
    v_low_stock,
    v_attention,
    v_categories,
    v_retail_value,
    v_cost_value
  FROM public.products p
  LEFT JOIN public.product_costs pc
    ON pc.product_id = p.id
   AND pc.business_id = p.business_id
  WHERE p.business_id = p_business
    AND p.archived_at IS NULL
    AND (
      v_cat_norm IS NULL
      OR private.normalize_search_text(COALESCE(p.category, '')) LIKE '%' || v_cat_norm || '%'
    );

  IF v_is_owner THEN
    SELECT pg_catalog.count(*)::integer
    INTO v_archived
    FROM public.products p
    WHERE p.business_id = p_business
      AND p.archived_at IS NOT NULL
      AND (
        v_cat_norm IS NULL
        OR private.normalize_search_text(COALESCE(p.category, '')) LIKE '%' || v_cat_norm || '%'
      );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'registered_products', v_registered,
    'total_available_units', v_total_units,
    'in_stock_products', v_in_stock,
    'out_of_stock_products', v_out_of_stock,
    'low_stock_products', v_low_stock,
    'attention_products', v_attention,
    'categories_count', v_categories,
    'archived_products', v_archived,
    'total_retail_value', v_retail_value,
    'total_cost_value', v_cost_value,
    'category_filter', v_cat_clean
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_inventory_summary(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_inventory_summary(uuid, text) TO authenticated;

-- 17. Update confirm_ai_action to read/write costs in product_costs vault (preserving FIX 08 idempotency)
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

-- 18. Harden update_ai_action_payload (explicit owner/manager guards & 42501 error codes)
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

-- 19. Employee-safe own-sales RPC (strictly scoped to created_by = auth.uid(), zero cost/margin/other users)
CREATE OR REPLACE FUNCTION public.get_my_recent_sales(
  p_business_id uuid,
  p_limit integer DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 50);
  v_sales jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', s.id,
        'sale_number', s.sale_number,
        'subtotal', s.subtotal,
        'discount', s.discount,
        'total', s.total,
        'payment_method', s.payment_method,
        'status', s.status,
        'notes', s.notes,
        'created_at', s.created_at,
        'items', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'product_id', si.product_id,
              'product_name', si.product_name,
              'quantity', si.quantity,
              'unit_price', si.unit_price,
              'line_total', si.line_total
            )
            ORDER BY si.id ASC
          )
          FROM public.sale_items si
          WHERE si.sale_id = s.id
            AND si.business_id = p_business_id
        ), '[]'::jsonb)
      )
      ORDER BY s.created_at DESC, s.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_sales
  FROM (
    SELECT *
    FROM public.sales
    WHERE business_id = p_business_id
      AND created_by = v_user_id
    ORDER BY created_at DESC, id DESC
    LIMIT v_limit
  ) s;

  RETURN pg_catalog.jsonb_build_object(
    'sales', v_sales,
    'count', pg_catalog.jsonb_array_length(v_sales)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_recent_sales(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_recent_sales(uuid, integer) TO authenticated;

-- 20. Automatic AI action, import job, and memory invalidation on role downgrade or membership removal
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
      SET memory = COALESCE(memory, '{}'::jsonb) - 'pendingImport' - 'lastArchivedProduct',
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

DROP TRIGGER IF EXISTS trg_invalidate_ai_state_on_membership_change ON public.business_members;
CREATE TRIGGER trg_invalidate_ai_state_on_membership_change
  AFTER UPDATE OF role OR DELETE ON public.business_members
  FOR EACH ROW
  EXECUTE FUNCTION private.invalidate_ai_state_on_membership_change();
