-- GiveMitz S16 — transactional cancellation fence; forward-only migration.
-- Security invariant: no report transaction may commit after an already-committed
-- public cancellation. Readers, CDN projections and all other campaigns are unaffected.
-- SHARED advisory locks allow concurrent reports in one campaign; the cancellation
-- takes EXCLUSIVE on the same 64-bit stable key (negligible hash collision risk).
-- This protects against a report observing ACTIVE immediately before cancellation
-- commits; neither an API-level status check nor a plain SELECT prevents that race.
--
-- Staging-first. Source candidate: NOT YET RUN ON POSTGRESQL.

create or replace function public.gm_submit(
 p_campaign uuid,p_run uuid,p_mission uuid,p_profile uuid,p_credential_hash text,
 p_client_request_id uuid,p_quantity numeric,p_answers jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.campaign_runs%rowtype;v_mission public.missions%rowtype;v_id uuid;v_profile public.participant_profiles%rowtype;v_count int;v_prior public.submissions%rowtype; v_field jsonb;v_field_id text;v_type text;v_value jsonb;v_key text;
begin
  -- Share lock with other reports; cancellation takes an exclusive lock on this key.
  -- This does NOT serialize ordinary reporting: all reports acquire SHARED locks.
  -- The lock is held through COMMIT, not just through the status check.
  if p_campaign is null then raise exception 'Invalid campaign' using errcode='22023'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('givemitz:campaign:' || p_campaign::text, 16016));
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

create or replace function public.gm_cancel_public_campaign(
  p_owner uuid,p_campaign uuid
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_cam public.campaigns%rowtype;v_now timestamptz;
begin
  -- All previously-started reports must commit/abort before the cancellation can commit.
  -- A report started after this exclusive lock is released sees CANCELLED status.
  if p_campaign is null then raise exception 'Invalid cancellation' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('givemitz:campaign:' || p_campaign::text, 16016));
  -- Record the actual revocation time AFTER waiting for in-flight reports.
  v_now:=clock_timestamp();
  if p_owner is null or p_campaign is null then
    raise exception 'Invalid cancellation' using errcode='22023';
  end if;
  select c.* into v_cam
  from public.campaigns c
  join public.organizations o on o.id=c.organization_id
  where c.id=p_campaign and o.owner_id=p_owner
  for update of c;
  if not found then raise exception 'Campaign not found' using errcode='42501';end if;
  if v_cam.status='CANCELLED' and v_cam.public_revoked_at is not null then
    return jsonb_build_object('status','CANCELLED',
      'revoked_at',v_cam.public_revoked_at,'already_cancelled',true);
  end if;
  update public.campaigns
    set status='CANCELLED',public_listing=false,
        public_revoked_at=v_now,updated_at=v_now
    where id=p_campaign;
  update public.campaign_runs set status='CANCELLED'
    where campaign_id=p_campaign and status='ACTIVE';
  -- Never force-clear an in-flight publisher's lease. Its max lease is 120s;
  -- sweeps continue for 15m after cancellation to win eventual races.
  insert into public.gm_public_snapshot_jobs(campaign_id,next_due_at)
  values(p_campaign,v_now)
  on conflict(campaign_id) do update
    set next_due_at=v_now,revocation_completed_at=null,updated_at=v_now;
  insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id)
    values(v_cam.organization_id,p_campaign,p_owner,'campaign.public_cancelled',p_campaign);
  return jsonb_build_object('status','CANCELLED',
    'revoked_at',v_now,'already_cancelled',false);
end $$;

-- RPC reachability remains service-only. REPLACE retains function privileges in
-- PostgreSQL, but explicit re-assertion protects deployments with altered grants.
revoke all on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb)
  from public, anon, authenticated;
revoke all on function public.gm_cancel_public_campaign(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) to service_role;
grant execute on function public.gm_cancel_public_campaign(uuid,uuid) to service_role;
