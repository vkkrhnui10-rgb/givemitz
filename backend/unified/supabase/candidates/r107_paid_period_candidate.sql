-- R107 CANDIDATE (business review 2026-12-23: findings 1, 4, 6, 8, 9, 17, 19). NOT APPLIED. Disposable PG first, then staging after the
-- owner's "כן". Paying for a period gives the whole period, and money never gets stuck:
--  1  a paid run lasts to the end of the entitlement unless the owner chose shorter (it lasted campaigns.duration_days, at most 3 from the
--     wizard). gm_r107_activate_paid takes the chosen days. A complimentary grant of N days runs N days. The owner's record carries
--     entitlement_deadline_at and dates_fixed, so the app can offer "continue" instead of "buy".
--  4  an approved raffle fixes the run's dates. A package bought while such a free run is open raises the plan and the places at once and
--     keeps the dates; what could never be used is refused before the payment.
--  6  a verified order that can never be applied (an upgrade paid after the period ended, a cancelled campaign, raffle dates that passed)
--     becomes a payment exception for the operator to refund, once, and stops blocking the next purchase.
--  8  a new period is applied by itself only while the run is really open; after the run's end it waits for the owner.
--  9  a free campaign planned for a date can be activated from that date on (campaign time zone).
-- 17  an extended package that is over no longer blocks a regular one, and its 350 places do not carry over.
-- 19  gm_r107_end_now: the owner ends the campaign now. Idempotent, waits for reports on their way, publishes the last page.
-- Exact text replacement on the live bodies, guard = md5 without comments and whitespace (as R106). Works with or without R105 and R106.
BEGIN;
CREATE FUNCTION pg_temp.r107_sub(p_fn text, p_md5 text, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql AS $h$
DECLARE f regprocedure:=to_regprocedure(p_fn); s text; i int; h text;
BEGIN
 IF f IS NULL THEN RAISE EXCEPTION 'R107_VERSION_DRIFT: % missing',p_fn USING errcode='55000'; END IF;
 SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) INTO h FROM pg_proc WHERE oid=f;
 IF h<>p_md5 THEN RAISE EXCEPTION 'R107_VERSION_DRIFT: % changed (%)',p_fn,h USING errcode='55000'; END IF;
 s:=pg_get_functiondef(f);
 FOR i IN 1..array_length(p_pairs,1) BY 2 LOOP
  IF length(s)-length(replace(s,p_pairs[i],''))<>length(p_pairs[i]) THEN RAISE EXCEPTION 'R107_VERSION_DRIFT: anchor % not found once in %',(i+1)/2,p_fn USING errcode='55000'; END IF;
  s:=replace(s,p_pairs[i],p_pairs[i+1]);
 END LOOP;
 EXECUTE s;
