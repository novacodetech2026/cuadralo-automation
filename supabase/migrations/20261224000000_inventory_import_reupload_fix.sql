-- Inventory import: re-uploading the same file must never return a previous job (audit P0-1).
-- Before: unique(business_id,user_id,source_hash,mode) + stage_inventory_import returned the existing
-- job whatever its state, so an executed import showed "Importado" without adding stock, and an
-- expired/cancelled preview blocked that file forever. Now only one OPEN (draft/ready) job per file
-- and mode exists; staging the file again closes the previous open job and builds a fresh preview.
begin;

alter table public.ai_import_jobs
  drop constraint if exists ai_import_jobs_business_id_user_id_source_hash_mode_key;

create unique index if not exists ai_import_jobs_open_source_uidx
  on public.ai_import_jobs (business_id, user_id, source_hash, mode)
  where status in ('draft','ready');

CREATE OR REPLACE FUNCTION public.stage_inventory_import(p_business uuid, p_user uuid, p_conversation uuid, p_hash text, p_mode text, p_rows jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  j uuid;
  r jsonb;
  n text;
  b text;
  pr numeric;
  q numeric;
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

  -- Re-uploading a file always produces a fresh preview against the current catalog.
  -- A previous preview of the same file is closed instead of being returned:
  -- executed/cancelled/expired jobs no longer block a new import (audit P0-1).
  UPDATE public.ai_import_jobs
  SET status = CASE WHEN expires_at <= pg_catalog.now() THEN 'expired' ELSE 'cancelled' END
  WHERE business_id = p_business AND user_id = p_user AND source_hash = p_hash AND mode = p_mode
    AND status IN ('draft','ready');

  INSERT INTO public.ai_import_jobs(business_id, user_id, conversation_id, source_hash, mode)
  VALUES(p_business, p_user, p_conversation, p_hash, p_mode)
  ON CONFLICT(business_id, user_id, source_hash, mode) WHERE status IN ('draft','ready') DO NOTHING
  RETURNING id INTO j;

  IF j IS NULL THEN
    -- Only reachable when a concurrent request staged the same file a moment ago.
    SELECT id INTO j FROM public.ai_import_jobs
    WHERE business_id = p_business AND user_id = p_user AND source_hash = p_hash AND mode = p_mode
      AND status IN ('draft','ready');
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
    IF COALESCE(r->>'price', '') ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' THEN
      pr := (r->>'price')::numeric;
    ELSIF COALESCE(r->>'price', '') <> '' OR p_mode IN ('create_only','upsert_catalog') THEN
      e := e || pg_catalog.jsonb_build_array('INVALID_PRICE');
    END IF;
    IF COALESCE(r->>'quantity', '') ~ '^([0-9]{1,11}(\.[0-9]{1,2})?|0\.[0-9]{1,3})$' THEN
      q := (r->>'quantity')::numeric;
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
$function$;

revoke all on function public.stage_inventory_import(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.stage_inventory_import(uuid, uuid, uuid, text, text, jsonb) to service_role;

commit;
