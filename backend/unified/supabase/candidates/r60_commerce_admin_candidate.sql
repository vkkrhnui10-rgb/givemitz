-- R60 candidate: purchase journeys (owner) + platform admin console (operator). NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (ws-commerce). Needs R51. Never edits applied migration history. Redefines NO existing function.
-- One price path: every discount (operator discount, coupon, organisation agreement) is a gm_campaign_discounts row,
-- which the existing gm_prepare_grow_order (S46) reads. No second price engine, no client price.
-- One paid-activation engine: activation stays gm_apply_verified_order (R51) through campaign-api activate-paid.
-- Owner (commerce-api Edge, service role):
--   gm_r60_owner_commerce(actor, action, args): purchases | cancel-pending | service-request | service-requests |
--     coupon-apply | org-plan | org-claim
--   gm_r60_public_prices(): the list price catalog (no discounts, no campaign).
-- Provider exceptions (grow-make-billing Edge, service role):
--   gm_r60_record_payment_exception(order, link, transaction, amount, currency): a signed payment that the order ledger
--   refused (paid a cancelled order, a second transaction on a paid order, wrong amount or link, unknown order).
--   Recorded once per provider transaction for an operator to refund or dismiss. Never activates anything.
-- Operator (platform-admin Edge, service role, aal2 + recent MFA for writes checked at the Edge):
--   gm_r60_admin(actor, action, args): customers | customer | purchases | exceptions | exception-resolve | support |
--     support-update | incidents | incident-save | anomalies | coupons | coupon-save | agreements | agreement-save |
--     entitlements | load | jobs | audit | status | price-save
--   Every write is audited in gm_operator_audit. Participants' data is never returned (counts only).
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_settle_verified_order(uuid,uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'R60_VERSION_DRIFT: R50 not applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r60_service_requests') IS NOT NULL OR to_regprocedure('public.gm_r60_admin(uuid,text,jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'R60_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_price_catalog') IS NULL OR to_regclass('public.gm_campaign_discounts') IS NULL OR to_regclass('public.gm_operator_audit') IS NULL OR to_regclass('public.gm_paid_redemptions') IS NULL OR to_regclass('public.gm_public_snapshot_jobs') IS NULL THEN
  RAISE EXCEPTION 'R60_VERSION_DRIFT: expected S46 tables missing' USING errcode='55000'; END IF;
 -- Functions whose behaviour R60 relies on (not redefined): checkout preparation, receipt acceptance, paid redemption, operator gate, S46 control.
 IF md5(pg_get_functiondef('public.gm_prepare_grow_order(uuid,uuid,uuid,text,boolean)'::regprocedure))<>'802dba8332c11f918c88b63ea06c5e80'
  OR md5(pg_get_functiondef('public.gm_accept_grow_payment(uuid,text,text,integer,text)'::regprocedure))<>'b75a1fdc84a7914c0ea3938282a21e03'
  OR md5(pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure))<>'68df53beb1e46c487cc2eb8e4a431894'
  OR md5(pg_get_functiondef('public.gm_s46_operator(uuid)'::regprocedure))<>'3d73f10083b322c5671fc8b12a2bc40c'
  OR md5(pg_get_functiondef('public.gm_s46_control(uuid,text,jsonb)'::regprocedure))<>'774875d2d7a00cbfacd28f343b7f54ff' THEN
  RAISE EXCEPTION 'R60_VERSION_DRIFT: checkout, receipt, redemption or operator functions changed' USING errcode='55000'; END IF;
END $guard$;

-- ---------- tables (service role only) ----------
CREATE TABLE public.gm_r60_payment_exceptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 provider_reference text NOT NULL UNIQUE CHECK (provider_reference ~ '^grow:[A-Za-z0-9_-]{1,100}$'),
 order_id uuid REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
 campaign_id uuid REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 link_id text NOT NULL CHECK (link_id ~ '^[A-Za-z0-9_-]{1,100}$'),
 amount_agorot integer NOT NULL CHECK (amount_agorot BETWEEN 1 AND 10000000),
 reason text NOT NULL CHECK (reason IN ('ORDER_NOT_PAYABLE','DUPLICATE_PAYMENT','AMOUNT_MISMATCH','LINK_MISMATCH','ORDER_UNKNOWN')),
 status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','REFUNDED','DISMISSED')),
 note text CHECK (note IS NULL OR char_length(note) BETWEEN 5 AND 300),
 resolved_by uuid REFERENCES auth.users(id), resolved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((status='OPEN')=(resolved_at IS NULL) AND (status='OPEN')=(resolved_by IS NULL))
);
CREATE INDEX gm_r60_exceptions_open ON public.gm_r60_payment_exceptions(created_at DESC) WHERE status='OPEN';

CREATE TABLE public.gm_r60_service_requests (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 campaign_id uuid REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 order_id uuid REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK (kind IN ('REFUND','CHARGE','ACTIVATION','PLAN','OTHER')),
 message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 1000),
 policy_version text NOT NULL CHECK (policy_version ~ '^[a-z0-9.-]{1,40}$'),
 status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','REJECTED')),
 reply text CHECK (reply IS NULL OR char_length(reply) BETWEEN 2 AND 1000),
 handled_by uuid REFERENCES auth.users(id),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (order_id IS NULL OR campaign_id IS NOT NULL)
);
CREATE INDEX gm_r60_requests_owner ON public.gm_r60_service_requests(owner_id,created_at DESC);
CREATE INDEX gm_r60_requests_open ON public.gm_r60_service_requests(created_at DESC) WHERE status IN ('OPEN','IN_PROGRESS');

