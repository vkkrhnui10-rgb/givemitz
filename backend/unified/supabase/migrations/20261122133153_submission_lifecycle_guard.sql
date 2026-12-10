-- GiveMitz v1.0 candidate hardening. Execute only after 0001 and 0002.
-- Fail-closed campaign/run lifecycle: prevents stale active run from accepting
-- reports after cancellation or termination; preserves authorized idempotent retries.
-- REQUIRES REAL PG17 negative, concurrency, and race tests before deployment.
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
   and revoked_at is null and expires_at>now()) then raise exception 'Unauthorized profile' using errcode='42501';end if;
 select * into v_prior from public.submissions where run_id=p_run and profile_id=p_profile and client_request_id=p_client_request_id;
 if found then
   if v_prior.mission_id is distinct from p_mission or v_prior.quantity is distinct from p_quantity
      or v_prior.answers is distinct from p_answers then raise exception 'Idempotency key reused with different payload';end if;
   return v_prior.id;
 end if;
 if v_run.status<>'ACTIVE' or now()<v_run.starts_at or now()>=v_run.ends_at then
  raise exception 'Campaign run not active' using errcode='22023';end if;
 -- Ensure a stale ACTIVE run never accepts reports after the campaign has been
 -- cancelled, closed, or changed from TRIAL to LIVE. A valid replay above is
 -- still answered idempotently, even after the campaign has ended.
 if not exists (
   select 1 from public.campaigns c where c.id=p_campaign
     and ((v_run.mode='TRIAL' and c.status='TRIAL')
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


revoke all on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) from public,anon,authenticated;
grant execute on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) to service_role;
