-- GiveMitz S13: FREE-72H-10-SEATS first real Supabase vertical slice.
-- Forward migration only; SOURCE EXACT after 0001...0004.
-- Preflight: disposable Supabase staging, backup, migration transaction, PG17 + tenant tests.
-- Not a paid activation pathway. Never call an RPC from a public browser.

alter table public.campaigns drop constraint if exists campaigns_status_check;
alter table public.campaigns add constraint campaigns_status_check
  check(status in ('DRAFT','TRIAL','TRIAL_ENDED','PAID_READY','LIVE','ENDED','CANCELLED','FREE_ACTIVE'));
alter table public.campaigns drop constraint if exists campaigns_plan_code_check;
alter table public.campaigns add constraint campaigns_plan_code_check
  check(plan_code in ('free','regular','extended','enterprise'));
alter table public.campaign_runs drop constraint if exists campaign_runs_mode_check;
alter table public.campaign_runs add constraint campaign_runs_mode_check
  check(mode in ('FREE','TRIAL','LIVE'));

alter table public.organizations
  add column if not exists free_campaign_id uuid,
  add column if not exists free_campaign_activated_at timestamptz;
alter table public.organizations
  add constraint gm_free_campaign_belongs_to_org
  foreign key(free_campaign_id,id) references public.campaigns(id,organization_id) on delete restrict;
alter table public.campaign_runs
  add column if not exists entitlement_kind text,
  add column if not exists entitlement_activated_at timestamptz,
  add column if not exists entitlement_deadline_at timestamptz,
  add column if not exists scheduled_end_at timestamptz,
  add column if not exists policy_version integer not null default 1;
alter table public.campaign_runs add constraint gm_free_entitlement_bounds check (
  mode <> 'FREE' OR (
    entitlement_kind='FREE' AND entitlement_activated_at is not null
    AND entitlement_deadline_at is not null AND scheduled_end_at is not null
    AND participant_limit=10 AND starts_at=entitlement_activated_at
    AND entitlement_deadline_at=entitlement_activated_at+interval '72 hours'
    AND ends_at=least(scheduled_end_at,entitlement_deadline_at)
    AND scheduled_end_at>starts_at
  )
);
-- Legacy trials in nonproduction data are made inert. DO NOT convert paid customer data silently.
update public.campaign_runs set status='ENDED' where mode='TRIAL' and status='ACTIVE';
update public.campaigns set status='TRIAL_ENDED' where status='TRIAL';
-- Remove the superseded 3-hour activation authority entirely.
drop function if exists public.gm_start_trial(uuid,uuid);

