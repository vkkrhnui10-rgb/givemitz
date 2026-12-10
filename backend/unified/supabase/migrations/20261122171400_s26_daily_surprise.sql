-- GiveMitz S26: server-authoritative daily surprise ticket.
-- This is a NON-MONETARY, NON-SCORE reward claim. A chance-based drawing
-- is NOT activated by this migration; owner attests legal approval but
-- raffle terms/eligibility/winner disclosure still require acceptance gates.
-- One immutable claim per (run, profile, campaign-local day).
-- The claim path is private, not published in public CDN snapshots.

create table public.gm_daily_surprise_claims (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 run_id uuid not null,
 profile_id uuid not null,
 campaign_day date not null,
 award_kind text not null default 'BONUS_TICKET' check (award_kind='BONUS_TICKET'),
 amount smallint not null default 1 check (amount=1),
 claimed_at timestamptz not null default clock_timestamp(),
 constraint gm_daily_surprise_run_campaign foreign key(run_id,campaign_id)
   references public.campaign_runs(id,campaign_id) on delete restrict,
 constraint gm_daily_surprise_profile_campaign foreign key(profile_id,campaign_id)
   references public.participant_profiles(id,campaign_id) on delete restrict,
 constraint gm_daily_surprise_once_per_day unique(run_id,profile_id,campaign_day)
);
create index gm_daily_surprise_profile_lookup
 on public.gm_daily_surprise_claims(run_id,profile_id,campaign_day desc);
alter table public.gm_daily_surprise_claims enable row level security;
revoke all on public.gm_daily_surprise_claims from public,anon,authenticated;
revoke all on public.gm_daily_surprise_claims from service_role;
grant select,insert on public.gm_daily_surprise_claims to service_role;
create trigger immutable_gm_daily_surprise_claims
 before update or delete on public.gm_daily_surprise_claims
 for each row execute function public.reject_ledger_mutation();

