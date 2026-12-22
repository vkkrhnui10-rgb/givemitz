-- R97 CANDIDATE (finish 4, part ב). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- The participant's "you have X tickets, Y% chance" screen (gm_r78_my_tickets) rebuilt the WHOLE final pool on every view: in the
-- load report (docs/LOAD_REPORT.md, 1,000,000 weights in 60,000 rows) that was p50 2.1 s per view, about 9 views a second on 4 cores.
-- Now:
--  * the participant's own final tickets come from gm_r97_entries_for(campaign, run, profile): the R88 capped pool for ONE person.
--    Every cap in R88 is per person (task tickets per person per day, all tickets per person per run), so one person's rows are the
--    same with or without everybody else; tests/r97_test.sql compares it with gm_r37_raffle_entries for every person;
--  * the size of the whole pool (for the %) comes from gm_r97_pool(campaign, run): stored per run in gm_r97_pool_cache and rebuilt
--    at most once a minute, by one request at a time (the others keep showing the previous number meanwhile), and at once when the
--    approved rules change what the final pool counts (the R37 gate, gm_r37_task_final);
--  * three run-wide sums that R88 left unused (all_b, all_t, all_m) are no longer computed.
-- What changes for the participant: the % may lag by up to one minute (the answer adds pool_at, when the pool was counted; the
-- shown pool is never smaller than the person's own tickets). Their own ticket numbers are always current.
-- What does NOT change: the draw. gm_r37_raffle_entries, gm_raffle_pick_entry, gm_r36_final_draw and the daily draws are untouched;
-- the cache is read only by gm_r78_my_tickets. gm_r78_my_tickets keeps its arguments and answer keys; it becomes VOLATILE because it
-- may write the cache (the edge calls it with rpc, a POST).
-- Guard: gm_r37_raffle_entries and gm_r78_my_tickets are exactly their R88 bodies (md5 of prosrc); R97 not applied yet.
BEGIN;
DO $guard$ DECLARE want jsonb:='{
  "public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])":"f116d8d14af1f480a3b2f0f9b1b81eed",
  "public.gm_r78_my_tickets(uuid,uuid,uuid,text)":"d2fdf14063f59dd9f70323c1e06bd799"}'; k text;
BEGIN
 IF to_regclass('public.gm_r97_pool_cache') IS NOT NULL THEN RAISE EXCEPTION 'R97_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r88_ticket_caps()') IS NULL THEN RAISE EXCEPTION 'R97_VERSION_DRIFT: R88 missing' USING errcode='55000'; END IF;
 FOR k IN SELECT jsonb_object_keys(want) LOOP
  IF to_regprocedure(k) IS NULL THEN RAISE EXCEPTION 'R97_VERSION_DRIFT: % missing', k USING errcode='55000'; END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(k))<>want->>k THEN RAISE EXCEPTION 'R97_VERSION_DRIFT: % changed', k USING errcode='55000'; END IF;
 END LOOP;
END $guard$;