create or replace function public.gm_create_campaign(p_owner uuid,p_draft jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_org uuid;v_cid uuid:=gen_random_uuid();v_name text;v_strategy text;v_group text;v_activity text;
 v_groups jsonb;v_activities jsonb;v_goal numeric;v_amount text;v_kind text;v_theme text;v_cnt int:=0;
 v_start_mode text;v_requested_date date;v_duration int;
begin
 if p_owner is null or not exists(select 1 from auth.users where id=p_owner) then
   raise exception 'Owner must be an authenticated user' using errcode='42501';end if;
 if jsonb_typeof(p_draft)<>'object' then raise exception 'Invalid draft';end if;
 v_name:=left(btrim(coalesce(p_draft->>'name','')),100);
 if char_length(v_name)<3 then raise exception 'Invalid campaign name'; end if;
 v_kind:=coalesce(p_draft->>'orgKind','other');
 if v_kind not in('youth','school','community','nonprofit','other') then raise exception 'Invalid organization type';end if;
 v_strategy:=coalesce(p_draft->>'strategy','together');
 if v_strategy not in('together','competition','both') then raise exception 'Invalid strategy';end if;
 v_theme:=coalesce(p_draft->>'theme','midnight');
 if v_theme not in('midnight','mint','sunrise') then raise exception 'Invalid theme';end if;
 v_start_mode:=coalesce(p_draft->>'start','today');
 if v_start_mode not in ('today','tomorrow','date') then raise exception 'Invalid start mode';end if;
 if v_start_mode='date' then v_requested_date:=(p_draft->>'startDate')::date;end if;
 v_duration:=case when p_draft->>'duration'='custom' then (p_draft->>'durationDays')::int
  else (p_draft->>'duration')::int end;
 if v_duration not between 1 and 30 then raise exception 'Invalid duration';end if;
 v_activities:=p_draft->'activities';
 if jsonb_typeof(v_activities)<>'array' or jsonb_array_length(v_activities) not between 1 and 12 then
  raise exception 'Invalid activities';end if;
 insert into public.organizations(owner_id) values(p_owner)
 on conflict (owner_id) do update set display_name=public.organizations.display_name
 returning id into v_org;
 v_amount:=nullif(p_draft->>'goalAmount','');
 if coalesce((p_draft->>'goalEnabled')::boolean,false) then
   v_goal:=v_amount::numeric;
   if v_goal<=0 or v_goal>100000000 then raise exception 'Invalid goal';end if;
 end if;
 insert into public.campaigns(id,organization_id,slug,name,org_kind,strategy,groups_label,goal_unit,goal_amount,theme_key,start_mode,requested_start_date,duration_days)
 values(v_cid,v_org,'g-'||replace(v_cid::text,'-',''),v_name,v_kind,v_strategy,
 left(coalesce(p_draft->>'groupsLabel','קבוצות'),80),
 case when v_goal is not null then left(coalesce(p_draft->>'goalUnit','פעולות'),60) end,
 v_goal,v_theme,v_start_mode,v_requested_date,v_duration);
 if v_strategy<>'together' then
  v_groups:=p_draft->'groups';
  if jsonb_typeof(v_groups)<>'array' or jsonb_array_length(v_groups) not between 2 and 40 then
    raise exception 'Competition requires 2-40 groups';end if;
  for v_group in select btrim(value) from jsonb_array_elements_text(v_groups) loop
   if char_length(v_group) not between 1 and 80 then raise exception 'Invalid group name';end if;
   insert into public.campaign_groups(campaign_id,name) values(v_cid,v_group);
   v_cnt:=v_cnt+1;
  end loop;
  if v_cnt<2 then raise exception 'Need two groups';end if;
 end if;
 for v_activity in select value from jsonb_array_elements_text(v_activities) loop
  if v_activity='custom' and char_length(btrim(coalesce(p_draft->>'customActivity','')))=0 then raise exception 'Custom activity name required';end if;
  if v_activity not in ('tehillim','study','kindness','volunteer','riddle','class','homework','custom') then
   raise exception 'Invalid activity';end if;
  insert into public.missions(campaign_id,activity_key,title,impact_unit,step_size,points_per_step,entries_per_step)
  values(v_cid,v_activity,case v_activity
    when 'tehillim' then 'פרקי תהילים' when 'study' then 'לימוד' when 'kindness' then 'מעשים טובים'
    when 'volunteer' then 'התנדבות' when 'riddle' then 'חידות' when 'class' then 'השתתפות בשיעורים'
    when 'homework' then 'שיעורי בית' else left(btrim(coalesce(p_draft->>'customActivity','משימה משלכם')),120) end,
    case v_activity when 'tehillim' then 'פרקים' when 'study' then 'דקות' when 'volunteer' then 'שעות' else 'פעולות' end,1,10,1);
 end loop;
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id)
 values(v_org,v_cid,p_owner,'campaign.created',v_cid);
 return v_cid;
end $$;