CREATE TABLE public.gm_r60_coupons (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6,24}$'),
 basis_points integer NOT NULL CHECK (basis_points BETWEEN 1 AND 9000),
 applies_to text[] NOT NULL CHECK (cardinality(applies_to) BETWEEN 1 AND 3 AND applies_to <@ ARRAY['regular','extended','upgrade']::text[]),
 max_redemptions integer NOT NULL CHECK (max_redemptions BETWEEN 1 AND 10000),
 redeemed integer NOT NULL DEFAULT 0 CHECK (redeemed>=0),
 expires_at timestamptz NOT NULL,
 active boolean NOT NULL DEFAULT true,
 note text NOT NULL CHECK (char_length(note) BETWEEN 5 AND 300),
 created_by uuid NOT NULL REFERENCES auth.users(id),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (redeemed<=max_redemptions)
);
CREATE TABLE public.gm_r60_coupon_redemptions (
 coupon_id uuid NOT NULL REFERENCES public.gm_r60_coupons(id) ON DELETE RESTRICT,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (coupon_id,campaign_id)
);
-- Brute-force guard: every coupon attempt (right or wrong) is counted per owner.
CREATE TABLE public.gm_r60_coupon_attempts (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 ok boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gm_r60_coupon_attempts_owner ON public.gm_r60_coupon_attempts(owner_id,created_at DESC);

CREATE TABLE public.gm_r60_org_agreements (
 organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE RESTRICT,
 basis_points integer NOT NULL CHECK (basis_points BETWEEN 0 AND 9000),
 campaign_quota integer NOT NULL CHECK (campaign_quota BETWEEN 1 AND 500),
 claimed integer NOT NULL DEFAULT 0 CHECK (claimed>=0),
 expires_at timestamptz NOT NULL,
 note text NOT NULL CHECK (char_length(note) BETWEEN 5 AND 300),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 updated_by uuid NOT NULL REFERENCES auth.users(id), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (claimed<=campaign_quota)
);
CREATE TABLE public.gm_r60_org_claims (
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 organization_id uuid NOT NULL REFERENCES public.gm_r60_org_agreements(organization_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.gm_r60_incidents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 120),
 severity text NOT NULL CHECK (severity IN ('minor','major','critical')),
 status text NOT NULL CHECK (status IN ('investigating','monitoring','resolved')),
 note text NOT NULL DEFAULT '' CHECK (char_length(note)<=1000),
 opened_by uuid NOT NULL REFERENCES auth.users(id), updated_by uuid NOT NULL REFERENCES auth.users(id),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
 CHECK ((status='resolved')=(resolved_at IS NOT NULL))
);
CREATE INDEX gm_r60_incidents_open ON public.gm_r60_incidents(created_at DESC) WHERE status<>'resolved';

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['gm_r60_payment_exceptions','gm_r60_service_requests','gm_r60_coupons','gm_r60_coupon_redemptions','gm_r60_coupon_attempts','gm_r60_org_agreements','gm_r60_org_claims','gm_r60_incidents'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO service_role',t);
END LOOP; END $$;
REVOKE UPDATE ON public.gm_r60_coupon_redemptions, public.gm_r60_coupon_attempts, public.gm_r60_org_claims FROM service_role;

-- ---------- helpers ----------
CREATE FUNCTION public.gm_r60_mask_email(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN p IS NULL OR position('@' in p)<2 THEN NULL ELSE left(p,1)||'***'||substr(p,position('@' in p)) END
$$;
CREATE FUNCTION public.gm_r60_order_kind(o public.payment_orders) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(o.purchase_kind,CASE WHEN o.amount_agorot=10000 THEN 'UPGRADE' ELSE 'FULL' END)
$$;
-- The one way R60 changes a price: a discount row the existing checkout reads. Keeps a better discount that is already active.
CREATE FUNCTION public.gm_r60_place_discount(p_campaign uuid,p_code text,p_bp integer,p_expires timestamptz,p_by uuid) RETURNS text
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE d public.gm_campaign_discounts%ROWTYPE;
BEGIN
 IF p_bp NOT BETWEEN 1 AND 9000 OR p_expires IS NULL OR p_expires<=clock_timestamp() THEN RAISE EXCEPTION 'Invalid discount' USING errcode='22023'; END IF;
 SELECT * INTO d FROM public.gm_campaign_discounts WHERE campaign_id=p_campaign AND code=p_code FOR UPDATE;
 IF FOUND AND d.basis_points>=p_bp AND d.expires_at>clock_timestamp() THEN RETURN 'kept'; END IF;
 IF FOUND THEN UPDATE public.gm_campaign_discounts SET basis_points=p_bp,expires_at=p_expires,version=version+1,updated_by=p_by,updated_at=clock_timestamp() WHERE campaign_id=p_campaign AND code=p_code;
 ELSE INSERT INTO public.gm_campaign_discounts(campaign_id,code,basis_points,expires_at,updated_by) VALUES(p_campaign,p_code,p_bp,p_expires,p_by); END IF;
 RETURN 'applied';
END $$;

-- ---------- public price list (list prices only; a campaign's own price comes from owner-prices) ----------
CREATE FUNCTION public.gm_r60_public_prices() RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'amount_agorot',amount_agorot,'version',version) ORDER BY code),'[]'::jsonb) FROM public.gm_price_catalog
$$;

-- ---------- provider exceptions ----------
CREATE FUNCTION public.gm_r60_record_payment_exception(p_order uuid,p_link text,p_transaction text,p_amount integer,p_currency text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE o public.payment_orders%ROWTYPE; ref text; why text; x public.gm_r60_payment_exceptions%ROWTYPE;
BEGIN
 IF p_order IS NULL OR p_link IS NULL OR p_link !~ '^[A-Za-z0-9_-]{1,100}$' OR p_transaction IS NULL OR p_transaction !~ '^[A-Za-z0-9_-]{1,100}$' OR p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 10000000 OR p_currency IS DISTINCT FROM 'ILS' THEN
  RAISE EXCEPTION 'Invalid payment exception' USING errcode='22023'; END IF;
 ref:='grow:'||p_transaction;
 SELECT * INTO x FROM public.gm_r60_payment_exceptions WHERE provider_reference=ref;
 IF FOUND THEN
  IF x.link_id<>p_link OR x.amount_agorot<>p_amount OR x.order_id IS DISTINCT FROM (SELECT id FROM public.payment_orders WHERE id=p_order) THEN RAISE EXCEPTION 'Payment exception conflict' USING errcode='23505'; END IF;
  RETURN jsonb_build_object('exception_id',x.id,'reason',x.reason,'replayed',true);
 END IF;
 SELECT * INTO o FROM public.payment_orders WHERE id=p_order AND grow_request_id IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN why:='ORDER_UNKNOWN';
 ELSIF o.amount_agorot<>p_amount THEN why:='AMOUNT_MISMATCH';
 ELSIF o.grow_link_id IS DISTINCT FROM p_link THEN why:='LINK_MISMATCH';
 ELSIF o.state='VERIFIED' AND o.provider_reference IS DISTINCT FROM ref THEN why:='DUPLICATE_PAYMENT';
 ELSIF o.state IN ('CANCELLED','REFUNDED') THEN why:='ORDER_NOT_PAYABLE';
 ELSE RAISE EXCEPTION 'Not a payment exception' USING errcode='22023'; END IF;
 INSERT INTO public.gm_r60_payment_exceptions(provider_reference,order_id,campaign_id,link_id,amount_agorot,reason)
  VALUES(ref,o.id,o.campaign_id,p_link,p_amount,why) ON CONFLICT (provider_reference) DO NOTHING RETURNING * INTO x;
 IF NOT FOUND THEN SELECT * INTO x FROM public.gm_r60_payment_exceptions WHERE provider_reference=ref; END IF;
 RETURN jsonb_build_object('exception_id',x.id,'reason',x.reason,'replayed',false);
END $f$;

-- ---------- owner ----------
CREATE FUNCTION public.gm_r60_owner_commerce(p_actor uuid,p_action text,p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE lim integer; v_before timestamptz; items jsonb; o public.payment_orders%ROWTYPE; c public.campaigns%ROWTYPE; org public.organizations%ROWTYPE;
 rid uuid; kind text; msg text; pol text; req public.gm_r60_service_requests%ROWTYPE; v_code text; cp public.gm_r60_coupons%ROWTYPE; k text; st text; res jsonb:='{}'::jsonb;
 ag public.gm_r60_org_agreements%ROWTYPE; v_until timestamptz;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>4000 THEN RAISE EXCEPTION 'Invalid arguments' USING errcode='22023'; END IF;
 CASE p_action
 WHEN 'purchases' THEN
  lim:=coalesce((p_args->>'limit')::integer,30); v_before:=(p_args->>'before')::timestamptz;
  IF lim NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid page' USING errcode='22023'; END IF;
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.created_at DESC,x.id DESC),'[]') INTO items FROM (
   SELECT po.id,po.created_at,jsonb_build_object(
    'order_id',po.id,'campaign_id',po.campaign_id,'campaign_name',ca.name,'plan_code',po.plan_code,'kind',public.gm_r60_order_kind(po),
    'list_price_agorot',coalesce(po.list_price_agorot,po.amount_agorot),'discount_basis_points',coalesce(po.discount_basis_points,0),'amount_agorot',po.amount_agorot,
    'state',po.state,'created_at',po.created_at,'verified_at',po.verified_at,
    'redeemed',pr.order_id IS NOT NULL,'redemption_kind',pr.kind,'applied_at',pr.applied_at,'deadline_at',pr.effective_deadline_at,
    'activate_by',CASE WHEN po.state='VERIFIED' AND pr.order_id IS NULL THEN po.verified_at+interval '30 days' END,
    'late_until',CASE WHEN po.state='VERIFIED' AND pr.order_id IS NULL THEN po.verified_at+interval '60 days' END,
    'pay_url',CASE WHEN po.state='PENDING' AND po.created_at>clock_timestamp()-interval '24 hours' THEN po.grow_checkout_url END,
    'cancellable',po.state='PENDING' AND po.created_at<=clock_timestamp()-interval '15 minutes',
    'request',(SELECT jsonb_build_object('id',r.id,'kind',r.kind,'status',r.status) FROM public.gm_r60_service_requests r WHERE r.order_id=po.id ORDER BY r.created_at DESC LIMIT 1)) j
   FROM public.payment_orders po JOIN public.campaigns ca ON ca.id=po.campaign_id JOIN public.organizations og ON og.id=ca.organization_id
   LEFT JOIN public.gm_paid_redemptions pr ON pr.order_id=po.id
   WHERE og.owner_id=p_actor AND po.grow_request_id IS NOT NULL AND (v_before IS NULL OR po.created_at<v_before)
   ORDER BY po.created_at DESC,po.id DESC LIMIT lim) x;
  RETURN jsonb_build_object('items',items,'next_before',CASE WHEN jsonb_array_length(items)=lim THEN items->(lim-1)->>'created_at' END);
 WHEN 'cancel-pending' THEN
  SELECT po.* INTO o FROM public.payment_orders po JOIN public.campaigns ca ON ca.id=po.campaign_id JOIN public.organizations og ON og.id=ca.organization_id
   WHERE po.id=(p_args->>'order_id')::uuid AND og.owner_id=p_actor AND po.grow_request_id IS NOT NULL FOR UPDATE OF po;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501'; END IF;
  IF o.state='CANCELLED' THEN RETURN jsonb_build_object('order_id',o.id,'state','CANCELLED','replayed',true); END IF;
  -- A buyer may still be on the payment page: an order can be abandoned only after 15 minutes.
  IF o.state<>'PENDING' OR o.created_at>clock_timestamp()-interval '15 minutes' THEN RAISE EXCEPTION 'Order cannot be cancelled now' USING errcode='23514'; END IF;
  UPDATE public.payment_orders SET state='CANCELLED' WHERE id=o.id;
  SELECT * INTO c FROM public.campaigns WHERE id=o.campaign_id;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_actor,'payment.order_abandoned',o.id,jsonb_build_object('plan',o.plan_code,'amount_agorot',o.amount_agorot));
  RETURN jsonb_build_object('order_id',o.id,'state','CANCELLED','replayed',false);
 WHEN 'service-request' THEN
  rid:=(p_args->>'request_id')::uuid; kind:=p_args->>'kind'; msg:=btrim(p_args->>'message'); pol:=p_args->>'policy_version';
  IF rid IS NULL OR kind IS NULL OR kind NOT IN ('REFUND','CHARGE','ACTIVATION','PLAN','OTHER') OR msg IS NULL OR char_length(msg) NOT BETWEEN 10 AND 1000 OR pol IS NULL OR pol !~ '^[a-z0-9.-]{1,40}$' THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
  SELECT * INTO req FROM public.gm_r60_service_requests WHERE id=rid;
  IF FOUND THEN
   IF req.owner_id<>p_actor OR req.kind<>kind OR req.message<>msg OR req.order_id IS DISTINCT FROM (p_args->>'order_id')::uuid OR req.campaign_id IS DISTINCT FROM coalesce((p_args->>'campaign_id')::uuid,req.campaign_id) THEN RAISE EXCEPTION 'Request conflict' USING errcode='23505'; END IF;
   RETURN jsonb_build_object('request_id',req.id,'status',req.status,'replayed',true);
  END IF;
  IF p_args->>'order_id' IS NOT NULL THEN
   SELECT po.* INTO o FROM public.payment_orders po JOIN public.campaigns ca ON ca.id=po.campaign_id JOIN public.organizations og ON og.id=ca.organization_id WHERE po.id=(p_args->>'order_id')::uuid AND og.owner_id=p_actor;
   IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501'; END IF;
   SELECT * INTO c FROM public.campaigns WHERE id=o.campaign_id;
  ELSIF p_args->>'campaign_id' IS NOT NULL THEN
   SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations og ON og.id=ca.organization_id WHERE ca.id=(p_args->>'campaign_id')::uuid AND og.owner_id=p_actor;
   IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
  END IF;
  SELECT * INTO org FROM public.organizations WHERE owner_id=p_actor AND (c.id IS NULL OR id=c.organization_id) ORDER BY created_at LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization unavailable' USING errcode='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:r60:requests:'||p_actor::text,6060));
  IF (SELECT count(*) FROM public.gm_r60_service_requests WHERE owner_id=p_actor AND status IN ('OPEN','IN_PROGRESS'))>=5
   OR (SELECT count(*) FROM public.gm_r60_service_requests WHERE owner_id=p_actor AND created_at>clock_timestamp()-interval '24 hours')>=10 THEN RAISE EXCEPTION 'Too many open requests' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r60_service_requests(id,owner_id,organization_id,campaign_id,order_id,kind,message,policy_version) VALUES(rid,p_actor,org.id,c.id,o.id,kind,msg,pol) RETURNING * INTO req;
  RETURN jsonb_build_object('request_id',req.id,'status',req.status,'replayed',false);
 WHEN 'service-requests' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'status',r.status,'message',r.message,'reply',r.reply,'order_id',r.order_id,'campaign_id',r.campaign_id,'campaign_name',ca.name,'created_at',r.created_at,'updated_at',r.updated_at) ORDER BY r.created_at DESC),'[]')
   INTO items FROM (SELECT * FROM public.gm_r60_service_requests WHERE owner_id=p_actor ORDER BY created_at DESC LIMIT 50) r LEFT JOIN public.campaigns ca ON ca.id=r.campaign_id;
  RETURN items;
 WHEN 'coupon-apply' THEN
  v_code:=upper(btrim(p_args->>'code'));
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations og ON og.id=ca.organization_id WHERE ca.id=(p_args->>'campaign_id')::uuid AND og.owner_id=p_actor FOR UPDATE OF ca;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:r60:coupon:'||p_actor::text,6061));
  IF (SELECT count(*) FROM public.gm_r60_coupon_attempts WHERE owner_id=p_actor AND NOT ok AND created_at>clock_timestamp()-interval '1 hour')>=10 THEN RAISE EXCEPTION 'Too many coupon attempts' USING errcode='23514'; END IF;
  SELECT * INTO cp FROM public.gm_r60_coupons cc WHERE cc.code=v_code AND cc.active AND cc.expires_at>clock_timestamp() FOR UPDATE;
  IF v_code IS NULL OR v_code !~ '^[A-Z0-9]{6,24}$' OR NOT FOUND THEN
   INSERT INTO public.gm_r60_coupon_attempts(owner_id,ok) VALUES(p_actor,false);
   -- A wrong code is an answer, not an error: the attempt must be counted (an error would roll it back).
   RETURN jsonb_build_object('status','invalid');
  END IF;
  IF EXISTS(SELECT 1 FROM public.gm_r60_coupon_redemptions WHERE coupon_id=cp.id AND campaign_id=c.id) THEN RETURN jsonb_build_object('status','already','basis_points',cp.basis_points); END IF;
  IF cp.redeemed>=cp.max_redemptions THEN INSERT INTO public.gm_r60_coupon_attempts(owner_id,ok) VALUES(p_actor,false); RETURN jsonb_build_object('status','used_up'); END IF;
  IF EXISTS(SELECT 1 FROM public.payment_orders WHERE campaign_id=c.id AND state='PENDING') THEN RAISE EXCEPTION 'Pending order exists' USING errcode='23514'; END IF;
  v_until:=least(cp.expires_at,clock_timestamp()+interval '60 days');
  FOREACH k IN ARRAY cp.applies_to LOOP st:=public.gm_r60_place_discount(c.id,k,cp.basis_points,v_until,cp.created_by); res:=res||jsonb_build_object(k,st); END LOOP;
  INSERT INTO public.gm_r60_coupon_redemptions(coupon_id,campaign_id,owner_id) VALUES(cp.id,c.id,p_actor);
  UPDATE public.gm_r60_coupons SET redeemed=redeemed+1,updated_at=clock_timestamp() WHERE id=cp.id;
  INSERT INTO public.gm_r60_coupon_attempts(owner_id,ok) VALUES(p_actor,true);
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_actor,'payment.coupon_applied',cp.id,jsonb_build_object('basis_points',cp.basis_points,'codes',res));
  RETURN jsonb_build_object('status','applied','basis_points',cp.basis_points,'expires_at',v_until,'codes',res);
 WHEN 'org-plan' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('organization_id',a.organization_id,'organization_name',og.display_name,'basis_points',a.basis_points,'campaign_quota',a.campaign_quota,'claimed',a.claimed,'expires_at',a.expires_at,'active',a.expires_at>clock_timestamp(),
    'campaigns',(SELECT coalesce(jsonb_agg(oc.campaign_id ORDER BY oc.created_at),'[]') FROM public.gm_r60_org_claims oc WHERE oc.organization_id=a.organization_id))),'[]')
   INTO items FROM public.gm_r60_org_agreements a JOIN public.organizations og ON og.id=a.organization_id WHERE og.owner_id=p_actor;
  RETURN items;
 WHEN 'org-claim' THEN
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations og ON og.id=ca.organization_id WHERE ca.id=(p_args->>'campaign_id')::uuid AND og.owner_id=p_actor FOR UPDATE OF ca;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
  SELECT * INTO ag FROM public.gm_r60_org_agreements WHERE organization_id=c.organization_id FOR UPDATE;
  IF NOT FOUND OR ag.expires_at<=clock_timestamp() OR ag.basis_points=0 THEN RAISE EXCEPTION 'No active agreement' USING errcode='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.gm_r60_org_claims WHERE campaign_id=c.id) THEN RETURN jsonb_build_object('status','already','basis_points',ag.basis_points); END IF;
  IF ag.claimed>=ag.campaign_quota THEN RAISE EXCEPTION 'Agreement quota used' USING errcode='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.payment_orders WHERE campaign_id=c.id AND state='PENDING') THEN RAISE EXCEPTION 'Pending order exists' USING errcode='23514'; END IF;
  v_until:=least(ag.expires_at,clock_timestamp()+interval '60 days');
  FOREACH k IN ARRAY ARRAY['regular','extended','upgrade'] LOOP st:=public.gm_r60_place_discount(c.id,k,ag.basis_points,v_until,ag.updated_by); res:=res||jsonb_build_object(k,st); END LOOP;
  INSERT INTO public.gm_r60_org_claims(campaign_id,organization_id) VALUES(c.id,ag.organization_id);
  UPDATE public.gm_r60_org_agreements SET claimed=claimed+1 WHERE organization_id=ag.organization_id;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_actor,'payment.agreement_claimed',c.organization_id,jsonb_build_object('basis_points',ag.basis_points,'codes',res));
  RETURN jsonb_build_object('status','applied','basis_points',ag.basis_points,'expires_at',v_until,'codes',res);
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023';
 END CASE;
