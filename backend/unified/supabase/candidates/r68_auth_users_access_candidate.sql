-- R68 candidate: AUTH.USERS ACCESS FROM SERVICE_ROLE PATHS. NOT APPLIED. Disposable PG first.
-- 2026-12-12, Claude (worker "r68", phase 2). Needs R35, R57, R60 (and everything through R67) applied.
--
-- Problem (found on givemitz-staging, evidence staging_r56_r67_2026-12-12.md): three SECURITY INVOKER functions read
-- auth.users directly. The Edge functions call them as service_role, and on Supabase service_role has NO privilege on
-- auth.users, so they raise 42501 "permission denied for table users":
--   gm_create_campaign_idempotent (R35)  -> campaign-api 'create-campaign' (the live wizard's create step)
--   gm_r57_template_save (R57)           -> owner template save, and gm_r57_template_from_campaign through it
--   gm_r60_admin (R60) 'customers'/'customer' -> operator console customer list and customer card
-- The local harness hid it with "grant all on all tables in schema auth to service_role" (removed together with R68).
--
-- Fix (minimal, no access widened): two tiny SECURITY DEFINER helpers, owned by the migration owner (postgres, which can
-- read auth.users on Supabase, as gm_s42_verified_email / gm_r63_on_invite_consumed / gm_internal.mcp_session_ok already
-- do), search_path='' and EXECUTE for service_role ONLY (revoked from PUBLIC, anon, authenticated):
--   gm_r68_auth_user_exists(uuid) -> boolean  (does this auth user exist)
--   gm_r68_auth_user_email(uuid)  -> text     (that user's email, NULL when absent; the same value the old reads returned)
-- The three functions are redefined with IDENTICAL signatures, still SECURITY INVOKER, ACL kept (CREATE OR REPLACE keeps
-- owner and grants); the only change in each body is that the auth.users read goes through the helper. Every other line
-- is byte-identical to the R67 state (the bodies below are pg_get_functiondef of the R67 build with those reads replaced).
-- No GRANT on auth.users to any API role, now or ever. service_role can already read any user's email through the Auth
-- admin API, so the email helper gives it nothing new; anon/authenticated cannot call either helper.
BEGIN;
DO $guard$ DECLARE r record; BEGIN
 IF to_regprocedure('public.gm_r68_auth_user_exists(uuid)') IS NOT NULL OR to_regprocedure('public.gm_r68_auth_user_email(uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'R68_VERSION_DRIFT: R68 helpers already present' USING errcode='55000'; END IF;
 FOR r IN SELECT * FROM (VALUES
   ('public.gm_create_campaign_idempotent(uuid,uuid,jsonb)','0dd562436d9066460fd96e320b6524a1'),
   ('public.gm_r57_template_save(uuid,uuid,integer,text,text,jsonb,text)','1185f7be18d79d7972da16f0807c2b61'),
   ('public.gm_r60_admin(uuid,text,jsonb)','a76bc4e2b3a647e138bf924258a656ee')) v(f,m) LOOP
  IF to_regprocedure(r.f) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.f)))<>r.m THEN
   RAISE EXCEPTION 'R68_VERSION_DRIFT: % differs from the R67 state', r.f USING errcode='55000'; END IF;
 END LOOP;
END $guard$;

