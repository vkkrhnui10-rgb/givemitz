-- GiveMitz S14 | private DB -> privacy-safe public CDN snapshot pipeline.
-- FORWARD ONLY. Staging first. No direct anon/authenticated table or RPC permissions.
-- A snapshot is a deliberately delayed projection, never an authority for writes.

create table if not exists public.gm_public_snapshot_jobs (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  next_due_at timestamptz not null default '-infinity'::timestamptz,
  published_at timestamptz,
  config_hash text check (config_hash is null or config_hash ~ '^[a-f0-9]{64}$'),
  leased_until timestamptz,
  claim_token uuid,
  failures integer not null default 0 check(failures between 0 and 100000),
  updated_at timestamptz not null default now()
);
alter table public.gm_public_snapshot_jobs enable row level security;
revoke all on public.gm_public_snapshot_jobs from public,anon,authenticated;
create index if not exists gm_snapshot_jobs_due_idx
  on public.gm_public_snapshot_jobs(next_due_at,campaign_id);
create index if not exists gm_participations_recent_idx
  on public.participations(run_id,created_at desc);
create index if not exists gm_score_recent_idx
  on public.score_ledger(run_id,created_at desc);

create or replace function public.gm_register_snapshot_job()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.gm_public_snapshot_jobs(campaign_id) values(new.id)
    on conflict(campaign_id) do nothing;
  return new;
end $$;
drop trigger if exists gm_new_campaign_snapshot_job on public.campaigns;
create trigger gm_new_campaign_snapshot_job after insert on public.campaigns
for each row execute function public.gm_register_snapshot_job();
insert into public.gm_public_snapshot_jobs(campaign_id)
select id from public.campaigns where true on conflict(campaign_id) do nothing;

-- Budgeted claim of changed campaigns. No hot-row UPDATE on each participant submission.
-- Row locks are on SNAPSHOT JOBS only, never on campaign_runs/score_ledger.
create or replace function public.gm_claim_public_snapshots(p_limit integer default 20)
returns table(campaign_id uuid, claim_token uuid, config_hash text)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'Invalid snapshot batch size' using errcode='22023';
  end if;
  return query
  with picked as (
    select j.campaign_id
    from public.gm_public_snapshot_jobs j
    join public.campaigns c on c.id=j.campaign_id
    join lateral (
      select r.id,r.ends_at from public.campaign_runs r
      where r.campaign_id=c.id order by r.created_at desc limit 1
    ) r on true
    where c.status in ('FREE_ACTIVE','LIVE','ENDED')
      and r.ends_at >= clock_timestamp()-interval '3 days'
      and j.next_due_at <= clock_timestamp()
      and (j.leased_until is null or j.leased_until < clock_timestamp())
      and (j.published_at is null
        -- Prevent a cold campaign's CDN projection from expiring and forcing
        -- every viewer back to the DB-backed Edge API. Max ~5 min heartbeat.
        or (r.ends_at>clock_timestamp() and j.published_at<clock_timestamp()-interval '5 minutes')
        or exists (select 1 from public.score_ledger s
                   where s.run_id=r.id and s.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.participations p
                   where p.run_id=r.id and p.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.audit_events a
                   where a.campaign_id=c.id and a.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.score_ledger s
                   where s.run_id=r.id and s.created_at<=clock_timestamp()-interval '120 seconds'
                     and s.created_at>j.published_at-interval '120 seconds')
        or (r.ends_at<=clock_timestamp() and j.published_at<r.ends_at))
    order by j.next_due_at,j.campaign_id
    limit p_limit for update of j skip locked
  ), claimed as (
    update public.gm_public_snapshot_jobs j
    set claim_token=gen_random_uuid(),leased_until=clock_timestamp()+interval '120 seconds',
        updated_at=clock_timestamp()
    from picked p where j.campaign_id=p.campaign_id
    returning j.campaign_id,j.claim_token,j.config_hash
  )
  select q.campaign_id,q.claim_token,q.config_hash from claimed q;
end $$;

