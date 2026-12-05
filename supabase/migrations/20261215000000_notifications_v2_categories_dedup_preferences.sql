-- ============================================================================
-- Cuadralo — FASE 3: Integral Notification System Architecture
--
-- Builds incrementally on FASE 1 (`20261213000000`) & FASE 2 (`20261214000000`).
-- Zero regressions: preserves `notification_reads`, exact policy names
-- (`notifications_select_authorized`, `notification_reads_select_own`),
-- confidential cost vault (`product_costs`), and employee financial isolation.
--
-- Key capabilities implemented at the PostgreSQL layer:
--   1. Structured notification categories (`inventory`, `sales`, `finances`,
--      `team`, `security`, `subscription`), explicit audience & recipient
--      targeting (`all_members`, `managers`, `owner_only`, `recipient_only`),
--      navigation metadata (`entity_type`, `entity_id`, `metadata`), mandatory
--      security flag (`is_mandatory`), and hard idempotency (`dedup_key`).
--   2. Stateful stock alert machine (`public.product_alert_states`) with exact
--      transitions (`ok` -> `low_stock` -> `out_of_stock` -> `ok`) so repeated
--      decrements inside low_stock NEVER spam duplicate alerts, and restocking
--      above `min_stock` cleanly resets state for future drops.
--   3. Per-user, per-business notification preferences
--      (`public.notification_preferences`) enforced server-side in RLS and all
--      RPCs, role-capped so employees/admins cannot opt into unauthorized
--      categories, while mandatory security alerts (`is_mandatory = true`)
--      cannot be muted.
--   4. Real backend event hooks across Inventory, Sales, Finances, Team, and
--      Security (with Subscription schema/preferences/RBAC architecture ready
--      without fabricating billing events).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

-- 1. Expand `public.notifications` schema non-destructively & idempotently
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'inventory';

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS event_key text NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'managers';

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS recipient_user_id uuid NULL REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS entity_type text NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS entity_id uuid NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS is_mandatory boolean NOT NULL DEFAULT false;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS dedup_key text NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Drop legacy CHECK constraints on public.notifications.type and add full FASE 3 checks
DO $$
DECLARE
  con record;
BEGIN
  FOR con IN
    SELECT c.conname
    FROM pg_catalog.pg_constraint c
    WHERE c.conrelid = 'public.notifications'::regclass
      AND c.contype = 'c'
      AND (
        c.conname IN (
          'notifications_type_check',
          'notifications_category_check',
          'notifications_audience_check',
          'notifications_entity_type_check',
          'notifications_recipient_consistency_check'
        )
        OR pg_catalog.pg_get_constraintdef(c.oid) LIKE '%low_stock%'
      )
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I;',
      con.conname
    );
  END LOOP;
END;
$$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check CHECK (
    type IN (
      -- Inventory
      'low_stock',
      'out_of_stock',
      'inventory_adjusted',
      'inventory_import_completed',
      'inventory_import_failed',
      -- Sales
      'sale_completed',
      'sale_voided',
      'sale_updated',
      -- Finances
      'expense_created',
      'expense_updated',
      'expense_deleted',
      -- Team
      'team_member_joined',
      'team_role_changed',
      'team_member_removed',
      -- Security (includes legacy `system`)
      'security_pin_changed',
      'security_password_changed',
      'security_critical_role_change',
      'system',
      -- Subscription (architecture ready for future billing integration)
      'subscription_renewal_upcoming',
      'subscription_payment_failed',
      'subscription_plan_changed',
      'subscription_expired'
    )
  );

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_category_check CHECK (
    category IN ('inventory', 'sales', 'finances', 'team', 'security', 'subscription')
  );

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_audience_check CHECK (
    audience IN ('all_members', 'managers', 'owner_only', 'recipient_only')
  );

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_entity_type_check CHECK (
    entity_type IS NULL
    OR entity_type IN ('product', 'inventory', 'sale', 'expense', 'team', 'security', 'subscription')
  );

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_recipient_consistency_check CHECK (
    audience <> 'recipient_only' OR recipient_user_id IS NOT NULL
  );

-- Backfill existing historical rows idempotently (preserves all historical records)
UPDATE public.notifications
SET
  category = CASE
    WHEN type IN ('low_stock', 'out_of_stock', 'inventory_adjusted', 'inventory_import_completed', 'inventory_import_failed') THEN 'inventory'
    WHEN type IN ('sale_completed', 'sale_voided', 'sale_updated') THEN 'sales'
    WHEN type IN ('expense_created', 'expense_updated', 'expense_deleted') THEN 'finances'
    WHEN type IN ('team_member_joined', 'team_role_changed', 'team_member_removed') THEN 'team'
    WHEN type IN ('subscription_renewal_upcoming', 'subscription_payment_failed', 'subscription_plan_changed', 'subscription_expired') THEN 'subscription'
    ELSE 'security'
  END,
  event_key = COALESCE(event_key, type),
  audience = CASE
    WHEN recipient_user_id IS NOT NULL AND audience = 'recipient_only' THEN 'recipient_only'
    WHEN type IN ('low_stock', 'out_of_stock') THEN 'all_members'
    WHEN type IN ('security_pin_changed', 'security_critical_role_change', 'subscription_renewal_upcoming', 'subscription_payment_failed', 'subscription_plan_changed', 'subscription_expired') THEN 'owner_only'
    ELSE 'managers'
  END,
  entity_type = COALESCE(
    entity_type,
    CASE
      WHEN type IN ('low_stock', 'out_of_stock', 'inventory_adjusted', 'inventory_import_completed', 'inventory_import_failed') THEN 'inventory'
      WHEN type IN ('sale_completed', 'sale_voided', 'sale_updated') THEN 'sale'
      WHEN type IN ('expense_created', 'expense_updated', 'expense_deleted') THEN 'expense'
      WHEN type IN ('team_member_joined', 'team_role_changed', 'team_member_removed') THEN 'team'
      WHEN type IN ('subscription_renewal_upcoming', 'subscription_payment_failed', 'subscription_plan_changed', 'subscription_expired') THEN 'subscription'
      ELSE 'security'
    END
  )
WHERE event_key IS NULL;

