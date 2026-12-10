-- R50 candidate: 30-day activation window after payment (owner's rule, 10.12.2026). NOT APPLIED. Disposable PG first.
-- 2026-12-10, Claude. Needs R48. Never edits applied migration history.
-- Rule: after paying, the buyer has 30 days to activate whenever they choose; the campaign's paid days count from activation.
--  * gm_settle_verified_order(owner, campaign, order): what the payment webhook calls after gm_accept_grow_payment.
--    A campaign that is LIVE on a paid period that is still running (upgrade or early renewal): applied at once, as before.
--    Anything else (DRAFT, FREE_ACTIVE, ENDED, complimentary): nothing is applied; the order stays VERIFIED as a credit
--    and the answer is activated:false with activate_by = verified_at + 30 days. Not an error.
--  * The owner activates with the existing activate-paid action (gm_apply_verified_order, unchanged: one engine).
--  * gm_admin_campaign_record returns paid_credit {order_id, plan_code, activate_by} for the oldest unredeemed VERIFIED order, or null.
--  * gm_grow_order_status also returns activate_by (VERIFIED and not yet activated) or null.
--  OPEN (owner's decision, not built here): what happens if nobody activates within the 30 days. Until he decides,
--  activation after activate_by is still accepted and counts 30 days from activation; nothing expires on its own.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_personal_goals') IS NULL THEN RAISE EXCEPTION 'R50_VERSION_DRIFT: R48 not applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_settle_verified_order(uuid,uuid,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'R50_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure))<>'116805abc618250d84e2f0e64331691d'
  OR md5(pg_get_functiondef('public.gm_grow_order_status(uuid,uuid)'::regprocedure))<>'e5ffda7a1068cd17404dc87c9790fd62'
  OR md5(pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure))<>'37f11898af481da5a35f41e83da3bd40' THEN
  RAISE EXCEPTION 'R50_VERSION_DRIFT: owner record, order status or paid redemption changed' USING errcode='55000'; END IF;
END $guard$;

CREATE FUNCTION public.gm_settle_verified_order(p_owner uuid, p_campaign uuid, p_order uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; o public.payment_orders%ROWTYPE; r public.campaign_runs%ROWTYPE; res jsonb;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_order IS NULL THEN RAISE EXCEPTION 'Invalid paid activation' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations org ON org.id=ca.organization_id
  WHERE ca.id=p_campaign AND org.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paid activation unavailable' USING errcode='42501'; END IF;
 SELECT * INTO o FROM public.payment_orders WHERE id=p_order AND campaign_id=p_campaign;
 IF NOT FOUND OR o.state<>'VERIFIED' OR o.verified_at IS NULL OR o.provider_reference IS NULL THEN
  RAISE EXCEPTION 'Payment not verified' USING errcode='42501'; END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 -- Already redeemed (a retried webhook), or a paid period is running now: apply exactly as before.
 IF EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=o.id)
  OR (c.status='LIVE' AND r.id IS NOT NULL AND r.mode='LIVE' AND r.entitlement_kind='PAID' AND r.entitlement_deadline_at>clock_timestamp()) THEN
  res:=public.gm_apply_verified_order(p_owner,p_campaign,p_order);
  RETURN res||jsonb_build_object('activated',true,'order_id',o.id);
 END IF;
 RETURN jsonb_build_object('activated',false,'order_id',o.id,'plan_code',o.plan_code,'activate_by',o.verified_at+interval '30 days');
END $f$;
REVOKE ALL ON FUNCTION public.gm_settle_verified_order(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_settle_verified_order(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gm_admin_campaign_record(p_owner uuid, p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; e jsonb; g jsonb;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 e:=jsonb_build_object('plan_code',c.plan_code,'participant_limit',r.participant_limit,'starts_at',r.starts_at,'ends_at',r.ends_at,'run_id',r.id,'run_status',r.status);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'color',color) ORDER BY created_at,id),'[]') INTO g FROM public.campaign_groups WHERE campaign_id=c.id;
 RETURN jsonb_build_object('search_indexable',c.search_indexable,'levels',coalesce(c.levels,'[]'::jsonb),'personal_goal_enabled',c.personal_goal_enabled,'paid_credit',(SELECT jsonb_build_object('order_id',po.id,'plan_code',po.plan_code,'activate_by',po.verified_at+interval '30 days') FROM public.payment_orders po WHERE po.campaign_id=c.id AND po.state='VERIFIED' AND po.verified_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id) ORDER BY po.verified_at,po.id LIMIT 1))||jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'status',c.status,'org_kind',c.org_kind,'plan_code',c.plan_code,'goal_unit',c.goal_unit,'goal_amount',c.goal_amount,'strategy',c.strategy,'competition',c.competition_mode,'theme_key',c.theme_key,'description',c.description,'cover_url',c.cover_url,'logo_url',c.logo_url,'name_privacy',c.name_privacy,'config_revision',c.config_revision,'version',c.config_revision,'revision',c.config_revision,'created_at',c.created_at,'duration_days',c.duration_days,'duration_hours',c.duration_days*24,'start_mode',c.start_mode,'requested_start_date',c.requested_start_date,'groups',g,'entitlement',e)||e;
END $function$;

CREATE OR REPLACE FUNCTION public.gm_grow_order_status(p_owner uuid, p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE o public.payment_orders%ROWTYPE; activated boolean;
BEGIN
 SELECT po.* INTO o FROM public.payment_orders po JOIN public.campaigns c ON c.id=po.campaign_id JOIN public.organizations org ON org.id=c.organization_id WHERE po.id=p_order AND org.owner_id=p_owner AND po.grow_request_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=o.id) INTO activated;
 RETURN jsonb_build_object('order_id',o.id,'state',o.state,'amount_agorot',o.amount_agorot,'plan_code',o.plan_code,'activated',activated,'activate_by',CASE WHEN o.state='VERIFIED' AND NOT activated AND o.verified_at IS NOT NULL THEN o.verified_at+interval '30 days' END,'checkout_url',CASE WHEN o.state='PENDING' THEN o.grow_checkout_url ELSE NULL END);
END $function$;

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure) NOT LIKE '%''paid_credit''%'
  OR pg_get_functiondef('public.gm_grow_order_status(uuid,uuid)'::regprocedure) NOT LIKE '%''activate_by''%'
  OR has_function_privilege('anon','public.gm_settle_verified_order(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_settle_verified_order(uuid,uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'R50 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
