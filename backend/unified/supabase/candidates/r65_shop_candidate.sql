-- R65 reward shop categories (ws-shop, phase 2). Candidate only: not applied anywhere; PG16/17 disposable acceptance.
-- What it adds on top of R30/R31 (nothing else changes: wallet, stock, idempotent orders, limits, spending never lowers ranking):
--  * gm_r30_items.category: optional key from a closed list (treat|game|book|gear|experience|gift), NULL = none.
--    A key, not free text, so it doubles as the participant gallery's illustration and cannot carry markup.
--  * gm_r30_catalog: each item also returns 'category' (owner and participant views alike).
--  * gm_r30_owner: save-item reads optional 'category' (omitted preserves, null clears, anything else 22023);
--    catalog/toggle answers carry 'categories':true so a client shows the category control only on a server that stores it.
-- Redefines exactly two R30 functions (same signatures, same grants); md5 drift guard below. R57 duplication keeps
-- calling gm_r30_owner without 'category' (copies are uncategorised); documented, not changed here.
BEGIN;
DO $guard$
BEGIN
 IF to_regclass('public.gm_r30_items') IS NULL OR to_regclass('public.gm_r30_shops') IS NULL OR to_regclass('public.gm_r30_orders') IS NULL
  OR to_regprocedure('public.gm_r30_catalog(uuid,boolean)') IS NULL OR to_regprocedure('public.gm_r30_owner(uuid,uuid,text,jsonb)') IS NULL
  OR to_regprocedure('public.gm_r30_participant(uuid,uuid,uuid,text,text,uuid,integer,uuid)') IS NULL THEN
  RAISE EXCEPTION 'R65 drift: R30/R31 reward shop objects missing';
 END IF;
 IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.gm_r30_items'::regclass AND attname='category' AND NOT attisdropped) THEN
  RAISE EXCEPTION 'R65 drift: gm_r30_items.category already exists';
 END IF;
 IF md5(pg_get_functiondef('public.gm_r30_catalog(uuid,boolean)'::regprocedure))<>'eb19b2107c54e7ee8d5fd88b3941f7f9' THEN
  RAISE EXCEPTION 'R65 drift: gm_r30_catalog changed since R30/R31';
 END IF;
 IF md5(pg_get_functiondef('public.gm_r30_owner(uuid,uuid,text,jsonb)'::regprocedure))<>'2ef09d6bcd51ea17ad54cda19253f8f7' THEN
  RAISE EXCEPTION 'R65 drift: gm_r30_owner changed since R30/R31';
 END IF;
END $guard$;

ALTER TABLE public.gm_r30_items ADD COLUMN category text
 CONSTRAINT gm_r65_items_category CHECK (category IN ('treat','game','book','gear','experience','gift'));

CREATE OR REPLACE FUNCTION public.gm_r30_catalog(p_campaign uuid,p_owner boolean) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'description',i.description,'points',i.points,'stock',i.stock,'available',greatest(i.stock-(SELECT count(*) FROM public.gm_r30_orders o WHERE o.item_id=i.id AND o.state<>'CANCELLED'),0),'active',i.active,'version',i.version,'per_profile_limit',i.per_profile_limit,'image_request_id',m.request_id,'image_url',m.public_url,'category',i.category) ORDER BY i.id),'[]'::jsonb)
 FROM public.gm_r30_items i LEFT JOIN public.gm_r2_public_media m ON m.campaign_id=i.campaign_id AND m.request_id=i.image_request_id AND m.ready WHERE i.campaign_id=p_campaign AND (p_owner OR i.active);
$$;

