-- ============================================================================
-- Cuadralo — Comprehensive AI Architecture Hardening Migration
-- Covers:
--   H1/H11: On-demand server-side product search & paginated listing (no 250 cap)
--   H2:     Persistent structured conversational memory on ai_conversations
--   H4/H6:  Product description/SKU support, audited partial edits, owner-only
--           PIN-protected product restoration (restore_archived_product)
--   H9:     Strict RBAC on ai_actions RLS + RPCs (blocking employee stock/edits)
--   H12:    Business-timezone-aware inventory movements & sales history RPCs
--   #13:    Authenticated manager wrappers for conversational bulk import flow
-- Incremental & idempotent migration.
-- ============================================================================

-- 1. Structured persistent conversational memory on public.ai_conversations (H2)
ALTER TABLE public.ai_conversations
  ADD COLUMN IF NOT EXISTS memory jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.ai_conversations
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT pg_catalog.now();

CREATE INDEX IF NOT EXISTS idx_ai_conversations_biz_user_updated
  ON public.ai_conversations (business_id, user_id, updated_at DESC);

GRANT UPDATE (memory, updated_at) ON TABLE public.ai_conversations TO authenticated;

DROP POLICY IF EXISTS ai_conversations_update_own ON public.ai_conversations;
CREATE POLICY ai_conversations_update_own ON public.ai_conversations
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.is_business_member(business_id)
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.is_business_member(business_id)
  );

-- 2. Optional description & SKU columns + active search indexes on public.products (H1, H4, H11)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS description text NULL;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sku text NULL;

CREATE INDEX IF NOT EXISTS idx_products_business_active_sku
  ON public.products (business_id, pg_catalog.lower(pg_catalog.btrim(sku)))
  WHERE archived_at IS NULL AND sku IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_business_active_category
  ON public.products (business_id, pg_catalog.lower(pg_catalog.btrim(category)))
  WHERE archived_at IS NULL AND category IS NOT NULL;

-- 3. Expand product_audit_logs action_type CHECK to support 'updated' and 'restored' (H4, H6)
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.product_audit_logs'::regclass
      AND contype = 'c'
      AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%action_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.product_audit_logs DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.product_audit_logs
  ADD CONSTRAINT product_audit_logs_action_type_check
  CHECK (action_type IN ('archived', 'restored', 'updated', 'owner_pin_configured', 'owner_pin_updated'));

-- 4. Update product archive guard trigger to allow controlled restoration ONLY via restore_archived_product RPC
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

