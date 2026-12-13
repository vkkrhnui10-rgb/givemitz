-- R69 candidate: a paid purchase never expires (owner's decision, 13.12.2026). NOT APPLIED. Disposable PG first.
-- 2026-12-13, Claude. Needs R51..R68. Never edits applied migration history.
-- Rule: whoever bought a campaign may activate it whenever they like; there is no last day. The paid 30 days
-- count from the moment of activation (renewals on top of a running paid period and upgrades are unchanged).
-- Replaces R51's "counts from the end of the window / refused after 60 days" with the plain rule.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_apply_verified_order(uuid,uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'R69_VERSION_DRIFT: paid redemption missing' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure))<>'68df53beb1e46c487cc2eb8e4a431894' THEN
  RAISE EXCEPTION 'R69_VERSION_DRIFT: paid redemption changed (expected R51)' USING errcode='55000'; END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.gm_apply_verified_order(p_owner uuid, p_campaign uuid, p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_cam public.campaigns%rowtype; v_order public.payment_orders%rowtype;
 v_run public.campaign_runs%rowtype; v_existing public.gm_paid_redemptions%rowtype;
 v_now timestamptz; v_deadline timestamptz; v_scheduled timestamptz;
 v_capacity integer; v_kind text; v_upgrading boolean;
begin
 if p_owner is null or p_campaign is null or p_order is null then
   raise exception 'Invalid paid activation' using errcode='22023';end if;
 -- Lock the campaign to serialize multiple purchase redemptions and upgrades.
 select c.* into v_cam from public.campaigns c
 join public.organizations o on o.id=c.organization_id
 where c.id=p_campaign and o.owner_id=p_owner for update of c;
 if not found or v_cam.status='CANCELLED' then
   raise exception 'Paid activation unavailable' using errcode='42501';end if;
 select * into v_order from public.payment_orders
 where id=p_order and campaign_id=p_campaign for update;
 if not found then raise exception 'Order not found' using errcode='42501';end if;
 -- An order marked verified by a TRUSTED provider webhook is the ONLY authority.
 if v_order.state<>'VERIFIED' or v_order.verified_at is null
    or v_order.provider_reference is null then
   raise exception 'Payment not verified' using errcode='42501';end if;
 select * into v_existing from public.gm_paid_redemptions where order_id=p_order;
 if found then
   return jsonb_build_object('replayed',true,'run_id',v_existing.run_id,
     'plan_code',v_existing.plan_code,'deadline_at',v_existing.effective_deadline_at,
     'kind',v_existing.kind);
 end if;
 if v_order.plan_code not in ('regular','extended') then
   raise exception 'Unsupported paid plan' using errcode='22023';end if;
 v_capacity:=case v_order.plan_code when 'regular' then 80 else 350 end;
 select * into v_run from public.campaign_runs
   where campaign_id=p_campaign order by created_at desc limit 1 for update;
 if found and v_run.status='CANCELLED' then
   raise exception 'Cancelled campaign is irreversible' using errcode='23514';end if;
 v_now:=clock_timestamp();
 v_upgrading:=v_cam.status='LIVE' and v_cam.plan_code='regular'
   and v_order.plan_code='extended' and v_run.mode='LIVE'
   and v_run.entitlement_kind='PAID' and v_run.entitlement_deadline_at>v_now;
 if v_order.purchase_kind='UPGRADE' or (v_order.purchase_kind is null and v_order.amount_agorot=10000) then
   if not coalesce(v_upgrading,false) then raise exception 'Invalid upgrade receipt' using errcode='23514';end if;
   v_kind:='UPGRADE';v_deadline:=v_run.entitlement_deadline_at;
 elsif v_order.purchase_kind='FULL' or (v_order.purchase_kind is null and v_order.amount_agorot=(case when v_order.plan_code='regular' then 24900 else 34900 end)) then
   if v_cam.status='LIVE' and v_cam.plan_code='extended' and v_order.plan_code='regular' then
     raise exception 'Plan downgrade is unavailable' using errcode='23514';end if;
   if v_cam.status not in ('DRAFT','FREE_ACTIVE','LIVE','ENDED') then
     raise exception 'Paid activation invalid campaign state' using errcode='23514';end if;
   v_kind:=case when v_run.id is null or v_cam.status='FREE_ACTIVE' then 'INITIAL' else 'RENEWAL' end;
   -- Renewing early ADDS 30 days from the current deadline, never discards
   -- prepaid days. Upgrading a paid plan does not reset the deadline.
   v_deadline:=greatest(v_now,coalesce(
      case when v_run.entitlement_kind in ('PAID','COMPLIMENTARY') then v_run.entitlement_deadline_at end,v_now))
     +interval '30 days';
   -- R69 (owner's rule, 13.12.2026): a purchase has no last day to activate; the paid days count from the activation.
 else raise exception 'Payment amount/plan mismatch' using errcode='23514';end if;
 if v_run.id is null then
   if v_cam.status<>'DRAFT' then raise exception 'Campaign run missing' using errcode='23514';end if;
   v_scheduled:=least(v_deadline,v_now+make_interval(days=>least(30,v_cam.duration_days)));
   insert into public.campaign_runs(campaign_id,mode,starts_at,ends_at,participant_limit,status,
     entitlement_kind,entitlement_activated_at,entitlement_deadline_at,scheduled_end_at,policy_version)
   values(p_campaign,'LIVE',v_now,v_scheduled,v_capacity,'ACTIVE',
     'PAID',v_now,v_deadline,v_scheduled,2) returning * into v_run;
 elsif v_kind='UPGRADE' then
   update public.campaign_runs set participant_limit=v_capacity,policy_version=2
     where id=v_run.id returning * into v_run;
 else
   -- Retain the original run/profile IDs and the public campaign link.
   -- Expired campaigns can resume after a verified purchase.
   v_scheduled:=least(v_deadline,greatest(v_run.ends_at,
     v_now+make_interval(days=>least(30,v_cam.duration_days))));
   update public.campaign_runs set mode='LIVE',status='ACTIVE',
     participant_limit=greatest(v_capacity,participant_limit),
     entitlement_kind='PAID',entitlement_activated_at=v_now,
     entitlement_deadline_at=v_deadline,scheduled_end_at=v_scheduled,
     ends_at=v_scheduled,policy_version=2
   where id=v_run.id returning * into v_run;
 end if;
 update public.campaigns set status='LIVE',plan_code=v_order.plan_code,updated_at=v_now
 where id=p_campaign;
 insert into public.gm_paid_redemptions(order_id,campaign_id,plan_code,kind,run_id,effective_deadline_at)
 values(p_order,p_campaign,v_order.plan_code,v_kind,v_run.id,v_deadline);
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 values(v_cam.organization_id,p_campaign,p_owner,'paid.entitlement_applied',p_order,
   jsonb_build_object('plan',v_order.plan_code,'kind',v_kind,
      'deadline_at',v_deadline,'participant_limit',v_run.participant_limit));
 return jsonb_build_object('replayed',false,'run_id',v_run.id,
   'plan_code',v_order.plan_code,'deadline_at',v_deadline,'kind',v_kind,
   'participant_limit',v_run.participant_limit);
end $function$;

REVOKE ALL ON FUNCTION public.gm_apply_verified_order(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_apply_verified_order(uuid,uuid,uuid) TO service_role;

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure) LIKE '%Paid activation period passed%'
  OR has_function_privilege('anon','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'R69 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