CREATE OR REPLACE FUNCTION public.gm_r30_owner(p_actor uuid,p_campaign uuid,p_action text,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; s public.gm_r30_shops%ROWTYPE; i public.gm_r30_items%ROWTYPE; o public.gm_r30_orders%ROWTYPE; v integer; item uuid; oid uuid; desired text; enabled_value boolean; rows jsonb; lim integer; cursor_id uuid; item_limit integer; media_request uuid; cat text;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 IF p_action IN ('catalog','orders') THEN
  SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR SHARE;
 ELSE
  SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 IF p_action='catalog' THEN
  SELECT * INTO s FROM public.gm_r30_shops WHERE campaign_id=p_campaign;
  RETURN jsonb_build_object('campaign_id',p_campaign,'enabled',coalesce(s.enabled,false),'version',coalesce(s.version,0),'categories',true,'items',public.gm_r30_catalog(p_campaign,true));
 ELSIF p_action='toggle' THEN
  IF jsonb_typeof(p_args->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_args->'version') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid settings' USING errcode='22023';END IF;
  v:=(p_args->>'version')::integer;enabled_value:=(p_args->>'enabled')::boolean;
  IF enabled_value AND c.status='CANCELLED' THEN RAISE EXCEPTION 'Campaign cancelled' USING errcode='23514';END IF;
  SELECT * INTO s FROM public.gm_r30_shops WHERE campaign_id=p_campaign;
  IF NOT FOUND THEN
   IF v<>0 THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505';END IF;
   INSERT INTO public.gm_r30_shops(campaign_id,enabled) VALUES(p_campaign,enabled_value) RETURNING * INTO s;
  ELSE
   IF v<>s.version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505';END IF;
   UPDATE public.gm_r30_shops SET enabled=enabled_value,version=version+1 WHERE campaign_id=p_campaign RETURNING * INTO s;
  END IF;
  RETURN jsonb_build_object('campaign_id',p_campaign,'enabled',s.enabled,'version',s.version,'categories',true,'items',public.gm_r30_catalog(p_campaign,true));
 ELSIF p_action='save-item' THEN
  IF NOT EXISTS(SELECT 1 FROM public.gm_r30_shops WHERE campaign_id=p_campaign) OR c.status='CANCELLED' THEN RAISE EXCEPTION 'Shop unavailable' USING errcode='23514';END IF;
  IF jsonb_typeof(p_args->'active') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_args->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(p_args->'description') IS DISTINCT FROM 'string' OR jsonb_typeof(p_args->'points') IS DISTINCT FROM 'number' OR jsonb_typeof(p_args->'stock') IS DISTINCT FROM 'number' OR jsonb_typeof(p_args->'version') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid item' USING errcode='22023';END IF;
  item:=(p_args->>'id')::uuid;v:=(p_args->>'version')::integer;
  IF item IS NULL OR btrim(p_args->>'name')='' OR (p_args->>'name')~'[[:cntrl:]<>]' OR (p_args->>'description')~'[[:cntrl:]<>]' THEN RAISE EXCEPTION 'Invalid item' USING errcode='22023';END IF;
  SELECT * INTO i FROM public.gm_r30_items WHERE id=item AND campaign_id=p_campaign FOR UPDATE;
  -- Missing optional fields preserve existing settings; explicit null clears them.
  IF p_args ? 'per_profile_limit' THEN
   IF jsonb_typeof(p_args->'per_profile_limit') NOT IN ('number','null') THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023';END IF;
   item_limit:=(p_args->>'per_profile_limit')::integer;
   IF item_limit IS NOT NULL AND item_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023';END IF;
  ELSE item_limit:=i.per_profile_limit;END IF;
  IF p_args ? 'image_request_id' THEN media_request:=(p_args->>'image_request_id')::uuid;ELSE media_request:=i.image_request_id;END IF;
  -- R65: optional category key (closed list; omitted preserves, explicit null clears).
  IF p_args ? 'category' THEN
   IF jsonb_typeof(p_args->'category') NOT IN ('string','null') THEN RAISE EXCEPTION 'Invalid category' USING errcode='22023';END IF;
   cat:=p_args->>'category';
   IF cat IS NOT NULL AND cat NOT IN ('treat','game','book','gear','experience','gift') THEN RAISE EXCEPTION 'Invalid category' USING errcode='22023';END IF;
  ELSE cat:=i.category;END IF;
  IF media_request IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.gm_r2_public_media m WHERE m.campaign_id=p_campaign AND m.request_id=media_request AND m.ready) THEN RAISE EXCEPTION 'Image unavailable' USING errcode='23514';END IF;
  IF i.id IS NULL THEN
   IF v<>0 OR (SELECT count(*) FROM public.gm_r30_items WHERE campaign_id=p_campaign)>=50 THEN RAISE EXCEPTION 'Item limit or conflict' USING errcode='23514';END IF;
   INSERT INTO public.gm_r30_items(id,campaign_id,name,description,points,stock,active,per_profile_limit,image_request_id,category) VALUES(item,p_campaign,btrim(p_args->>'name'),p_args->>'description',(p_args->>'points')::integer,(p_args->>'stock')::integer,(p_args->>'active')::boolean,item_limit,media_request,cat);
  ELSE
   IF v<>i.version OR (p_args->>'stock')::integer<(SELECT count(*) FROM public.gm_r30_orders WHERE item_id=item AND state<>'CANCELLED') THEN RAISE EXCEPTION 'Version or stock conflict' USING errcode='23505';END IF;
   UPDATE public.gm_r30_items SET name=btrim(p_args->>'name'),description=p_args->>'description',points=(p_args->>'points')::integer,stock=(p_args->>'stock')::integer,active=(p_args->>'active')::boolean,per_profile_limit=item_limit,image_request_id=media_request,category=cat,version=version+1 WHERE id=item AND campaign_id=p_campaign;
  END IF;
  RETURN jsonb_build_object('campaign_id',p_campaign,'items',public.gm_r30_catalog(p_campaign,true));
 ELSIF p_action='orders' THEN
  lim:=coalesce((p_args->>'limit')::integer,50);cursor_id:=(p_args->>'after_id')::uuid;
  IF lim NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023';END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO rows FROM (SELECT z.id,z.run_id,z.profile_id,p.alias,z.item_id,z.item_name,z.points,z.state,z.created_at FROM public.gm_r30_orders z JOIN public.participant_profiles p ON p.id=z.profile_id AND p.campaign_id=z.campaign_id WHERE z.campaign_id=p_campaign AND (cursor_id IS NULL OR z.id>cursor_id) ORDER BY z.id LIMIT lim) x;
  RETURN jsonb_build_object('campaign_id',p_campaign,'orders',rows,'next_cursor',CASE WHEN jsonb_array_length(rows)=lim THEN rows->(lim-1)->>'id' ELSE NULL END);
 ELSIF p_action='resolve' THEN
  oid:=(p_args->>'order_id')::uuid;desired:=p_args->>'state';
  IF desired IS NULL OR desired NOT IN ('FULFILLED','CANCELLED') THEN RAISE EXCEPTION 'Invalid state' USING errcode='22023';END IF;
  SELECT * INTO o FROM public.gm_r30_orders WHERE id=oid AND campaign_id=p_campaign FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501';END IF;
  IF o.state<>desired THEN
   IF o.state<>'RESERVED' THEN RAISE EXCEPTION 'Already resolved' USING errcode='23505';END IF;
   IF desired='FULFILLED' THEN
    -- Same profile lock as purchases and score corrections; a negative correction
    -- cannot race this check. Cancellation is always allowed for a reservation.
    PERFORM 1 FROM public.participant_profiles WHERE id=o.profile_id AND campaign_id=p_campaign FOR UPDATE;
    IF c.status='CANCELLED' OR (public.gm_r30_wallet(o.run_id,o.profile_id)->>'deficit')::numeric>0 THEN RAISE EXCEPTION 'Resolve score deficit or cancel order' USING errcode='23514';END IF;
   END IF;
   UPDATE public.gm_r30_orders SET state=desired,decided_at=clock_timestamp(),decided_by=p_actor WHERE id=oid;
  END IF;
  RETURN jsonb_build_object('campaign_id',p_campaign,'order_id',oid,'state',desired);
 END IF;
 RAISE EXCEPTION 'Invalid action' USING errcode='22023';