-- Read-only public projection. Never include participant aliases, credentials, answers,
-- submission IDs, email, IP, full timestamps of individual actions, or payment data.
create or replace function public.gm_public_snapshot_payload(p_campaign uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.campaigns%rowtype; r public.campaign_runs%rowtype;
 v_now timestamptz:=clock_timestamp();
 v_count bigint;v_points bigint;v_approved bigint;v_impact numeric;v_by_unit jsonb;v_groups jsonb;v_feed jsonb;v_missions jsonb;v_group_options jsonb;
begin
  select * into c from public.campaigns where id=p_campaign
    and status in ('FREE_ACTIVE','LIVE','ENDED');
  if not found then return null;end if;
  select * into r from public.campaign_runs where campaign_id=p_campaign
    order by created_at desc limit 1;
  if not found then return null;end if;
  select count(*) into v_count from public.participations where run_id=r.id;
  select coalesce(sum(amount),0),count(*) into v_points,v_approved
    from public.score_ledger where run_id=r.id;
  -- Never add hours, chapters and actions into one misleading 'impact' number.
  select coalesce(sum(amount),0) into v_impact from public.impact_ledger
    where run_id=r.id and c.goal_unit is not null and unit=c.goal_unit;
  select coalesce(jsonb_agg(jsonb_build_object('unit',t.unit,'amount',t.amount)
      order by t.unit),'[]'::jsonb) into v_by_unit
    from (select unit,sum(amount) amount from public.impact_ledger
      where run_id=r.id group by unit order by unit limit 25) t;
  select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'points',t.points)
    order by t.points desc,t.name),'[]'::jsonb) into v_groups
  from (
    select g.name,coalesce(sum(s.amount),0)::bigint points
    from public.campaign_groups g
    left join public.participant_profiles p on p.campaign_id=c.id and p.group_id=g.id
    left join public.score_ledger s on s.profile_id=p.id and s.run_id=r.id
    where g.campaign_id=c.id
    group by g.id,g.name order by points desc,g.name limit 40
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('kind','approved_task',
      'minute',t.event_minute,'mission',t.title) order by t.event_minute desc),'[]'::jsonb)
    into v_feed
  from (
    select date_trunc('minute',s.created_at) as event_minute,m.title
    from public.score_ledger s
    join public.submissions sub on sub.id=s.submission_id and sub.run_id=r.id
    join public.missions m on m.id=sub.mission_id and m.campaign_id=c.id
    where s.run_id=r.id and s.created_at<=v_now-interval '120 seconds'
    order by s.created_at desc limit 6
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,
    'impact_unit',impact_unit,'field_schema',field_schema,'verify_mode',verify_mode)
    order by created_at,id),'[]'::jsonb) into v_missions
    from (select id,title,impact_unit,field_schema,verify_mode,created_at
      from public.missions where campaign_id=c.id and is_active=true
      order by created_at,id limit 100) public_missions;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]'::jsonb)
    into v_group_options from public.campaign_groups where campaign_id=c.id;
  return jsonb_build_object(
    'version',1,'slug',c.slug,'generated_at',v_now,
    'campaign',jsonb_build_object('name',c.name,'status',
      case when v_now>=r.ends_at or c.status='ENDED' then 'ENDED'
           when v_now<r.starts_at then 'UPCOMING' else 'RUNNING' end,
      'goal',c.goal_amount,'goal_unit',c.goal_unit,'end_at',r.ends_at),
    'totals',jsonb_build_object('participants',v_count,'points',v_points,
       'approved_reports',v_approved,'goal_impact',v_impact,'by_unit',v_by_unit),
    'groups',v_groups,'feed',v_feed,
    'config',jsonb_build_object('campaign_id',c.id,'strategy',c.strategy,
      'run',case when v_now>=r.ends_at or c.status='ENDED' then null
        else jsonb_build_object('id',r.id,'starts_at',r.starts_at,
          'ends_at',r.ends_at,'mode',r.mode) end,
      'missions',v_missions,'group_options',v_group_options)
  );
end $$;

-- Must be called ONLY after successful Storage upload (or with p_success=false on error).
-- A stale worker cannot ack another worker's newer lease.
create or replace function public.gm_complete_public_snapshot(
 p_campaign uuid,p_claim uuid,p_success boolean,p_config_hash text
) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_rows integer;
begin
  if p_campaign is null or p_claim is null or p_success is null or
     (p_success and (p_config_hash is null or p_config_hash !~ '^[a-f0-9]{64}$')) then
    raise exception 'Invalid snapshot acknowledgment' using errcode='22023';end if;
  update public.gm_public_snapshot_jobs j
  set config_hash=case when p_success then p_config_hash else j.config_hash end,
      published_at=case when p_success then clock_timestamp() else j.published_at end,
      next_due_at=case when p_success then clock_timestamp()+interval '90 seconds'
        else clock_timestamp()+make_interval(secs=>least(300,10*power(2,least(j.failures,5)))::integer) end,
      failures=case when p_success then 0 else least(100000,j.failures+1) end,
      leased_until=null,claim_token=null,updated_at=clock_timestamp()
  where j.campaign_id=p_campaign and j.claim_token=p_claim
    and j.leased_until>clock_timestamp();
  get diagnostics v_rows=row_count;
  return v_rows=1;
end $$;

-- Public bucket: only sanitized JSON objects are ever published. No client write policy.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('givemitz-public-snapshots','givemitz-public-snapshots',true,131072,array['application/json'])
on conflict(id) do nothing;
do $$ begin
  if exists (select 1 from storage.buckets b where b.id='givemitz-public-snapshots'
    and (b.public is distinct from true or b.file_size_limit is distinct from 131072)) then
    raise exception 'Snapshot bucket exists with incompatible security settings';
  end if;
end $$;

revoke all on function public.gm_register_snapshot_job() from public,anon,authenticated;
revoke all on function public.gm_claim_public_snapshots(integer) from public,anon,authenticated;
revoke all on function public.gm_public_snapshot_payload(uuid) from public,anon,authenticated;
revoke all on function public.gm_complete_public_snapshot(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.gm_register_snapshot_job() to service_role;
grant execute on function public.gm_claim_public_snapshots(integer) to service_role;
grant execute on function public.gm_public_snapshot_payload(uuid) to service_role;
grant execute on function public.gm_complete_public_snapshot(uuid,uuid,boolean,text) to service_role;
