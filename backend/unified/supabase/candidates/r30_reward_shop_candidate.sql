-- R30/R31 optional points-only reward shop. Supersedes uninstalled R30 candidate; PG17 acceptance required.
BEGIN;
CREATE TABLE public.gm_r30_shops (
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE TABLE public.gm_r30_items (
 id uuid PRIMARY KEY, campaign_id uuid NOT NULL REFERENCES public.gm_r30_shops(campaign_id) ON DELETE RESTRICT,
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 100), description text NOT NULL CHECK(char_length(description)<=300),
 points integer NOT NULL CHECK(points BETWEEN 1 AND 1000000000), stock integer NOT NULL CHECK(stock BETWEEN 0 AND 10000),
 active boolean NOT NULL, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 per_profile_limit integer CHECK(per_profile_limit BETWEEN 1 AND 100), image_request_id uuid,
 FOREIGN KEY(campaign_id,image_request_id) REFERENCES public.gm_r2_public_media(campaign_id,request_id) ON DELETE RESTRICT, UNIQUE(id,campaign_id)
);
CREATE INDEX gm_r30_items_campaign ON public.gm_r30_items(campaign_id,id);
CREATE TABLE public.gm_r30_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL, run_id uuid NOT NULL, profile_id uuid NOT NULL,
 item_id uuid NOT NULL, request_id uuid NOT NULL, item_version integer NOT NULL CHECK(item_version>0),
 item_name text NOT NULL, points integer NOT NULL CHECK(points BETWEEN 1 AND 1000000000),
 state text NOT NULL DEFAULT 'RESERVED' CHECK(state IN ('RESERVED','FULFILLED','CANCELLED')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), decided_at timestamptz, decided_by uuid REFERENCES auth.users(id),
 CHECK((state='RESERVED' AND decided_at IS NULL AND decided_by IS NULL) OR (state<>'RESERVED' AND decided_at IS NOT NULL AND decided_by IS NOT NULL)),
 FOREIGN KEY(item_id,campaign_id) REFERENCES public.gm_r30_items(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY(run_id,profile_id) REFERENCES public.participations(run_id,profile_id) ON DELETE RESTRICT,
 UNIQUE(run_id,profile_id,request_id)
);
CREATE INDEX gm_r30_orders_item ON public.gm_r30_orders(item_id) WHERE state<>'CANCELLED';
CREATE INDEX gm_r31_orders_profile_item ON public.gm_r30_orders(run_id,profile_id,item_id) WHERE state<>'CANCELLED';
CREATE INDEX gm_r30_orders_wallet ON public.gm_r30_orders(run_id,profile_id) WHERE state<>'CANCELLED';
CREATE INDEX gm_r30_orders_owner ON public.gm_r30_orders(campaign_id,id);
ALTER TABLE public.gm_r30_shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r30_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r30_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r30_shops,public.gm_r30_items,public.gm_r30_orders FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.gm_r30_shops,public.gm_r30_items,public.gm_r30_orders TO service_role;
-- Orders are immutable except the single allowed resolution. No delete or refund after fulfilment.
CREATE FUNCTION public.gm_r30_order_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable order' USING errcode='23514'; END IF;
 IF OLD.state<>'RESERVED' OR NEW.state NOT IN ('FULFILLED','CANCELLED') OR
  (to_jsonb(NEW)-ARRAY['state','decided_at','decided_by']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','decided_at','decided_by']) THEN
  RAISE EXCEPTION 'Invalid order transition' USING errcode='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r30_order_guard BEFORE UPDATE OR DELETE ON public.gm_r30_orders FOR EACH ROW EXECUTE FUNCTION public.gm_r30_order_guard();
CREATE FUNCTION public.gm_r30_wallet(p_run uuid,p_profile uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH earned AS (SELECT coalesce(sum(amount),0) n FROM public.gm_effective_score_ledger WHERE run_id=p_run AND profile_id=p_profile),
 spent AS (SELECT coalesce(sum(points),0) n FROM public.gm_r30_orders WHERE run_id=p_run AND profile_id=p_profile AND state<>'CANCELLED')
 SELECT jsonb_build_object('earned',earned.n,'spent',spent.n,'available',greatest(earned.n-spent.n,0),'deficit',greatest(spent.n-earned.n,0)) FROM earned,spent;
$$;
CREATE FUNCTION public.gm_r30_catalog(p_campaign uuid,p_owner boolean) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'description',i.description,'points',i.points,'stock',i.stock,'available',greatest(i.stock-(SELECT count(*) FROM public.gm_r30_orders o WHERE o.item_id=i.id AND o.state<>'CANCELLED'),0),'active',i.active,'version',i.version,'per_profile_limit',i.per_profile_limit,'image_request_id',m.request_id,'image_url',m.public_url) ORDER BY i.id),'[]'::jsonb)
 FROM public.gm_r30_items i LEFT JOIN public.gm_r2_public_media m ON m.campaign_id=i.campaign_id AND m.request_id=i.image_request_id AND m.ready WHERE i.campaign_id=p_campaign AND (p_owner OR i.active);