END $f$;

-- ---------- operator ----------
CREATE FUNCTION public.gm_r60_admin(p_actor uuid,p_action text,p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE lim integer; offst integer; q text; items jsonb; org public.organizations%ROWTYPE; st text; v_reason text; ver integer; n integer;
 x public.gm_r60_payment_exceptions%ROWTYPE; v_req public.gm_r60_service_requests%ROWTYPE; inc public.gm_r60_incidents%ROWTYPE; cp public.gm_r60_coupons%ROWTYPE; ag public.gm_r60_org_agreements%ROWTYPE;
 bp integer; exp timestamptz; arr text[]; res jsonb; t timestamptz:=clock_timestamp();
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>8000 THEN RAISE EXCEPTION 'Invalid arguments' USING errcode='22023'; END IF;
 lim:=coalesce((p_args->>'limit')::integer,50); offst:=coalesce((p_args->>'offset')::integer,0);
 IF lim NOT BETWEEN 1 AND 100 OR offst NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page' USING errcode='22023'; END IF;
 v_reason:=btrim(p_args->>'reason');
 CASE p_action
 WHEN 'customers' THEN
  q:=nullif(btrim(p_args->>'q'),'');
  IF q IS NOT NULL AND char_length(q)>60 THEN RAISE EXCEPTION 'Invalid search' USING errcode='22023'; END IF;
  SELECT coalesce(jsonb_agg(j ORDER BY created_at DESC,zid DESC),'[]') INTO items FROM (
   SELECT og.id zid,og.created_at,jsonb_build_object('organization_id',og.id,'name',og.display_name,'owner_id',og.owner_id,'email',public.gm_r60_mask_email(u.email),'created_at',og.created_at,
    'campaigns',(SELECT count(*) FROM public.campaigns ca WHERE ca.organization_id=og.id),
    'live',(SELECT count(*) FROM public.campaigns ca WHERE ca.organization_id=og.id AND ca.status IN ('LIVE','FREE_ACTIVE')),
    'paid_agorot',(SELECT coalesce(sum(po.amount_agorot),0) FROM public.payment_orders po JOIN public.campaigns ca ON ca.id=po.campaign_id WHERE ca.organization_id=og.id AND po.state='VERIFIED'),
    'suspended',coalesce(s.suspended,false),
    'open_requests',(SELECT count(*) FROM public.gm_r60_service_requests sr WHERE sr.organization_id=og.id AND sr.status IN ('OPEN','IN_PROGRESS')),
    'agreement_bp',(SELECT a.basis_points FROM public.gm_r60_org_agreements a WHERE a.organization_id=og.id AND a.expires_at>t)) j
   FROM public.organizations og LEFT JOIN auth.users u ON u.id=og.owner_id LEFT JOIN public.gm_account_suspensions s ON s.user_id=og.owner_id
   WHERE q IS NULL OR og.display_name ILIKE '%'||replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_')||'%' OR u.email ILIKE replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_')||'%'
   ORDER BY og.created_at DESC,og.id DESC LIMIT lim OFFSET offst) z;
  RETURN jsonb_build_object('items',items,'next_offset',CASE WHEN jsonb_array_length(items)=lim THEN offst+lim END);
 WHEN 'customer' THEN
  SELECT * INTO org FROM public.organizations WHERE id=(p_args->>'organization_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization unavailable' USING errcode='42501'; END IF;
  -- The full contact address is shown only here, and every view is audited.
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'customer.viewed',jsonb_build_object('organization_id',org.id));
  RETURN jsonb_build_object('organization_id',org.id,'name',org.display_name,'owner_id',org.owner_id,'email',(SELECT email FROM auth.users WHERE id=org.owner_id),'created_at',org.created_at,
   'suspended',coalesce((SELECT suspended FROM public.gm_account_suspensions WHERE user_id=org.owner_id),false),
   'campaigns',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',ca.id,'name',ca.name,'status',ca.status,'plan_code',ca.plan_code,'created_at',ca.created_at,
      'participants',(SELECT count(*) FROM public.participant_profiles pp WHERE pp.campaign_id=ca.id AND pp.archived_at IS NULL)) ORDER BY ca.created_at DESC),'[]') FROM public.campaigns ca WHERE ca.organization_id=org.id),
   'orders',(SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',po.id,'campaign_id',po.campaign_id,'plan_code',po.plan_code,'kind',public.gm_r60_order_kind(po),'amount_agorot',po.amount_agorot,'state',po.state,'created_at',po.created_at,'verified_at',po.verified_at,'redeemed',EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id)) ORDER BY po.created_at DESC),'[]')
      FROM (SELECT po.* FROM public.payment_orders po JOIN public.campaigns ca ON ca.id=po.campaign_id WHERE ca.organization_id=org.id ORDER BY po.created_at DESC LIMIT 50) po),
   'requests',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',sr.id,'kind',sr.kind,'status',sr.status,'created_at',sr.created_at) ORDER BY sr.created_at DESC),'[]') FROM public.gm_r60_service_requests sr WHERE sr.organization_id=org.id),
   'agreement',(SELECT to_jsonb(a) FROM public.gm_r60_org_agreements a WHERE a.organization_id=org.id));
 WHEN 'purchases' THEN
  st:=p_args->>'state';
  IF st IS NOT NULL AND st NOT IN ('PENDING','VERIFIED','REFUNDED','CANCELLED','UNREDEEMED') THEN RAISE EXCEPTION 'Invalid filter' USING errcode='22023'; END IF;
  SELECT coalesce(jsonb_agg(j ORDER BY created_at DESC,zid DESC),'[]') INTO items FROM (
   SELECT po.id zid,po.created_at,jsonb_build_object('order_id',po.id,'campaign_id',po.campaign_id,'campaign_name',ca.name,'organization_id',og.id,'organization_name',og.display_name,
    'plan_code',po.plan_code,'kind',public.gm_r60_order_kind(po),'list_price_agorot',coalesce(po.list_price_agorot,po.amount_agorot),'discount_basis_points',coalesce(po.discount_basis_points,0),'amount_agorot',po.amount_agorot,
    'state',po.state,'created_at',po.created_at,'verified_at',po.verified_at,'redeemed',pr.order_id IS NOT NULL,'deadline_at',pr.effective_deadline_at,
    'activate_by',CASE WHEN po.state='VERIFIED' AND pr.order_id IS NULL THEN po.verified_at+interval '30 days' END) j
   FROM public.payment_orders po JOIN public.campaigns ca ON ca.id=po.campaign_id JOIN public.organizations og ON og.id=ca.organization_id LEFT JOIN public.gm_paid_redemptions pr ON pr.order_id=po.id
   WHERE st IS NULL OR (st='UNREDEEMED' AND po.state='VERIFIED' AND pr.order_id IS NULL) OR po.state=st
   ORDER BY po.created_at DESC,po.id DESC LIMIT lim OFFSET offst) z;
  RETURN jsonb_build_object('items',items,'next_offset',CASE WHEN jsonb_array_length(items)=lim THEN offst+lim END);
 WHEN 'exceptions' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(e)-'resolved_by' ORDER BY e.created_at DESC),'[]') INTO items FROM (SELECT * FROM public.gm_r60_payment_exceptions WHERE (p_args->>'open') IS DISTINCT FROM 'true' OR status='OPEN' ORDER BY created_at DESC LIMIT lim OFFSET offst) e;
  RETURN items;
 WHEN 'exception-resolve' THEN
  st:=p_args->>'status';
  IF st NOT IN ('REFUNDED','DISMISSED') OR v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid resolution' USING errcode='22023'; END IF;
  UPDATE public.gm_r60_payment_exceptions SET status=st,note=v_reason,resolved_by=p_actor,resolved_at=t WHERE gm_r60_payment_exceptions.id=(p_args->>'id')::uuid AND status='OPEN' RETURNING * INTO x;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exception not open' USING errcode='23514'; END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'payment_exception.resolved',jsonb_build_object('id',x.id,'status',st,'reason',v_reason,'order_id',x.order_id,'amount_agorot',x.amount_agorot));
  RETURN to_jsonb(x)-'resolved_by';
 WHEN 'support' THEN
  st:=p_args->>'status';
  IF st IS NOT NULL AND st NOT IN ('OPEN','IN_PROGRESS','RESOLVED','REJECTED','ACTIVE') THEN RAISE EXCEPTION 'Invalid filter' USING errcode='22023'; END IF;
  SELECT coalesce(jsonb_agg(j ORDER BY created_at DESC),'[]') INTO items FROM (
   SELECT sr.created_at,jsonb_build_object('id',sr.id,'organization_id',sr.organization_id,'organization_name',og.display_name,'campaign_id',sr.campaign_id,'campaign_name',ca.name,'order_id',sr.order_id,
    'kind',sr.kind,'message',sr.message,'status',sr.status,'reply',sr.reply,'policy_version',sr.policy_version,'version',sr.version,'created_at',sr.created_at,'updated_at',sr.updated_at,
    'order',(SELECT jsonb_build_object('state',po.state,'amount_agorot',po.amount_agorot,'plan_code',po.plan_code,'redeemed',EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id)) FROM public.payment_orders po WHERE po.id=sr.order_id)) j
   FROM public.gm_r60_service_requests sr JOIN public.organizations og ON og.id=sr.organization_id LEFT JOIN public.campaigns ca ON ca.id=sr.campaign_id
   WHERE st IS NULL OR (st='ACTIVE' AND sr.status IN ('OPEN','IN_PROGRESS')) OR sr.status=st ORDER BY sr.created_at DESC LIMIT lim OFFSET offst) z;
  RETURN items;
 WHEN 'support-update' THEN
  st:=p_args->>'status'; ver:=(p_args->>'version')::integer;
  IF st NOT IN ('IN_PROGRESS','RESOLVED','REJECTED') OR ver IS NULL OR (p_args->>'reply' IS NOT NULL AND char_length(btrim(p_args->>'reply')) NOT BETWEEN 2 AND 1000) OR (st IN ('RESOLVED','REJECTED') AND p_args->>'reply' IS NULL) THEN RAISE EXCEPTION 'Invalid update' USING errcode='22023'; END IF;
  UPDATE public.gm_r60_service_requests SET status=st,reply=coalesce(btrim(p_args->>'reply'),reply),handled_by=p_actor,version=version+1,updated_at=t
   WHERE gm_r60_service_requests.id=(p_args->>'id')::uuid AND version=ver AND status IN ('OPEN','IN_PROGRESS') RETURNING * INTO v_req;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request version conflict' USING errcode='23514'; END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'support.updated',jsonb_build_object('id',v_req.id,'status',st,'kind',v_req.kind,'order_id',v_req.order_id));
  RETURN jsonb_build_object('id',v_req.id,'status',v_req.status,'version',v_req.version);
 WHEN 'incidents' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY (i.status='resolved'),i.created_at DESC),'[]') INTO items FROM (SELECT * FROM public.gm_r60_incidents ORDER BY (status='resolved'),created_at DESC LIMIT lim OFFSET offst) i;
  RETURN items;
 WHEN 'incident-save' THEN
  ver:=coalesce((p_args->>'version')::integer,0); st:=p_args->>'status';
  IF char_length(btrim(p_args->>'title')) NOT BETWEEN 5 AND 120 OR p_args->>'severity' NOT IN ('minor','major','critical') OR st NOT IN ('investigating','monitoring','resolved') OR char_length(coalesce(p_args->>'note',''))>1000 THEN RAISE EXCEPTION 'Invalid incident' USING errcode='22023'; END IF;
  IF ver=0 THEN
   INSERT INTO public.gm_r60_incidents(title,severity,status,note,opened_by,updated_by,resolved_at) VALUES(btrim(p_args->>'title'),p_args->>'severity',st,coalesce(p_args->>'note',''),p_actor,p_actor,CASE WHEN st='resolved' THEN t END) RETURNING * INTO inc;
  ELSE
   UPDATE public.gm_r60_incidents SET title=btrim(p_args->>'title'),severity=p_args->>'severity',status=st,note=coalesce(p_args->>'note',''),updated_by=p_actor,version=version+1,updated_at=t,resolved_at=CASE WHEN st='resolved' THEN coalesce(resolved_at,t) END
    WHERE gm_r60_incidents.id=(p_args->>'id')::uuid AND version=ver RETURNING * INTO inc;
   IF NOT FOUND THEN RAISE EXCEPTION 'Incident version conflict' USING errcode='23514'; END IF;
  END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'incident.saved',jsonb_build_object('id',inc.id,'status',inc.status,'severity',inc.severity,'version',inc.version));
  RETURN to_jsonb(inc);
 WHEN 'anomalies' THEN
  RETURN jsonb_build_object(
   'abandoned_orders',(SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',po.id,'campaign_id',po.campaign_id,'created_at',po.created_at,'amount_agorot',po.amount_agorot)),'[]') FROM (SELECT * FROM public.payment_orders WHERE state='PENDING' AND created_at<t-interval '24 hours' ORDER BY created_at LIMIT 20) po),
   'activation_closing',(SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',po.id,'campaign_id',po.campaign_id,'activate_by',po.verified_at+interval '30 days')),'[]') FROM (SELECT po.* FROM public.payment_orders po WHERE po.state='VERIFIED' AND po.verified_at BETWEEN t-interval '30 days' AND t-interval '23 days' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id) ORDER BY po.verified_at LIMIT 20) po),
   'activation_overdue',(SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',po.id,'campaign_id',po.campaign_id,'late_until',po.verified_at+interval '60 days')),'[]') FROM (SELECT po.* FROM public.payment_orders po WHERE po.state='VERIFIED' AND po.verified_at<t-interval '30 days' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id) ORDER BY po.verified_at LIMIT 20) po),
   'payment_exceptions',(SELECT count(*) FROM public.gm_r60_payment_exceptions WHERE status='OPEN'),
   'capacity_near',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',z.campaign_id,'participants',z.n,'limit',z.participant_limit)),'[]') FROM (SELECT r.campaign_id,r.participant_limit,(SELECT count(*) FROM public.participations p WHERE p.run_id=r.id) n FROM public.campaign_runs r WHERE r.status='ACTIVE' AND r.ends_at>t) z WHERE z.n>=ceil(z.participant_limit*0.9) LIMIT 20),
   'submission_bursts',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',z.campaign_id,'last_hour',z.n)),'[]') FROM (SELECT campaign_id,count(*) n FROM public.submissions WHERE created_at>t-interval '1 hour' GROUP BY campaign_id HAVING count(*)>300 ORDER BY count(*) DESC LIMIT 20) z),
   'snapshot_failing',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',j.campaign_id,'failures',j.failures)),'[]') FROM (SELECT * FROM public.gm_public_snapshot_jobs WHERE failures>=3 ORDER BY failures DESC LIMIT 20) j),
   'suspended_with_live',(SELECT count(*) FROM public.campaigns ca JOIN public.organizations og ON og.id=ca.organization_id JOIN public.gm_account_suspensions s ON s.user_id=og.owner_id AND s.suspended WHERE ca.status IN ('LIVE','FREE_ACTIVE')));
 WHEN 'coupons' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(c)-'created_by' ORDER BY c.created_at DESC),'[]') INTO items FROM (SELECT * FROM public.gm_r60_coupons ORDER BY created_at DESC LIMIT lim OFFSET offst) c;
  RETURN items;
 WHEN 'coupon-save' THEN
  ver:=coalesce((p_args->>'version')::integer,0); bp:=(p_args->>'basis_points')::integer; exp:=(p_args->>'expires_at')::timestamptz;
  SELECT array_agg(DISTINCT v ORDER BY v) INTO arr FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_args->'applies_to')='array' THEN p_args->'applies_to' ELSE '[]' END) v;
  IF bp IS NULL OR bp NOT BETWEEN 1 AND 9000 OR exp IS NULL OR exp<=t OR exp>t+interval '365 days' OR arr IS NULL OR NOT arr<@ARRAY['regular','extended','upgrade']::text[] OR (p_args->>'max_redemptions')::integer NOT BETWEEN 1 AND 10000
   OR v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 5 AND 300 OR (p_args->>'active') NOT IN ('true','false') THEN RAISE EXCEPTION 'Invalid coupon' USING errcode='22023'; END IF;
  IF ver=0 THEN
   IF upper(btrim(p_args->>'code')) !~ '^[A-Z0-9]{6,24}$' THEN RAISE EXCEPTION 'Invalid coupon code' USING errcode='22023'; END IF;
   INSERT INTO public.gm_r60_coupons(code,basis_points,applies_to,max_redemptions,expires_at,active,note,created_by) VALUES(upper(btrim(p_args->>'code')),bp,arr,(p_args->>'max_redemptions')::integer,exp,(p_args->>'active')::boolean,v_reason,p_actor) RETURNING * INTO cp;
  ELSE
   UPDATE public.gm_r60_coupons SET basis_points=bp,applies_to=arr,max_redemptions=greatest(redeemed,(p_args->>'max_redemptions')::integer),expires_at=exp,active=(p_args->>'active')::boolean,note=v_reason,version=version+1,updated_at=t
    WHERE gm_r60_coupons.id=(p_args->>'id')::uuid AND version=ver RETURNING * INTO cp;
   IF NOT FOUND THEN RAISE EXCEPTION 'Coupon version conflict' USING errcode='23514'; END IF;
  END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'coupon.saved',jsonb_build_object('id',cp.id,'code',cp.code,'basis_points',bp,'applies_to',arr,'max_redemptions',cp.max_redemptions,'expires_at',exp,'active',cp.active,'version',cp.version,'reason',v_reason));
  RETURN to_jsonb(cp)-'created_by';
 WHEN 'agreements' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(a)-'updated_by'||jsonb_build_object('organization_name',og.display_name) ORDER BY a.updated_at DESC),'[]') INTO items FROM public.gm_r60_org_agreements a JOIN public.organizations og ON og.id=a.organization_id;
  RETURN items;
 WHEN 'agreement-save' THEN
  ver:=coalesce((p_args->>'version')::integer,0); bp:=(p_args->>'basis_points')::integer; exp:=(p_args->>'expires_at')::timestamptz; n:=(p_args->>'campaign_quota')::integer;
  IF bp IS NULL OR bp NOT BETWEEN 0 AND 9000 OR exp IS NULL OR exp<=t OR exp>t+interval '730 days' OR n IS NULL OR n NOT BETWEEN 1 AND 500 OR v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid agreement' USING errcode='22023'; END IF;
  SELECT * INTO org FROM public.organizations WHERE organizations.id=(p_args->>'organization_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization unavailable' USING errcode='42501'; END IF;
  IF ver=0 THEN INSERT INTO public.gm_r60_org_agreements(organization_id,basis_points,campaign_quota,expires_at,note,updated_by) VALUES(org.id,bp,n,exp,v_reason,p_actor) ON CONFLICT DO NOTHING RETURNING * INTO ag;
  ELSE UPDATE public.gm_r60_org_agreements SET basis_points=bp,campaign_quota=greatest(claimed,n),expires_at=exp,note=v_reason,version=version+1,updated_by=p_actor,updated_at=t WHERE organization_id=org.id AND version=ver RETURNING * INTO ag; END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Agreement version conflict' USING errcode='23514'; END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'agreement.saved',jsonb_build_object('organization_id',org.id,'basis_points',bp,'campaign_quota',ag.campaign_quota,'expires_at',exp,'version',ag.version,'reason',v_reason));
  RETURN to_jsonb(ag)-'updated_by';
 WHEN 'entitlements' THEN
  RETURN jsonb_build_object(
   'grants',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',g.campaign_id,'campaign_name',ca.name,'plan_code',g.plan_code,'days',g.days,'deadline_at',g.deadline_at,'reason',g.reason,'created_at',g.created_at) ORDER BY g.created_at DESC),'[]') FROM (SELECT * FROM public.gm_operator_grants ORDER BY created_at DESC LIMIT lim) g JOIN public.campaigns ca ON ca.id=g.campaign_id),
   'agreements',(SELECT count(*) FROM public.gm_r60_org_agreements WHERE expires_at>t),
   'coupons_active',(SELECT count(*) FROM public.gm_r60_coupons WHERE active AND expires_at>t AND redeemed<max_redemptions),
   'discounts_active',(SELECT count(*) FROM public.gm_campaign_discounts WHERE basis_points>0 AND expires_at>t));
 WHEN 'load' THEN
  RETURN jsonb_build_object('at',t,
   'submissions_1h',(SELECT count(*) FROM public.submissions WHERE created_at>t-interval '1 hour'),
   'submissions_24h',(SELECT count(*) FROM public.submissions WHERE created_at>t-interval '24 hours'),
   'pending_reports',(SELECT count(*) FROM public.submissions WHERE status='PENDING'),
   'joins_24h',(SELECT count(*) FROM public.participations WHERE created_at>t-interval '24 hours'),
   'active_runs',(SELECT count(*) FROM public.campaign_runs WHERE status='ACTIVE' AND ends_at>t),
   'snapshot_due',(SELECT count(*) FROM public.gm_public_snapshot_jobs WHERE next_due_at<=t),
   'snapshot_leased',(SELECT count(*) FROM public.gm_public_snapshot_jobs WHERE leased_until>t),
   'payments_pending',(SELECT count(*) FROM public.payment_orders WHERE state='PENDING'),
   'database_bytes',pg_database_size(current_database()));
 WHEN 'jobs' THEN
  items:=(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',j.campaign_id,'campaign_name',ca.name,'failures',j.failures,'next_due_at',j.next_due_at,'published_at',j.published_at,'updated_at',j.updated_at) ORDER BY j.failures DESC),'[]') FROM (SELECT * FROM public.gm_public_snapshot_jobs WHERE failures>0 ORDER BY failures DESC,updated_at DESC LIMIT lim) j JOIN public.campaigns ca ON ca.id=j.campaign_id);
  res:='[]'::jsonb; n:=0;
  -- pg_cron may be absent, or its schema closed to service_role: both are reported, never an error.
  BEGIN
   IF to_regclass('cron.job_run_details') IS NOT NULL AND to_regclass('cron.job') IS NOT NULL THEN
    n:=1;
    EXECUTE $q$SELECT coalesce(jsonb_agg(jsonb_build_object('job',j.jobname,'status',d.status,'start_time',d.start_time,'message',left(coalesce(d.return_message,''),200)) ORDER BY d.start_time DESC),'[]') FROM (SELECT * FROM cron.job_run_details WHERE status<>'succeeded' AND start_time>now()-interval '7 days' ORDER BY start_time DESC LIMIT 20) d LEFT JOIN cron.job j ON j.jobid=d.jobid$q$ INTO res;
   END IF;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN n:=2; res:='[]'::jsonb;
  END;
  RETURN jsonb_build_object('snapshot',items,'cron',res,'cron_state',CASE n WHEN 1 THEN 'read' WHEN 2 THEN 'unreadable' ELSE 'absent' END);
 WHEN 'audit' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'actor_id',a.actor_id,'action',a.action,'metadata',a.metadata,'created_at',a.created_at) ORDER BY a.created_at DESC,a.id DESC),'[]') INTO items
   FROM (SELECT * FROM public.gm_operator_audit WHERE (p_args->>'before') IS NULL OR created_at<(p_args->>'before')::timestamptz ORDER BY created_at DESC,id DESC LIMIT lim) a;
  RETURN items;
 WHEN 'status' THEN
  RETURN jsonb_build_object('at',t,
   'incidents',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'title',i.title,'severity',i.severity,'status',i.status,'updated_at',i.updated_at) ORDER BY i.created_at DESC),'[]') FROM public.gm_r60_incidents i WHERE i.status<>'resolved'),
   'snapshot_failures',(SELECT count(*) FROM public.gm_public_snapshot_jobs WHERE failures>0),
   'snapshot_due',(SELECT count(*) FROM public.gm_public_snapshot_jobs WHERE next_due_at<=t),
   'verified_unapplied',(SELECT count(*) FROM public.payment_orders po WHERE po.state='VERIFIED' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions r WHERE r.order_id=po.id)),
   'payment_exceptions',(SELECT count(*) FROM public.gm_r60_payment_exceptions WHERE status='OPEN'),
   'support_open',(SELECT count(*) FROM public.gm_r60_service_requests WHERE status IN ('OPEN','IN_PROGRESS')),
   'catalog_functions',(SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace));
 WHEN 'price-save' THEN
  -- The same audited S46 path (optimistic version), reachable from the console with a recent MFA.
  RETURN public.gm_s46_control(p_actor,'price-save',jsonb_build_object('code',p_args->>'code','amount_agorot',p_args->'amount_agorot','version',p_args->'version','reason',v_reason));
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023';
 END CASE;
