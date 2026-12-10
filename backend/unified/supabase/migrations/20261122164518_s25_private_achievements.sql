
-- S25 private achievements: two ready modules, no new points or reward writes.
create or replace function public.gm_default_campaign_modules(p_campaign uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
  'countdown',true,'mission_cards',true,
  'goal_progress',c.goal_amount is not null,
  'group_leaderboard',c.strategy in ('competition','both') and
    (select count(*) from public.campaign_groups g where g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,'private_progress',true,
  'personal_levels',true,'streaks',coalesce(c.duration_days,0)>=2)
 from public.campaigns c where c.id=p_campaign
$$;
create or replace function public.gm_effective_campaign_modules(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_defaults jsonb;v_overrides jsonb;v_effective jsonb;
begin
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 if v_defaults is null then return null;end if;
 select coalesce(m.overrides,'{}'::jsonb) into v_overrides
 from public.gm_campaign_modules m where m.campaign_id=p_campaign;
 v_effective:=v_defaults||coalesce(v_overrides,'{}'::jsonb);
 if (v_defaults->>'group_leaderboard')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{group_leaderboard}','false'::jsonb);end if;
 if (v_defaults->>'goal_progress')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{goal_progress}','false'::jsonb);end if;
 if (v_effective->>'private_progress')::boolean=false then
  v_effective:=v_effective||'{"personal_levels":false,"streaks":false}'::jsonb;end if;
 if (v_defaults->>'streaks')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{streaks}','false'::jsonb);end if;
 return v_effective;
end $$;
create or replace function public.gm_public_campaign_modules(p_campaign uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select case when c.status in ('FREE_ACTIVE','LIVE','ENDED') then
  jsonb_build_object('version',2,'flags',public.gm_effective_campaign_modules(c.id))
 else null end from public.campaigns c where c.id=p_campaign
$$;
create or replace function public.gm_set_campaign_modules(p_owner uuid,p_campaign uuid,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;v_defaults jsonb;v_key text;
begin
 if p_owner is null or p_campaign is null or p_patch is null or
    jsonb_typeof(p_patch)<>'object' or octet_length(p_patch::text)>512 then
   raise exception 'Invalid module configuration' using errcode='22023';end if;
 if (select count(*) from jsonb_object_keys(p_patch))>8 then
   raise exception 'Too many module overrides' using errcode='22023';end if;
 select c.* into v_campaign from public.campaigns c
 join public.organizations o on o.id=c.organization_id
 where c.id=p_campaign and o.owner_id=p_owner for update of c;
 if not found then raise exception 'Campaign not found or unauthorized' using errcode='42501';end if;
 if v_campaign.status not in ('DRAFT','FREE_ACTIVE','LIVE') then
   raise exception 'Campaign settings are read-only' using errcode='23514';end if;
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 for v_key in select jsonb_object_keys(p_patch) loop
  if v_key not in ('countdown','mission_cards','goal_progress','group_leaderboard',
                   'approved_activity_feed','private_progress','personal_levels','streaks') or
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
  update public.gm_public_snapshot_jobs
   set next_due_at='-infinity'::timestamptz,config_hash=null,published_at=null,
       updated_at=clock_timestamp() where campaign_id=p_campaign;
 end if;
 return public.gm_get_campaign_modules(p_owner,p_campaign);
end $$;
create or replace function public.gm_participant_achievements(
 p_run uuid,p_profile uuid,p_credential_hash text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_progress jsonb;v_flags jsonb;v_points bigint;v_level integer;
 v_timezone text;v_today date;v_last_day date;v_consecutive int:=0;
begin
 if p_run is null or p_profile is null or p_credential_hash is null or
    p_credential_hash !~ '^[a-f0-9]{64}$' then
   raise exception 'Invalid credential' using errcode='42501';end if;
 v_progress:=public.gm_participant_progress(p_run,p_profile,p_credential_hash);
 select c.timezone,(clock_timestamp() at time zone c.timezone)::date,
   public.gm_effective_campaign_modules(c.id)
 into v_timezone,v_today,v_flags
 from public.campaign_runs r
 join public.campaigns c on c.id=r.campaign_id
 join public.participant_profiles p on p.id=p_profile and p.campaign_id=c.id
 join public.participations pa on pa.run_id=r.id and pa.profile_id=p.id
 where r.id=p_run and p.archived_at is null;
 if not found or v_flags is null then
   raise exception 'Unauthorized profile campaign' using errcode='42501';end if;
 if (v_flags->>'private_progress')::boolean is distinct from true then
   return jsonb_build_object('available',false,'reason','MODULE_DISABLED');end if;
 v_points:=coalesce((v_progress->>'score')::bigint,0);
 v_level:=case when v_points>=1000 then 6 when v_points>=400 then 5
  when v_points>=150 then 4 when v_points>=50 then 3
  when v_points>=10 then 2 else 1 end;
 if (v_flags->>'streaks')::boolean=true then
   with activity_days as (
    select distinct (sub.created_at at time zone v_timezone)::date as activity_day
    from public.submissions sub
    where sub.run_id=p_run and sub.profile_id=p_profile and sub.status='APPROVED'
      and sub.created_at >= clock_timestamp()-interval '92 days'
   ), ordered_days as (
    select activity_day,row_number() over(order by activity_day desc) as ordinal,
     max(activity_day) over() as latest_day from activity_days
   )
   select max(latest_day),least(90,count(*) filter(
      where activity_day=latest_day-(ordinal::int-1)))::int
    into v_last_day,v_consecutive from ordered_days;
   if v_last_day is null or v_last_day<v_today-1 then v_consecutive:=0;end if;
 end if;
 return jsonb_build_object('available',true,
  'levels_enabled',(v_flags->>'personal_levels')::boolean,
  'streaks_enabled',(v_flags->>'streaks')::boolean,
  'level',case when (v_flags->>'personal_levels')::boolean then v_level else null end,
  'approved_points',case when (v_flags->>'personal_levels')::boolean then v_points else null end,
  'streak_days',case when (v_flags->>'streaks')::boolean then v_consecutive else null end,
  'last_activity_day',case when (v_flags->>'streaks')::boolean then v_last_day else null end,
  'streak_window_days',90);
end $$;
revoke all on function public.gm_default_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_effective_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_public_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_set_campaign_modules(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.gm_participant_achievements(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.gm_participant_achievements(uuid,uuid,text) to service_role;