END $$;

REVOKE ALL ON FUNCTION public.gm_r30_catalog(uuid,boolean),public.gm_r30_owner(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.gm_r30_catalog(uuid,boolean),public.gm_r30_owner(uuid,uuid,text,jsonb) TO service_role;

DO $verify$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='gm_r65_items_category' AND conrelid='public.gm_r30_items'::regclass) THEN RAISE EXCEPTION 'R65 verify: category check missing';END IF;
 IF position('''category'',i.category' IN pg_get_functiondef('public.gm_r30_catalog(uuid,boolean)'::regprocedure))=0 THEN RAISE EXCEPTION 'R65 verify: catalog without category';END IF;
 IF position('category=cat' IN pg_get_functiondef('public.gm_r30_owner(uuid,uuid,text,jsonb)'::regprocedure))=0 OR position('''categories'',true' IN pg_get_functiondef('public.gm_r30_owner(uuid,uuid,text,jsonb)'::regprocedure))=0 THEN RAISE EXCEPTION 'R65 verify: owner without category';END IF;
 IF has_function_privilege('anon','public.gm_r30_owner(uuid,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r30_owner(uuid,uuid,text,jsonb)','EXECUTE')
  OR has_function_privilege('anon','public.gm_r30_catalog(uuid,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r30_catalog(uuid,boolean)','EXECUTE')
  OR NOT has_function_privilege('service_role','public.gm_r30_owner(uuid,uuid,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'R65 verify: grants';END IF;
 IF has_table_privilege('anon','public.gm_r30_items','SELECT') OR has_table_privilege('authenticated','public.gm_r30_items','SELECT') THEN RAISE EXCEPTION 'R65 verify: item table exposed';END IF;
END $verify$;
COMMIT;
