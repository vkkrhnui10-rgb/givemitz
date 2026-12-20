-- R88 CANDIDATE (M7 in docs/FINISH_REPORT.md). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- Raffle tickets get caps, and the final draw no longer stops at a big pool:
--  * task tickets (reward_ledger rows of approved reports) count at most 100 per participant per campaign day (campaign time zone),
--    in the order they were earned; the rest of that day's task tickets do not enter the final pool;
--  * all final-pool tickets of one participant (daily bonus + task + manager grants) count at most 3,000 per run, oldest first;
--  * the caps live in gm_r88_ticket_caps() (one place) and only shape the FINAL pool (p_day IS NULL). A daily draw is unchanged;
--  * gm_raffle_pick_entry keeps its weighted pick (one row per source record, never one row per ticket) and its unbiased 64-bit
--    sample; the 500,000-ticket stop becomes the integer limit of its answer (2,147,483,647). A pool of millions draws normally;
--  * the participant's "final tickets / pool / chance" (gm_r78_my_tickets) now reads the same capped pool the draw uses.
-- Drift guard: the three changed functions must be exactly their R37/R78 bodies (md5 of prosrc); a second run is refused.
BEGIN;
DO $guard$ DECLARE want jsonb:='{
  "public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])":"d103613e3eb6cca412a93b44373ed7b6",
  "public.gm_raffle_pick_entry(uuid,uuid,date,uuid[])":"c4608df6808e8063646a59f042d82327",
  "public.gm_r78_my_tickets(uuid,uuid,uuid,text)":"08eb9a610c0f124e48375d9b8f5063cd"}'; k text;
BEGIN
 IF to_regprocedure('public.gm_r88_ticket_caps()') IS NOT NULL THEN RAISE EXCEPTION 'R88_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 FOR k IN SELECT jsonb_object_keys(want) LOOP
  IF to_regprocedure(k) IS NULL THEN RAISE EXCEPTION 'R88_VERSION_DRIFT: % missing', k USING errcode='55000'; END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(k))<>want->>k THEN RAISE EXCEPTION 'R88_VERSION_DRIFT: % changed', k USING errcode='55000'; END IF;
 END LOOP;
END $guard$;

CREATE FUNCTION public.gm_r88_ticket_caps() RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT '{"task_per_day":100,"per_run":3000}'::jsonb $f$;
REVOKE ALL ON FUNCTION public.gm_r88_ticket_caps() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r88_ticket_caps() TO service_role;