-- 5. Owner-only, PIN-verified, audited product restoration RPC (H4)
CREATE OR REPLACE FUNCTION public.restore_archived_product(
  p_business_id uuid,
  p_product_id uuid,
  p_pin text,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_pin text := pg_catalog.btrim(COALESCE(p_pin, ''));
  v_pin private.business_owner_pins%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_restored public.products%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
  v_next_attempts integer;
  v_retry_seconds integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_pin
  FROM private.business_owner_pins
  WHERE business_id = p_business_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'PIN_NOT_CONFIGURED'
    );
  END IF;

  IF v_pin.locked_until IS NOT NULL AND v_pin.locked_until > v_now THEN
    v_retry_seconds := GREATEST(1, pg_catalog.ceil(EXTRACT(EPOCH FROM (v_pin.locked_until - v_now)))::integer);
    RETURN pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'PIN_LOCKED',
      'retryAfterSeconds', v_retry_seconds
    );
  END IF;

  IF v_clean_pin !~ '^[0-9]{4,6}$' OR NOT private.verify_owner_pin(v_clean_pin, v_pin.pin_hash) THEN
    v_next_attempts := v_pin.failed_attempts + 1;
    IF v_next_attempts >= 5 THEN
      UPDATE private.business_owner_pins
      SET
        failed_attempts = 0,
        locked_until = v_now + interval '15 minutes',
        updated_at = v_now
      WHERE business_id = p_business_id
        AND user_id = v_user_id;

      RETURN pg_catalog.jsonb_build_object(
        'ok', false,
        'code', 'PIN_LOCKED',
        'retryAfterSeconds', 900
      );
    ELSE
      UPDATE private.business_owner_pins
      SET
        failed_attempts = v_next_attempts,
        updated_at = v_now
      WHERE business_id = p_business_id
        AND user_id = v_user_id;

      RETURN pg_catalog.jsonb_build_object(
        'ok', false,
        'code', 'INVALID_PIN',
        'remainingAttempts', 5 - v_next_attempts
      );
    END IF;
  END IF;

  -- Reset failed attempts after valid PIN
  IF v_pin.failed_attempts > 0 OR v_pin.locked_until IS NOT NULL THEN
    UPDATE private.business_owner_pins
    SET
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = v_now
    WHERE business_id = p_business_id
      AND user_id = v_user_id;
  END IF;

  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
    AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'PRODUCT_NOT_FOUND'
    );
  END IF;

  IF v_product.archived_at IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'restored',
      'alreadyActive', true,
      'productId', v_product.id,
      'product', pg_catalog.to_jsonb(v_product)
    );
  END IF;

  -- Prevent restoring into a duplicate active name, barcode, or SKU
  IF EXISTS (
    SELECT 1
    FROM public.products p
    WHERE p.business_id = p_business_id
      AND p.archived_at IS NULL
      AND p.id <> v_product.id
      AND (
        pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p.name), '[[:space:]]+', ' ', 'g')) =
          pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(v_product.name), '[[:space:]]+', ' ', 'g'))
        OR (v_product.barcode IS NOT NULL AND p.barcode = v_product.barcode)
        OR (v_product.sku IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(p.sku)) = pg_catalog.lower(pg_catalog.btrim(v_product.sku)))
      )
  ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'DUPLICATE_ACTIVE_PRODUCT'
    );
  END IF;

  PERFORM pg_catalog.set_config('cuadralo.allow_product_restore', 'on', true);

  UPDATE public.products
  SET
    archived_at = NULL,
    archived_by = NULL,
    updated_at = v_now
  WHERE id = v_product.id
    AND business_id = p_business_id
  RETURNING * INTO v_restored;

  PERFORM pg_catalog.set_config('cuadralo.allow_product_restore', 'off', true);

  INSERT INTO public.product_audit_logs (
    business_id,
    product_id,
    action_type,
    previous_values,
    new_values,
    reason,
    changed_by,
    changed_at
  )
  VALUES (
    p_business_id,
    v_restored.id,
    'restored',
    pg_catalog.jsonb_build_object(
      'name', v_product.name,
      'archived_at', v_product.archived_at,
      'archived_by', v_product.archived_by
    ),
    pg_catalog.jsonb_build_object(
      'name', v_restored.name,
      'archived_at', NULL,
      'restored_by', v_user_id,
      'stock', v_restored.stock
    ),
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    v_user_id,
    v_now
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'restored',
    'alreadyActive', false,
    'productId', v_restored.id,
    'restoredAt', v_now,
    'product', pg_catalog.to_jsonb(v_restored)
  );
END;
$$;

