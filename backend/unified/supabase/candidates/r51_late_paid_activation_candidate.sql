-- R51 candidate: late activation of a paid purchase (owner's decision, 11.12.2026). NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude. Needs R50. Never edits applied migration history.
-- Rule: a purchase not activated within its 30-day window can still be activated; the paid 30 days then
-- count from the end of the window (verified_at + 30 days), so the period ends at verified_at + 60 days.
-- Activation within the window, renewals on top of a running paid period and upgrades are unchanged.
-- If even that period has passed (activation more than 60 days after payment) activation is refused (23514).
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_settle_verified_order(uuid,uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'R51_VERSION_DRIFT: R50 not applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure))<>'37f11898af481da5a35f41e83da3bd40' THEN
  RAISE EXCEPTION 'R51_VERSION_DRIFT: paid redemption changed' USING errcode='55000'; END IF;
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
   -- R51 (owner's rule, 11.12.2026): a purchase activated after its 30-day window still activates,
   -- but its paid days count from the end of the window, not from the late activation.
   if v_deadline=v_now+interval '30 days' and v_now>v_order.verified_at+interval '30 days' then
     v_deadline:=v_order.verified_at+interval '60 days';
     if v_deadline<=v_now then
       raise exception 'Paid activation period passed' using errcode='23514';end if;
   end if;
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
 IF pg_get_functiondef('public.gm_apply_verified_order(uuid,uuid,uuid)'::regprocedure) NOT LIKE '%Paid activation period passed%'
  OR has_function_privilege('anon','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_apply_verified_order(uuid,uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'R51 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
