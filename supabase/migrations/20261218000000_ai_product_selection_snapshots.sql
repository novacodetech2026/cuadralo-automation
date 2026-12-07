-- FIX 03: server-owned, bounded product selection snapshots. No inventory writes.
BEGIN;
CREATE TABLE public.ai_product_selections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  stock_filter text NOT NULL CHECK (stock_filter IN ('all','out_of_stock','low_stock','in_stock','attention','archived')),
  category text,
  product_ids uuid[] NOT NULL CHECK (cardinality(product_ids) BETWEEN 1 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes')
);
ALTER TABLE public.ai_product_selections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_product_selections FROM PUBLIC, anon, authenticated;
CREATE INDEX ai_product_selections_scope_idx ON public.ai_product_selections (business_id,user_id,conversation_id,expires_at);
CREATE OR REPLACE FUNCTION public.resolve_ai_product_selection(
  p_business uuid, p_conversation uuid, p_stock_filter text,
  p_category text DEFAULT NULL, p_include_ids uuid[] DEFAULT NULL,
  p_exclude_ids uuid[] DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
BEGIN
  IF v_user IS NULL OR NOT private.can_manage_business(p_business)
    OR NOT EXISTS (SELECT 1 FROM public.ai_conversations c WHERE c.id=p_conversation AND c.business_id=p_business AND c.user_id=v_user)
  THEN RAISE EXCEPTION 'FORBIDDEN_SELECTION' USING ERRCODE='42501'; END IF;
  IF p_stock_filter IS NULL OR p_stock_filter NOT IN ('all','out_of_stock','low_stock','in_stock','attention','archived')
  THEN RAISE EXCEPTION 'INVALID_FILTER'; END IF;
  IF p_stock_filter='archived' AND NOT private.is_business_owner(p_business)
  THEN RAISE EXCEPTION 'FORBIDDEN_OWNER_ONLY' USING ERRCODE='42501'; END IF;
  IF COALESCE(cardinality(p_include_ids),0)>10000 OR COALESCE(cardinality(p_exclude_ids),0)>10000
  THEN RAISE EXCEPTION 'SELECTION_TOO_LARGE'; END IF;
  SELECT array_agg(q.id ORDER BY q.id) INTO v_ids FROM (
    SELECT p.id FROM public.products p
    WHERE p.business_id=p_business
      AND ((p_stock_filter='archived' AND p.archived_at IS NOT NULL) OR (p_stock_filter<>'archived' AND p.archived_at IS NULL))
      AND (p_category IS NULL OR p.category=p_category)
      AND (p_include_ids IS NULL OR p.id=ANY(p_include_ids))
      AND NOT (p.id=ANY(array_remove(COALESCE(p_exclude_ids,ARRAY[]::uuid[]),NULL)))
      AND CASE p_stock_filter
        WHEN 'out_of_stock' THEN p.stock=0
        WHEN 'low_stock' THEN p.stock>0 AND p.stock<=p.min_stock
        WHEN 'in_stock' THEN p.stock>0
        WHEN 'attention' THEN p.stock=0 OR (p.stock>0 AND p.stock<=p.min_stock)
        ELSE true END
    ORDER BY p.id LIMIT 10001
  ) q;
  IF COALESCE(cardinality(v_ids),0)=0 THEN RETURN jsonb_build_object('selection_id',NULL,'total_count',0); END IF;
  IF cardinality(v_ids)>10000 THEN RAISE EXCEPTION 'SELECTION_TOO_LARGE'; END IF;
  INSERT INTO public.ai_product_selections(business_id,conversation_id,user_id,stock_filter,category,product_ids)
    VALUES(p_business,p_conversation,v_user,p_stock_filter,p_category,v_ids) RETURNING id INTO v_id;
  RETURN jsonb_build_object('selection_id',v_id,'total_count',cardinality(v_ids),'expires_in_seconds',900);
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_ai_product_selection(uuid,uuid,text,text,uuid[],uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_ai_product_selection(uuid,uuid,text,text,uuid[],uuid[]) TO authenticated;
COMMIT;
