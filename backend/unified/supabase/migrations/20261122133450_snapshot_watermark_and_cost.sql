-- GiveMitz S17 | Forward-only snapshot correctness + cost efficiency.
-- A publish watermark MUST be the DB projection generation time, not the
-- HTTP upload completion time: ledger writes can commit during an upload.
-- A subsequent job must therefore observe all writes newer than the projection.
-- Preserve the bounded 5-minute lookback: a transaction might START before
-- projection but COMMIT afterward, and created_at uses transaction now().
-- This may cause extra DB checks, which is safer than losing real activity.
-- Idle campaigns publish at most once per 15 minutes instead of every 5.
-- Requires PG17 staging and real scheduler verification before deployment.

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
        -- Idle heartbeat at most every 15 minutes. New committed writes trigger
        -- the next due job (90 sec) without per-viewer RPCs.
        or (r.ends_at>clock_timestamp() and j.published_at<clock_timestamp()-interval '15 minutes')
        or exists (select 1 from public.score_ledger s
                   where s.run_id=r.id and s.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.participations p
                   where p.run_id=r.id and p.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.audit_events a
                   where a.campaign_id=c.id and a.created_at>j.published_at-interval '5 minutes')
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

create or replace function public.gm_complete_public_snapshot(
 p_campaign uuid,p_claim uuid,p_success boolean,p_config_hash text,p_generated_at timestamptz
) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_rows integer;
begin
  if p_campaign is null or p_claim is null or p_success is null or
     (p_success and (p_config_hash is null or p_config_hash !~ '^[a-f0-9]{64}$'
      or p_generated_at is null or p_generated_at>clock_timestamp()+interval '5 seconds'
      or p_generated_at<clock_timestamp()-interval '5 minutes')) then
    raise exception 'Invalid snapshot acknowledgment' using errcode='22023';end if;
  update public.gm_public_snapshot_jobs j
  set config_hash=case when p_success then p_config_hash else j.config_hash end,
      published_at=case when p_success then p_generated_at else j.published_at end,
      next_due_at=case when p_success then clock_timestamp()+interval '90 seconds'
        else clock_timestamp()+make_interval(secs=>least(300,10*power(2,least(j.failures,5)))::integer) end,
      failures=case when p_success then 0 else least(100000,j.failures+1) end,
      leased_until=null,claim_token=null,updated_at=clock_timestamp()
  where j.campaign_id=p_campaign and j.claim_token=p_claim
    and j.leased_until>clock_timestamp();
  get diagnostics v_rows=row_count;
  return v_rows=1;
end $$;

-- No stale 4-argument acknowledgment can mark a newer snapshot as current.
drop function if exists public.gm_complete_public_snapshot(uuid,uuid,boolean,text);
revoke all on function public.gm_claim_public_snapshots(integer) from public,anon,authenticated;
revoke all on function public.gm_complete_public_snapshot(uuid,uuid,boolean,text,timestamptz) from public,anon,authenticated;
grant execute on function public.gm_claim_public_snapshots(integer) to service_role;
grant execute on function public.gm_complete_public_snapshot(uuid,uuid,boolean,text,timestamptz) to service_role;