-- 6. Accent-normalizing helper for server-side catalog search (H1 + H11)
CREATE OR REPLACE FUNCTION private.normalize_search_text(p_input text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.regexp_replace(
    pg_catalog.translate(
      pg_catalog.lower(COALESCE(p_input, '')),
      'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ',
      'aaaaaaeeeeiiiiooooouuuuncyy'
    ),
    '[^a-z0-9]+',
    ' ',
    'g'
  );
$$;

REVOKE ALL ON FUNCTION private.normalize_search_text(text) FROM PUBLIC, anon, authenticated;

-- 7. On-demand scalable product search RPC (H1 + H11 — no 250-item ceiling)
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

  -- Split normalized query into meaningful tokens (>= 2 chars)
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
      CASE WHEN v_can_manage THEN p.cost_price ELSE NULL END AS cost_price,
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
                -- Singular/plural & typo stem prefix (e.g. martillos -> martill, martilo -> marti)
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

-- 8. Paginated & filterable product listing RPC (H4 Read + H11 >250 catalog scalability)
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
      CASE WHEN v_can_manage THEN p.cost_price ELSE NULL END AS cost_price,
      p.unit,
      p.category,
      p.barcode,
      p.sku,
      p.description,
      p.image_url,
      p.archived_at
    FROM public.products p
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

-- 9. Business-timezone-aware inventory movements RPC (H12)
CREATE OR REPLACE FUNCTION public.ai_get_inventory_movements(
  p_business uuid,
  p_start date,
  p_end date,
  p_product_id uuid DEFAULT NULL,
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
  v_tz text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_start_ts timestamptz;
  v_end_ts timestamptz;
  v_total integer;
  v_rows jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_business_member(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start THEN
    RAISE EXCEPTION 'INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(NULLIF(pg_catalog.btrim(timezone), ''), 'UTC')
  INTO v_tz
  FROM public.businesses
  WHERE id = p_business;

  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;

  v_start_ts := (p_start::timestamp AT TIME ZONE v_tz);
  v_end_ts := ((p_end + 1)::timestamp AT TIME ZONE v_tz);

  WITH matched AS (
    SELECT
      im.id,
      im.product_id,
      p.name AS product_name,
      im.type,
      im.quantity,
      im.previous_stock,
      im.new_stock,
      im.reason,
      im.source,
      im.created_at
    FROM public.inventory_movements im
    LEFT JOIN public.products p
      ON p.id = im.product_id
     AND p.business_id = p_business
    WHERE im.business_id = p_business
      AND im.created_at >= v_start_ts
      AND im.created_at < v_end_ts
      AND (p_product_id IS NULL OR im.product_id = p_product_id)
  )
  SELECT
    (SELECT pg_catalog.count(*)::integer FROM matched),
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', m.id,
          'product_id', m.product_id,
          'product_name', m.product_name,
          'type', m.type,
          'quantity', m.quantity,
          'previous_stock', m.previous_stock,
          'new_stock', m.new_stock,
          'reason', m.reason,
          'source', m.source,
          'created_at', m.created_at
        )
        ORDER BY m.created_at DESC, m.id DESC
      )
      FROM (
        SELECT *
        FROM matched
        ORDER BY created_at DESC, id DESC
        LIMIT v_limit
        OFFSET v_offset
      ) m
    ), '[]'::jsonb)
  INTO v_total, v_rows;

  RETURN pg_catalog.jsonb_build_object(
    'timezone', v_tz,
    'start', p_start,
    'end', p_end,
    'total_count', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', (v_offset + v_limit) < v_total,
    'movements', v_rows
  );
END;
$$;

-- 10. Business-timezone-aware sales history RPC (H12 + H9 manager-only)
CREATE OR REPLACE FUNCTION public.ai_get_sales_history(
  p_business uuid,
  p_start date,
  p_end date,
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
  v_tz text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_start_ts timestamptz;
  v_end_ts timestamptz;
  v_total integer;
  v_active_total numeric;
  v_active_count integer;
  v_voided_count integer;
  v_rows jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start THEN
    RAISE EXCEPTION 'INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(NULLIF(pg_catalog.btrim(timezone), ''), 'UTC')
  INTO v_tz
  FROM public.businesses
  WHERE id = p_business;

  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;

  v_start_ts := (p_start::timestamp AT TIME ZONE v_tz);
  v_end_ts := ((p_end + 1)::timestamp AT TIME ZONE v_tz);

  WITH matched AS (
    SELECT
      s.id,
      s.sale_number,
      s.total,
      s.subtotal,
      s.discount,
      s.payment_method,
      s.status,
      s.created_at,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'product_id', si.product_id,
            'product_name', si.product_name,
            'quantity', si.quantity,
            'unit_price', si.unit_price,
            'line_total', si.line_total
          )
        )
        FROM public.sale_items si
        WHERE si.sale_id = s.id
          AND si.business_id = p_business
      ), '[]'::jsonb) AS items
    FROM public.sales s
    WHERE s.business_id = p_business
      AND s.created_at >= v_start_ts
      AND s.created_at < v_end_ts
  )
  SELECT
    (SELECT pg_catalog.count(*)::integer FROM matched),
    (SELECT COALESCE(pg_catalog.sum(total), 0) FROM matched WHERE status <> 'voided'),
    (SELECT pg_catalog.count(*)::integer FROM matched WHERE status <> 'voided'),
    (SELECT pg_catalog.count(*)::integer FROM matched WHERE status = 'voided'),
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', m.id,
          'sale_number', m.sale_number,
          'total', m.total,
          'subtotal', m.subtotal,
          'discount', m.discount,
          'payment_method', m.payment_method,
          'status', m.status,
          'created_at', m.created_at,
          'items', m.items
        )
        ORDER BY m.created_at DESC, m.id DESC
      )
      FROM (
        SELECT *
        FROM matched
        ORDER BY created_at DESC, id DESC
        LIMIT v_limit
        OFFSET v_offset
      ) m
    ), '[]'::jsonb)
  INTO v_total, v_active_total, v_active_count, v_voided_count, v_rows;

  RETURN pg_catalog.jsonb_build_object(
    'timezone', v_tz,
    'start', p_start,
    'end', p_end,
    'total_count', v_total,
    'active_count', v_active_count,
    'voided_count', v_voided_count,
    'active_total', v_active_total,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', (v_offset + v_limit) < v_total,
    'sales', v_rows
  );
