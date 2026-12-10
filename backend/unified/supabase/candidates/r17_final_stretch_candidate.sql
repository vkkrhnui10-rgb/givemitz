-- R17 candidate only. Apply after exact PG17 acceptance; no network or Cron activation.
BEGIN;
CREATE FUNCTION public.gm_r17_final_window(t timestamptz, starts timestamptz, ends timestamptz, campaign_status text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT campaign_status IN ('FREE_ACTIVE','LIVE') AND starts<=t AND ends>t AND ends<=t+interval '20 minutes';
$$;
CREATE FUNCTION public.gm_r17_snapshot_due_at(t timestamptz, starts timestamptz, ends timestamptz,
 campaign_status text, published timestamptz, next_due timestamptz, updated timestamptz, failures integer)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE
  -- Never defeat backoff or leases. Explicit invalidation keeps its earlier due time.
  WHEN failures<>0 OR published IS NULL THEN next_due
  WHEN ends<=t AND published<ends THEN least(next_due,ends)
  WHEN public.gm_r17_final_window(t,starts,ends,campaign_status) THEN
    least(next_due,greatest(updated,published)+CASE WHEN ends<=t+interval '2 minutes' THEN interval '15 seconds' ELSE interval '30 seconds' END)
  ELSE next_due END;
$$;
REVOKE ALL ON FUNCTION public.gm_r17_final_window(timestamptz,timestamptz,timestamptz,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r17_snapshot_due_at(timestamptz,timestamptz,timestamptz,text,timestamptz,timestamptz,timestamptz,integer) FROM PUBLIC,anon,authenticated;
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
      select r.id,r.starts_at,r.ends_at from public.campaign_runs r
      where r.campaign_id=c.id order by r.created_at desc limit 1
    ) r on true
    where c.status in ('FREE_ACTIVE','LIVE','ENDED')
      and r.ends_at >= clock_timestamp()-interval '3 days'
      and public.gm_r17_snapshot_due_at(statement_timestamp(),r.starts_at,r.ends_at,c.status::text,j.published_at,j.next_due_at,j.updated_at,j.failures) <= statement_timestamp()
      and (j.leased_until is null or j.leased_until < clock_timestamp())
      and (j.published_at is null
        -- Idle heartbeat at most every 15 minutes. New committed writes trigger
        -- the next due job (90 sec) without per-viewer RPCs.
        or public.gm_r17_final_window(statement_timestamp(),r.starts_at,r.ends_at,c.status::text)
        or (r.ends_at>clock_timestamp() and j.published_at<clock_timestamp()-interval '15 minutes')
        or exists (select 1 from public.gm_effective_score_ledger s
                   where s.run_id=r.id and s.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.participations p
                   where p.run_id=r.id and p.created_at>j.published_at-interval '5 minutes')
        or exists (select 1 from public.audit_events a
                   where a.campaign_id=c.id and a.created_at>j.published_at-interval '5 minutes')
        or (r.ends_at<=clock_timestamp() and j.published_at<r.ends_at))
    order by public.gm_r17_snapshot_due_at(statement_timestamp(),r.starts_at,r.ends_at,c.status::text,j.published_at,j.next_due_at,j.updated_at,j.failures),j.campaign_id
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

REVOKE ALL ON FUNCTION public.gm_claim_public_snapshots(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_claim_public_snapshots(integer) TO service_role;
COMMIT;