END $f$;

REVOKE ALL ON FUNCTION public.gm_r60_mask_email(text),public.gm_r60_order_kind(public.payment_orders),public.gm_r60_place_discount(uuid,text,integer,timestamptz,uuid),public.gm_r60_public_prices(),
 public.gm_r60_record_payment_exception(uuid,text,text,integer,text),public.gm_r60_owner_commerce(uuid,text,jsonb),public.gm_r60_admin(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r60_mask_email(text),public.gm_r60_order_kind(public.payment_orders),public.gm_r60_place_discount(uuid,text,integer,timestamptz,uuid),public.gm_r60_public_prices(),
 public.gm_r60_record_payment_exception(uuid,text,text,integer,text),public.gm_r60_owner_commerce(uuid,text,jsonb),public.gm_r60_admin(uuid,text,jsonb) TO service_role;

DO $verify$ DECLARE f text; t text; BEGIN
 FOREACH f IN ARRAY ARRAY['public.gm_r60_public_prices()','public.gm_r60_record_payment_exception(uuid,text,text,integer,text)','public.gm_r60_owner_commerce(uuid,text,jsonb)','public.gm_r60_admin(uuid,text,jsonb)','public.gm_r60_place_discount(uuid,text,integer,timestamptz,uuid)'] LOOP
  IF has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE') OR NOT has_function_privilege('service_role',f,'EXECUTE') THEN RAISE EXCEPTION 'R60 verify failed: % exposure',f USING errcode='55000'; END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['gm_r60_payment_exceptions','gm_r60_service_requests','gm_r60_coupons','gm_r60_coupon_redemptions','gm_r60_coupon_attempts','gm_r60_org_agreements','gm_r60_org_claims','gm_r60_incidents'] LOOP
  IF has_table_privilege('anon','public.'||t,'SELECT') OR has_table_privilege('authenticated','public.'||t,'SELECT') OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=('public.'||t)::regclass) THEN RAISE EXCEPTION 'R60 verify failed: % exposure',t USING errcode='55000'; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('public.gm_prepare_grow_order(uuid,uuid,uuid,text,boolean)'::regprocedure))<>'802dba8332c11f918c88b63ea06c5e80' THEN RAISE EXCEPTION 'R60 verify failed: checkout changed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