END $h$;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r107_end_now(uuid,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'R107_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

ALTER TABLE public.gm_r60_payment_exceptions DROP CONSTRAINT gm_r60_payment_exceptions_reason_check;
ALTER TABLE public.gm_r60_payment_exceptions ADD CONSTRAINT gm_r60_payment_exceptions_reason_check
 CHECK(reason IN ('ORDER_NOT_PAYABLE','DUPLICATE_PAYMENT','AMOUNT_MISMATCH','LINK_MISMATCH','ORDER_UNKNOWN','PLAN_NOT_APPLIED'));
CREATE INDEX gm_r107_exceptions_order ON public.gm_r60_payment_exceptions(order_id) WHERE reason='PLAN_NOT_APPLIED';

-- an approved raffle (daily or final) fixes the dates of the run
CREATE FUNCTION public.gm_r107_dates_fixed(p_campaign uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=p_campaign) OR EXISTS(SELECT 1 FROM public.gm_r36_final_plans WHERE campaign_id=p_campaign)
$f$;
-- a full period cannot be used by this campaign, now or later: the raffle's run is over or already paid, or a raffle day passed before the launch
CREATE FUNCTION public.gm_r107_full_blocked(p_campaign uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT public.gm_r107_dates_fixed(c.id) AND CASE WHEN r.id IS NOT NULL THEN NOT (r.status='ACTIVE' AND r.mode='FREE' AND r.ends_at>clock_timestamp())
   ELSE EXISTS(SELECT 1 FROM public.gm_r29_daily_plans d CROSS JOIN LATERAL jsonb_object_keys(d.schedule) k(day)
     WHERE d.campaign_id=c.id AND ((k.day::date+1)::timestamp AT TIME ZONE c.timezone)<=clock_timestamp()) END
 FROM public.campaigns c LEFT JOIN LATERAL (SELECT * FROM public.campaign_runs x WHERE x.campaign_id=c.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1) r ON true
 WHERE c.id=p_campaign
$f$;
-- a paid order that can never be applied
CREATE FUNCTION public.gm_r107_unusable(p_order uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT o.state='VERIFIED' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=o.id) AND (c.status='CANCELLED'
  OR CASE WHEN public.gm_r60_order_kind(o)='UPGRADE' THEN NOT coalesce(c.status='LIVE' AND c.plan_code='regular' AND r.status='ACTIVE' AND r.mode='LIVE' AND r.entitlement_kind='PAID' AND r.entitlement_deadline_at>clock_timestamp(),false)
     ELSE public.gm_r107_full_blocked(c.id) END)
 FROM public.payment_orders o JOIN public.campaigns c ON c.id=o.campaign_id
 LEFT JOIN LATERAL (SELECT * FROM public.campaign_runs x WHERE x.campaign_id=c.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1) r ON true
 WHERE o.id=p_order
$f$;
CREATE FUNCTION public.gm_r107_refund_due(p_order uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.gm_r60_payment_exceptions e WHERE e.order_id=p_order AND e.reason='PLAN_NOT_APPLIED')
$f$;
CREATE FUNCTION public.gm_r107_to_refund(p_order uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $f$
BEGIN
 INSERT INTO public.gm_r60_payment_exceptions(provider_reference,order_id,campaign_id,link_id,amount_agorot,reason)
 SELECT CASE WHEN o.provider_reference ~ '^grow:[A-Za-z0-9_-]{1,100}$' THEN o.provider_reference ELSE 'grow:order-'||o.id END,o.id,o.campaign_id,coalesce(o.grow_link_id,'none'),o.amount_agorot,'PLAN_NOT_APPLIED'
 FROM public.payment_orders o WHERE o.id=p_order AND NOT public.gm_r107_refund_due(o.id) ON CONFLICT (provider_reference) DO NOTHING;
END $f$;

-- ---------------------------------------------------------------- 1, 4, 17: what a paid order gives
SELECT pg_temp.r107_sub('public.gm_apply_verified_order(uuid,uuid,uuid)','e79cd3620c1145acb85037992bc51d3a',
$a$ v_capacity integer; v_kind text; v_upgrading boolean;$a$,
$a$ v_capacity integer; v_kind text; v_upgrading boolean; v_days integer:=nullif(current_setting('givemitz.r107_days',true),'')::integer; v_fixed boolean:=public.gm_r107_dates_fixed(p_campaign);$a$,
$a$if v_cam.status='LIVE' and v_cam.plan_code='extended' and v_order.plan_code='regular' then$a$,
$a$if v_cam.status='LIVE' and v_cam.plan_code='extended' and v_order.plan_code='regular' and v_run.entitlement_deadline_at>v_now then$a$,
$a$   v_scheduled:=least(v_deadline,v_now+make_interval(days=>least(30,v_cam.duration_days)));$a$,
$a$   v_scheduled:=least(v_deadline,coalesce(v_now+make_interval(days=>v_days),v_deadline));$a$,
$a$   v_scheduled:=least(v_deadline,greatest(v_run.ends_at,
     v_now+make_interval(days=>least(30,v_cam.duration_days))));$a$,
$a$   v_scheduled:=case when v_fixed then v_run.ends_at else least(v_deadline,greatest(v_run.ends_at,coalesce(v_now+make_interval(days=>v_days),v_deadline))) end;$a$,
$a$     participant_limit=greatest(v_capacity,participant_limit),$a$,
$a$     participant_limit=case when v_run.mode='LIVE' and v_run.entitlement_deadline_at>v_now then greatest(v_capacity,participant_limit) else v_capacity end,$a$,
$a$ update public.campaigns set status='LIVE',plan_code=v_order.plan_code,updated_at=v_now
 where id=p_campaign;$a$,
$a$ update public.campaigns set status='LIVE',plan_code=v_order.plan_code,updated_at=v_now
 where id=p_campaign;
 update public.gm_public_snapshot_jobs set next_due_at='-infinity'::timestamptz,published_at=null,updated_at=v_now where campaign_id=p_campaign;$a$);

-- the owner starts the paid period; p_days null = all of it
CREATE FUNCTION public.gm_r107_activate_paid(p_owner uuid, p_campaign uuid, p_order uuid, p_days integer) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE res jsonb;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_order IS NULL OR p_days NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'Invalid paid activation' USING errcode='22023'; END IF;
 PERFORM 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paid activation unavailable' USING errcode='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_orders WHERE id=p_order AND campaign_id=p_campaign) AND (public.gm_r107_refund_due(p_order) OR public.gm_r107_unusable(p_order)) THEN
  PERFORM public.gm_r107_to_refund(p_order);
  RETURN jsonb_build_object('activated',false,'refund_due',true,'order_id',p_order);
 END IF;
 PERFORM set_config('givemitz.r107_days',coalesce(p_days::text,''),true);
 res:=public.gm_apply_verified_order(p_owner,p_campaign,p_order);
 PERFORM set_config('givemitz.r107_days','',true);
 RETURN res||jsonb_build_object('activated',true,'ends_at',(SELECT ends_at FROM public.campaign_runs WHERE id=(res->>'run_id')::uuid));
END $f$;

SELECT pg_temp.r107_sub('public.gm_s46_grant(uuid,uuid,uuid,text,integer,text)','30cf80d9140e02c995002483717f3638',
$a$e:=least(d,greatest(coalesce(r.ends_at,t),t+make_interval(days=>least(p_days,c.duration_days))));$a$,
$a$e:=CASE WHEN r.id IS NOT NULL AND public.gm_r107_dates_fixed(c.id) THEN r.ends_at ELSE d END;IF e<=t THEN RAISE EXCEPTION 'Grant unavailable' USING errcode='23514';END IF;$a$);

-- the owner's record: until when the package lasts, how it runs, and whether a raffle fixed the dates; a refunded order is not "waiting"
SELECT pg_temp.r107_sub('public.gm_admin_campaign_record(uuid,uuid)','334514b88ebee51ab40b7ef3f7c29134',
$a$'run_id',r.id,'run_status',r.status);$a$,
$a$'run_id',r.id,'run_status',r.status,'entitlement_deadline_at',r.entitlement_deadline_at,'dates_fixed',public.gm_r107_dates_fixed(c.id));$a$,
$a$AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id) ORDER BY$a$,
$a$AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id) AND NOT public.gm_r107_refund_due(po.id) ORDER BY$a$);