-- Only authenticated organizer via Edge, service_role only. The organization row serializes
-- first activation across multiple campaign tabs. No card or verified organization needed
-- for the one free campaign, but the Edge requires verified email.
create or replace function public.gm_activate_free(p_owner uuid,p_campaign uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_org_id uuid;v_org public.organizations%rowtype;v_cam public.campaigns%rowtype;
 v_run public.campaign_runs%rowtype;v_now timestamptz;
 v_deadline timestamptz;v_scheduled timestamptz;
begin
 if p_owner is null or p_campaign is null then raise exception 'Invalid activation' using errcode='22023';end if;
 select organization_id into v_org_id from public.campaigns where id=p_campaign;
 if not found then raise exception 'Campaign not found' using errcode='42501';end if;
 select * into v_org from public.organizations where id=v_org_id for update;
 if not found or v_org.owner_id is distinct from p_owner then
  raise exception 'Unauthorized campaign' using errcode='42501';end if;
 select * into v_cam from public.campaigns where id=p_campaign and organization_id=v_org.id for update;
 if not found then raise exception 'Campaign missing' using errcode='42501';end if;
 if v_org.free_campaign_id=p_campaign then
   select * into v_run from public.campaign_runs where campaign_id=p_campaign and mode='FREE'
     order by created_at desc limit 1;
   if not found then raise exception 'Free campaign history missing';end if;
   return jsonb_build_object('run_id',v_run.id,'starts_at',v_run.starts_at,
     'ends_at',v_run.ends_at,'entitlement_deadline_at',v_run.entitlement_deadline_at,
     'participant_limit',v_run.participant_limit,'status',v_run.status);
 end if;
 if v_org.free_campaign_id is not null or v_org.free_campaign_activated_at is not null
    or v_org.trial_used_at is not null then
    raise exception 'Free campaign already used for this organization' using errcode='23514';end if;
 if v_cam.status<>'DRAFT' then raise exception 'Free activation requires draft' using errcode='23514';end if;
 if v_cam.start_mode<>'today' or v_cam.duration_days not between 1 and 3 then
    raise exception 'Free campaign must start now and last 1–3 days' using errcode='23514';end if;
 if exists(select 1 from public.campaign_runs where campaign_id=p_campaign) then
    raise exception 'Campaign has an earlier run' using errcode='23514';end if;
 -- Use wall clock AFTER acquiring tenant and campaign locks, never the tx start clock.
 v_now:=clock_timestamp();
 v_deadline:=v_now+interval '72 hours';
 v_scheduled:=v_now+make_interval(days => v_cam.duration_days);
 insert into public.campaign_runs(campaign_id,mode,starts_at,ends_at,participant_limit,status,
   entitlement_kind,entitlement_activated_at,entitlement_deadline_at,scheduled_end_at,policy_version)
 values(v_cam.id,'FREE',v_now,least(v_scheduled,v_deadline),10,'ACTIVE',
   'FREE',v_now,v_deadline,v_scheduled,1) returning * into v_run;
 update public.organizations set free_campaign_id=p_campaign,free_campaign_activated_at=v_now
   where id=v_org.id;
 update public.campaigns set status='FREE_ACTIVE',plan_code='free',updated_at=v_now where id=v_cam.id;
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 values(v_org.id,v_cam.id,p_owner,'free.activated',v_run.id,
   jsonb_build_object('plan','free','duration_hours',72,'participant_limit',10,
                      'scheduled_end_at',v_scheduled,'effective_end_at',v_run.ends_at));
 return jsonb_build_object('run_id',v_run.id,'starts_at',v_run.starts_at,
   'ends_at',v_run.ends_at,'entitlement_deadline_at',v_run.entitlement_deadline_at,
   'participant_limit',v_run.participant_limit,'status',v_run.status);
end $$;

create or replace function public.gm_enroll(
 p_campaign uuid,p_run uuid,p_alias text,p_group uuid,p_credential_hash text
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.campaign_runs%rowtype;v_cam public.campaigns%rowtype;v_n integer;v_profile uuid;
begin
 if p_alias is null or char_length(btrim(p_alias)) not between 1 and 50 then
  raise exception 'Invalid alias';end if;
 if p_credential_hash is null or p_credential_hash !~ '^[a-f0-9]{64}$' then
  raise exception 'Invalid credential';end if;
 select * into v_run from public.campaign_runs where id=p_run and campaign_id=p_campaign for update;
 if not found or v_run.status<>'ACTIVE' or clock_timestamp()<v_run.starts_at or clock_timestamp()>=v_run.ends_at then
  raise exception 'Campaign run not active';end if;
 select * into v_cam from public.campaigns where id=p_campaign;
 if not found or (v_run.mode not in ('FREE','LIVE')) or (v_run.mode='FREE' and v_cam.status<>'FREE_ACTIVE') or
  (v_run.mode='LIVE' and v_cam.status<>'LIVE') then
  raise exception 'Campaign does not accept participants';end if;
 if p_group is not null and not exists(select 1 from public.campaign_groups
  where id=p_group and campaign_id=p_campaign) then raise exception 'Invalid group';end if;
 if v_cam.strategy<>'together' and p_group is null then raise exception 'Group is required';end if;
 if v_cam.strategy='together' and p_group is not null then raise exception 'Group is not enabled';end if;
 select count(*) into v_n from public.participations where run_id=p_run;
 if v_n>=v_run.participant_limit then raise exception 'Participant capacity full';end if;
 insert into public.participant_profiles(campaign_id,group_id,alias)
 values(p_campaign,p_group,btrim(p_alias)) returning id into v_profile;
 insert into public.participations(run_id,profile_id,campaign_id) values(p_run,v_profile,p_campaign);
 insert into public.profile_credentials(profile_id,token_hash,expires_at)
 values(v_profile,p_credential_hash,greatest(v_run.ends_at,now())+interval '24 hours');
 return v_profile;
end $$;


create or replace function public.gm_submit(
 p_campaign uuid,p_run uuid,p_mission uuid,p_profile uuid,p_credential_hash text,
 p_client_request_id uuid,p_quantity numeric,p_answers jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.campaign_runs%rowtype;v_mission public.missions%rowtype;v_id uuid;v_profile public.participant_profiles%rowtype;v_count int;v_prior public.submissions%rowtype; v_field jsonb;v_field_id text;v_type text;v_value jsonb;v_key text;
begin
 if p_quantity is null or p_quantity<=0 or p_quantity>5000 then raise exception 'Invalid quantity';end if;
 if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text)>8192 then raise exception 'Invalid report data';end if;
 select * into v_run from public.campaign_runs where id=p_run and campaign_id=p_campaign;
 if not found then raise exception 'Campaign run missing' using errcode='22023';end if;
 select * into v_profile from public.participant_profiles where id=p_profile and campaign_id=p_campaign and archived_at is null;
 if not found then raise exception 'Profile not found' using errcode='42501';end if;
 if not exists(select 1 from public.profile_credentials where profile_id=p_profile and token_hash=p_credential_hash
   and revoked_at is null and expires_at>clock_timestamp()) then raise exception 'Unauthorized profile' using errcode='42501';end if;
 select * into v_prior from public.submissions where run_id=p_run and profile_id=p_profile and client_request_id=p_client_request_id;
 if found then
   if v_prior.mission_id is distinct from p_mission or v_prior.quantity is distinct from p_quantity
      or v_prior.answers is distinct from p_answers then raise exception 'Idempotency key reused with different payload';end if;
   return v_prior.id;
 end if;
 if v_run.status<>'ACTIVE' or clock_timestamp()<v_run.starts_at or clock_timestamp()>=v_run.ends_at then
  raise exception 'Campaign run not active' using errcode='22023';end if;
 -- Ensure a stale ACTIVE run never accepts reports after the campaign has been
 -- cancelled, closed, or changed from TRIAL to LIVE. A valid replay above is
 -- still answered idempotently, even after the campaign has ended.
 if not exists (
   select 1 from public.campaigns c where c.id=p_campaign
     and v_run.mode in ('FREE','LIVE')
     and ((v_run.mode='FREE' and c.status='FREE_ACTIVE')
       or (v_run.mode='LIVE' and c.status='LIVE'))
 ) then raise exception 'Campaign no longer accepts reports' using errcode='22023';end if;
 select * into v_mission from public.missions where id=p_mission and campaign_id=p_campaign and is_active=true;
 if not found then raise exception 'Mission unavailable';end if;
 -- Validate actual mission field schema at the authoritative server boundary.
 if jsonb_typeof(v_mission.field_schema) <> 'array' or jsonb_array_length(v_mission.field_schema) > 25 then
  raise exception 'Invalid mission field schema';end if;
 for v_field in select value from jsonb_array_elements(v_mission.field_schema) loop
  v_field_id:=v_field->>'id';v_type:=v_field->>'type';
  if v_field_id is null or v_field_id !~ '^[a-zA-Z][a-zA-Z0-9_]{0,49}$'
    or v_type is null or v_type not in ('number','text','choice','boolean') then raise exception 'Invalid mission field';end if;
  v_value:=p_answers->v_field_id;
  if v_value is null then
   if coalesce((v_field->>'required')::boolean,false) then
    raise exception 'Required mission field missing';end if;
   continue;
  end if;
  if (v_type='number' and jsonb_typeof(v_value)<>'number') or
     (v_type in ('text','choice') and jsonb_typeof(v_value)<>'string') or
     (v_type='boolean' and jsonb_typeof(v_value)<>'boolean') then
    raise exception 'Mission field type mismatch';end if;
  if v_type='number' and (
       (v_field ? 'min' and (v_value#>>'{}')::numeric<(v_field->>'min')::numeric) or
       (v_field ? 'max' and (v_value#>>'{}')::numeric>(v_field->>'max')::numeric)) then
    raise exception 'Mission number outside bounds';end if;
  if v_type='text' and char_length(v_value#>>'{}')>coalesce((v_field->>'maxLength')::integer,1000) then
    raise exception 'Mission text too long';end if;
  if v_type='choice' and (
    jsonb_typeof(v_field->'options') is distinct from 'array' or
    not (v_field->'options' @> jsonb_build_array(v_value))) then
    raise exception 'Invalid mission choice';end if;
 end loop;
 for v_key in select jsonb_object_keys(p_answers) loop
  if not exists(select 1 from jsonb_array_elements(v_mission.field_schema) e
                where e->>'id'=v_key) then raise exception 'Unknown mission field';end if;
 end loop;
 if p_answers ? 'quantity' and (p_answers->>'quantity')::numeric is distinct from p_quantity then
  raise exception 'Quantity mismatch';end if;

 -- Hot path must not lock the shared run row: enrollment already enforces capacity.
 if not exists(select 1 from public.participations where run_id=p_run and profile_id=p_profile and campaign_id=p_campaign) then
  raise exception 'Profile not enrolled in run' using errcode='42501';end if;
 insert into public.submissions(campaign_id,run_id,mission_id,profile_id,client_request_id,answers,quantity,rules_snapshot)
 values(p_campaign,p_run,p_mission,p_profile,p_client_request_id,p_answers,p_quantity,
 jsonb_build_object('version',v_mission.version,'impact_unit',v_mission.impact_unit,
  'step_size',v_mission.step_size,'points_per_step',v_mission.points_per_step,
  'entries_per_step',v_mission.entries_per_step,'verify_mode',v_mission.verify_mode,
  'field_schema',v_mission.field_schema))
 on conflict (run_id,profile_id,client_request_id) do nothing returning id into v_id;
 if v_id is null then
  select * into v_prior from public.submissions where run_id=p_run and profile_id=p_profile and client_request_id=p_client_request_id;
  if not found then raise exception 'Conflicting report retry; please retry';end if;
  if v_prior.mission_id is distinct from p_mission or v_prior.quantity is distinct from p_quantity
     or v_prior.answers is distinct from p_answers then raise exception 'Idempotency key reused with different payload';end if;
  return v_prior.id;
 end if;
 return v_id;
end $$;



-- Safe extension of the SAME free run within the original 72-hour entitlement.
-- Not a new free campaign, not an entitlement reset, never extends past original deadline.
create or replace function public.gm_extend_free(
 p_owner uuid,p_campaign uuid,p_new_end timestamptz
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_org_id uuid;v_org public.organizations%rowtype;v_cam public.campaigns%rowtype;
 v_run public.campaign_runs%rowtype;v_old_end timestamptz;
begin
 if p_owner is null or p_campaign is null or p_new_end is null then
   raise exception 'Invalid extension' using errcode='22023';end if;
 select organization_id into v_org_id from public.campaigns where id=p_campaign;
 if not found then raise exception 'Campaign missing' using errcode='42501';end if;
 select * into v_org from public.organizations where id=v_org_id for update;
 if v_org.owner_id is distinct from p_owner or v_org.free_campaign_id is distinct from p_campaign then
   raise exception 'Unauthorized free campaign' using errcode='42501';end if;
 select * into v_cam from public.campaigns where id=p_campaign and organization_id=v_org_id for update;
 if not found or v_cam.status<>'FREE_ACTIVE' then raise exception 'Campaign is not free active';end if;
 select * into v_run from public.campaign_runs
   where campaign_id=p_campaign and mode='FREE' order by created_at desc limit 1 for update;
 if not found or v_run.status<>'ACTIVE' or clock_timestamp()>=v_run.entitlement_deadline_at then
   raise exception 'Entitlement expired or cancelled' using errcode='23514';end if;
 if p_new_end<=v_run.ends_at or p_new_end>v_run.entitlement_deadline_at or p_new_end<=clock_timestamp() then
   raise exception 'Extension must be later and within original entitlement' using errcode='23514';end if;
 v_old_end:=v_run.ends_at;
 update public.campaign_runs set scheduled_end_at=p_new_end,ends_at=p_new_end
   where id=v_run.id;
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 values(v_org.id,p_campaign,p_owner,'free.extended',v_run.id,
    jsonb_build_object('old_end',v_old_end,'new_end',p_new_end,
      'entitlement_deadline_at',v_run.entitlement_deadline_at));
 return jsonb_build_object('run_id',v_run.id,'ends_at',p_new_end,
   'entitlement_deadline_at',v_run.entitlement_deadline_at);
end $$;

revoke all on function public.gm_activate_free(uuid,uuid) from public,anon,authenticated;
grant execute on function public.gm_activate_free(uuid,uuid) to service_role;
revoke all on function public.gm_create_campaign(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.gm_create_campaign(uuid,jsonb) to service_role;
revoke all on function public.gm_enroll(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.gm_enroll(uuid,uuid,text,uuid,text) to service_role;
revoke all on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) from public,anon,authenticated;
grant execute on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) to service_role;

revoke all on function public.gm_extend_free(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.gm_extend_free(uuid,uuid,timestamptz) to service_role;