-- Upgrade the eight backed flags to nine; preserve owner edits and all existing
-- defaults and constrained campaign compatibility.
create or replace function public.gm_default_campaign_modules(p_campaign uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
  'countdown',true,
  'mission_cards',true,
  'goal_progress',c.goal_amount is not null,
  'group_leaderboard',c.strategy in ('competition','both') and
    (select count(*) from public.campaign_groups g where g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,
  'private_progress',true,
  'personal_levels',true,
  'streaks',coalesce(c.duration_days,0)>=2,
  'daily_surprise_button',coalesce(c.duration_days,1)>=2
 )
 from public.campaigns c where c.id=p_campaign
$$;

create or replace function public.gm_set_campaign_modules(
 p_owner uuid,p_campaign uuid,p_patch jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
begin
 if p_owner is null or p_campaign is null or p_patch is null or
    jsonb_typeof(p_patch)<>'object' or octet_length(p_patch::text)>512 then
  raise exception 'Invalid module configuration' using errcode='22023';end if;
 if (select count(*) from jsonb_object_keys(p_patch))>9 then
  raise exception 'Too many module overrides' using errcode='22023';end if;
 -- The campaign row is the serialization point for concurrent manager edits.
 select c.* into v_campaign from public.campaigns c
 join public.organizations o on o.id=c.organization_id
 where c.id=p_campaign and o.owner_id=p_owner for update of c;
 if not found then raise exception 'Campaign not found or unauthorized' using errcode='42501';end if;
 if v_campaign.status not in ('DRAFT','FREE_ACTIVE','LIVE') then
  raise exception 'Campaign settings are read-only' using errcode='23514';end if;
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 for v_key in select jsonb_object_keys(p_patch) loop
  if v_key not in ('countdown','mission_cards','goal_progress','group_leaderboard',
                   'approved_activity_feed','private_progress',
                   'personal_levels','streaks','daily_surprise_button') or
     jsonb_typeof(p_patch->v_key)<>'boolean' then
   raise exception 'Module unavailable or blocked' using errcode='22023';end if;
  if v_key in ('goal_progress','group_leaderboard','streaks') and
      p_patch->>v_key='true' and (v_defaults->>v_key)::boolean=false then
   raise exception 'Module incompatible with campaign' using errcode='23514';end if;
 end loop;
 select overrides into v_previous from public.gm_campaign_modules where campaign_id=p_campaign;
 v_previous:=coalesce(v_previous,'{}'::jsonb);
 v_next:=v_previous||p_patch;
 if v_next is distinct from v_previous then
  insert into public.gm_campaign_modules(campaign_id,overrides,updated_by)
  values(p_campaign,v_next,p_owner)
  on conflict(campaign_id) do update
   set overrides=excluded.overrides,updated_by=excluded.updated_by,
       revision=public.gm_campaign_modules.revision+1,updated_at=clock_timestamp();
  insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  values(v_campaign.organization_id,p_campaign,p_owner,'campaign.modules.updated',p_campaign,
    jsonb_build_object('version',1,'changed_keys',(select jsonb_agg(key order by key)
      from jsonb_object_keys(p_patch) as k(key))));
  -- A manager edit is rare. Force the NEXT shared snapshot to reflect new flags;
  -- zero additional database reads for individual viewers.
  update public.gm_public_snapshot_jobs
   set next_due_at='-infinity'::timestamptz,config_hash=null,published_at=null,
       updated_at=clock_timestamp()
   where campaign_id=p_campaign;
 end if;
 return public.gm_get_campaign_modules(p_owner,p_campaign);
end; $$;

-- Bump public module protocol only when both SQL and publisher support the key.
create or replace function public.gm_public_campaign_modules(p_campaign uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select case when c.status in ('FREE_ACTIVE','LIVE','ENDED') then
  jsonb_build_object('version',3,'flags',public.gm_effective_campaign_modules(c.id))
 else null end from public.campaigns c where c.id=p_campaign
$$;

-- State/claim always call the already-proven private credential verifier and
-- use the campaign's timezone, never a browser-controlled clock/day.
create or replace function public.gm_daily_surprise_state(
 p_run uuid,p_profile uuid,p_credential_hash text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_campaign uuid;v_day date;v_live boolean;v_enabled boolean;
 v_claimed boolean;
begin
 perform public.gm_participant_progress(p_run,p_profile,p_credential_hash);
 select c.id,(clock_timestamp() at time zone c.timezone)::date,
  (r.status='ACTIVE' and c.status in ('FREE_ACTIVE','LIVE')
    and r.starts_at<=clock_timestamp() and r.ends_at>clock_timestamp()),
  coalesce((public.gm_effective_campaign_modules(c.id)->>'daily_surprise_button')::boolean,false)
 into v_campaign,v_day,v_live,v_enabled
 from public.campaign_runs r
 join public.campaigns c on c.id=r.campaign_id
 join public.participant_profiles p on p.id=p_profile and p.campaign_id=c.id
 join public.participations pa on pa.run_id=r.id and pa.profile_id=p.id
 where r.id=p_run and p.archived_at is null;
 if not found then raise exception 'Unauthorized profile campaign' using errcode='42501';end if;
 select count(*)>0 into v_claimed
 from public.gm_daily_surprise_claims
 where run_id=p_run and profile_id=p_profile and campaign_day=v_day;
 return jsonb_build_object(
  'available',v_live and v_enabled and not v_claimed,
  'claimed_today',v_claimed,
  'enabled',v_enabled,
  'campaign_day',v_day,
  'award_kind','BONUS_TICKET');
end; $$;

create or replace function public.gm_claim_daily_surprise(
 p_run uuid,p_profile uuid,p_credential_hash text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_campaign uuid;v_day date;v_live boolean;v_enabled boolean;
 v_award uuid;v_new boolean:=false;
begin
 if p_run is null or p_profile is null or
    p_credential_hash is null or p_credential_hash !~ '^[a-f0-9]{64}$' then
  raise exception 'Invalid credential' using errcode='42501';end if;
 -- Verify participation, non-revoked credential, expiry and campaign link
 -- before reaching mutable state.
 perform public.gm_participant_progress(p_run,p_profile,p_credential_hash);
 -- Compatible SHARE locks permit concurrent independent claims yet fence a
 -- campaign cancellation/expiry update during eligibility+insert.
 select c.id,(clock_timestamp() at time zone c.timezone)::date,
  (r.status='ACTIVE' and c.status in ('FREE_ACTIVE','LIVE')
    and r.starts_at<=clock_timestamp() and r.ends_at>clock_timestamp()),
  coalesce((public.gm_effective_campaign_modules(c.id)->>'daily_surprise_button')::boolean,false)
 into v_campaign,v_day,v_live,v_enabled
 from public.campaign_runs r
 join public.campaigns c on c.id=r.campaign_id
 join public.participant_profiles p on p.id=p_profile and p.campaign_id=c.id
 join public.participations pa on pa.run_id=r.id and pa.profile_id=p.id
 join public.profile_credentials pc on pc.profile_id=p.id
   and pc.token_hash=p_credential_hash and pc.revoked_at is null
   and pc.expires_at>clock_timestamp()
 where r.id=p_run and p.archived_at is null
 for share of c,r,p,pc;
 if not found then raise exception 'Unauthorized profile campaign' using errcode='42501';end if;
 if not v_live then raise exception 'Campaign not active' using errcode='23514';end if;
 if not v_enabled then raise exception 'Daily surprise module disabled' using errcode='23514';end if;

 insert into public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day)
 values(v_campaign,p_run,p_profile,v_day)
 on conflict (run_id,profile_id,campaign_day) do nothing
 returning id into v_award;
 v_new:=v_award is not null;
 if not v_new then
  select id into v_award from public.gm_daily_surprise_claims
  where run_id=p_run and profile_id=p_profile and campaign_day=v_day;
 end if;
 if v_award is null then
  raise exception 'Daily claim unavailable' using errcode='40001';end if;
 return jsonb_build_object(
  'claimed',v_new,
  'already_claimed',not v_new,
  'award_id',v_award,
  'campaign_day',v_day,
  'award_kind','BONUS_TICKET',
  'amount',1);
end; $$;

-- Defense in depth: no anonymous or client-originated PostgREST RPC calls.
revoke all on function public.gm_default_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_public_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_set_campaign_modules(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.gm_daily_surprise_state(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.gm_claim_daily_surprise(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.gm_daily_surprise_state(uuid,uuid,text) to service_role;
grant execute on function public.gm_claim_daily_surprise(uuid,uuid,text) to service_role;
