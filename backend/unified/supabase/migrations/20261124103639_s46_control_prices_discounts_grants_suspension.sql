-- S46 candidate, forward-only over S45. No live PSP enablement.
CREATE TABLE public.gm_price_catalog (
 code text PRIMARY KEY CHECK(code IN ('regular','extended','upgrade')),
 amount_agorot integer NOT NULL CHECK(amount_agorot BETWEEN 100 AND 10000000),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.gm_price_catalog(code,amount_agorot) VALUES ('regular',24900),('extended',34900),('upgrade',10000);
CREATE TABLE public.gm_campaign_discounts (
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 code text NOT NULL REFERENCES public.gm_price_catalog(code),
 basis_points integer NOT NULL CHECK(basis_points BETWEEN 0 AND 9000),
 expires_at timestamptz,version integer NOT NULL DEFAULT 1 CHECK(version>0),
 updated_by uuid NOT NULL REFERENCES auth.users(id),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(campaign_id,code),CHECK(basis_points=0 OR expires_at IS NOT NULL)
);
CREATE TABLE public.gm_operator_grants (
 request_id uuid PRIMARY KEY,campaign_id uuid NOT NULL UNIQUE REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 run_id uuid NOT NULL REFERENCES public.campaign_runs(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES auth.users(id),plan_code text NOT NULL CHECK(plan_code IN ('regular','extended')),
 days integer NOT NULL CHECK(days BETWEEN 1 AND 30),deadline_at timestamptz NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 300),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gm_account_suspensions (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
 suspended boolean NOT NULL,reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 300),
 updated_by uuid NOT NULL REFERENCES auth.users(id),updated_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['gm_price_catalog','gm_campaign_discounts','gm_operator_grants','gm_account_suspensions'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO service_role',t);
END LOOP;END $$;
REVOKE UPDATE ON public.gm_operator_grants FROM service_role;
ALTER TABLE public.payment_orders ADD COLUMN purchase_kind text, ADD COLUMN list_price_agorot integer, ADD COLUMN discount_basis_points integer;
ALTER TABLE public.payment_orders DROP CONSTRAINT payment_orders_amount_agorot_check;
ALTER TABLE public.payment_orders ADD CONSTRAINT payment_orders_amount_agorot_check CHECK(
 (purchase_kind IS NULL AND list_price_agorot IS NULL AND discount_basis_points IS NULL AND amount_agorot IN (24900,34900,10000)) OR
 (purchase_kind IS NOT NULL AND purchase_kind IN ('FULL','UPGRADE') AND list_price_agorot IS NOT NULL AND list_price_agorot BETWEEN 100 AND 10000000 AND discount_basis_points IS NOT NULL AND discount_basis_points BETWEEN 0 AND 9000 AND amount_agorot=greatest(100,(list_price_agorot::bigint*(10000-discount_basis_points)/10000)::integer) AND (purchase_kind<>'UPGRADE' OR plan_code='extended'))
);
CREATE FUNCTION public.gm_s46_guard_price_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (NEW.campaign_id,NEW.plan_code,NEW.amount_agorot,NEW.purchase_kind,NEW.list_price_agorot,NEW.discount_basis_points) IS DISTINCT FROM (OLD.campaign_id,OLD.plan_code,OLD.amount_agorot,OLD.purchase_kind,OLD.list_price_agorot,OLD.discount_basis_points) THEN RAISE EXCEPTION 'Payment price snapshot is immutable' USING errcode='23514';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gm_s46_guard_price_snapshot() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_s46_payment_price_immutable BEFORE UPDATE ON public.payment_orders FOR EACH ROW EXECUTE FUNCTION public.gm_s46_guard_price_snapshot();
CREATE FUNCTION public.gm_s46_actor_allowed(p_actor uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_actor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.gm_account_suspensions WHERE user_id=p_actor AND suspended)
$$;
CREATE FUNCTION public.gm_s46_operator(p_actor uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active FOR SHARE;
 IF NOT FOUND OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
END $$;
CREATE FUNCTION public.gm_s46_quote(p_campaign uuid,p_code text) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE p public.gm_price_catalog%ROWTYPE; bp integer;
BEGIN
 SELECT * INTO p FROM public.gm_price_catalog WHERE code=p_code;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown price' USING errcode='22023'; END IF;
 SELECT basis_points INTO bp FROM public.gm_campaign_discounts WHERE campaign_id=p_campaign AND code=p_code AND expires_at>statement_timestamp();bp:=coalesce(bp,0);
 RETURN jsonb_build_object('code',p.code,'list_price_agorot',p.amount_agorot,'discount_basis_points',bp,'amount_agorot',greatest(100,(p.amount_agorot::bigint*(10000-bp)/10000)::integer),'price_version',p.version);
END $$;
CREATE FUNCTION public.gm_s46_owner_prices(p_actor uuid,p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 RETURN (SELECT jsonb_agg(public.gm_s46_quote(p_campaign,code) ORDER BY code) FROM public.gm_price_catalog);
END $$;
CREATE OR REPLACE FUNCTION public.gm_prepare_grow_order(p_owner uuid,p_campaign uuid,p_request uuid,p_plan text,p_upgrade boolean) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; o public.payment_orders%ROWTYPE; price jsonb; kind text; old_kind text; v_code text; locked_price public.gm_price_catalog%ROWTYPE; bp integer;
BEGIN
 IF p_request IS NULL OR p_plan IS NULL OR p_plan NOT IN ('regular','extended') OR p_upgrade IS NULL THEN RAISE EXCEPTION 'Invalid checkout' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations org ON org.id=ca.organization_id WHERE ca.id=p_campaign AND org.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 kind:=CASE WHEN p_upgrade THEN 'UPGRADE' ELSE 'FULL' END;v_code:=CASE WHEN p_upgrade THEN 'upgrade' ELSE p_plan END;
 SELECT po.* INTO o FROM public.payment_orders po JOIN public.gm_grow_checkout_requests req ON req.order_id=po.id AND req.campaign_id=po.campaign_id WHERE req.campaign_id=p_campaign AND req.request_id=p_request;
 IF FOUND THEN
  old_kind:=coalesce(o.purchase_kind,CASE WHEN o.amount_agorot=10000 THEN 'UPGRADE' ELSE 'FULL' END);
  IF o.plan_code<>p_plan OR old_kind<>kind THEN RAISE EXCEPTION 'Checkout request conflict' USING errcode='23505'; END IF;
 ELSE
  IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE','ENDED') OR (c.status='LIVE' AND c.plan_code='extended' AND p_plan='regular') THEN RAISE EXCEPTION 'Campaign cannot purchase plan' USING errcode='23514'; END IF;
  SELECT po.* INTO o FROM public.payment_orders po WHERE po.campaign_id=p_campaign AND po.grow_request_id IS NOT NULL AND (po.state='PENDING' OR (po.state='VERIFIED' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions r WHERE r.order_id=po.id))) ORDER BY po.created_at,po.id LIMIT 1 FOR UPDATE OF po;
  IF FOUND THEN
   old_kind:=coalesce(o.purchase_kind,CASE WHEN o.amount_agorot=10000 THEN 'UPGRADE' ELSE 'FULL' END);
   IF o.plan_code<>p_plan OR old_kind<>kind THEN RAISE EXCEPTION 'Pending checkout exists' USING errcode='23505'; END IF;
  ELSE
   IF p_upgrade AND (p_plan<>'extended' OR c.status<>'LIVE' OR c.plan_code IS DISTINCT FROM 'regular' OR NOT EXISTS(SELECT 1 FROM public.campaign_runs r WHERE r.campaign_id=c.id AND r.mode='LIVE' AND r.status='ACTIVE' AND r.entitlement_kind='PAID' AND r.entitlement_deadline_at>statement_timestamp())) THEN RAISE EXCEPTION 'Invalid upgrade' USING errcode='23514'; END IF;
   SELECT * INTO locked_price FROM public.gm_price_catalog p WHERE p.code=v_code FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Price unavailable' USING errcode='23514';END IF;
   SELECT basis_points INTO bp FROM public.gm_campaign_discounts WHERE campaign_id=c.id AND code=v_code AND expires_at>clock_timestamp();bp:=coalesce(bp,0);
   price:=jsonb_build_object('list_price_agorot',locked_price.amount_agorot,'discount_basis_points',bp,'amount_agorot',greatest(100,(locked_price.amount_agorot::bigint*(10000-bp)/10000)::integer));
   INSERT INTO public.payment_orders(campaign_id,plan_code,amount_agorot,grow_request_id,purchase_kind,list_price_agorot,discount_basis_points) VALUES(p_campaign,p_plan,(price->>'amount_agorot')::integer,p_request,kind,(price->>'list_price_agorot')::integer,(price->>'discount_basis_points')::integer) RETURNING * INTO o;
  END IF;
 END IF;
 INSERT INTO public.gm_grow_checkout_requests(campaign_id,request_id,order_id) VALUES(p_campaign,p_request,o.id) ON CONFLICT(campaign_id,request_id) DO NOTHING;
 RETURN jsonb_build_object('order_id',o.id,'amount_agorot',o.amount_agorot,'plan_code',o.plan_code,'state',o.state,'link_id',o.grow_link_id,'checkout_url',o.grow_checkout_url);
END $f$;
-- Keep old verified orders valid, but discriminate new discounted full orders from upgrades by their immutable kind, never by amount.
DO $$ DECLARE s text; a text; b text; BEGIN
 s:=pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure);
 FOR a,b IN VALUES
 ('if v_order.amount_agorot=10000 then','if v_order.purchase_kind=''UPGRADE'' or (v_order.purchase_kind is null and v_order.amount_agorot=10000) then'),
 ('elsif v_order.amount_agorot=(case when v_order.plan_code=''regular'' then 24900 else 34900 end) then','elsif v_order.purchase_kind=''FULL'' or (v_order.purchase_kind is null and v_order.amount_agorot=(case when v_order.plan_code=''regular'' then 24900 else 34900 end)) then'),
 ('case when v_run.entitlement_kind=''PAID'' then','case when v_run.entitlement_kind in (''PAID'',''COMPLIMENTARY'') then'),
 ('and v_run.entitlement_deadline_at>v_now;','and v_run.entitlement_kind=''PAID'' and v_run.entitlement_deadline_at>v_now;')
 LOOP IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'S46 redemption source drift';END IF;s:=replace(s,a,b);END LOOP;
 EXECUTE s;
END $$;
-- No fabricated payment order, receipt, or paid redemption. Complimentary grant is a separate, auditable entitlement.
CREATE FUNCTION public.gm_s46_grant(p_actor uuid,p_campaign uuid,p_request uuid,p_plan text,p_days integer,p_reason text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;g public.gm_operator_grants%ROWTYPE; t timestamptz:=clock_timestamp();d timestamptz;e timestamptz;cap integer;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF p_request IS NULL OR p_plan IS NULL OR p_plan NOT IN ('regular','extended') OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 30 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid grant' USING errcode='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO g FROM public.gm_operator_grants WHERE request_id=p_request;
 IF FOUND THEN
  IF g.campaign_id<>p_campaign OR g.plan_code<>p_plan OR g.days<>p_days OR g.reason<>btrim(p_reason) THEN RAISE EXCEPTION 'Grant request conflict' USING errcode='23505';END IF;
  RETURN jsonb_build_object('run_id',g.run_id,'deadline_at',g.deadline_at,'plan_code',g.plan_code,'replayed',true);
 END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE') OR EXISTS(SELECT 1 FROM public.gm_operator_grants WHERE campaign_id=c.id) OR EXISTS(SELECT 1 FROM public.payment_orders WHERE campaign_id=c.id AND state IN ('PENDING','VERIFIED')) THEN RAISE EXCEPTION 'Grant unavailable' USING errcode='23514';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 IF r.id IS NOT NULL AND (r.mode<>'FREE' OR r.status<>'ACTIVE') THEN RAISE EXCEPTION 'Grant unavailable' USING errcode='23514';END IF;
 d:=t+make_interval(days=>p_days);IF r.ends_at>d THEN RAISE EXCEPTION 'Grant would shorten current run' USING errcode='23514';END IF;e:=least(d,greatest(coalesce(r.ends_at,t),t+make_interval(days=>least(p_days,c.duration_days))));cap:=CASE p_plan WHEN 'regular' THEN 80 ELSE 350 END;
 IF r.id IS NULL THEN
  INSERT INTO public.campaign_runs(campaign_id,mode,starts_at,ends_at,participant_limit,status,entitlement_kind,entitlement_activated_at,entitlement_deadline_at,scheduled_end_at,policy_version) VALUES(c.id,'LIVE',t,e,cap,'ACTIVE','COMPLIMENTARY',t,d,e,2) RETURNING * INTO r;
 ELSE
  UPDATE public.campaign_runs SET mode='LIVE',status='ACTIVE',participant_limit=cap,entitlement_kind='COMPLIMENTARY',entitlement_activated_at=t,entitlement_deadline_at=d,scheduled_end_at=e,ends_at=e,policy_version=2 WHERE id=r.id RETURNING * INTO r;
 END IF;
 UPDATE public.campaigns SET status='LIVE',plan_code=p_plan,updated_at=t WHERE id=c.id;
 INSERT INTO public.gm_operator_grants(request_id,campaign_id,run_id,actor_id,plan_code,days,deadline_at,reason) VALUES(p_request,c.id,r.id,p_actor,p_plan,p_days,d,btrim(p_reason));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=t,published_at=NULL,config_hash=NULL,updated_at=t WHERE campaign_id=c.id;
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'campaign.granted',jsonb_build_object('campaign_id',c.id,'run_id',r.id,'request_id',p_request,'plan_code',p_plan,'days',p_days,'reason',btrim(p_reason),'deadline_at',d));
 RETURN jsonb_build_object('run_id',r.id,'deadline_at',d,'plan_code',p_plan,'replayed',false,'participant_limit',cap);
END $$;
DO $$ DECLARE f regprocedure;s text;a text; BEGIN
 FOR f,a IN VALUES ('public.gm_s45_control_extend(uuid,uuid,timestamptz,text)'::regprocedure,'r.entitlement_kind<>''PAID'''),('public.gm_extend_paid(uuid,uuid,timestamptz)'::regprocedure,'v_run.entitlement_kind<>''PAID''') LOOP
 s:=pg_get_functiondef(f);IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'S46 extension source drift';END IF;
 EXECUTE replace(s,a,replace(a,'<>''PAID''',' NOT IN (''PAID'',''COMPLIMENTARY'')'));
 END LOOP;
END $$;
CREATE FUNCTION public.gm_s46_control(p_actor uuid,p_action text,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.gm_price_catalog%ROWTYPE;disc public.gm_campaign_discounts%ROWTYPE;c uuid;u uuid;k text;v integer;bp integer;ver integer;expiry timestamptz;reason text;b boolean;lim integer;offst integer;items jsonb;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>12000 THEN RAISE EXCEPTION 'Invalid arguments' USING errcode='22023';END IF;
 reason:=btrim(p_args->>'reason');
 CASE p_action
 WHEN 'prices' THEN RETURN (SELECT jsonb_agg(to_jsonb(x) ORDER BY code) FROM public.gm_price_catalog x);
 WHEN 'price-save' THEN
  k:=p_args->>'code';v:=(p_args->>'amount_agorot')::integer;ver:=(p_args->>'version')::integer;
  IF k IS NULL OR v IS NULL OR v NOT BETWEEN 100 AND 10000000 OR ver IS NULL OR reason IS NULL OR length(reason) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid price' USING errcode='22023';END IF;
  UPDATE public.gm_price_catalog SET amount_agorot=v,version=version+1,updated_at=clock_timestamp() WHERE code=k AND version=ver RETURNING * INTO p;
  IF NOT FOUND THEN RAISE EXCEPTION 'Price version conflict' USING errcode='23514';END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'price.changed',jsonb_build_object('code',k,'amount_agorot',v,'version',p.version,'reason',reason));RETURN to_jsonb(p);
 WHEN 'discounts' THEN
  c:=(p_args->>'campaign_id')::uuid;IF c IS NULL OR NOT EXISTS(SELECT 1 FROM public.campaigns WHERE id=c) THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY code),'[]') FROM public.gm_campaign_discounts x WHERE campaign_id=c);
 WHEN 'discount-save' THEN
  c:=(p_args->>'campaign_id')::uuid;k:=p_args->>'code';bp:=(p_args->>'basis_points')::integer;ver:=(p_args->>'version')::integer;expiry:=(p_args->>'expires_at')::timestamptz;
  IF c IS NULL OR k IS NULL OR bp IS NULL OR bp NOT BETWEEN 0 AND 9000 OR ver IS NULL OR ver<0 OR reason IS NULL OR length(reason) NOT BETWEEN 5 AND 300 OR (bp>0 AND (expiry IS NULL OR expiry<=clock_timestamp() OR expiry>clock_timestamp()+interval '365 days')) OR NOT EXISTS(SELECT 1 FROM public.gm_price_catalog WHERE code=k) THEN RAISE EXCEPTION 'Invalid discount' USING errcode='22023';END IF;
  PERFORM 1 FROM public.campaigns WHERE id=c FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
  IF ver=0 THEN INSERT INTO public.gm_campaign_discounts(campaign_id,code,basis_points,expires_at,updated_by) VALUES(c,k,bp,expiry,p_actor) ON CONFLICT DO NOTHING RETURNING * INTO disc;
  ELSE UPDATE public.gm_campaign_discounts SET basis_points=bp,expires_at=expiry,version=version+1,updated_by=p_actor,updated_at=clock_timestamp() WHERE campaign_id=c AND code=k AND version=ver RETURNING * INTO disc;END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Discount version conflict' USING errcode='23514';END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'discount.changed',jsonb_build_object('campaign_id',c,'code',k,'basis_points',bp,'version',disc.version,'reason',reason));RETURN to_jsonb(disc);
 WHEN 'grant' THEN RETURN public.gm_s46_grant(p_actor,(p_args->>'campaign_id')::uuid,(p_args->>'request_id')::uuid,p_args->>'plan_code',(p_args->>'days')::integer,reason);
 WHEN 'account-suspend' THEN
  u:=(p_args->>'user_id')::uuid;b:=(p_args->>'suspended')::boolean;
  IF u IS NULL OR b IS NULL OR reason IS NULL OR length(reason) NOT BETWEEN 5 AND 300 OR public.gm_s42_verified_email(u) IS NULL OR EXISTS(SELECT 1 FROM public.gm_platform_operators WHERE user_id=u) THEN RAISE EXCEPTION 'Account unavailable' USING errcode='42501';END IF;
  INSERT INTO public.gm_account_suspensions(user_id,suspended,reason,updated_by) VALUES(u,b,reason,p_actor) ON CONFLICT(user_id) DO UPDATE SET suspended=excluded.suspended,reason=excluded.reason,updated_by=p_actor,updated_at=clock_timestamp();
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'account.suspension_changed',jsonb_build_object('user_id',u,'suspended',b,'reason',reason));RETURN jsonb_build_object('user_id',u,'suspended',b);
 WHEN 'accounts-page' THEN
  lim:=coalesce((p_args->>'limit')::integer,50);offst:=coalesce((p_args->>'offset')::integer,0);IF lim NOT BETWEEN 1 AND 100 OR offst NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page' USING errcode='22023';END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id DESC),'[]') INTO items FROM (SELECT o.id,o.owner_id,o.display_name,o.created_at,coalesce(s.suspended,false) suspended FROM public.organizations o LEFT JOIN public.gm_account_suspensions s ON s.user_id=o.owner_id ORDER BY o.created_at DESC,o.id DESC LIMIT lim OFFSET offst) x;RETURN jsonb_build_object('items',items,'next_offset',CASE WHEN jsonb_array_length(items)=lim THEN offst+lim ELSE NULL END);
 WHEN 'health' THEN RETURN jsonb_build_object('snapshot_due',(SELECT count(*) FROM public.gm_public_snapshot_jobs WHERE next_due_at<=clock_timestamp()),'snapshot_failures',(SELECT count(*) FROM public.gm_public_snapshot_jobs WHERE failures>0),'payment_pending',(SELECT count(*) FROM public.payment_orders WHERE state='PENDING'),'verified_unapplied',(SELECT count(*) FROM public.payment_orders po WHERE po.state='VERIFIED' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions r WHERE r.order_id=po.id)),'suspended_accounts',(SELECT count(*) FROM public.gm_account_suspensions WHERE suspended),'complimentary_grants',(SELECT count(*) FROM public.gm_operator_grants));
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023';END CASE;
END $$;
REVOKE ALL ON FUNCTION public.gm_s46_actor_allowed(uuid),public.gm_s46_operator(uuid),public.gm_s46_quote(uuid,text),public.gm_s46_owner_prices(uuid,uuid),public.gm_s46_grant(uuid,uuid,uuid,text,integer,text),public.gm_s46_control(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s46_actor_allowed(uuid),public.gm_s46_operator(uuid),public.gm_s46_quote(uuid,text),public.gm_s46_owner_prices(uuid,uuid),public.gm_s46_grant(uuid,uuid,uuid,text,integer,text),public.gm_s46_control(uuid,text,jsonb) TO service_role;