-- ---------------------------------------------------------------- 4, 6, 8: before and after the payment
SELECT pg_temp.r107_sub('public.gm_prepare_grow_order(uuid,uuid,uuid,text,boolean)','d04313cb7d2563aef9c9b3f5d2b88ace',
$a$(c.status='LIVE' AND c.plan_code='extended' AND p_plan='regular') THEN$a$,
$a$(c.status='LIVE' AND c.plan_code='extended' AND p_plan='regular' AND EXISTS(SELECT 1 FROM public.campaign_runs r WHERE r.campaign_id=c.id AND r.entitlement_deadline_at>clock_timestamp())) THEN$a$,
$a$  SELECT po.* INTO o FROM public.payment_orders po WHERE po.campaign_id=p_campaign AND po.grow_request_id IS NOT NULL AND (po.state='PENDING' OR (po.state='VERIFIED' AND$a$,
$a$  IF NOT p_upgrade AND public.gm_r107_full_blocked(c.id) THEN RAISE EXCEPTION 'Approved raffle fixes run window' USING errcode='23514'; END IF;
  SELECT po.* INTO o FROM public.payment_orders po WHERE po.campaign_id=p_campaign AND po.grow_request_id IS NOT NULL AND (po.state='PENDING' OR (po.state='VERIFIED' AND NOT public.gm_r107_refund_due(po.id) AND$a$);
SELECT pg_temp.r107_sub('public.gm_settle_verified_order(uuid,uuid,uuid)','9a9bd0b3ae98f2ccb4468c82843bb58c',
$a$ IF EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=o.id)
  OR (c.status='LIVE' AND r.id IS NOT NULL AND r.mode='LIVE' AND r.entitlement_kind='PAID' AND r.entitlement_deadline_at>clock_timestamp()) THEN$a$,
$a$ IF public.gm_r107_refund_due(o.id) OR public.gm_r107_unusable(o.id) THEN
  PERFORM public.gm_r107_to_refund(o.id);
  RETURN jsonb_build_object('activated',false,'refund_due',true,'order_id',o.id,'plan_code',o.plan_code,'activate_by',o.verified_at+interval '30 days');
 END IF;
 IF EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=o.id) OR public.gm_r60_order_kind(o)='UPGRADE'
  OR (c.status='LIVE' AND r.id IS NOT NULL AND r.mode='LIVE' AND r.entitlement_kind='PAID' AND r.entitlement_deadline_at>clock_timestamp() AND r.ends_at>clock_timestamp())
  OR (r.id IS NOT NULL AND public.gm_r107_dates_fixed(c.id)) THEN$a$);
SELECT pg_temp.r107_sub('public.gm_grow_order_status(uuid,uuid)','c3e0e43c10daf449e415357e082ad847',
$a$'activated',activated,'activate_by',CASE WHEN o.state='VERIFIED' AND NOT activated$a$,
$a$'activated',activated,'refund_due',public.gm_r107_refund_due(o.id),'activate_by',CASE WHEN o.state='VERIFIED' AND NOT activated AND NOT public.gm_r107_refund_due(o.id)$a$);
SELECT pg_temp.r107_sub('public.gm_r60_owner_commerce(uuid,text,jsonb)','7a284e0b3f14b10b9b9440aab6d29bdc',
$a$    'activate_by',CASE WHEN po.state='VERIFIED' AND pr.order_id IS NULL THEN$a$,
$a$    'refund_due',public.gm_r107_refund_due(po.id),'activate_by',CASE WHEN po.state='VERIFIED' AND pr.order_id IS NULL AND NOT public.gm_r107_refund_due(po.id) THEN$a$);
-- the operator marks the refund: the order itself becomes REFUNDED too
SELECT pg_temp.r107_sub('public.gm_r60_admin(uuid,text,jsonb)','b662f128ce5ccc00ccdf2b19479449ac',
$a$  IF NOT FOUND THEN RAISE EXCEPTION 'Exception not open' USING errcode='23514'; END IF;$a$,
$a$  IF NOT FOUND THEN RAISE EXCEPTION 'Exception not open' USING errcode='23514'; END IF;
  IF x.reason='PLAN_NOT_APPLIED' AND st='REFUNDED' THEN UPDATE public.payment_orders po SET state='REFUNDED' WHERE po.id=x.order_id AND po.state='VERIFIED'; END IF;$a$);

-- ---------------------------------------------------------------- 9: a planned free campaign
SELECT pg_temp.r107_sub('public.gm_activate_free(uuid,uuid)','35503a14bdd705c9eb34b4b86d5328c0',
$a$ if v_cam.start_mode<>'today' or v_cam.duration_days not between 1 and 3 then$a$,
$a$ if (v_cam.start_mode<>'today' and coalesce(v_cam.requested_start_date>(clock_timestamp() at time zone v_cam.timezone)::date,true)) or v_cam.duration_days not between 1 and 3 then$a$);

-- ---------------------------------------------------------------- 1, 19: the owner moves the end
SELECT pg_temp.r107_sub('public.gm_extend_paid(uuid,uuid,timestamptz)','350f4fde6138c6862420e0231e5fc9bb',
$a$ update public.campaign_runs set ends_at=p_new_end,scheduled_end_at=p_new_end
   where id=v_run.id;$a$,
$a$ update public.campaign_runs set ends_at=p_new_end,scheduled_end_at=p_new_end
   where id=v_run.id;
 update public.gm_public_snapshot_jobs set next_due_at='-infinity'::timestamptz,published_at=null,updated_at=v_now where campaign_id=p_campaign;$a$);
SELECT pg_temp.r107_sub('public.gm_extend_free(uuid,uuid,timestamptz)','4893a818b8d342abd6865ab3ad7b3f01',
$a$ update public.campaign_runs set scheduled_end_at=p_new_end,ends_at=p_new_end
   where id=v_run.id;$a$,
$a$ update public.campaign_runs set scheduled_end_at=p_new_end,ends_at=p_new_end
   where id=v_run.id;
 update public.gm_public_snapshot_jobs set next_due_at='-infinity'::timestamptz,published_at=null,updated_at=clock_timestamp() where campaign_id=p_campaign;$a$);
CREATE FUNCTION public.gm_r107_end_now(p_owner uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; v_now timestamptz;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_s42_owner(p_owner,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 -- the lock every report shares (gm_submit): reports already on their way are counted, later ones see the end
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 IF r.id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE','ENDED') OR r.status='CANCELLED' THEN RAISE EXCEPTION 'Campaign not active' USING errcode='23514'; END IF;
 v_now:=clock_timestamp();
 IF r.ends_at<=v_now OR r.status<>'ACTIVE' OR c.status='ENDED' THEN RETURN jsonb_build_object('run_id',r.id,'ends_at',r.ends_at,'already_ended',true); END IF;
 -- only the end moves: the package stays, so the owner can continue until its last day. An approved raffle refuses (its guard fixes the dates).
 UPDATE public.campaign_runs SET ends_at=v_now,scheduled_end_at=v_now WHERE id=r.id;
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=v_now WHERE campaign_id=p_campaign;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'campaign.ended',r.id,jsonb_build_object('old_end',r.ends_at,'new_end',v_now));
 RETURN jsonb_build_object('run_id',r.id,'ends_at',v_now,'already_ended',false);
END $f$;

-- orders that are stuck today
SELECT count(public.gm_r107_to_refund(po.id)::text) FROM public.payment_orders po WHERE po.state='VERIFIED' AND public.gm_r107_unusable(po.id);

REVOKE ALL ON FUNCTION public.gm_r107_dates_fixed(uuid),public.gm_r107_full_blocked(uuid),public.gm_r107_unusable(uuid),public.gm_r107_refund_due(uuid),
 public.gm_r107_to_refund(uuid),public.gm_r107_activate_paid(uuid,uuid,uuid,integer),public.gm_r107_end_now(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r107_dates_fixed(uuid),public.gm_r107_full_blocked(uuid),public.gm_r107_unusable(uuid),public.gm_r107_refund_due(uuid),
 public.gm_r107_to_refund(uuid),public.gm_r107_activate_paid(uuid,uuid,uuid,integer),public.gm_r107_end_now(uuid,uuid) TO service_role;
DROP FUNCTION pg_temp.r107_sub(text,text,text[]);
COMMIT;