CREATE FUNCTION public.gm_r68_auth_user_exists(p_user uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $f$ SELECT p_user IS NOT NULL AND EXISTS(SELECT 1 FROM auth.users WHERE id=p_user) $f$;
CREATE FUNCTION public.gm_r68_auth_user_email(p_user uuid) RETURNS text
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $f$ SELECT email::text FROM auth.users WHERE id=p_user $f$;
COMMENT ON FUNCTION public.gm_r68_auth_user_exists(uuid) IS 'R68: auth user existence for service_role invoker paths (no auth.users grant)';
COMMENT ON FUNCTION public.gm_r68_auth_user_email(uuid) IS 'R68: auth user email for service_role invoker paths (no auth.users grant)';
REVOKE ALL ON FUNCTION public.gm_r68_auth_user_exists(uuid), public.gm_r68_auth_user_email(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r68_auth_user_exists(uuid), public.gm_r68_auth_user_email(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gm_create_campaign_idempotent(p_owner uuid, p_request_id uuid, p_draft jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_hash text; v_old public.gm_campaign_creation_requests%rowtype; v_campaign uuid;
BEGIN
 IF p_owner IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_r68_auth_user_exists(p_owner) THEN
  RAISE EXCEPTION 'Owner unavailable' USING errcode='42501'; END IF;
 IF p_request_id IS NULL OR jsonb_typeof(p_draft) IS DISTINCT FROM 'object' OR octet_length(p_draft::text)>16000 THEN
  RAISE EXCEPTION 'Invalid creation request' USING errcode='22023'; END IF;
 v_hash:=encode(sha256(convert_to(p_draft::text,'UTF8')),'hex');
 -- A hash collision can only serialize unrelated requests, never match their receipts.
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:create:'||p_owner::text||':'||p_request_id::text,0));
 SELECT * INTO v_old FROM public.gm_campaign_creation_requests WHERE owner_id=p_owner AND request_id=p_request_id;
 IF FOUND THEN
  IF v_old.draft_sha256<>v_hash THEN RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505'; END IF;
  IF v_old.campaign_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=v_old.campaign_id AND o.owner_id=p_owner) THEN
   RAISE EXCEPTION 'Creation receipt unavailable' USING errcode='42501'; END IF;
  RETURN jsonb_build_object('campaign_id',v_old.campaign_id,'replayed',true);
 END IF;
 v_campaign:=public.gm_create_campaign_s39(p_owner,p_draft);
 INSERT INTO public.gm_campaign_creation_requests(owner_id,request_id,draft_sha256,campaign_id) VALUES(p_owner,p_request_id,v_hash,v_campaign);
 RETURN jsonb_build_object('campaign_id',v_campaign,'replayed',false);
END $function$;


CREATE OR REPLACE FUNCTION public.gm_r57_template_save(p_owner uuid, p_id uuid, p_version integer, p_name text, p_description text, p_blueprint jsonb, p_kind text DEFAULT 'generator'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE t public.gm_r57_campaign_templates%ROWTYPE; v_name text:=btrim(coalesce(p_name,'')); v_desc text:=btrim(coalesce(p_description,''));
BEGIN
 IF p_owner IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_r68_auth_user_exists(p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_id IS NULL OR p_version IS NULL OR p_version<0 OR p_version>=2147483646 OR char_length(v_name) NOT BETWEEN 2 AND 60 OR v_name ~ '[<>[:cntrl:]]'
  OR char_length(v_desc)>300 OR v_desc ~ '[<>[:cntrl:]]' OR p_kind IS NULL OR p_kind NOT IN ('generator','campaign')
  OR NOT coalesce(public.gm_r57_blueprint_valid(p_blueprint),false) THEN RAISE EXCEPTION 'Invalid template' USING errcode='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:r57:templates:'||p_owner::text,0));
 SELECT * INTO t FROM public.gm_r57_campaign_templates WHERE id=p_id FOR UPDATE;
 IF FOUND AND t.owner_id<>p_owner THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_version=0 THEN
  IF FOUND THEN
   IF t.version=1 AND t.name=v_name AND t.description=v_desc AND t.blueprint=p_blueprint AND t.source_kind=p_kind THEN
    RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',false,'replayed',true); END IF;
   RAISE EXCEPTION 'Template id already used' USING errcode='23505';
  END IF;
  IF (SELECT count(*) FROM public.gm_r57_campaign_templates WHERE owner_id=p_owner)>=50 THEN RAISE EXCEPTION 'Template limit reached' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r57_campaign_templates(id,owner_id,name,description,blueprint,source_kind) VALUES(p_id,p_owner,v_name,v_desc,p_blueprint,p_kind) RETURNING * INTO t;
  PERFORM public.gm_r57_audit_owner(p_owner,'template.created',t.id,jsonb_build_object('source_kind',p_kind));
  RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',true,'replayed',false);
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF t.version<>p_version THEN RAISE EXCEPTION 'Template version conflict' USING errcode='23505'; END IF;
 IF t.name=v_name AND t.description=v_desc AND t.blueprint=p_blueprint THEN RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',false,'replayed',false); END IF;
 UPDATE public.gm_r57_campaign_templates SET name=v_name,description=v_desc,blueprint=p_blueprint,version=version+1,updated_at=clock_timestamp() WHERE id=p_id RETURNING * INTO t;
 PERFORM public.gm_r57_audit_owner(p_owner,'template.updated',t.id,jsonb_build_object('version',t.version));
 RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',true,'replayed',false);
END $function$;


CREATE OR REPLACE FUNCTION public.gm_r60_admin(p_actor uuid, p_action text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
   FROM public.organizations og CROSS JOIN LATERAL (SELECT public.gm_r68_auth_user_email(og.owner_id) AS email) u LEFT JOIN public.gm_account_suspensions s ON s.user_id=og.owner_id
   WHERE q IS NULL OR og.display_name ILIKE '%'||replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_')||'%' OR u.email ILIKE replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_')||'%'
   ORDER BY og.created_at DESC,og.id DESC LIMIT lim OFFSET offst) z;
  RETURN jsonb_build_object('items',items,'next_offset',CASE WHEN jsonb_array_length(items)=lim THEN offst+lim END);
 WHEN 'customer' THEN
  SELECT * INTO org FROM public.organizations WHERE id=(p_args->>'organization_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization unavailable' USING errcode='42501'; END IF;
  -- The full contact address is shown only here, and every view is audited.
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'customer.viewed',jsonb_build_object('organization_id',org.id));
  RETURN jsonb_build_object('organization_id',org.id,'name',org.display_name,'owner_id',org.owner_id,'email',public.gm_r68_auth_user_email(org.owner_id),'created_at',org.created_at,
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
END $function$;


DO $verify$ DECLARE f text; o oid; BEGIN
 -- helpers: definer, fixed empty search_path, same owner as the functions that call them, service_role only
 FOREACH f IN ARRAY ARRAY['public.gm_r68_auth_user_exists(uuid)','public.gm_r68_auth_user_email(uuid)'] LOOP
  o:=to_regprocedure(f);
  IF o IS NULL OR NOT (SELECT prosecdef FROM pg_proc WHERE oid=o) OR (SELECT proconfig FROM pg_proc WHERE oid=o) IS DISTINCT FROM ARRAY['search_path=""']
   OR (SELECT proowner FROM pg_proc WHERE oid=o)<>(SELECT proowner FROM pg_proc WHERE oid='public.gm_r57_template_save(uuid,uuid,integer,text,text,jsonb,text)'::regprocedure)
   OR NOT has_function_privilege('service_role',o,'EXECUTE') OR has_function_privilege('anon',o,'EXECUTE') OR has_function_privilege('authenticated',o,'EXECUTE')
   OR EXISTS(SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=o AND a.grantee=0) THEN
   RAISE EXCEPTION 'R68 verify: helper % wrong', f; END IF;
 END LOOP;
 IF public.gm_r68_auth_user_exists(NULL) OR public.gm_r68_auth_user_exists(gen_random_uuid()) OR public.gm_r68_auth_user_email(gen_random_uuid()) IS NOT NULL THEN
  RAISE EXCEPTION 'R68 verify: helper answers for an absent user'; END IF;
 -- redefined functions: still invoker, search_path kept, ACL kept (service_role only), no direct auth.* table read
 FOREACH f IN ARRAY ARRAY['public.gm_create_campaign_idempotent(uuid,uuid,jsonb)','public.gm_r57_template_save(uuid,uuid,integer,text,text,jsonb,text)','public.gm_r60_admin(uuid,text,jsonb)'] LOOP
  o:=to_regprocedure(f);
  IF (SELECT prosecdef FROM pg_proc WHERE oid=o) OR (SELECT proconfig FROM pg_proc WHERE oid=o) IS DISTINCT FROM ARRAY['search_path=""']
   OR NOT has_function_privilege('service_role',o,'EXECUTE') OR has_function_privilege('anon',o,'EXECUTE') OR has_function_privilege('authenticated',o,'EXECUTE')
   OR (SELECT prosrc FROM pg_proc WHERE oid=o) ~* 'auth\.(users|sessions|identities|oauth_|refresh_tokens|mfa_)' OR (SELECT prosrc FROM pg_proc WHERE oid=o) !~ 'gm_r68_auth_user_' THEN
   RAISE EXCEPTION 'R68 verify: % wrong', f; END IF;
 END LOOP;
 -- no SECURITY INVOKER function in public / gm_internal reads an auth.* table any more
 IF EXISTS(SELECT 1 FROM pg_proc WHERE NOT prosecdef AND pronamespace IN ('public'::regnamespace,'gm_internal'::regnamespace)
   AND prosrc ~* 'auth\.(users|sessions|identities|oauth_|refresh_tokens|mfa_|audit_log_entries|flow_state)') THEN
  RAISE EXCEPTION 'R68 verify: an invoker function still reads auth tables'; END IF;
END $verify$;
COMMIT;