END;
$$;

-- 11. Harden ai_actions kinds & RBAC RLS policy (H4 + H9: employees ONLY 'sale', managers add/edit/stock/expense, owners add archive/restore)
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.ai_actions'::regclass
      AND contype = 'c'
      AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.ai_actions DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.ai_actions
  ADD CONSTRAINT ai_actions_kind_check
  CHECK (kind IN ('sale', 'expense', 'stock', 'product', 'edit_product', 'archive_product', 'restore_product'));

DROP POLICY IF EXISTS ai_actions_insert_authorized ON public.ai_actions;
CREATE POLICY ai_actions_insert_authorized ON public.ai_actions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.is_business_member(business_id)
    AND (
      kind = 'sale'
      OR (kind IN ('expense', 'stock', 'product', 'edit_product') AND private.can_manage_business(business_id))
      OR (kind IN ('archive_product', 'restore_product') AND private.is_business_owner(business_id))
    )
  );

-- 12. Upgrade confirm_ai_action: partial edit_product audit log + sku/description + PIN-only guard for archive/restore (H4, H6, H9)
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
    RETURN a.result;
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

    -- Record audit trail entry for product edit (H6)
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
          r := jsonb_set(r, '{product}', pg_catalog.to_jsonb(v_updated));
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

-- 13. Verified completion marker for PIN-protected AI actions (archive_product / restore_product)
-- Only marks executed AFTER verifying actual DB state so it cannot be spoofed without running the real PIN RPC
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
    RETURN v_action.result;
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

-- 14. Authenticated manager wrappers for conversational bulk imports (#13)
CREATE OR REPLACE FUNCTION public.stage_inventory_import_for_user(
  p_business uuid,
  p_conversation uuid,
  p_hash text,
  p_mode text,
  p_rows jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_conv_id uuid := p_conversation;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_conv_id IS NULL THEN
    SELECT c.id
    INTO v_conv_id
    FROM public.ai_conversations c
    WHERE c.business_id = p_business
      AND c.user_id = v_user_id
    ORDER BY c.created_at DESC
    LIMIT 1;

    IF v_conv_id IS NULL THEN
      INSERT INTO public.ai_conversations (business_id, user_id)
      VALUES (p_business, v_user_id)
      RETURNING id INTO v_conv_id;
    END IF;
  END IF;

  RETURN public.stage_inventory_import(
    p_business,
    v_user_id,
    v_conv_id,
    p_hash,
    p_mode,
    p_rows
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_inventory_import(p_job uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_job public.ai_import_jobs%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_job
  FROM public.ai_import_jobs
  WHERE id = p_job
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR NOT private.can_manage_business(v_job.business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_job.status = 'executed' THEN
    RAISE EXCEPTION 'IMPORT_ALREADY_EXECUTED';
  END IF;

  UPDATE public.ai_import_jobs
  SET status = 'cancelled'
  WHERE id = p_job;

  RETURN pg_catalog.jsonb_build_object('status', 'cancelled', 'jobId', p_job);
END;
$$;

-- 15. Lock down EXECUTE privileges on all new and updated functions
REVOKE ALL ON FUNCTION public.restore_archived_product(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_search_products(uuid, text, integer, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_list_products(uuid, text, text, numeric, numeric, text, boolean, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_get_inventory_movements(uuid, date, date, uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_get_sales_history(uuid, date, date, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.confirm_ai_action(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_owner_pin_ai_action(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.stage_inventory_import_for_user(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_inventory_import(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.restore_archived_product(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_search_products(uuid, text, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_list_products(uuid, text, text, numeric, numeric, text, boolean, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_get_inventory_movements(uuid, date, date, uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_get_sales_history(uuid, date, date, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ai_action(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_owner_pin_ai_action(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stage_inventory_import_for_user(uuid, uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_inventory_import(uuid) TO authenticated;
