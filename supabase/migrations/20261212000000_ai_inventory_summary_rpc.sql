-- ============================================================================
-- Cuadralo AI — Safe Aggregate Inventory Summary RPC
-- Provides exact, live, multi-tenant, RBAC-enforced inventory counts so
-- Cuadralo AI can answer inventory questions directly in a single read-only
-- Function Calling step without unnecessary clarifications or file requests:
--   - registered_products   (active catalog products)
--   - total_available_units (sum of available stock units across active items)
--   - in_stock_products     (stock > 0)
--   - out_of_stock_products (stock <= 0)
--   - low_stock_products    (stock > 0 AND stock <= COALESCE(min_stock, 0))
--   - attention_products    (stock <= COALESCE(min_stock, 0))
--   - archived_products     (owner-only; NULL for admin/employee)
--   - total_retail_value / total_cost_value (manager-only; NULL for employee)
-- Incremental & idempotent migration.
-- ============================================================================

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
      WHEN v_can_manage THEN COALESCE(pg_catalog.sum(GREATEST(p.stock, 0)::numeric * COALESCE(p.cost_price, 0)), 0)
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
