-- GiveMitz S17 — Paid entitlements are granted ONLY against a separately
-- provider-VERIFIED payment order. This migration does NOT verify payments.
-- No checkout callback, PSP signature adapter or receipts are provided yet.
-- DO NOT expose an order.state=VERIFIED route to a browser.
-- Prices in payment_orders remain PROVISIONAL until commercial approval.

create table if not exists public.gm_paid_redemptions (
 order_id uuid primary key references public.payment_orders(id) on delete restrict,
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 plan_code text not null check(plan_code in ('regular','extended')),
 kind text not null check(kind in ('INITIAL','RENEWAL','UPGRADE')),
 run_id uuid not null references public.campaign_runs(id) on delete restrict,
 applied_at timestamptz not null default clock_timestamp(),
 effective_deadline_at timestamptz not null,
 unique(order_id,campaign_id)
);
alter table public.gm_paid_redemptions enable row level security;
revoke all on public.gm_paid_redemptions from public,anon,authenticated;

create or replace function public.gm_apply_verified_order(
 p_owner uuid,p_campaign uuid,p_order uuid
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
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
   and v_run.entitlement_deadline_at>v_now;
 if v_order.amount_agorot=10000 then
   if not coalesce(v_upgrading,false) then raise exception 'Invalid upgrade receipt' using errcode='23514';end if;
   v_kind:='UPGRADE';v_deadline:=v_run.entitlement_deadline_at;
 elsif v_order.amount_agorot=(case when v_order.plan_code='regular' then 24900 else 34900 end) then
   if v_cam.status='LIVE' and v_cam.plan_code='extended' and v_order.plan_code='regular' then
     raise exception 'Plan downgrade is unavailable' using errcode='23514';end if;
   if v_cam.status not in ('DRAFT','FREE_ACTIVE','LIVE','ENDED') then
     raise exception 'Paid activation invalid campaign state' using errcode='23514';end if;
   v_kind:=case when v_run.id is null or v_cam.status='FREE_ACTIVE' then 'INITIAL' else 'RENEWAL' end;
   -- Renewing early ADDS 30 days from the current deadline, never discards
   -- prepaid days. Upgrading a paid plan does not reset the deadline.
   v_deadline:=greatest(v_now,coalesce(
      case when v_run.entitlement_kind='PAID' then v_run.entitlement_deadline_at end,v_now))
     +interval '30 days';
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
end $$;

create or replace function public.gm_extend_paid(
 p_owner uuid,p_campaign uuid,p_new_end timestamptz
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.campaign_runs%rowtype;v_cam public.campaigns%rowtype;v_now timestamptz;
begin
 if p_owner is null or p_campaign is null or p_new_end is null then
   raise exception 'Invalid paid extension' using errcode='22023';end if;
 select c.* into v_cam from public.campaigns c join public.organizations o
   on o.id=c.organization_id where c.id=p_campaign and o.owner_id=p_owner
   for update of c;
 if not found or v_cam.status<>'LIVE' then
   raise exception 'Paid campaign unavailable' using errcode='42501';end if;
 select * into v_run from public.campaign_runs where campaign_id=p_campaign
   order by created_at desc limit 1 for update;
 v_now:=clock_timestamp();
 if not found or v_run.status<>'ACTIVE' or v_run.mode<>'LIVE' or
   v_run.entitlement_kind<>'PAID' or v_run.entitlement_deadline_at<=v_now then
   raise exception 'Paid entitlement expired' using errcode='23514';end if;
 if p_new_end<=greatest(v_now,v_run.ends_at) or
    p_new_end>v_run.entitlement_deadline_at then
   raise exception 'Paid extension exceeds entitlement' using errcode='23514';end if;
 update public.campaign_runs set ends_at=p_new_end,scheduled_end_at=p_new_end
   where id=v_run.id;
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 values(v_cam.organization_id,p_campaign,p_owner,'paid.extended',v_run.id,
   jsonb_build_object('old_end',v_run.ends_at,'new_end',p_new_end));
 return jsonb_build_object('run_id',v_run.id,'ends_at',p_new_end,
   'entitlement_deadline_at',v_run.entitlement_deadline_at);
end $$;

revoke all on function public.gm_apply_verified_order(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.gm_extend_paid(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.gm_apply_verified_order(uuid,uuid,uuid) to service_role;
grant execute on function public.gm_extend_paid(uuid,uuid,timestamptz) to service_role;
