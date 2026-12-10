
-- S24, verified by transactional PostgreSQL 17 tests. Service-only, forward-only.
create table if not exists public.gm_campaign_modules (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 overrides jsonb not null default '{}'::jsonb
   check(jsonb_typeof(overrides)='object' and octet_length(overrides::text)<=512),
 revision integer not null default 1 check(revision>0),
 updated_by uuid not null references auth.users(id) on delete restrict,
 updated_at timestamptz not null default now()
);
alter table public.gm_campaign_modules enable row level security;
revoke all on public.gm_campaign_modules from public, anon, authenticated;

create or replace function public.gm_default_campaign_modules(p_campaign uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
  'countdown',true,'mission_cards',true,
  'goal_progress',c.goal_amount is not null,
  'group_leaderboard',c.strategy in ('competition','both') and
    (select count(*) from public.campaign_groups g where g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,'private_progress',true
 )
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
  v_effective:=jsonb_set(v_effective,'{group_leaderboard}','false'::jsonb);
 end if;
 if (v_defaults->>'goal_progress')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{goal_progress}','false'::jsonb);
 end if;
 return v_effective;
end $$;
create or replace function public.gm_public_campaign_modules(p_campaign uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select case when c.status in ('FREE_ACTIVE','LIVE','ENDED') then
  jsonb_build_object('version',1,'flags',public.gm_effective_campaign_modules(c.id))
 else null end from public.campaigns c where c.id=p_campaign
$$;
create or replace function public.gm_get_campaign_modules(p_owner uuid,p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_status text;v_override jsonb;v_revision integer;
begin
 select c.status,m.overrides,m.revision into v_status,v_override,v_revision
 from public.campaigns c
 join public.organizations o on o.id=c.organization_id
 left join public.gm_campaign_modules m on m.campaign_id=c.id
 where c.id=p_campaign and o.owner_id=p_owner;
 if not found then raise exception 'Campaign not found or unauthorized' using errcode='42501';end if;
 return jsonb_build_object('version',1,'campaign_id',p_campaign,'status',v_status,
   'revision',coalesce(v_revision,0),'overrides',coalesce(v_override,'{}'::jsonb),
   'defaults',public.gm_default_campaign_modules(p_campaign),
   'effective',public.gm_effective_campaign_modules(p_campaign));
end $$;
create or replace function public.gm_set_campaign_modules(
 p_owner uuid,p_campaign uuid,p_patch jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
begin
 if p_owner is null or p_campaign is null or p_patch is null or
    jsonb_typeof(p_patch)<>'object' or octet_length(p_patch::text)>512 then
  raise exception 'Invalid module configuration' using errcode='22023';end if;
 if (select count(*) from jsonb_object_keys(p_patch))>6 then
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
                   'approved_activity_feed','private_progress') or
     jsonb_typeof(p_patch->v_key)<>'boolean' then
   raise exception 'Module unavailable or blocked' using errcode='22023';end if;
  if v_key in ('goal_progress','group_leaderboard') and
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
       updated_at=clock_timestamp()
   where campaign_id=p_campaign;
 end if;
 return public.gm_get_campaign_modules(p_owner,p_campaign);
end $$;
revoke all on function public.gm_default_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_effective_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_public_campaign_modules(uuid) from public,anon,authenticated;
revoke all on function public.gm_get_campaign_modules(uuid,uuid) from public,anon,authenticated;
revoke all on function public.gm_set_campaign_modules(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.gm_default_campaign_modules(uuid) to service_role;
grant execute on function public.gm_effective_campaign_modules(uuid) to service_role;
grant execute on function public.gm_public_campaign_modules(uuid) to service_role;
grant execute on function public.gm_get_campaign_modules(uuid,uuid) to service_role;
grant execute on function public.gm_set_campaign_modules(uuid,uuid,jsonb) to service_role;
