-- ============================================================================
-- Cuadralo — Soft-Delete (Archive) Products, Owner Security PIN (Hashed +
-- Rate-Limited), Product Audit Trail, Active-Catalog Isolation & Historical
-- Sales/Reports Integrity.
-- Incremental & idempotent migration.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

GRANT USAGE ON SCHEMA private TO authenticated;

-- 1. Ensure private RBAC helpers exist with safe search_path
CREATE OR REPLACE FUNCTION private.is_business_member(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = (SELECT auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION private.can_manage_business(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND bm.role IN ('owner', 'admin')
    );
$$;

CREATE OR REPLACE FUNCTION private.is_business_owner(target_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND target_business_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = (SELECT auth.uid())
        AND bm.role = 'owner'
    );
$$;

REVOKE ALL ON FUNCTION private.is_business_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_manage_business(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_business_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_business_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_business(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_business_owner(uuid) TO authenticated;

-- 2. Add soft-delete columns & active-catalog partial indexes to public.products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS archived_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_products_business_active_created
  ON public.products (business_id, created_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_products_business_active_name
  ON public.products (business_id, pg_catalog.lower(pg_catalog.btrim(name)))
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_products_business_active_barcode
  ON public.products (business_id, barcode)
  WHERE archived_at IS NULL AND barcode IS NOT NULL;

-- 3. Block physical product deletes and enforce active-only RLS on public.products
REVOKE DELETE ON TABLE public.products FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS products_delete_manager ON public.products;

DROP POLICY IF EXISTS products_select_member ON public.products;
CREATE POLICY products_select_member ON public.products
  FOR SELECT TO authenticated
  USING (private.is_business_member(business_id) AND archived_at IS NULL);

DROP POLICY IF EXISTS products_insert_member ON public.products;
CREATE POLICY products_insert_member ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_manage_business(business_id)
    AND archived_at IS NULL
    AND archived_by IS NULL
  );

DROP POLICY IF EXISTS products_update_member ON public.products;
CREATE POLICY products_update_member ON public.products
  FOR UPDATE TO authenticated
  USING (private.can_manage_business(business_id) AND archived_at IS NULL)
  WITH CHECK (
    private.can_manage_business(business_id)
    AND archived_at IS NULL
    AND archived_by IS NULL
  );

-- Guard trigger on public.products:
-- - Prevents physical deletion while parent business exists
-- - Prevents direct archived_at/archived_by tampering outside archive_product RPC
-- - Prevents reactivating or editing an archived product (only allows stock
--   restoration during void_sale/update_sale without reactivating)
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

    IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN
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

DROP TRIGGER IF EXISTS trg_products_guard_archive ON public.products;
CREATE TRIGGER trg_products_guard_archive
  BEFORE UPDATE OR DELETE ON public.products
  FOR EACH ROW EXECUTE FUNCTION private.guard_product_archive_integrity();

-- 4. Private server-side Owner Security PIN table (hashed via pgcrypto bcrypt + rate-limited)
CREATE TABLE IF NOT EXISTS private.business_owner_pins (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (business_id, user_id)
);

ALTER TABLE private.business_owner_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.business_owner_pins FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.hash_owner_pin(p_pin text)
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, extensions, public, pg_temp
AS $$
  SELECT crypt(p_pin, gen_salt('bf', 10));
$$;

CREATE OR REPLACE FUNCTION private.verify_owner_pin(p_pin text, p_hash text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, extensions, public, pg_temp
AS $$
  SELECT p_pin IS NOT NULL
    AND p_hash IS NOT NULL
    AND pg_catalog.char_length(p_pin) BETWEEN 4 AND 6
    AND crypt(p_pin, p_hash) = p_hash;
$$;

CREATE OR REPLACE FUNCTION private.get_product_cost_price(p_business_id uuid, p_product_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
    WHEN private.can_manage_business(p_business_id) THEN (
      SELECT p.cost_price
      FROM public.products p
      WHERE p.id = p_product_id
        AND p.business_id = p_business_id
      LIMIT 1
    )
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.hash_owner_pin(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.verify_owner_pin(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.get_product_cost_price(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_product_cost_price(uuid, uuid) TO authenticated;

-- 5. Product & Security Audit Log Table (append-only, same security model as sale_audit_logs)
CREATE TABLE IF NOT EXISTS public.product_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NULL REFERENCES public.products(id) ON DELETE SET NULL,
  action_type text NOT NULL CHECK (action_type IN ('archived', 'owner_pin_configured', 'owner_pin_updated')),
  previous_values jsonb NULL,
  new_values jsonb NOT NULL,
  reason text NULL,
  changed_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_product_audit_logs_business_product_changed
  ON public.product_audit_logs (business_id, product_id, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_audit_logs_business_changed
  ON public.product_audit_logs (business_id, changed_at DESC);

ALTER TABLE public.product_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_audit_logs TO authenticated;

DROP POLICY IF EXISTS product_audit_logs_select_manager ON public.product_audit_logs;
CREATE POLICY product_audit_logs_select_manager ON public.product_audit_logs
  FOR SELECT TO authenticated
  USING (private.can_manage_business(business_id));

-- 6. Owner Security PIN Status & Configuration RPCs (never expose PIN or hash)
CREATE OR REPLACE FUNCTION public.get_owner_pin_status(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_pin private.business_owner_pins%ROWTYPE;
  v_retry_seconds integer := 0;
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
    AND user_id = v_user_id;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'hasPin', false,
      'isLocked', false,
      'retryAfterSeconds', 0,
      'updatedAt', NULL
    );
  END IF;

  IF v_pin.locked_until IS NOT NULL AND v_pin.locked_until > pg_catalog.now() THEN
    v_retry_seconds := GREATEST(1, pg_catalog.ceil(EXTRACT(EPOCH FROM (v_pin.locked_until - pg_catalog.now())))::integer);
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'hasPin', true,
    'isLocked', v_retry_seconds > 0,
    'retryAfterSeconds', v_retry_seconds,
    'updatedAt', v_pin.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_owner_security_pin(
  p_business_id uuid,
  p_new_pin text,
  p_current_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_new text := pg_catalog.btrim(COALESCE(p_new_pin, ''));
  v_clean_current text := pg_catalog.btrim(COALESCE(p_current_pin, ''));
  v_pin private.business_owner_pins%ROWTYPE;
  v_next_attempts integer;
  v_retry_seconds integer;
  v_new_hash text;
  v_now timestamptz := pg_catalog.now();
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

  IF v_clean_new !~ '^[0-9]{4,6}$' THEN
    RAISE EXCEPTION 'INVALID_PIN_FORMAT' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_pin
  FROM private.business_owner_pins
  WHERE business_id = p_business_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_pin.locked_until IS NOT NULL AND v_pin.locked_until > v_now THEN
      v_retry_seconds := GREATEST(1, pg_catalog.ceil(EXTRACT(EPOCH FROM (v_pin.locked_until - v_now)))::integer);
      RETURN pg_catalog.jsonb_build_object(
        'ok', false,
        'code', 'PIN_LOCKED',
        'retryAfterSeconds', v_retry_seconds
      );
    END IF;

    IF v_clean_current = '' OR NOT private.verify_owner_pin(v_clean_current, v_pin.pin_hash) THEN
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

    v_new_hash := private.hash_owner_pin(v_clean_new);

    UPDATE private.business_owner_pins
    SET
      pin_hash = v_new_hash,
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = v_now
    WHERE business_id = p_business_id
      AND user_id = v_user_id;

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
      NULL,
      'owner_pin_updated',
      NULL,
      pg_catalog.jsonb_build_object('configured', true, 'updatedAt', v_now),
      'Owner security PIN updated',
      v_user_id
    );

    RETURN pg_catalog.jsonb_build_object(
      'ok', true,
      'hasPin', true,
      'updatedAt', v_now
    );
  END IF;

  v_new_hash := private.hash_owner_pin(v_clean_new);

  INSERT INTO private.business_owner_pins (
    business_id,
    user_id,
    pin_hash,
    failed_attempts,
    locked_until,
    created_at,
    updated_at
  )
  VALUES (
    p_business_id,
    v_user_id,
    v_new_hash,
    0,
    NULL,
    v_now,
    v_now
  );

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
    NULL,
    'owner_pin_configured',
    NULL,
    pg_catalog.jsonb_build_object('configured', true, 'updatedAt', v_now),
    'Owner security PIN configured',
    v_user_id
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'hasPin', true,
    'updatedAt', v_now
  );
END;
$$;

-- 7. Atomic, Idempotent, Owner-Only & PIN-Protected Archive Product RPC
CREATE OR REPLACE FUNCTION public.archive_product(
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
  v_clean_reason text := NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '');
  v_pin private.business_owner_pins%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_updated public.products%ROWTYPE;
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

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:null';
  END IF;

  -- Lock owner PIN record for atomic rate-limit & lockout enforcement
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

  -- PIN verified: reset rate-limit counters
  UPDATE private.business_owner_pins
  SET
    failed_attempts = 0,
    locked_until = NULL,
    updated_at = v_now
  WHERE business_id = p_business_id
    AND user_id = v_user_id;

  -- Lock target product row (serializes strictly against concurrent sales/adjustments/archives)
  SELECT *
  INTO v_product
  FROM public.products p
  WHERE p.id = p_product_id
    AND p.business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  -- Idempotent response if already archived (prevents duplicate audit entries on double submit)
  IF v_product.archived_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'archived',
      'alreadyArchived', true,
      'productId', v_product.id,
      'archivedAt', v_product.archived_at,
      'archivedBy', v_product.archived_by
    );
  END IF;

  PERFORM pg_catalog.set_config('cuadralo.allow_product_archive', 'on', true);

  UPDATE public.products
  SET
    archived_at = v_now,
    archived_by = v_user_id,
    updated_at = v_now
  WHERE id = v_product.id
    AND business_id = p_business_id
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
    p_business_id,
    v_updated.id,
    'archived',
    pg_catalog.to_jsonb(v_product),
    pg_catalog.to_jsonb(v_updated),
    COALESCE(v_clean_reason, 'Producto archivado del catálogo activo'),
    v_user_id
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'archived',
    'alreadyArchived', false,
    'productId', v_updated.id,
    'archivedAt', v_updated.archived_at,
    'archivedBy', v_updated.archived_by
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_owner_pin_status(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_owner_security_pin(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.archive_product(uuid, uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_owner_pin_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_owner_security_pin(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_product(uuid, uuid, text, text) TO authenticated;

-- 8. Update complete_manual_sale to reject archived products atomically under row lock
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
      v_item.qty, v_unit_price, v_line_total, NULLIF(v_product.cost_price, 0)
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

-- 9. Update complete_sale (AI / RPC sales) to reject archived products under row lock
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
      v_item.qty, v_unit_price, v_line_total, NULLIF(v_product.cost_price, 0)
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

-- 10. Update adjust_inventory to strictly reject archived products
CREATE OR REPLACE FUNCTION public.adjust_inventory(
  p_business_id uuid,
  p_product_id uuid,
  p_type text,
  p_quantity integer,
  p_reason text DEFAULT NULL::text
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_product public.products;
  v_new_stock integer;
  v_source text;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('add','remove') OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'INVALID_ADJUSTMENT';
  END IF;

  SELECT *
  INTO v_product
  FROM public.products
  WHERE id = p_product_id
    AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND';
  END IF;

  IF v_product.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
  END IF;

  v_new_stock := CASE WHEN p_type = 'add' THEN v_product.stock + p_quantity ELSE v_product.stock - p_quantity END;
  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'NEGATIVE_STOCK_NOT_ALLOWED';
  END IF;

  UPDATE public.products
  SET stock = v_new_stock, updated_at = pg_catalog.now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  v_source := CASE
    WHEN pg_catalog.lower(COALESCE(p_reason, '')) LIKE '%repos%' OR pg_catalog.lower(COALESCE(p_reason, '')) LIKE '%compra%' THEN 'purchase'
    ELSE 'manual_adjustment'
  END;

  INSERT INTO public.inventory_movements(business_id, product_id, type, quantity, previous_stock, new_stock, reason, source)
  VALUES(
    p_business_id, p_product_id, p_type, p_quantity,
    CASE WHEN p_type = 'add' THEN v_new_stock - p_quantity ELSE v_new_stock + p_quantity END,
    v_new_stock,
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Corrección'),
    v_source
  );

  IF v_new_stock <= v_product.min_stock THEN
    INSERT INTO public.notifications(business_id, type, title, message)
    VALUES(
      p_business_id,
      CASE WHEN v_new_stock = 0 THEN 'out_of_stock' ELSE 'low_stock' END,
      CASE WHEN v_new_stock = 0 THEN 'Producto agotado' ELSE 'Stock bajo' END,
      v_product.name || CASE WHEN v_new_stock = 0 THEN ' está agotado.' ELSE ' tiene ' || v_new_stock || ' unidades restantes.' END
    );
  END IF;

  RETURN v_product;
END;
$function$;

-- 11. Update void_sale so historical sales of archived products void cleanly WITHOUT reactivating them
CREATE OR REPLACE FUNCTION public.void_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_sale public.sales%ROWTYPE;
  v_previous_snapshot jsonb;
  v_new_snapshot jsonb;
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_new_stock integer;
  v_clean_reason text := NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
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

  IF v_sale.external_payment_ref IS NOT NULL OR v_sale.fiscal_document_number IS NOT NULL THEN
    RAISE EXCEPTION 'SALE_LOCKED_EXTERNAL_OR_FISCAL';
  END IF;

  IF v_sale.status = 'voided' THEN
    RAISE EXCEPTION 'SALE_ALREADY_VOIDED';
  END IF;

  v_previous_snapshot := public.build_sale_json(v_sale.id);

  -- Allow stock restoration on archived products strictly without clearing archived_at
  PERFORM pg_catalog.set_config('cuadralo.allow_archived_stock_restore', 'on', true);

  FOR v_item IN
    SELECT si.product_id, SUM(si.quantity)::integer AS qty
    FROM public.sale_items si
    WHERE si.sale_id = v_sale.id
      AND si.product_id IS NOT NULL
    GROUP BY si.product_id
    ORDER BY si.product_id ASC
  LOOP
    SELECT *
    INTO v_product
    FROM public.products p
    WHERE p.id = v_item.product_id
      AND p.business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    v_new_stock := v_product.stock + v_item.qty;

    UPDATE public.products
    SET stock = v_new_stock, updated_at = pg_catalog.now()
    WHERE id = v_product.id;

    INSERT INTO public.inventory_movements (
      business_id, product_id, type, quantity, previous_stock, new_stock, reason, source
    )
    VALUES (
      p_business_id, v_product.id, 'add', v_item.qty,
      v_product.stock, v_new_stock, 'Anulación de venta #' || v_sale.sale_number, 'return'
    );
  END LOOP;

  UPDATE public.sales
  SET
    status = 'voided',
    voided_at = pg_catalog.now(),
    voided_by = v_user_id,
    void_reason = v_clean_reason,
    updated_by = v_user_id,
    updated_at = pg_catalog.now()
  WHERE id = v_sale.id;

  v_new_snapshot := public.build_sale_json(v_sale.id);

  INSERT INTO public.sale_audit_logs (
    business_id, sale_id, action_type, previous_values, new_values, reason, changed_by
  )
  VALUES (
    p_business_id, v_sale.id, 'voided', v_previous_snapshot, v_new_snapshot, v_clean_reason, v_user_id
  );

  RETURN v_new_snapshot;
END;
$$;

-- 12. Update update_sale: forbid adding/increasing archived products, allow reducing/removing without reactivation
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

    v_unit_price := COALESCE(v_new_item.custom_unit_price, v_product.price);
    v_line_total := pg_catalog.round(v_unit_price * v_new_item.qty, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.sale_items (
      sale_id, business_id, product_id, product_name, unit,
      quantity, unit_price, line_total, unit_cost_at_sale
    )
    VALUES (
      v_sale.id, p_business_id, v_product.id, v_product.name, v_product.unit,
      v_new_item.qty, v_unit_price, v_line_total, NULLIF(v_product.cost_price, 0)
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

-- 13. Update AI action validation & execution to reject archived products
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
  IF a.kind IN ('product', 'edit_product', 'stock') AND NOT private.can_manage_business(b) THEN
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
        AND p.archived_at IS NULL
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
        AND p.archived_at IS NULL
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
  IF v_action.kind IN ('product','edit_product','stock') AND NOT private.can_manage_business(v_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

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
      IF v_product.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
      END IF;
      IF v_unit_price IS NOT NULL AND (v_unit_price::text IN ('NaN','Infinity','-Infinity') OR (v_unit_price <> v_product.price AND NOT private.can_manage_business(v_business_id))) THEN
        RAISE EXCEPTION 'FORBIDDEN_PRICE_OVERRIDE';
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
    IF v_product.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'PRODUCT_ARCHIVED:%', v_product.name;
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

-- 14. Update AI alerts & AI business metrics to exclude archived products from active inventory
-- while preserving 100% of historical sales & financial profit metrics
CREATE OR REPLACE FUNCTION public.ai_inventory_alerts(p_business uuid)
RETURNS TABLE(id uuid, name text, stock integer, min_stock integer)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT p.id, p.name, p.stock, p.min_stock
  FROM public.products p
  WHERE p.business_id = p_business
    AND p.archived_at IS NULL
    AND auth.uid() IS NOT NULL
    AND p.stock <= COALESCE(p.min_stock, 0)
  ORDER BY p.stock, p.id
  LIMIT 50
$$;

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
      AND archived_at IS NULL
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
$function$;

-- 15. Update bulk inventory import matching & confirmation to consider ONLY active products
CREATE OR REPLACE FUNCTION public.stage_inventory_import(
  p_business uuid,
  p_user uuid,
  p_conversation uuid,
  p_hash text,
  p_mode text,
  p_rows jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  j uuid;
  r jsonb;
  n text;
  b text;
  pr numeric;
  q integer;
  e jsonb;
  ids uuid[];
  idx integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.business_members WHERE business_id = p_business AND user_id = p_user AND role IN ('owner','admin')) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ai_conversations WHERE id = p_conversation AND business_id = p_business AND user_id = p_user) THEN
    RAISE EXCEPTION 'INVALID_CONVERSATION';
  END IF;
  IF pg_catalog.jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_rows) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'INVALID_ROWS';
  END IF;

  INSERT INTO public.ai_import_jobs(business_id, user_id, conversation_id, source_hash, mode)
  VALUES(p_business, p_user, p_conversation, p_hash, p_mode)
  ON CONFLICT(business_id, user_id, source_hash, mode) DO NOTHING
  RETURNING id INTO j;

  IF j IS NULL THEN
    SELECT id INTO j FROM public.ai_import_jobs
    WHERE business_id = p_business AND user_id = p_user AND source_hash = p_hash AND mode = p_mode;
    RETURN j;
  END IF;

  FOR r IN SELECT value FROM pg_catalog.jsonb_array_elements(p_rows) LOOP
    idx := idx + 1;
    e := '[]'::jsonb;
    n := pg_catalog.btrim(COALESCE(r->>'name', ''));
    b := NULLIF(pg_catalog.btrim(r->>'barcode'), '');
    pr := NULL;
    q := NULL;

    IF pg_catalog.length(n) NOT BETWEEN 1 AND 250 THEN
      e := e || pg_catalog.jsonb_build_array('INVALID_NAME');
      n := pg_catalog.left(COALESCE(NULLIF(n, ''), '[missing name]'), 250);
    END IF;
    IF pg_catalog.length(b) > 128 THEN
      e := e || pg_catalog.jsonb_build_array('INVALID_BARCODE');
      b := NULL;
    END IF;
    IF COALESCE(r->>'price', '') ~ '^[0-9]{1,12}(\.[0-9]{1,4})?$' THEN
      pr := (r->>'price')::numeric;
    ELSIF COALESCE(r->>'price', '') <> '' OR p_mode IN ('create_only','upsert_catalog') THEN
      e := e || pg_catalog.jsonb_build_array('INVALID_PRICE');
    END IF;
    IF COALESCE(r->>'quantity', '') ~ '^[0-9]{1,9}$' THEN
      q := (r->>'quantity')::integer;
    ELSE
      e := e || pg_catalog.jsonb_build_array('INVALID_QUANTITY');
    END IF;

    SELECT pg_catalog.array_agg(id)
    INTO ids
    FROM public.products
    WHERE business_id = p_business
      AND archived_at IS NULL
      AND ((b IS NOT NULL AND barcode = b) OR pg_catalog.lower(pg_catalog.btrim(name)) = pg_catalog.lower(n));

    IF COALESCE(pg_catalog.cardinality(ids), 0) > 1 THEN
      e := e || pg_catalog.jsonb_build_array('AMBIGUOUS_MATCH');
    END IF;
    IF p_mode = 'create_only' AND pg_catalog.cardinality(ids) > 0 THEN
      e := e || pg_catalog.jsonb_build_array('EXISTING_PRODUCT');
    END IF;
    IF p_mode IN ('update_stock_delta','set_stock_absolute') AND COALESCE(pg_catalog.cardinality(ids), 0) = 0 THEN
      e := e || pg_catalog.jsonb_build_array('PRODUCT_NOT_FOUND');
    END IF;

    INSERT INTO public.ai_import_rows(job_id, row_number, name, barcode, price, quantity, matched_product_id, errors)
    VALUES(j, idx, n, b, pr, q, CASE WHEN pg_catalog.cardinality(ids) = 1 THEN ids[1] END, e);
  END LOOP;

  UPDATE public.ai_import_rows a
  SET errors = a.errors || pg_catalog.jsonb_build_array('DUPLICATE_ROW')
  WHERE a.job_id = j
    AND EXISTS (
      SELECT 1
      FROM public.ai_import_rows b_row
      WHERE b_row.job_id = j
        AND b_row.row_number <> a.row_number
        AND (
          pg_catalog.lower(pg_catalog.btrim(b_row.name)) = pg_catalog.lower(pg_catalog.btrim(a.name))
          OR (a.barcode IS NOT NULL AND a.barcode = b_row.barcode)
          OR (a.matched_product_id IS NOT NULL AND a.matched_product_id = b_row.matched_product_id)
        )
    );

  UPDATE public.ai_import_jobs
  SET status = CASE WHEN EXISTS (SELECT 1 FROM public.ai_import_rows WHERE job_id = j AND errors <> '[]'::jsonb) THEN 'draft' ELSE 'ready' END
  WHERE id = j;

  RETURN j;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_inventory_import(p_job uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  j public.ai_import_jobs;
  r public.ai_import_rows;
  prod public.products;
  ids uuid[];
  delta integer;
  n integer := 0;
BEGIN
  SELECT * INTO j FROM public.ai_import_jobs WHERE id = p_job AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT private.can_manage_business(j.business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF j.status = 'executed' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'executed', 'already_executed', true);
  END IF;
  IF j.status <> 'ready' OR j.expires_at <= pg_catalog.now() OR EXISTS (SELECT 1 FROM public.ai_import_rows WHERE job_id = j.id AND errors <> '[]'::jsonb) THEN
    RAISE EXCEPTION 'IMPORT_NOT_READY';
  END IF;

  LOCK TABLE public.products IN SHARE ROW EXCLUSIVE MODE;

  FOR r IN SELECT * FROM public.ai_import_rows WHERE job_id = j.id ORDER BY row_number LOOP
    SELECT pg_catalog.array_agg(id)
    INTO ids
    FROM public.products
    WHERE business_id = j.business_id
      AND archived_at IS NULL
      AND ((r.barcode IS NOT NULL AND barcode = r.barcode) OR pg_catalog.lower(pg_catalog.btrim(name)) = pg_catalog.lower(pg_catalog.btrim(r.name)));

    IF COALESCE(pg_catalog.cardinality(ids), 0) > 1 OR (CASE WHEN pg_catalog.cardinality(ids) = 1 THEN ids[1] END) IS DISTINCT FROM r.matched_product_id THEN
      RAISE EXCEPTION 'CATALOG_CHANGED';
    END IF;
    IF r.quantity IS NULL THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    IF r.matched_product_id IS NULL THEN
      IF j.mode NOT IN ('create_only','upsert_catalog') OR r.price IS NULL THEN
        RAISE EXCEPTION 'INVALID_NEW_PRODUCT';
      END IF;
      PERFORM public.create_product_with_initial_stock(j.business_id, r.name, r.price, r.quantity, 0, NULL, NULL, NULL, NULL, r.barcode, NULL);
    ELSE
      IF j.mode = 'create_only' THEN
        RAISE EXCEPTION 'EXISTING_PRODUCT';
      END IF;
      SELECT *
      INTO STRICT prod
      FROM public.products
      WHERE id = r.matched_product_id
        AND business_id = j.business_id
        AND archived_at IS NULL
      FOR UPDATE;

      delta := CASE WHEN j.mode = 'update_stock_delta' THEN r.quantity ELSE r.quantity - prod.stock END;
      IF j.mode = 'upsert_catalog' THEN
        IF r.price IS NULL THEN
          RAISE EXCEPTION 'INVALID_PRICE';
        END IF;
        UPDATE public.products
        SET name = r.name, price = r.price, barcode = COALESCE(r.barcode, barcode), updated_at = pg_catalog.now()
        WHERE id = prod.id;
      END IF;
      IF delta <> 0 THEN
        PERFORM public.adjust_inventory(
          j.business_id,
          prod.id,
          CASE WHEN delta > 0 THEN 'add' ELSE 'remove' END,
          pg_catalog.abs(delta),
          'Importación ' || j.id::text
        );
      END IF;
    END IF;
    n := n + 1;
  END LOOP;

  IF n = 0 THEN
    RAISE EXCEPTION 'EMPTY_IMPORT';
  END IF;

  UPDATE public.ai_import_jobs SET status = 'executed' WHERE id = j.id;
  RETURN pg_catalog.jsonb_build_object('status', 'executed', 'rows', n, 'already_executed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_inventory_alerts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_inventory_alerts(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.stage_inventory_import(uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stage_inventory_import(uuid, uuid, uuid, text, text, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.confirm_inventory_import(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_inventory_import(uuid) TO authenticated;