-- one row per run: the size of the final pool and when it was counted
CREATE TABLE public.gm_r97_pool_cache(
 run_id uuid PRIMARY KEY REFERENCES public.campaign_runs(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 pool bigint NOT NULL CHECK(pool>=0),
 counts_in_final boolean NOT NULL,   -- the R37 gate when it was counted: a change of the approved rules counts again at once
 computed_at timestamptz NOT NULL
);
ALTER TABLE public.gm_r97_pool_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r97_pool_cache FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_r97_pool_cache TO service_role;

-- The R88 final pool for one person: the body of gm_r37_raffle_entries with p_day NULL and no exclusions, plus "this person only" in
-- each source. The caps are windows PARTITIONed BY profile_id, so the person's weights are the same as in the whole pool.
CREATE FUNCTION public.gm_r97_entries_for(p_campaign uuid,p_run uuid,p_profile uuid)
RETURNS TABLE(entry_id uuid,profile_id uuid,entry_kind text,entry_day date,weight bigint)
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH caps AS (SELECT (public.gm_r88_ticket_caps()->>'task_per_day')::bigint AS day_cap, (public.gm_r88_ticket_caps()->>'per_run')::bigint AS run_cap,
   coalesce(nullif((SELECT ca.timezone FROM public.campaigns ca WHERE ca.id=p_campaign),''),'Asia/Jerusalem') AS tz),
 bonus AS (
  SELECT t.id,t.profile_id,'BONUS'::text AS kind,t.campaign_day AS day,1::bigint AS w,t.claimed_at AS at
  FROM public.gm_daily_surprise_claims t
  WHERE t.campaign_id=p_campaign AND t.run_id=p_run AND t.profile_id=p_profile),
 task_raw AS (
  SELECT l.id,l.profile_id,l.amount,l.created_at,(l.created_at AT TIME ZONE (SELECT tz FROM caps))::date AS d
  FROM public.reward_ledger l
  JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
  WHERE public.gm_r37_task_final(p_campaign)
   AND l.campaign_id=p_campaign AND l.run_id=p_run AND l.profile_id=p_profile AND l.amount>0 AND s.status='APPROVED'),
 task AS (
  SELECT x.id,x.profile_id,'TASK'::text AS kind,NULL::date AS day,
   least(x.amount,greatest(0,(SELECT day_cap FROM caps)-(x.upto-x.amount))) AS w,x.created_at AS at
  FROM (SELECT r.*,sum(r.amount) OVER (PARTITION BY r.profile_id,r.d ORDER BY r.created_at,r.id ROWS UNBOUNDED PRECEDING) AS upto FROM task_raw r) x),
 grants AS (
  SELECT g.id,g.profile_id,'GRANT'::text AS kind,NULL::date AS day,g.tickets::bigint AS w,g.created_at AS at
  FROM public.gm_r78_ticket_grants g
  WHERE public.gm_r37_task_final(p_campaign)
   AND g.campaign_id=p_campaign AND g.run_id=p_run AND g.profile_id=p_profile),
 allx AS (SELECT * FROM bonus UNION ALL SELECT * FROM task WHERE w>0 UNION ALL SELECT * FROM grants),
 capped AS (
  SELECT a.id,a.profile_id,a.kind,a.day,
   least(a.w,greatest(0,(SELECT run_cap FROM caps)-(a.upto-a.w))) AS w
  FROM (SELECT y.*,sum(y.w) OVER (PARTITION BY y.profile_id ORDER BY y.at,y.kind,y.id ROWS UNBOUNDED PRECEDING) AS upto FROM allx y) a)
 SELECT c.id,c.profile_id,c.kind,c.day,c.w FROM capped c WHERE c.w>0;
$$;

-- The size of the final pool of a run, at most a minute old. One request rebuilds it at a time; while it does, the others get the
-- previous number (or, when there is none yet, wait for it).
CREATE FUNCTION public.gm_r97_pool(p_campaign uuid,p_run uuid,OUT pool bigint,OUT computed_at timestamptz)
LANGUAGE plpgsql VOLATILE SET search_path='' AS $f$
DECLARE k public.gm_r97_pool_cache%ROWTYPE; v_max_age constant interval:='60 seconds'; v_final boolean:=public.gm_r37_task_final(p_campaign);
BEGIN
 SELECT * INTO k FROM public.gm_r97_pool_cache WHERE run_id=p_run AND campaign_id=p_campaign AND counts_in_final=v_final;
 IF FOUND AND k.computed_at>clock_timestamp()-v_max_age THEN pool:=k.pool; computed_at:=k.computed_at; RETURN; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended(p_run::text,97)) THEN
  IF FOUND THEN pool:=k.pool; computed_at:=k.computed_at; RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_run::text,97));
 END IF;
 -- holding the lock: another request may have just rebuilt it
 SELECT * INTO k FROM public.gm_r97_pool_cache WHERE run_id=p_run AND campaign_id=p_campaign AND counts_in_final=v_final;
 IF FOUND AND k.computed_at>clock_timestamp()-v_max_age THEN pool:=k.pool; computed_at:=k.computed_at; RETURN; END IF;
 SELECT coalesce(sum(e.weight),0) INTO pool FROM public.gm_r37_raffle_entries(p_campaign,p_run,NULL,ARRAY[]::uuid[]) e;
 computed_at:=clock_timestamp();
 INSERT INTO public.gm_r97_pool_cache(run_id,campaign_id,pool,counts_in_final,computed_at) VALUES(p_run,p_campaign,pool,v_final,computed_at)
  ON CONFLICT(run_id) DO UPDATE SET pool=EXCLUDED.pool,counts_in_final=EXCLUDED.counts_in_final,computed_at=EXCLUDED.computed_at;
END $f$;

CREATE OR REPLACE FUNCTION public.gm_r78_my_tickets(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; v_final boolean; b int; t bigint; m int; mine bigint; pool bigint; pool_at timestamptz; reasons jsonb;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.profile_credentials pc
  JOIN public.participant_profiles pp ON pp.id=pc.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
  JOIN public.participations pa ON pa.run_id=p_run AND pa.profile_id=pp.id
  JOIN public.campaign_runs r ON r.id=p_run AND r.campaign_id=p_campaign
  JOIN public.campaigns ca ON ca.id=pp.campaign_id
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now() LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 v_final:=public.gm_r37_task_final(p_campaign);
 SELECT count(*)::int INTO b FROM public.gm_daily_surprise_claims WHERE run_id=p_run AND profile_id=p_profile;
 SELECT coalesce(sum(l.amount),0) INTO t FROM public.reward_ledger l
  JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
  WHERE l.run_id=p_run AND l.profile_id=p_profile AND l.amount>0 AND s.status='APPROVED';
 SELECT coalesce(sum(tickets),0)::int INTO m FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile;
 SELECT coalesce(jsonb_agg(jsonb_build_object('tickets',x.tickets,'reason',x.reason,'at',x.created_at) ORDER BY x.created_at DESC),'[]') INTO reasons
  FROM (SELECT tickets,reason,created_at FROM public.gm_r78_ticket_grants WHERE run_id=p_run AND profile_id=p_profile ORDER BY created_at DESC LIMIT 20) x;
 -- R97: the person's own final tickets now (the R88 capped pool, this person only), the pool's size at most a minute old
 SELECT coalesce(sum(e.weight),0) INTO mine FROM public.gm_r97_entries_for(p_campaign,p_run,p_profile) e;
 SELECT x.pool,x.computed_at INTO pool,pool_at FROM public.gm_r97_pool(p_campaign,p_run) x;
 pool:=greatest(pool,mine);
 RETURN jsonb_build_object('daily',b,'tasks',t,'manager',m,'total',b+t+m,'counts_in_final',v_final,
  'final_tickets',mine,'final_pool',pool,'chance_pct',CASE WHEN pool>0 THEN round(100.0*mine/pool,1) ELSE 0 END,'grants',reasons,'pool_at',pool_at);
END $f$;

REVOKE ALL ON FUNCTION public.gm_r97_entries_for(uuid,uuid,uuid),public.gm_r97_pool(uuid,uuid),public.gm_r78_my_tickets(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r97_entries_for(uuid,uuid,uuid),public.gm_r97_pool(uuid,uuid),public.gm_r78_my_tickets(uuid,uuid,uuid,text) TO service_role;
COMMIT;
