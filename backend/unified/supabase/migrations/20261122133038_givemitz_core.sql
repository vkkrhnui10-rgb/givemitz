-- GiveMitz Lovable Cloud candidate migration v0.8 (NOT APPLIED, PG integration tests pending).
-- Correctness objectives: tenant isolation, append-only reward ledgers, server-authoritative pricing,
-- idempotent atomic approval, no default public access to private data.
-- MUST be run on a disposable Lovable Cloud development project first; NO production claims.
create extension if not exists pgcrypto;

create table if not exists public.organizations (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null unique references auth.users(id) on delete restrict,
 display_name text not null default 'הארגון שלי' check (char_length(display_name) between 1 and 120),
 verified_at timestamptz,
 trial_used_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.campaigns (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 slug text not null unique check (slug ~ '^[a-z0-9-]{6,100}$'),
 name text not null check (char_length(name) between 3 and 100),
 org_kind text not null check(org_kind in ('youth','school','community','nonprofit','other')),
 strategy text not null default 'together' check(strategy in ('together','competition','both')),
 groups_label text not null default 'קבוצות' check(char_length(groups_label)<=80),
 goal_unit text,
 goal_amount numeric(14,2) check(goal_amount>0),
 timezone text not null default 'Asia/Jerusalem',
 start_mode text not null default 'today' check(start_mode in ('today','tomorrow','date')),
 requested_start_date date,
 duration_days smallint check(duration_days between 1 and 365),
 status text not null default 'DRAFT' check(status in ('DRAFT','TRIAL','TRIAL_ENDED','PAID_READY','LIVE','ENDED','CANCELLED')),
 plan_code text check(plan_code in ('regular','extended','enterprise')),
 theme_key text not null default 'midnight' check(theme_key in ('midnight','mint','sunrise')),
 public_listing boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(id,organization_id)
);
create index if not exists idx_campaigns_org on public.campaigns(organization_id,created_at desc);
create index if not exists idx_campaigns_public on public.campaigns(status,created_at desc) where public_listing=true;
create table if not exists public.campaign_groups (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 80),
 created_at timestamptz not null default now(),
 unique(campaign_id,name), unique(id,campaign_id)
);
create table if not exists public.missions (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 title text not null check(char_length(title) between 1 and 120),
 activity_key text not null check(char_length(activity_key) between 1 and 50),
 version integer not null default 1 check(version>=1),
 impact_unit text not null default 'פעולות' check(char_length(impact_unit) between 1 and 60),
 step_size numeric(12,2) not null default 1 check(step_size>0),
 points_per_step integer not null default 0 check(points_per_step between 0 and 100000),
 entries_per_step integer not null default 0 check(entries_per_step between 0 and 100000),
 field_schema jsonb not null default '[{"id":"quantity","type":"number","required":true}]'::jsonb,
 verify_mode text not null default 'MANUAL' check(verify_mode in ('MANUAL','AUTO_TRUSTED')),
 is_active boolean not null default true,
 created_at timestamptz not null default now(),
 unique(id,campaign_id),
 check(jsonb_typeof(field_schema)='array')
);
create index if not exists idx_missions_campaign on public.missions(campaign_id,is_active);
create table if not exists public.campaign_runs (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 mode text not null check(mode in ('TRIAL','LIVE')),
 starts_at timestamptz not null default now(),
 ends_at timestamptz not null,
 participant_limit integer not null check(participant_limit between 1 and 10000000),
 status text not null default 'ACTIVE' check(status in ('ACTIVE','ENDED','CANCELLED')),
 created_at timestamptz not null default now(),
 unique(id,campaign_id),
 check(ends_at>starts_at)
);
create unique index if not exists one_active_run_per_campaign on public.campaign_runs(campaign_id) where status='ACTIVE';
create index if not exists idx_runs_campaign on public.campaign_runs(campaign_id,created_at desc);
create table if not exists public.participant_profiles (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 group_id uuid,
 alias text not null check(char_length(alias) between 1 and 50),
 archived_at timestamptz,
 created_at timestamptz not null default now(),
 unique(id,campaign_id),
 foreign key(group_id,campaign_id) references public.campaign_groups(id,campaign_id) on delete restrict
);
create index if not exists idx_profiles_campaign on public.participant_profiles(campaign_id);
create table if not exists public.profile_credentials (
 id uuid primary key default gen_random_uuid(),
 profile_id uuid not null references public.participant_profiles(id) on delete cascade,
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists idx_credentials_profile on public.profile_credentials(profile_id);
create table if not exists public.participations (
 run_id uuid not null references public.campaign_runs(id) on delete restrict,
 profile_id uuid not null references public.participant_profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 primary key(run_id,profile_id)
);
create table if not exists public.submissions (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 run_id uuid not null,
 mission_id uuid not null,
 profile_id uuid not null,
 client_request_id uuid not null,
 answers jsonb not null default '{}'::jsonb,
 rules_snapshot jsonb not null,
 quantity numeric(12,2) not null check(quantity>0 and quantity<=5000),
 status text not null default 'PENDING' check(status in ('PENDING','APPROVED','REJECTED')),
 decided_by uuid references auth.users(id),
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key(run_id,campaign_id) references public.campaign_runs(id,campaign_id) on delete restrict,
 foreign key(mission_id,campaign_id) references public.missions(id,campaign_id) on delete restrict,
 foreign key(profile_id,campaign_id) references public.participant_profiles(id,campaign_id) on delete restrict,
 unique(run_id,profile_id,client_request_id)
);
create index if not exists idx_submissions_pending on public.submissions(campaign_id,status,created_at desc,id desc);
create index if not exists idx_submissions_profile on public.submissions(profile_id,created_at desc);
create table if not exists public.impact_ledger (
 id uuid primary key default gen_random_uuid(),
 submission_id uuid not null unique references public.submissions(id) on delete restrict,
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 run_id uuid not null references public.campaign_runs(id) on delete restrict,
 profile_id uuid not null references public.participant_profiles(id) on delete restrict,
 unit text not null,
 amount numeric(14,2) not null check(amount>0),
 created_at timestamptz not null default now()
);
create table if not exists public.score_ledger (
 id uuid primary key default gen_random_uuid(),
 submission_id uuid not null unique references public.submissions(id) on delete restrict,
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 run_id uuid not null references public.campaign_runs(id) on delete restrict,
 profile_id uuid not null references public.participant_profiles(id) on delete restrict,
 amount bigint not null check(amount>=0),
 created_at timestamptz not null default now()
);
create table if not exists public.reward_ledger (
 id uuid primary key default gen_random_uuid(),
 submission_id uuid not null unique references public.submissions(id) on delete restrict,
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 run_id uuid not null references public.campaign_runs(id) on delete restrict,
 profile_id uuid not null references public.participant_profiles(id) on delete restrict,
 amount bigint not null check(amount>=0),
 created_at timestamptz not null default now()
);
create index if not exists idx_impact_run on public.impact_ledger(run_id,unit);
create index if not exists idx_score_run on public.score_ledger(run_id,profile_id);
create index if not exists idx_rewards_run on public.reward_ledger(run_id,profile_id);
create table if not exists public.audit_events (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 campaign_id uuid references public.campaigns(id) on delete restrict,
 actor_id uuid,
 action text not null,
 subject_id uuid,
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists idx_audit_campaign on public.audit_events(campaign_id,created_at desc);
create table if not exists public.payment_orders (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete restrict,
 plan_code text not null check(plan_code in ('regular','extended')),
 amount_agorot integer not null check(amount_agorot in (24900,34900,10000)),
 state text not null default 'PENDING' check(state in ('PENDING','VERIFIED','REFUNDED','CANCELLED')),
 provider_reference text unique,
 verified_at timestamptz,
 created_at timestamptz not null default now()
);

-- Browser access is denied. Only Edge Functions with the service role may use backend tables.
-- Never expose the service role or these service-only RPCs to the browser.
do $$ declare t text; begin
 foreach t in array array['organizations','campaigns','campaign_groups','missions','campaign_runs',
 'participant_profiles','profile_credentials','participations','submissions','impact_ledger',
 'score_ledger','reward_ledger','audit_events','payment_orders'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
 end loop;
end $$;

create or replace function public.reject_ledger_mutation() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin raise exception using errcode='42501', message='Ledger is append-only'; end $$;
do $$ declare t text;begin
 foreach t in array array['impact_ledger','score_ledger','reward_ledger'] loop
  execute format('drop trigger if exists %I on public.%I', 'immutable_'||t,t);
  execute format('create trigger %I before update or delete on public.%I for each row execute function public.reject_ledger_mutation()', 'immutable_'||t,t);
 end loop;
end $$;

-- Service-role-only RPC: one owner, many campaigns; all initial objects in a single transaction.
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
 if v_duration not between 1 and 365 then raise exception 'Invalid duration';end if;
 v_activities:=p_draft->'activities';
 if jsonb_typeof(v_activities)<>'array' or jsonb_array_length(v_activities) not between 1 and 12 then
  raise exception 'Invalid activities';end if;
 select id into v_org from public.organizations where owner_id=p_owner for update;
 if v_org is null then
  insert into public.organizations(owner_id) values(p_owner) returning id into v_org;
 end if;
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
    case v_activity when 'tehillim' then 'פרקים' when 'study' then 'דקות' when 'volunteer' then 'שעות' else 'פעולות' end,1,0,0);
 end loop;
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id)
 values(v_org,v_cid,p_owner,'campaign.created',v_cid);
 return v_cid;
end $$;

-- Trial can be started only after verified organizer status. No demo bypass in Cloud.
create or replace function public.gm_start_trial(p_owner uuid,p_campaign uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_org public.organizations%rowtype;v_cam public.campaigns%rowtype;v_run uuid;
begin
 select * into v_cam from public.campaigns where id=p_campaign for update;
 if not found then raise exception 'Campaign missing' using errcode='22023'; end if;
 select * into v_org from public.organizations where id=v_cam.organization_id for update;
 if v_org.owner_id is distinct from p_owner then raise exception 'Unauthorized' using errcode='42501'; end if;
 if v_org.verified_at is null then raise exception 'Organizer verification required' using errcode='42501';end if;
 if v_org.trial_used_at is not null then raise exception 'Organization has used trial';end if;
 if v_cam.status<>'DRAFT' then raise exception 'Trial requires DRAFT';end if;
 insert into public.campaign_runs(campaign_id,mode,ends_at,participant_limit)
 values(v_cam.id,'TRIAL',now()+interval '3 hours',20) returning id into v_run;
 update public.organizations set trial_used_at=now() where id=v_org.id;
 update public.campaigns set status='TRIAL',updated_at=now() where id=v_cam.id;
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id)
 values(v_org.id,p_campaign,p_owner,'trial.started',v_run);
 return v_run;
end $$;

-- Atomic participant quota check and server snapshot. p_credential_hash is a hash
-- computed by trusted Edge code from a cryptographically random device token.
create or replace function public.gm_submit(
 p_campaign uuid,p_run uuid,p_mission uuid,p_profile uuid,p_credential_hash text,
 p_client_request_id uuid,p_quantity numeric,p_answers jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.campaign_runs%rowtype;v_mission public.missions%rowtype;v_id uuid;v_profile public.participant_profiles%rowtype;v_count int;v_prior public.submissions%rowtype;
begin
 if p_quantity is null or p_quantity<=0 or p_quantity>5000 then raise exception 'Invalid quantity';end if;
 if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text)>8192 then raise exception 'Invalid report data';end if;
 select * into v_run from public.campaign_runs where id=p_run and campaign_id=p_campaign for update;
 if not found or v_run.status<>'ACTIVE' or now()<v_run.starts_at or now()>=v_run.ends_at then
  raise exception 'Campaign run not active' using errcode='22023';end if;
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
 select * into v_mission from public.missions where id=p_mission and campaign_id=p_campaign and is_active=true;
 if not found then raise exception 'Mission unavailable';end if;
 if not exists(select 1 from public.participations where run_id=p_run and profile_id=p_profile) then
   select count(*) into v_count from public.participations where run_id=p_run;
   if v_count>=v_run.participant_limit then raise exception 'Participant capacity full';end if;
   insert into public.participations(run_id,profile_id) values(p_run,p_profile);
 end if;
 insert into public.submissions(campaign_id,run_id,mission_id,profile_id,client_request_id,answers,quantity,rules_snapshot)
 values(p_campaign,p_run,p_mission,p_profile,p_client_request_id,p_answers,p_quantity,
 jsonb_build_object('version',v_mission.version,'impact_unit',v_mission.impact_unit,
  'step_size',v_mission.step_size,'points_per_step',v_mission.points_per_step,
  'entries_per_step',v_mission.entries_per_step,'verify_mode',v_mission.verify_mode)) returning id into v_id;
 return v_id;
end $$;

-- Exactly-once approval and three physical ledgers. All statements share one PG transaction.
create or replace function public.gm_approve(p_owner uuid,p_submission uuid)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare v_s public.submissions%rowtype;v_org uuid;v_step numeric;v_steps bigint;v_score bigint;v_entries bigint;
begin
 select * into v_s from public.submissions where id=p_submission for update;
 if not found then raise exception 'Submission missing';end if;
 select organization_id into v_org from public.campaigns where id=v_s.campaign_id;
 if not exists(select 1 from public.organizations where id=v_org and owner_id=p_owner) then
  raise exception 'Unauthorized' using errcode='42501';end if;
 if v_s.status='APPROVED' then return 'ALREADY_APPROVED';end if;
 if v_s.status<>'PENDING' then raise exception 'Submission not pending';end if;
 v_step:=(v_s.rules_snapshot->>'step_size')::numeric;
 if v_step<=0 then raise exception 'Invalid rule snapshot';end if;
 v_steps:=floor(v_s.quantity/v_step);
 v_score:=v_steps * (v_s.rules_snapshot->>'points_per_step')::bigint;
 v_entries:=v_steps * (v_s.rules_snapshot->>'entries_per_step')::bigint;
 if v_score<0 or v_score>100000000 or v_entries<0 or v_entries>100000000 then raise exception 'Invalid reward';end if;
 update public.submissions set status='APPROVED',decided_by=p_owner,decided_at=now() where id=v_s.id;
 insert into public.impact_ledger(submission_id,campaign_id,run_id,profile_id,unit,amount)
 values(v_s.id,v_s.campaign_id,v_s.run_id,v_s.profile_id,v_s.rules_snapshot->>'impact_unit',v_s.quantity);
 insert into public.score_ledger(submission_id,campaign_id,run_id,profile_id,amount)
 values(v_s.id,v_s.campaign_id,v_s.run_id,v_s.profile_id,v_score);
 insert into public.reward_ledger(submission_id,campaign_id,run_id,profile_id,amount)
 values(v_s.id,v_s.campaign_id,v_s.run_id,v_s.profile_id,v_entries);
 insert into public.audit_events(organization_id,campaign_id,actor_id,action,subject_id)
 values(v_org,v_s.campaign_id,p_owner,'submission.approved',v_s.id);
 return 'APPROVED';
end $$;

-- Restrict execution to privileged service. Client sessions cannot call these RPCs.
revoke all on function public.gm_create_campaign(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.gm_start_trial(uuid,uuid) from public,anon,authenticated;
revoke all on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) from public,anon,authenticated;
revoke all on function public.gm_approve(uuid,uuid) from public,anon,authenticated;
grant execute on function public.gm_create_campaign(uuid,jsonb) to service_role;
grant execute on function public.gm_start_trial(uuid,uuid) to service_role;
grant execute on function public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb) to service_role;
grant execute on function public.gm_approve(uuid,uuid) to service_role;

-- Privacy: public campaigns are read only through a curated Edge Function projection.
-- Checkout, live activation, owner verification, raffles, profile recovery and uploads
-- remain BLOCKED until their separate audited implementations are completed.