$$;
-- Owner writes serialize on campaign; participant buys take SHARE campaign/run then UPDATE profile/item.
CREATE FUNCTION public.gm_r30_owner(p_actor uuid,p_campaign uuid,p_action text,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; s public.gm_r30_shops%ROWTYPE; i public.gm_r30_items%ROWTYPE; o public.gm_r30_orders%ROWTYPE; v integer; item uuid; oid uuid; desired text; enabled_value boolean; rows jsonb; lim integer; cursor_id uuid; item_limit integer; media_request uuid;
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
  RETURN jsonb_build_object('campaign_id',p_campaign,'enabled',coalesce(s.enabled,false),'version',coalesce(s.version,0),'items',public.gm_r30_catalog(p_campaign,true));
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
  RETURN jsonb_build_object('campaign_id',p_campaign,'enabled',s.enabled,'version',s.version,'items',public.gm_r30_catalog(p_campaign,true));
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
  IF media_request IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.gm_r2_public_media m WHERE m.campaign_id=p_campaign AND m.request_id=media_request AND m.ready) THEN RAISE EXCEPTION 'Image unavailable' USING errcode='23514';END IF;
  IF i.id IS NULL THEN
   IF v<>0 OR (SELECT count(*) FROM public.gm_r30_items WHERE campaign_id=p_campaign)>=50 THEN RAISE EXCEPTION 'Item limit or conflict' USING errcode='23514';END IF;
   INSERT INTO public.gm_r30_items(id,campaign_id,name,description,points,stock,active,per_profile_limit,image_request_id) VALUES(item,p_campaign,btrim(p_args->>'name'),p_args->>'description',(p_args->>'points')::integer,(p_args->>'stock')::integer,(p_args->>'active')::boolean,item_limit,media_request);
  ELSE
   IF v<>i.version OR (p_args->>'stock')::integer<(SELECT count(*) FROM public.gm_r30_orders WHERE item_id=item AND state<>'CANCELLED') THEN RAISE EXCEPTION 'Version or stock conflict' USING errcode='23505';END IF;
   UPDATE public.gm_r30_items SET name=btrim(p_args->>'name'),description=p_args->>'description',points=(p_args->>'points')::integer,stock=(p_args->>'stock')::integer,active=(p_args->>'active')::boolean,per_profile_limit=item_limit,image_request_id=media_request,version=version+1 WHERE id=item AND campaign_id=p_campaign;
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
CREATE FUNCTION public.gm_r30_participant(p_campaign uuid,p_run uuid,p_profile uuid,p_hash text,p_action text,p_item uuid,p_version integer,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;i public.gm_r30_items%ROWTYPE;o public.gm_r30_orders%ROWTYPE; w jsonb; enabled boolean; can_buy boolean; replay boolean:=false; rows jsonb;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('view','buy') THEN RAISE EXCEPTION 'Invalid action' USING errcode='22023';END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR SHARE;
 SELECT * INTO r FROM public.campaign_runs WHERE id=p_run AND campaign_id=p_campaign FOR SHARE;
 IF c.id IS NULL OR r.id IS NULL THEN RAISE EXCEPTION 'Unavailable' USING errcode='42501';END IF;
 IF p_action='buy' THEN
  PERFORM 1 FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
 ELSE
  PERFORM 1 FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL FOR SHARE;
 END IF;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.participations WHERE run_id=p_run AND profile_id=p_profile) OR NOT EXISTS(SELECT 1 FROM public.profile_credentials WHERE profile_id=p_profile AND token_hash=p_hash AND revoked_at IS NULL AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501';END IF;
 SELECT coalesce((SELECT s.enabled FROM public.gm_r30_shops s WHERE campaign_id=p_campaign),false) INTO enabled;
 can_buy:=enabled AND EXISTS(SELECT 1 FROM public.organizations org WHERE org.id=c.organization_id AND public.gm_s46_actor_allowed(org.owner_id)) AND c.status IN ('FREE_ACTIVE','LIVE') AND r.status='ACTIVE' AND clock_timestamp()>=r.starts_at AND clock_timestamp()<r.ends_at;
 IF p_action='buy' THEN
  IF p_item IS NULL OR p_request IS NULL OR p_version IS NULL OR p_version<1 THEN RAISE EXCEPTION 'Invalid purchase' USING errcode='22023';END IF;
  SELECT * INTO o FROM public.gm_r30_orders WHERE run_id=p_run AND profile_id=p_profile AND request_id=p_request;
  IF FOUND THEN
   IF o.item_id<>p_item OR o.item_version<>p_version THEN RAISE EXCEPTION 'Request conflict' USING errcode='23505';END IF;
   replay:=true;
  ELSE
   IF NOT can_buy THEN RAISE EXCEPTION 'Shop closed' USING errcode='23514';END IF;
   SELECT * INTO i FROM public.gm_r30_items WHERE id=p_item AND campaign_id=p_campaign FOR UPDATE;
   IF NOT FOUND OR NOT i.active OR i.version<>p_version THEN RAISE EXCEPTION 'Item unavailable or changed' USING errcode='23514';END IF;
   IF clock_timestamp()>=r.ends_at OR (SELECT count(*) FROM public.gm_r30_orders WHERE item_id=i.id AND state<>'CANCELLED')>=i.stock OR (SELECT count(*) FROM public.gm_r30_orders WHERE run_id=p_run AND profile_id=p_profile)>=100 THEN RAISE EXCEPTION 'Purchase unavailable' USING errcode='23514';END IF;
   IF i.per_profile_limit IS NOT NULL AND (SELECT count(*) FROM public.gm_r30_orders WHERE run_id=p_run AND profile_id=p_profile AND item_id=i.id AND state<>'CANCELLED')>=i.per_profile_limit THEN RAISE EXCEPTION 'Per-profile item limit' USING errcode='23514';END IF;
   w:=public.gm_r30_wallet(p_run,p_profile);
   IF (w->>'available')::numeric<i.points THEN RAISE EXCEPTION 'Insufficient points' USING errcode='23514';END IF;
   INSERT INTO public.gm_r30_orders(campaign_id,run_id,profile_id,item_id,request_id,item_version,item_name,points) VALUES(p_campaign,p_run,p_profile,i.id,p_request,p_version,i.name,i.points) RETURNING * INTO o;
  END IF;
  RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'profile_id',p_profile,'request_id',p_request,'order_id',o.id,'item_id',o.item_id,'points',o.points,'state',o.state,'replayed',replay,'wallet',public.gm_r30_wallet(p_run,p_profile));
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',z.id,'item_id',z.item_id,'item_name',z.item_name,'points',z.points,'state',z.state,'request_id',z.request_id,'created_at',z.created_at) ORDER BY z.created_at DESC,z.id),'[]') INTO rows FROM public.gm_r30_orders z WHERE z.run_id=p_run AND z.profile_id=p_profile;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'profile_id',p_profile,'enabled',enabled,'can_buy',can_buy,'wallet',public.gm_r30_wallet(p_run,p_profile),'items',CASE WHEN enabled THEN public.gm_r30_catalog(p_campaign,false) ELSE '[]'::jsonb END,'orders',rows);
END $$;
REVOKE ALL ON FUNCTION public.gm_r30_order_guard(),public.gm_r30_wallet(uuid,uuid),public.gm_r30_catalog(uuid,boolean),public.gm_r30_owner(uuid,uuid,text,jsonb),public.gm_r30_participant(uuid,uuid,uuid,text,text,uuid,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.gm_r30_order_guard(),public.gm_r30_wallet(uuid,uuid),public.gm_r30_catalog(uuid,boolean),public.gm_r30_owner(uuid,uuid,text,jsonb),public.gm_r30_participant(uuid,uuid,uuid,text,text,uuid,integer,uuid) TO service_role;
COMMIT;