-- Same rows and columns as R78 (BONUS, TASK, GRANT; one weighted row per source record). In the final pool (p_day IS NULL) a TASK row
-- weighs only what is left of its owner's daily task cap, and every row only what is left of its owner's run cap; rows left at 0 drop out.
CREATE OR REPLACE FUNCTION public.gm_r37_raffle_entries(p_campaign uuid,p_run uuid,p_day date,p_excluded uuid[])
RETURNS TABLE(entry_id uuid,profile_id uuid,entry_kind text,entry_day date,weight bigint)
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH caps AS (SELECT (public.gm_r88_ticket_caps()->>'task_per_day')::bigint AS day_cap, (public.gm_r88_ticket_caps()->>'per_run')::bigint AS run_cap,
   coalesce(nullif((SELECT ca.timezone FROM public.campaigns ca WHERE ca.id=p_campaign),''),'Asia/Jerusalem') AS tz),
 bonus AS (
  SELECT t.id,t.profile_id,'BONUS'::text AS kind,t.campaign_day AS day,1::bigint AS w,t.claimed_at AS at
  FROM public.gm_daily_surprise_claims t
  WHERE t.campaign_id=p_campaign AND t.run_id=p_run AND (p_day IS NULL OR t.campaign_day=p_day)
   AND NOT(t.profile_id=ANY(p_excluded))),
 task_raw AS (
  SELECT l.id,l.profile_id,l.amount,l.created_at,(l.created_at AT TIME ZONE (SELECT tz FROM caps))::date AS d
  FROM public.reward_ledger l
  JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.run_id=l.run_id AND s.profile_id=l.profile_id
  WHERE p_day IS NULL AND public.gm_r37_task_final(p_campaign)
   AND l.campaign_id=p_campaign AND l.run_id=p_run AND l.amount>0 AND s.status='APPROVED'
   AND NOT(l.profile_id=ANY(p_excluded))),
 task AS (
  SELECT x.id,x.profile_id,'TASK'::text AS kind,NULL::date AS day,
   least(x.amount,greatest(0,(SELECT day_cap FROM caps)-(x.upto-x.amount))) AS w,x.created_at AS at
  FROM (SELECT r.*,sum(r.amount) OVER (PARTITION BY r.profile_id,r.d ORDER BY r.created_at,r.id ROWS UNBOUNDED PRECEDING) AS upto FROM task_raw r) x),
 grants AS (
  SELECT g.id,g.profile_id,'GRANT'::text AS kind,NULL::date AS day,g.tickets::bigint AS w,g.created_at AS at
  FROM public.gm_r78_ticket_grants g
  WHERE p_day IS NULL AND public.gm_r37_task_final(p_campaign)
   AND g.campaign_id=p_campaign AND g.run_id=p_run
   AND NOT(g.profile_id=ANY(p_excluded))),
 allx AS (SELECT * FROM bonus UNION ALL SELECT * FROM task WHERE w>0 UNION ALL SELECT * FROM grants),
 capped AS (
  SELECT a.id,a.profile_id,a.kind,a.day,
   CASE WHEN p_day IS NOT NULL THEN a.w ELSE least(a.w,greatest(0,(SELECT run_cap FROM caps)-(a.upto-a.w))) END AS w
  FROM (SELECT y.*,sum(y.w) OVER (PARTITION BY y.profile_id ORDER BY y.at,y.kind,y.id ROWS UNBOUNDED PRECEDING) AS upto FROM allx y) a)
 SELECT c.id,c.profile_id,c.kind,c.day,c.w FROM capped c WHERE c.w>0;
$$;

DO $$ DECLARE s text; t text; BEGIN
 -- the draw: the old 500,000 stop becomes the integer limit of eligible_tickets/selected_index (the caps keep real pools far below it)
 s:=pg_get_functiondef('public.gm_raffle_pick_entry(uuid,uuid,date,uuid[])'::regprocedure);
 t:=replace(s,' IF n>500000 THEN RAISE EXCEPTION ''Too many tickets'' USING errcode=''23514'';END IF;',' IF n>2147483647 THEN RAISE EXCEPTION ''Too many tickets'' USING errcode=''23514'';END IF;');
 IF t=s THEN RAISE EXCEPTION 'R88_VERSION_DRIFT: pick limit not found' USING errcode='55000'; END IF;
 EXECUTE t;
 -- the participant's odds: the same capped pool the draw uses
 s:=pg_get_functiondef('public.gm_r78_my_tickets(uuid,uuid,uuid,text)'::regprocedure);
 t:=replace(s,' mine:=b+CASE WHEN v_final THEN t+m ELSE 0 END;'||chr(10)||' pool:=all_b+CASE WHEN v_final THEN all_t+all_m ELSE 0 END;',
  ' SELECT coalesce(sum(e.weight) FILTER (WHERE e.profile_id=p_profile),0),coalesce(sum(e.weight),0) INTO mine,pool'||chr(10)||
  '  FROM public.gm_r37_raffle_entries(p_campaign,p_run,NULL,ARRAY[]::uuid[]) e;');
 IF t=s THEN RAISE EXCEPTION 'R88_VERSION_DRIFT: my_tickets pool lines not found' USING errcode='55000'; END IF;
 EXECUTE t;
END $$;
COMMIT;
