-- GiveMitz S15: owner-authorized irreversible cancellation + eventual public CDN takedown.
-- Deploy ONLY after 0001..0007 on a disposable staging database; back up first.
-- Important: public CDN/proxy caches are not cryptographically revocable. This is a
-- bounded repeated deletion sweep; do not promise instantaneous remote-cache erasure.

alter table public.campaigns
  add column if not exists public_revoked_at timestamptz;
alter table public.campaigns
  add constraint gm_public_revocation_requires_cancellation
  check(public_revoked_at is null or status='CANCELLED');

alter table public.gm_public_snapshot_jobs
  add column if not exists revocation_completed_at timestamptz;

-- Trusted service role ONLY. Caller identity was verified at the Edge with getUser().
-- Cancellation is irreversible in V1. Admin results remain in the private tables.
create or replace function public.gm_cancel_public_campaign(
  p_owner uuid,p_campaign uuid
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_cam public.campaigns%rowtype;v_now timestamptz:=clock_timestamp();
begin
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

-- Claims retired public objects without touching participant/score hot rows.
-- Repeated sweeps mitigate an older publisher uploading just after cancellation.
create or replace function public.gm_claim_public_revocations(p_limit integer default 10)
returns table(campaign_id uuid,claim_token uuid,slug text)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_limit is null or p_limit not between 1 and 20 then
    raise exception 'Invalid purge batch size' using errcode='22023';
  end if;
  return query
  with picked as (
    select j.campaign_id
    from public.gm_public_snapshot_jobs j
    join public.campaigns c on c.id=j.campaign_id
    where c.status='CANCELLED' and c.public_revoked_at is not null
      and (j.revocation_completed_at is null
           or c.public_revoked_at > clock_timestamp()-interval '15 minutes')
      and j.next_due_at<=clock_timestamp()
      and (j.leased_until is null or j.leased_until<clock_timestamp())
    order by j.next_due_at,j.campaign_id
    limit p_limit for update of j skip locked
  ), claimed as (
    update public.gm_public_snapshot_jobs j
      set claim_token=gen_random_uuid(),
          leased_until=clock_timestamp()+interval '120 seconds',updated_at=clock_timestamp()
    from picked p where j.campaign_id=p.campaign_id
    returning j.campaign_id,j.claim_token
  )
  select q.campaign_id,q.claim_token,c.slug from claimed q
    join public.campaigns c on c.id=q.campaign_id;
end $$;

create or replace function public.gm_complete_public_revocation(
  p_campaign uuid,p_claim uuid,p_success boolean
) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_rows integer;
begin
  if p_campaign is null or p_claim is null or p_success is null then
    raise exception 'Invalid purge acknowledgment' using errcode='22023';
  end if;
  update public.gm_public_snapshot_jobs j
    set revocation_completed_at=case when p_success then clock_timestamp()
      else j.revocation_completed_at end,
        -- 90s sweeps during grace window; 10..300s exponential retry on errors.
        next_due_at=case when p_success then clock_timestamp()+interval '90 seconds'
          else clock_timestamp()+make_interval(secs=>least(300,10*power(2,least(j.failures,5)))::integer) end,
        failures=case when p_success then 0 else least(100000,j.failures+1) end,
        config_hash=case when p_success then null else j.config_hash end,
        claim_token=null,leased_until=null,updated_at=clock_timestamp()
  where j.campaign_id=p_campaign and j.claim_token=p_claim
    and j.leased_until>clock_timestamp()
    and exists(select 1 from public.campaigns c where c.id=p_campaign
      and c.status='CANCELLED' and c.public_revoked_at is not null);
  get diagnostics v_rows=row_count;
  return v_rows=1;
end $$;

revoke all on function public.gm_cancel_public_campaign(uuid,uuid) from public,anon,authenticated;
revoke all on function public.gm_claim_public_revocations(integer) from public,anon,authenticated;
revoke all on function public.gm_complete_public_revocation(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.gm_cancel_public_campaign(uuid,uuid) to service_role;
grant execute on function public.gm_claim_public_revocations(integer) to service_role;
grant execute on function public.gm_complete_public_revocation(uuid,uuid,boolean) to service_role;