-- Hard idempotency & efficient filtered pagination indexes
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_business_dedup_key
  ON public.notifications (business_id, dedup_key)
  WHERE dedup_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_business_category_created
  ON public.notifications (business_id, category, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_business_recipient_created
  ON public.notifications (business_id, recipient_user_id, created_at DESC, id DESC)
  WHERE recipient_user_id IS NOT NULL;

-- BEFORE INSERT normalization trigger so legacy/direct inserts without category/audience
-- automatically receive deterministic FASE 3 defaults (100% compatible with FASE 1 tests).
CREATE OR REPLACE FUNCTION private.normalize_notification_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.event_key IS NULL THEN
    NEW.event_key := NEW.type;

    IF NEW.type IN ('low_stock', 'out_of_stock') THEN
      NEW.category := 'inventory';
      NEW.audience := 'all_members';
      NEW.entity_type := COALESCE(NEW.entity_type, 'inventory');
    ELSIF NEW.type IN ('inventory_adjusted', 'inventory_import_completed', 'inventory_import_failed') THEN
      NEW.category := 'inventory';
      NEW.audience := COALESCE(NULLIF(NEW.audience, ''), 'managers');
      NEW.entity_type := COALESCE(NEW.entity_type, 'inventory');
    ELSIF NEW.type IN ('sale_completed', 'sale_voided', 'sale_updated') THEN
      NEW.category := 'sales';
      IF NEW.recipient_user_id IS NOT NULL AND NEW.audience = 'recipient_only' THEN
        NEW.audience := 'recipient_only';
      ELSE
        NEW.audience := 'managers';
      END IF;
      NEW.entity_type := COALESCE(NEW.entity_type, 'sale');
    ELSIF NEW.type IN ('expense_created', 'expense_updated', 'expense_deleted') THEN
      NEW.category := 'finances';
      NEW.audience := 'managers';
      NEW.entity_type := COALESCE(NEW.entity_type, 'expense');
    ELSIF NEW.type IN ('team_member_joined', 'team_role_changed', 'team_member_removed') THEN
      NEW.category := 'team';
      IF NEW.recipient_user_id IS NULL THEN
        NEW.audience := 'managers';
      END IF;
      NEW.entity_type := COALESCE(NEW.entity_type, 'team');
    ELSIF NEW.type IN ('subscription_renewal_upcoming', 'subscription_payment_failed', 'subscription_plan_changed', 'subscription_expired') THEN
      NEW.category := 'subscription';
      NEW.audience := 'owner_only';
      NEW.entity_type := COALESCE(NEW.entity_type, 'subscription');
    ELSE
      NEW.category := 'security';
      IF NEW.type IN ('security_pin_changed', 'security_critical_role_change') THEN
        NEW.audience := 'owner_only';
        NEW.is_mandatory := true;
      ELSIF NEW.type = 'security_password_changed' THEN
        NEW.audience := 'recipient_only';
        NEW.recipient_user_id := COALESCE(NEW.recipient_user_id, NEW.user_id);
        NEW.is_mandatory := true;
      ELSE
        NEW.audience := 'managers';
      END IF;
      NEW.entity_type := COALESCE(NEW.entity_type, 'security');
    END IF;
  END IF;

  IF NEW.metadata IS NULL THEN
    NEW.metadata := '{}'::jsonb;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.normalize_notification_row() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_normalize_notification_row ON public.notifications;
CREATE TRIGGER trg_normalize_notification_row
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION private.normalize_notification_row();

-- 2. Currency formatting & deduplicated notification emitter helpers (backend-only)
CREATE OR REPLACE FUNCTION private.format_business_currency(
  p_business_id uuid,
  p_amount numeric
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_currency text;
  v_prefix text;
  v_formatted text;
BEGIN
  SELECT COALESCE(NULLIF(pg_catalog.btrim(currency), ''), 'DOP')
  INTO v_currency
  FROM public.businesses
  WHERE id = p_business_id;

  v_prefix := CASE pg_catalog.upper(COALESCE(v_currency, 'DOP'))
    WHEN 'DOP' THEN 'RD$'
    WHEN 'USD' THEN 'US$'
    WHEN 'EUR' THEN '€'
    WHEN 'MXN' THEN 'MX$'
    WHEN 'COP' THEN 'COP '
    WHEN 'HTG' THEN 'HTG '
    ELSE pg_catalog.upper(COALESCE(v_currency, 'DOP')) || ' '
  END;

  v_formatted := pg_catalog.btrim(pg_catalog.to_char(COALESCE(p_amount, 0), 'FM999G999G990D00'));
  RETURN v_prefix || v_formatted;
END;
$$;

REVOKE ALL ON FUNCTION private.format_business_currency(uuid, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.emit_notification(
  p_business_id uuid,
  p_actor_user_id uuid,
  p_type text,
  p_category text,
  p_audience text,
  p_title text,
  p_message text,
  p_recipient_user_id uuid DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL,
  p_is_mandatory boolean DEFAULT false,
  p_dedup_key text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_clean_dedup text := NULLIF(pg_catalog.btrim(COALESCE(p_dedup_key, '')), '');
BEGIN
  IF p_business_id IS NULL OR p_type IS NULL OR p_category IS NULL OR p_audience IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_audience = 'recipient_only' AND p_recipient_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.notifications (
    business_id,
    user_id,
    type,
    event_key,
    category,
    audience,
    recipient_user_id,
    entity_type,
    entity_id,
    is_mandatory,
    dedup_key,
    metadata,
    title,
    message
  )
  VALUES (
    p_business_id,
    p_actor_user_id,
    p_type,
    p_type,
    p_category,
    p_audience,
    CASE WHEN p_audience = 'recipient_only' THEN p_recipient_user_id ELSE NULL END,
    p_entity_type,
    p_entity_id,
    COALESCE(p_is_mandatory, false),
    v_clean_dedup,
    COALESCE(p_metadata, '{}'::jsonb),
    p_title,
    p_message
  )
  ON CONFLICT (business_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION private.emit_notification(
  uuid, uuid, text, text, text, text, text, uuid, text, uuid, boolean, text, jsonb
) FROM PUBLIC, anon, authenticated;

-- 3. Stateful stock alert machine (`public.product_alert_states`)
CREATE TABLE IF NOT EXISTS public.product_alert_states (
  product_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  stock_state text NOT NULL DEFAULT 'ok' CHECK (stock_state IN ('ok', 'low_stock', 'out_of_stock')),
  last_notified_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT product_alert_states_product_tenant_fkey
    FOREIGN KEY (product_id, business_id)
    REFERENCES public.products (id, business_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_product_alert_states_business_state
  ON public.product_alert_states (business_id, stock_state);

ALTER TABLE public.product_alert_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_alert_states FROM PUBLIC, anon, authenticated;

-- Backfill alert states for all existing products idempotently
INSERT INTO public.product_alert_states (product_id, business_id, stock_state, updated_at)
SELECT
  p.id,
  p.business_id,
  CASE
    WHEN p.stock <= 0 THEN 'out_of_stock'
    WHEN COALESCE(p.min_stock, 0) > 0 AND p.stock <= p.min_stock THEN 'low_stock'
    ELSE 'ok'
  END,
  COALESCE(p.updated_at, pg_catalog.now())
FROM public.products p
ON CONFLICT (product_id) DO NOTHING;

-- Deterministic stock transition engine:
--   6 -> 4 (min 5): ok -> low_stock       => emits low_stock
--   4 -> 3 (min 5): low_stock -> low_stock => NO duplicate alert
--   3 -> 0 (min 5): low_stock -> out_of_stock => emits out_of_stock
--   0 -> 20 (min 5): out_of_stock -> ok    => resets state, NO alert
--   20 -> 4 (min 5): ok -> low_stock       => emits NEW low_stock
CREATE OR REPLACE FUNCTION private.sync_product_stock_alert(
  p_business_id uuid,
  p_product_id uuid,
  p_product_name text,
  p_previous_stock integer,
  p_new_stock integer,
  p_min_stock integer,
  p_actor_user_id uuid DEFAULT NULL,
  p_archived_at timestamptz DEFAULT NULL,
  p_trigger_ref text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_prev_state text;
  v_next_state text;
  v_now timestamptz := pg_catalog.now();
  v_dedup text;
BEGIN
  v_next_state := CASE
    WHEN COALESCE(p_new_stock, 0) <= 0 THEN 'out_of_stock'
    WHEN COALESCE(p_min_stock, 0) > 0 AND p_new_stock <= p_min_stock THEN 'low_stock'
    ELSE 'ok'
  END;

  SELECT s.stock_state
  INTO v_prev_state
  FROM public.product_alert_states s
  WHERE s.product_id = p_product_id
    AND s.business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    v_prev_state := CASE
      WHEN COALESCE(p_previous_stock, 0) <= 0 THEN 'out_of_stock'
      WHEN COALESCE(p_min_stock, 0) > 0 AND p_previous_stock <= p_min_stock THEN 'low_stock'
      ELSE 'ok'
    END;

    INSERT INTO public.product_alert_states (product_id, business_id, stock_state, updated_at)
    VALUES (p_product_id, p_business_id, v_prev_state, v_now)
    ON CONFLICT (product_id) DO NOTHING;
  END IF;

  -- Archived products never generate operational alerts; just keep state synchronized.
  IF p_archived_at IS NOT NULL THEN
    UPDATE public.product_alert_states
    SET stock_state = v_next_state, updated_at = v_now
    WHERE product_id = p_product_id
      AND business_id = p_business_id;
    RETURN v_next_state;
  END IF;

  IF v_next_state = 'ok' THEN
    IF v_prev_state IS DISTINCT FROM 'ok' THEN
      UPDATE public.product_alert_states
      SET stock_state = 'ok', updated_at = v_now
      WHERE product_id = p_product_id
        AND business_id = p_business_id;
    END IF;
    RETURN 'ok';
  END IF;

  IF v_next_state = 'low_stock' THEN
    IF v_prev_state = 'ok' THEN
      UPDATE public.product_alert_states
      SET stock_state = 'low_stock', last_notified_at = v_now, updated_at = v_now
      WHERE product_id = p_product_id
        AND business_id = p_business_id;

      v_dedup := CASE
        WHEN NULLIF(pg_catalog.btrim(COALESCE(p_trigger_ref, '')), '') IS NOT NULL
          THEN 'stock_low:' || p_product_id::text || ':' || pg_catalog.btrim(p_trigger_ref)
        ELSE NULL
      END;

      PERFORM private.emit_notification(
        p_business_id,
        p_actor_user_id,
        'low_stock',
        'inventory',
        'all_members',
        'Stock bajo',
        p_product_name || ' tiene ' || p_new_stock || CASE WHEN p_new_stock = 1 THEN ' unidad disponible (mínimo ' ELSE ' unidades disponibles (mínimo ' END || p_min_stock || ').',
        NULL,
        'product',
        p_product_id,
        false,
        v_dedup,
        pg_catalog.jsonb_build_object(
          'productId', p_product_id,
          'productName', p_product_name,
          'stock', p_new_stock,
          'minStock', p_min_stock
        )
      );
    ELSIF v_prev_state = 'out_of_stock' THEN
      -- Partial restock from 0 into low_stock: downgrade state silently without repeating alert
      UPDATE public.product_alert_states
      SET stock_state = 'low_stock', updated_at = v_now
      WHERE product_id = p_product_id
        AND business_id = p_business_id;
    END IF;
    RETURN 'low_stock';
  END IF;

  -- v_next_state = 'out_of_stock'
  IF v_prev_state IS DISTINCT FROM 'out_of_stock' THEN
    UPDATE public.product_alert_states
    SET stock_state = 'out_of_stock', last_notified_at = v_now, updated_at = v_now
    WHERE product_id = p_product_id
      AND business_id = p_business_id;

    v_dedup := CASE
      WHEN NULLIF(pg_catalog.btrim(COALESCE(p_trigger_ref, '')), '') IS NOT NULL
        THEN 'stock_out:' || p_product_id::text || ':' || pg_catalog.btrim(p_trigger_ref)
      ELSE NULL
    END;

    PERFORM private.emit_notification(
      p_business_id,
      p_actor_user_id,
      'out_of_stock',
      'inventory',
      'all_members',
      'Producto agotado',
      p_product_name || ' se quedó sin unidades disponibles.',
      NULL,
      'product',
      p_product_id,
      false,
      v_dedup,
      pg_catalog.jsonb_build_object(
        'productId', p_product_id,
        'productName', p_product_name,
        'stock', 0,
        'minStock', p_min_stock
      )
    );
  END IF;

  RETURN 'out_of_stock';
END;
$$;

REVOKE ALL ON FUNCTION private.sync_product_stock_alert(
  uuid, uuid, text, integer, integer, integer, uuid, timestamptz, text
) FROM PUBLIC, anon, authenticated;

-- 4. Per-user, per-business notification preferences table & RPCs
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  inventory_enabled boolean NOT NULL DEFAULT true,
  sales_enabled boolean NOT NULL DEFAULT true,
  finances_enabled boolean NOT NULL DEFAULT true,
  team_enabled boolean NOT NULL DEFAULT true,
  security_enabled boolean NOT NULL DEFAULT true,
  subscription_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (business_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_preferences_user_business
  ON public.notification_preferences (user_id, business_id);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.notification_preferences TO authenticated;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notification_preferences'
  LOOP
    EXECUTE pg_catalog.format(
      'DROP POLICY IF EXISTS %I ON public.notification_preferences;',
      pol.policyname
    );
  END LOOP;
END;
$$;

CREATE POLICY notification_preferences_select_own
  ON public.notification_preferences
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.is_business_member(business_id)
  );

-- 5. Role, recipient, and preference-aware visibility helper (default-deny)
CREATE OR REPLACE FUNCTION private.can_view_notification_row(
  p_business_id uuid,
  p_type text,
  p_category text,
  p_audience text,
  p_recipient_user_id uuid,
  p_is_mandatory boolean
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_pref public.notification_preferences%ROWTYPE;
  v_has_pref boolean := false;
  v_cat_enabled boolean := true;
BEGIN
  IF v_user_id IS NULL OR p_business_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  -- Strict role + audience isolation (default-deny)
  IF p_category = 'subscription' THEN
    IF v_role <> 'owner' THEN
      RETURN false;
    END IF;
    IF p_audience = 'recipient_only' AND p_recipient_user_id IS DISTINCT FROM v_user_id THEN
      RETURN false;
    END IF;
  ELSIF p_audience = 'owner_only' THEN
    IF v_role <> 'owner' THEN
      RETURN false;
    END IF;
  ELSIF p_audience = 'managers' THEN
    IF v_role NOT IN ('owner', 'admin') THEN
      RETURN false;
    END IF;
  ELSIF p_audience = 'recipient_only' THEN
    IF p_recipient_user_id IS DISTINCT FROM v_user_id THEN
      RETURN false;
    END IF;
    -- Defense-in-depth: employees never receive financial or subscription notices even if targeted
    IF v_role = 'employee' AND p_category IN ('finances', 'subscription') THEN
      RETURN false;
    END IF;
  ELSIF p_audience = 'all_members' THEN
    IF v_role = 'employee' THEN
      IF NOT (p_category = 'inventory' AND p_type IN ('low_stock', 'out_of_stock')) THEN
        RETURN false;
      END IF;
    ELSIF v_role NOT IN ('owner', 'admin') THEN
      RETURN false;
    END IF;
  ELSE
    RETURN false;
  END IF;

  -- Mandatory critical security / personal permission notices cannot be muted
  IF COALESCE(p_is_mandatory, false) THEN
    RETURN true;
  END IF;

  -- Server-side preference filtering
  SELECT *
  INTO v_pref
  FROM public.notification_preferences np
  WHERE np.business_id = p_business_id
    AND np.user_id = v_user_id
  LIMIT 1;

  v_has_pref := FOUND;

  IF NOT v_has_pref THEN
    RETURN true;
  END IF;

  v_cat_enabled := CASE p_category
    WHEN 'inventory' THEN v_pref.inventory_enabled
    WHEN 'sales' THEN v_pref.sales_enabled
    WHEN 'finances' THEN v_pref.finances_enabled
    WHEN 'team' THEN v_pref.team_enabled
    WHEN 'security' THEN v_pref.security_enabled
    WHEN 'subscription' THEN v_pref.subscription_enabled
    ELSE false
  END;

  RETURN COALESCE(v_cat_enabled, false);
END;
$$;

REVOKE ALL ON FUNCTION private.can_view_notification_row(uuid, text, text, text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_view_notification_row(uuid, text, text, text, uuid, boolean) TO authenticated;

-- Update `notifications_select_authorized` policy keeping the exact FASE 1 policy name
DROP POLICY IF EXISTS notifications_select_authorized ON public.notifications;
CREATE POLICY notifications_select_authorized
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (
    private.can_view_notification_row(
      business_id,
      type,
      category,
      audience,
      recipient_user_id,
      is_mandatory
    )
  );

-- 6. Preferences RPCs (server-side role-capped)
CREATE OR REPLACE FUNCTION public.get_notification_preferences(
  p_business_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_pref public.notification_preferences%ROWTYPE;
  v_has_pref boolean := false;
  v_allowed jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_pref
  FROM public.notification_preferences np
  WHERE np.business_id = p_business_id
    AND np.user_id = v_user_id
  LIMIT 1;

  v_has_pref := FOUND;

  v_allowed := CASE v_role
    WHEN 'owner' THEN '["inventory","sales","finances","team","security","subscription"]'::jsonb
    WHEN 'admin' THEN '["inventory","sales","finances","team","security"]'::jsonb
    ELSE '["inventory","sales","team","security"]'::jsonb
  END;

  RETURN pg_catalog.jsonb_build_object(
    'businessId', p_business_id,
    'role', v_role,
    'inventory', CASE WHEN v_has_pref THEN v_pref.inventory_enabled ELSE true END,
    'sales', CASE WHEN v_has_pref THEN v_pref.sales_enabled ELSE true END,
    'finances', CASE WHEN v_role IN ('owner', 'admin') THEN (CASE WHEN v_has_pref THEN v_pref.finances_enabled ELSE true END) ELSE false END,
    'team', CASE WHEN v_has_pref THEN v_pref.team_enabled ELSE true END,
    'security', CASE WHEN v_has_pref THEN v_pref.security_enabled ELSE true END,
    'subscription', CASE WHEN v_role = 'owner' THEN (CASE WHEN v_has_pref THEN v_pref.subscription_enabled ELSE true END) ELSE false END,
    'mandatorySecurity', true,
    'allowedCategories', v_allowed,
    'updatedAt', CASE WHEN v_has_pref THEN v_pref.updated_at ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_notification_preferences(
  p_business_id uuid,
  p_inventory boolean DEFAULT true,
  p_sales boolean DEFAULT true,
  p_finances boolean DEFAULT true,
  p_team boolean DEFAULT true,
  p_security boolean DEFAULT true,
  p_subscription boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_finances boolean;
  v_subscription boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT bm.role
  INTO v_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  -- Strictly cap unauthorized categories regardless of client payload
  v_finances := CASE WHEN v_role IN ('owner', 'admin') THEN COALESCE(p_finances, true) ELSE false END;
  v_subscription := CASE WHEN v_role = 'owner' THEN COALESCE(p_subscription, true) ELSE false END;

  INSERT INTO public.notification_preferences (
    business_id,
    user_id,
    inventory_enabled,
    sales_enabled,
    finances_enabled,
    team_enabled,
    security_enabled,
    subscription_enabled,
    updated_at
  )
  VALUES (
    p_business_id,
    v_user_id,
    COALESCE(p_inventory, true),
    COALESCE(p_sales, true),
    v_finances,
    COALESCE(p_team, true),
    COALESCE(p_security, true),
    v_subscription,
    pg_catalog.now()
  )
  ON CONFLICT (business_id, user_id) DO UPDATE
    SET
      inventory_enabled = EXCLUDED.inventory_enabled,
      sales_enabled = EXCLUDED.sales_enabled,
      finances_enabled = EXCLUDED.finances_enabled,
      team_enabled = EXCLUDED.team_enabled,
      security_enabled = EXCLUDED.security_enabled,
      subscription_enabled = EXCLUDED.subscription_enabled,
      updated_at = EXCLUDED.updated_at;

  RETURN public.get_notification_preferences(p_business_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_notification_preferences(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_notification_preferences(uuid, boolean, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_notification_preferences(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_notification_preferences(uuid, boolean, boolean, boolean, boolean, boolean, boolean) TO authenticated;

-- 7. Upgrade FASE 1 notification RPCs (100% backwards-compatible parameter defaults)
DROP FUNCTION IF EXISTS public.get_user_notifications(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.get_user_notifications(uuid, integer, integer, text, boolean);

CREATE OR REPLACE FUNCTION public.get_user_notifications(
  p_business_id uuid,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0,
  p_category text DEFAULT NULL,
  p_unread_only boolean DEFAULT false
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  user_id uuid,
  type text,
  category text,
  event_key text,
  audience text,
  entity_type text,
  entity_id uuid,
  is_mandatory boolean,
  metadata jsonb,
  title text,
  message text,
  read boolean,
  read_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_category text := NULLIF(pg_catalog.btrim(COALESCE(p_category, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_category IS NOT NULL
     AND v_category NOT IN ('inventory', 'sales', 'finances', 'team', 'security', 'subscription') THEN
    RAISE EXCEPTION 'INVALID_NOTIFICATION_CATEGORY' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    n.id,
    n.business_id,
    n.user_id,
    n.type,
    n.category,
    COALESCE(n.event_key, n.type) AS event_key,
    n.audience,
    n.entity_type,
    n.entity_id,
    n.is_mandatory,
    n.metadata,
    n.title,
    n.message,
    (nr.notification_id IS NOT NULL) AS read,
    nr.read_at,
    n.created_at
  FROM public.notifications n
  LEFT JOIN public.notification_reads nr
    ON nr.notification_id = n.id
   AND nr.user_id = v_user_id
  WHERE n.business_id = p_business_id
    AND private.can_view_notification_row(
      n.business_id,
      n.type,
      n.category,
      n.audience,
      n.recipient_user_id,
      n.is_mandatory
    )
    AND (v_category IS NULL OR n.category = v_category)
    AND (NOT COALESCE(p_unread_only, false) OR nr.notification_id IS NULL)
  ORDER BY n.created_at DESC, n.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_unread_notifications_count(
  p_business_id uuid
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*)::integer
  INTO v_count
  FROM public.notifications n
  LEFT JOIN public.notification_reads nr
    ON nr.notification_id = n.id
   AND nr.user_id = v_user_id
  WHERE n.business_id = p_business_id
    AND private.can_view_notification_row(
      n.business_id,
      n.type,
      n.category,
      n.audience,
      n.recipient_user_id,
      n.is_mandatory
    )
    AND nr.notification_id IS NULL;

  RETURN COALESCE(v_count, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notification_read(
  p_business_id uuid,
  p_notification_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_found_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_NOTIFICATION_ID' USING ERRCODE = '22023';
  END IF;

  SELECT n.id
  INTO v_found_id
  FROM public.notifications n
  WHERE n.id = p_notification_id
    AND n.business_id = p_business_id
    AND private.can_view_notification_row(
      n.business_id,
      n.type,
      n.category,
      n.audience,
      n.recipient_user_id,
      n.is_mandatory
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOTIFICATION_NOT_FOUND_OR_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.notification_reads (notification_id, business_id, user_id, read_at)
  VALUES (p_notification_id, p_business_id, v_user_id, pg_catalog.now())
  ON CONFLICT (notification_id, user_id) DO NOTHING;

  RETURN true;
END;
$$;

DROP FUNCTION IF EXISTS public.mark_all_notifications_read(uuid);
DROP FUNCTION IF EXISTS public.mark_all_notifications_read(uuid, text);

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read(
  p_business_id uuid,
  p_category text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_category text := NULLIF(pg_catalog.btrim(COALESCE(p_category, '')), '');
  v_marked_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF v_category IS NOT NULL
     AND v_category NOT IN ('inventory', 'sales', 'finances', 'team', 'security', 'subscription') THEN
    RAISE EXCEPTION 'INVALID_NOTIFICATION_CATEGORY' USING ERRCODE = '22023';
  END IF;

  WITH inserted AS (
    INSERT INTO public.notification_reads (notification_id, business_id, user_id, read_at)
    SELECT
      n.id,
      n.business_id,
      v_user_id,
      pg_catalog.now()
    FROM public.notifications n
    WHERE n.business_id = p_business_id
      AND private.can_view_notification_row(
        n.business_id,
        n.type,
        n.category,
        n.audience,
        n.recipient_user_id,
        n.is_mandatory
      )
      AND (v_category IS NULL OR n.category = v_category)
      AND NOT EXISTS (
        SELECT 1
        FROM public.notification_reads nr
        WHERE nr.notification_id = n.id
          AND nr.user_id = v_user_id
      )
    ON CONFLICT (notification_id, user_id) DO NOTHING
    RETURNING 1
  )
  SELECT pg_catalog.count(*)::integer
  INTO v_marked_count
  FROM inserted;

  RETURN COALESCE(v_marked_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_notifications(uuid, integer, integer, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_unread_notifications_count(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_notification_read(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_all_notifications_read(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_user_notifications(uuid, integer, integer, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_unread_notifications_count(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read(uuid, text) TO authenticated;

-- 8. Update `create_product_with_initial_stock` to seed `product_alert_states` cleanly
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
  v_initial_state text;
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

  v_initial_state := CASE
    WHEN v_product.stock <= 0 THEN 'out_of_stock'
    WHEN COALESCE(v_product.min_stock, 0) > 0 AND v_product.stock <= v_product.min_stock THEN 'low_stock'
    ELSE 'ok'
  END;

  INSERT INTO public.product_alert_states (product_id, business_id, stock_state, updated_at)
  VALUES (v_product.id, p_business_id, v_initial_state, pg_catalog.now())
  ON CONFLICT (product_id) DO UPDATE
    SET stock_state = EXCLUDED.stock_state,
        updated_at = EXCLUDED.updated_at;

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

-- 9. Update `update_business_product` to resync stock alert state when `min_stock` changes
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

  IF v_updated.min_stock IS DISTINCT FROM v_existing.min_stock THEN
    PERFORM private.sync_product_stock_alert(
      p_business_id,
      v_updated.id,
      v_updated.name,
      v_updated.stock,
      v_updated.stock,
      v_updated.min_stock,
      v_user_id,
      v_updated.archived_at,
      NULL
    );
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

-- 10. Update `adjust_inventory`: stateful stock alert machine + deduplicated `inventory_adjusted`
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
  v_user_id uuid := auth.uid();
  v_product public.products;
  v_previous_stock integer;
  v_new_stock integer;
  v_source text;
  v_clean_reason text := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Corrección');
  v_movement_id uuid;
BEGIN
  IF v_user_id IS NULL OR NOT private.can_manage_business(p_business_id) THEN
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

  v_previous_stock := v_product.stock;
  v_new_stock := CASE WHEN p_type = 'add' THEN v_previous_stock + p_quantity ELSE v_previous_stock - p_quantity END;
  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'NEGATIVE_STOCK_NOT_ALLOWED';
  END IF;

  UPDATE public.products
  SET stock = v_new_stock, updated_at = pg_catalog.now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  v_source := CASE
    WHEN pg_catalog.lower(COALESCE(p_reason, '')) LIKE '%repos%' OR pg_catalog.lower(COALESCE(p_reason, '')) LIKE '%compra%' THEN 'purchase'
    WHEN COALESCE(p_reason, '') LIKE 'Importación %' THEN 'import'
    ELSE 'manual_adjustment'
  END;

  INSERT INTO public.inventory_movements(business_id, product_id, type, quantity, previous_stock, new_stock, reason, source)
  VALUES(
    p_business_id,
    p_product_id,
    p_type,
    p_quantity,
    v_previous_stock,
    v_new_stock,
    v_clean_reason,
    v_source
  )
  RETURNING id INTO v_movement_id;

  -- Emit manager-only inventory_adjusted notification (skip per-row noise during bulk import)
  IF v_source <> 'import' THEN
    PERFORM private.emit_notification(
      p_business_id,
      v_user_id,
      'inventory_adjusted',
      'inventory',
      'managers',
      'Ajuste de inventario',
      v_product.name || ': ' || CASE WHEN p_type = 'add' THEN '+' ELSE '-' END || p_quantity || ' (' || v_previous_stock || ' → ' || v_new_stock || '). Motivo: ' || v_clean_reason || '.',
      NULL,
      'product',
      v_product.id,
      false,
      'inv_adj:' || v_movement_id::text,
      pg_catalog.jsonb_build_object(
        'productId', v_product.id,
        'productName', v_product.name,
        'type', p_type,
        'quantity', p_quantity,
        'previousStock', v_previous_stock,
        'newStock', v_new_stock,
        'reason', v_clean_reason
      )
    );
  END IF;

  -- Sync stateful stock alert machine (emits only on true state transition)
  PERFORM private.sync_product_stock_alert(
    p_business_id,
    v_product.id,
    v_product.name,
    v_previous_stock,
    v_new_stock,
    v_product.min_stock,
    v_user_id,
    v_product.archived_at,
    'adj:' || v_movement_id::text
  );

  RETURN v_product;
END;
$function$;

REVOKE ALL ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_inventory(uuid, uuid, text, integer, text) TO authenticated;

-- 11. Update `complete_manual_sale` with stateful stock alerts + role-targeted sale notifications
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
  v_caller_role text;
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_product_cost numeric;
  v_sale public.sales%ROWTYPE;
  v_existing_sale_id uuid;
  v_next_sale_number bigint;
  v_subtotal numeric := 0;
  v_discount numeric := pg_catalog.round(COALESCE(p_discount, 0), 2);
  v_total numeric := 0;
  v_total_units integer := 0;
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

  SELECT bm.role
  INTO v_caller_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_caller_role IS NULL THEN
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
    v_total_units := v_total_units + v_item.qty;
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

    PERFORM private.sync_product_stock_alert(
      p_business_id,
      v_product.id,
      v_product.name,
      v_product.stock,
      v_new_stock,
      v_product.min_stock,
      v_user_id,
      v_product.archived_at,
      'sale:' || v_sale.id::text
    );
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

  -- Manager sale notification (includes sale total; invisible to employees)
  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'sale_completed',
    'sales',
    'managers',
    'Venta registrada',
    'Venta #' || v_next_sale_number || ' de ' || private.format_business_currency(p_business_id, v_total) || ' registrada correctamente.',
    NULL,
    'sale',
    v_sale.id,
    false,
    'sale_completed:managers:' || v_sale.id::text,
    pg_catalog.jsonb_build_object(
      'saleId', v_sale.id,
      'saleNumber', v_next_sale_number,
      'total', v_total,
      'paymentMethod', p_payment_method,
      'itemCount', v_total_units
    )
  );

  -- Sanitized personal sale confirmation ONLY for the employee who completed the sale
  -- (strictly recipient_only; zero costs, margins, or global business revenue)
  IF v_caller_role = 'employee' THEN
    PERFORM private.emit_notification(
      p_business_id,
      v_user_id,
      'sale_completed',
      'sales',
      'recipient_only',
      'Venta registrada',
      'Tu venta #' || v_next_sale_number || ' se registró correctamente (' || v_total_units || CASE WHEN v_total_units = 1 THEN ' artículo).' ELSE ' artículos).' END,
      v_user_id,
      'sale',
      v_sale.id,
      false,
      'sale_completed:seller:' || v_sale.id::text,
      pg_catalog.jsonb_build_object(
        'saleId', v_sale.id,
        'saleNumber', v_next_sale_number,
        'paymentMethod', p_payment_method,
        'itemCount', v_total_units,
        'ownSale', true
      )
    );
  END IF;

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

-- 12. Update `complete_sale` (AI / RPC sales) with stateful stock alerts + role-targeted notifications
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
  v_caller_role text;
  v_item RECORD;
  v_product public.products%ROWTYPE;
  v_product_cost numeric;
  v_sale public.sales%ROWTYPE;
  v_existing_sale_id uuid;
  v_next_sale_number bigint;
  v_subtotal numeric := 0;
  v_discount numeric := pg_catalog.round(COALESCE(p_discount, 0), 2);
  v_total numeric := 0;
  v_total_units integer := 0;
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

  SELECT bm.role
  INTO v_caller_role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = v_user_id
  LIMIT 1;

  IF v_caller_role IS NULL THEN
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
    v_total_units := v_total_units + v_item.qty;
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

    PERFORM private.sync_product_stock_alert(
      p_business_id,
      v_product.id,
      v_product.name,
      v_product.stock,
      v_new_stock,
      v_product.min_stock,
      v_user_id,
      v_product.archived_at,
      'sale:' || v_sale.id::text
    );
  END LOOP;

  IF v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT';
  END IF;

  v_total := pg_catalog.round(v_subtotal - v_discount, 2);

  UPDATE public.sales
  SET subtotal = v_subtotal, discount = v_discount, total = v_total
  WHERE id = v_sale.id
  RETURNING * INTO v_sale;

  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'sale_completed',
    'sales',
    'managers',
    'Venta registrada',
    'Venta #' || v_next_sale_number || ' de ' || private.format_business_currency(p_business_id, v_total) || ' registrada correctamente.',
    NULL,
    'sale',
    v_sale.id,
    false,
    'sale_completed:managers:' || v_sale.id::text,
    pg_catalog.jsonb_build_object(
      'saleId', v_sale.id,
      'saleNumber', v_next_sale_number,
      'total', v_total,
      'paymentMethod', p_payment_method,
      'itemCount', v_total_units
    )
  );

  IF v_caller_role = 'employee' THEN
    PERFORM private.emit_notification(
      p_business_id,
      v_user_id,
      'sale_completed',
      'sales',
      'recipient_only',
      'Venta registrada',
      'Tu venta #' || v_next_sale_number || ' se registró correctamente (' || v_total_units || CASE WHEN v_total_units = 1 THEN ' artículo).' ELSE ' artículos).' END,
      v_user_id,
      'sale',
      v_sale.id,
      false,
      'sale_completed:seller:' || v_sale.id::text,
      pg_catalog.jsonb_build_object(
        'saleId', v_sale.id,
        'saleNumber', v_next_sale_number,
        'paymentMethod', p_payment_method,
        'itemCount', v_total_units,
        'ownSale', true
      )
    );
  END IF;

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

-- 13. Update `void_sale`: sync stock alert resets + emit `sale_voided`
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

    PERFORM private.sync_product_stock_alert(
      p_business_id,
      v_product.id,
      v_product.name,
      v_product.stock,
      v_new_stock,
      v_product.min_stock,
      v_user_id,
      v_product.archived_at,
      'void:' || v_sale.id::text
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

  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'sale_voided',
    'sales',
    'managers',
    'Venta anulada',
    'Venta #' || v_sale.sale_number || ' de ' || private.format_business_currency(p_business_id, v_sale.total) || ' fue anulada.' ||
      CASE WHEN v_clean_reason IS NOT NULL THEN ' Motivo: ' || v_clean_reason || '.' ELSE '' END,
    NULL,
    'sale',
    v_sale.id,
    false,
    'sale_voided:' || v_sale.id::text,
    pg_catalog.jsonb_build_object(
      'saleId', v_sale.id,
      'saleNumber', v_sale.sale_number,
      'total', v_sale.total,
      'reason', v_clean_reason
    )
  );

  RETURN v_new_snapshot;
END;
$$;

REVOKE ALL ON FUNCTION public.void_sale(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_sale(uuid, uuid, text) TO authenticated;

-- 14. Update `update_sale`: sync stock alerts on both +/- deltas + emit `sale_updated`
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
  v_audit_id uuid;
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

      PERFORM private.sync_product_stock_alert(
        p_business_id,
        v_product.id,
        v_product.name,
        v_product.stock,
        v_new_stock,
        v_product.min_stock,
        v_user_id,
        v_product.archived_at,
        NULL
      );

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

      PERFORM private.sync_product_stock_alert(
        p_business_id,
        v_product.id,
        v_product.name,
        v_product.stock,
        v_new_stock,
        v_product.min_stock,
        v_user_id,
        v_product.archived_at,
        NULL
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
  )
  RETURNING id INTO v_audit_id;

  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'sale_updated',
    'sales',
    'managers',
    'Venta modificada',
    'Venta #' || v_sale.sale_number || ' actualizada a ' || private.format_business_currency(p_business_id, v_total) || '.',
    NULL,
    'sale',
    v_sale.id,
    false,
    'sale_updated:' || v_audit_id::text,
    pg_catalog.jsonb_build_object(
      'saleId', v_sale.id,
      'saleNumber', v_sale.sale_number,
      'previousTotal', v_sale.total,
      'newTotal', v_total,
      'reason', COALESCE(v_clean_reason, v_clean_notes)
    )
  );

  RETURN v_new_snapshot;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_sale(uuid, uuid, text, jsonb, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_sale(uuid, uuid, text, jsonb, numeric, text, text) TO authenticated;

-- 15. Inventory import notifications (`inventory_import_completed` & `inventory_import_failed`)
DO $$
DECLARE
  con record;
BEGIN
  FOR con IN
    SELECT c.conname
    FROM pg_catalog.pg_constraint c
    WHERE c.conrelid = 'public.ai_import_jobs'::regclass
      AND c.contype = 'c'
      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%expired%'
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER TABLE public.ai_import_jobs DROP CONSTRAINT IF EXISTS %I;',
      con.conname
    );
  END LOOP;
END;
$$;

ALTER TABLE public.ai_import_jobs
  ADD CONSTRAINT ai_import_jobs_status_check
  CHECK (status IN ('draft', 'ready', 'executed', 'cancelled', 'expired', 'failed'));

CREATE OR REPLACE FUNCTION public.confirm_inventory_import(p_job uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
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

  PERFORM private.emit_notification(
    j.business_id,
    auth.uid(),
    'inventory_import_completed',
    'inventory',
    'managers',
    'Importación de inventario completada',
    'Se procesaron ' || n || CASE WHEN n = 1 THEN ' producto correctamente.' ELSE ' productos correctamente.' END,
    NULL,
    'inventory',
    j.id,
    false,
    'import_completed:' || j.id::text,
    pg_catalog.jsonb_build_object(
      'jobId', j.id,
      'rowsCount', n,
      'mode', j.mode
    )
  );

  RETURN pg_catalog.jsonb_build_object('status', 'executed', 'rows', n, 'already_executed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_inventory_import(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_inventory_import(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.notify_import_job_failed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'failed' AND OLD.status IS DISTINCT FROM 'failed' THEN
    PERFORM private.emit_notification(
      NEW.business_id,
      NEW.user_id,
      'inventory_import_failed',
      'inventory',
      'managers',
      'Importación de inventario fallida',
      'No se pudo completar la importación de inventario. Revisa el archivo e inténtalo nuevamente.',
      NULL,
      'inventory',
      NEW.id,
      false,
      'import_failed:' || NEW.id::text,
      pg_catalog.jsonb_build_object('jobId', NEW.id, 'mode', NEW.mode)
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.notify_import_job_failed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_import_job_failed ON public.ai_import_jobs;
CREATE TRIGGER trg_notify_import_job_failed
  AFTER UPDATE OF status ON public.ai_import_jobs
  FOR EACH ROW
  WHEN (NEW.status = 'failed' AND OLD.status IS DISTINCT FROM 'failed')
  EXECUTE FUNCTION private.notify_import_job_failed();

-- Secure manager RPC to record a verified inventory import failure (idempotent per job_id)
CREATE OR REPLACE FUNCTION public.record_inventory_import_failure(
  p_business_id uuid,
  p_job_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_clean_reason text := NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '');
  v_dedup text;
  v_bucket bigint;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.can_manage_business(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  IF p_job_id IS NOT NULL THEN
    UPDATE public.ai_import_jobs
    SET status = 'failed'
    WHERE id = p_job_id
      AND business_id = p_business_id
      AND status IN ('draft', 'ready');

    v_dedup := 'import_failed:' || p_job_id::text;
  ELSE
    v_bucket := pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.now()) / 60)::bigint;
    v_dedup := 'import_failed:' || p_business_id::text || ':' || v_user_id::text || ':' || v_bucket::text;
  END IF;

  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'inventory_import_failed',
    'inventory',
    'managers',
    'Importación de inventario fallida',
    CASE
      WHEN v_clean_reason IS NOT NULL THEN 'La importación de inventario falló: ' || pg_catalog.left(v_clean_reason, 180)
      ELSE 'No se pudo completar la importación de inventario. Revisa el archivo e inténtalo nuevamente.'
    END,
    NULL,
    'inventory',
    p_job_id,
    false,
    v_dedup,
    pg_catalog.jsonb_build_object(
      'jobId', p_job_id,
      'reason', CASE WHEN v_clean_reason IS NOT NULL THEN pg_catalog.left(v_clean_reason, 180) ELSE NULL END
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.record_inventory_import_failure(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_inventory_import_failure(uuid, uuid, text) TO authenticated;

-- 16. Real Finance event trigger on `public.expenses` (catches manual UI + AI expenses)
CREATE OR REPLACE FUNCTION private.notify_expense_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_amount_label text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_amount_label := private.format_business_currency(NEW.business_id, NEW.amount);
    PERFORM private.emit_notification(
      NEW.business_id,
      v_actor,
      'expense_created',
      'finances',
      'managers',
      'Gasto registrado',
      NEW.description || ' por ' || v_amount_label || ' (' || NEW.category || ').',
      NULL,
      'expense',
      NEW.id,
      false,
      'expense_created:' || NEW.id::text,
      pg_catalog.jsonb_build_object(
        'expenseId', NEW.id,
        'description', NEW.description,
        'amount', NEW.amount,
        'category', NEW.category,
        'date', NEW.date
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.description IS DISTINCT FROM OLD.description
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.date IS DISTINCT FROM OLD.date
       OR NEW.note IS DISTINCT FROM OLD.note THEN
      v_amount_label := private.format_business_currency(NEW.business_id, NEW.amount);
      PERFORM private.emit_notification(
        NEW.business_id,
        v_actor,
        'expense_updated',
        'finances',
        'managers',
        'Gasto modificado',
        NEW.description || ' actualizado a ' || v_amount_label || ' (' || NEW.category || ').',
        NULL,
        'expense',
        NEW.id,
        false,
        NULL,
        pg_catalog.jsonb_build_object(
          'expenseId', NEW.id,
          'description', NEW.description,
          'previousAmount', OLD.amount,
          'amount', NEW.amount,
          'category', NEW.category
        )
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Skip during cascade business deletion
    IF NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = OLD.business_id) THEN
      RETURN OLD;
    END IF;

    v_amount_label := private.format_business_currency(OLD.business_id, OLD.amount);
    PERFORM private.emit_notification(
      OLD.business_id,
      v_actor,
      'expense_deleted',
      'finances',
      'managers',
      'Gasto eliminado',
      'Se eliminó el gasto "' || OLD.description || '" por ' || v_amount_label || '.',
      NULL,
      'expense',
      NULL,
      false,
      'expense_deleted:' || OLD.id::text,
      pg_catalog.jsonb_build_object(
        'expenseId', OLD.id,
        'description', OLD.description,
        'amount', OLD.amount,
        'category', OLD.category
      )
    );
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.notify_expense_events() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_expense_events ON public.expenses;
CREATE TRIGGER trg_notify_expense_events
  AFTER INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW
  EXECUTE FUNCTION private.notify_expense_events();

-- 17. Real Team & Critical Role Security trigger on `public.business_members`
CREATE OR REPLACE FUNCTION private.notify_team_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_member_name text;
  v_member_count integer;
  v_role_label text;
  v_old_role_label text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT pg_catalog.count(*)::integer
    INTO v_member_count
    FROM public.business_members bm
    WHERE bm.business_id = NEW.business_id;

    -- Skip initial business creation owner bootstrap
    IF NEW.role = 'owner' AND v_member_count <= 1 THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(NULLIF(pg_catalog.btrim(p.display_name), ''), 'Un colaborador')
    INTO v_member_name
    FROM public.profiles p
    WHERE p.id = NEW.user_id;

    v_member_name := COALESCE(v_member_name, 'Un colaborador');
    v_role_label := CASE NEW.role
      WHEN 'owner' THEN 'Propietario'
      WHEN 'admin' THEN 'Administrador'
      ELSE 'Empleado'
    END;

    PERFORM private.emit_notification(
      NEW.business_id,
      COALESCE(v_actor, NEW.user_id),
      'team_member_joined',
      'team',
      'managers',
      'Nuevo miembro en el equipo',
      v_member_name || ' se unió al equipo como ' || v_role_label || '.',
      NULL,
      'team',
      NEW.user_id,
      false,
      'team_joined:' || NEW.business_id::text || ':' || NEW.user_id::text || ':' || pg_catalog.floor(EXTRACT(EPOCH FROM NEW.created_at))::bigint::text,
      pg_catalog.jsonb_build_object(
        'memberUserId', NEW.user_id,
        'memberName', v_member_name,
        'role', NEW.role
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    SELECT COALESCE(NULLIF(pg_catalog.btrim(p.display_name), ''), 'Un miembro del equipo')
    INTO v_member_name
    FROM public.profiles p
    WHERE p.id = NEW.user_id;

    v_member_name := COALESCE(v_member_name, 'Un miembro del equipo');
    v_old_role_label := CASE OLD.role
      WHEN 'owner' THEN 'Propietario'
      WHEN 'admin' THEN 'Administrador'
      ELSE 'Empleado'
    END;
    v_role_label := CASE NEW.role
      WHEN 'owner' THEN 'Propietario'
      WHEN 'admin' THEN 'Administrador'
      ELSE 'Empleado'
    END;

    -- Manager notice
    PERFORM private.emit_notification(
      NEW.business_id,
      v_actor,
      'team_role_changed',
      'team',
      'managers',
      'Cambio de rol en el equipo',
      'El rol de ' || v_member_name || ' cambió de ' || v_old_role_label || ' a ' || v_role_label || '.',
      NULL,
      'team',
      NEW.user_id,
      false,
      NULL,
      pg_catalog.jsonb_build_object(
        'memberUserId', NEW.user_id,
        'memberName', v_member_name,
        'previousRole', OLD.role,
        'newRole', NEW.role
      )
    );

    -- Personal mandatory notice strictly for the affected member
    PERFORM private.emit_notification(
      NEW.business_id,
      v_actor,
      'team_role_changed',
      'team',
      'recipient_only',
      'Tus permisos fueron actualizados',
      'Tu rol en el negocio cambió de ' || v_old_role_label || ' a ' || v_role_label || '.',
      NEW.user_id,
      'team',
      NEW.user_id,
      true,
      NULL,
      pg_catalog.jsonb_build_object(
        'memberUserId', NEW.user_id,
        'previousRole', OLD.role,
        'newRole', NEW.role,
        'selfNotice', true
      )
    );

    -- Critical owner-only security alert when owner/admin privileges are granted or revoked
    IF NEW.role IN ('owner', 'admin') OR OLD.role IN ('owner', 'admin') THEN
      PERFORM private.emit_notification(
        NEW.business_id,
        v_actor,
        'security_critical_role_change',
        'security',
        'owner_only',
        'Cambio crítico de permisos',
        v_member_name || ' cambió de ' || v_old_role_label || ' a ' || v_role_label || '.',
        NULL,
        'security',
        NEW.user_id,
        true,
        NULL,
        pg_catalog.jsonb_build_object(
          'memberUserId', NEW.user_id,
          'memberName', v_member_name,
          'previousRole', OLD.role,
          'newRole', NEW.role
        )
      );
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = OLD.business_id) THEN
      RETURN OLD;
    END IF;

    SELECT COALESCE(NULLIF(pg_catalog.btrim(p.display_name), ''), 'Un miembro del equipo')
    INTO v_member_name
    FROM public.profiles p
    WHERE p.id = OLD.user_id;

    v_member_name := COALESCE(v_member_name, 'Un miembro del equipo');

    PERFORM private.emit_notification(
      OLD.business_id,
      v_actor,
      'team_member_removed',
      'team',
      'managers',
      'Miembro eliminado del equipo',
      v_member_name || ' fue removido del equipo.',
      NULL,
      'team',
      OLD.user_id,
      false,
      NULL,
      pg_catalog.jsonb_build_object(
        'memberUserId', OLD.user_id,
        'memberName', v_member_name,
        'previousRole', OLD.role
      )
    );
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.notify_team_events() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_team_events ON public.business_members;
CREATE TRIGGER trg_notify_team_events
  AFTER INSERT OR UPDATE OF role OR DELETE ON public.business_members
  FOR EACH ROW
  EXECUTE FUNCTION private.notify_team_events();

-- 18. Real Security events: Owner PIN change + Verified own password change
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

    -- Mandatory owner-only security alert (never visible to admins or employees)
    PERFORM private.emit_notification(
      p_business_id,
      v_user_id,
      'security_pin_changed',
      'security',
      'owner_only',
      'PIN de seguridad actualizado',
      'El PIN de seguridad del propietario fue modificado correctamente.',
      NULL,
      'security',
      NULL,
      true,
      NULL,
      pg_catalog.jsonb_build_object('action', 'updated')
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

  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'security_pin_changed',
    'security',
    'owner_only',
    'PIN de seguridad configurado',
    'Se configuró el PIN de seguridad del propietario para proteger acciones críticas.',
    NULL,
    'security',
    NULL,
    true,
    NULL,
    pg_catalog.jsonb_build_object('action', 'configured')
  );

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'hasPin', true,
    'updatedAt', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_owner_security_pin(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_owner_security_pin(uuid, text, text) TO authenticated;

-- Personal mandatory security alert invoked after real authService.updatePassword succeeds.
-- Strictly bound to auth.uid(), deduplicated per 60-second window.
CREATE OR REPLACE FUNCTION public.record_own_password_changed(
  p_business_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_bucket bigint;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  IF p_business_id IS NULL OR NOT private.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_BUSINESS' USING ERRCODE = '42501';
  END IF;

  v_bucket := pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.now()) / 60)::bigint;

  PERFORM private.emit_notification(
    p_business_id,
    v_user_id,
    'security_password_changed',
    'security',
    'recipient_only',
    'Contraseña actualizada',
    'Tu contraseña de acceso fue actualizada correctamente. Si no fuiste tú, cámbiala de inmediato.',
    v_user_id,
    'security',
    v_user_id,
    true,
    'pwd_changed:' || v_user_id::text || ':' || v_bucket::text,
    pg_catalog.jsonb_build_object('selfNotice', true)
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.record_own_password_changed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_own_password_changed(uuid) TO authenticated;

-- 19. Realtime publication: add `public.notification_preferences` (strictly own-row RLS)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'notification_preferences'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notification_preferences;
    END IF;
  END IF;
END;
$$;
