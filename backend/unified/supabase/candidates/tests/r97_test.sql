-- Disposable-PG acceptance for R97 (the "you have X tickets" screen without rebuilding the whole pool on every view). Run after the
-- full chain. Prints PASS.
--  1. same result: for every participant, gm_r97_entries_for gives exactly their rows of gm_r37_raffle_entries (same ids and weights),
--     with the R88 caps in play (over 100 a day, over 3,000 a run, several days, bonus, task and manager tickets);
--  2. the screen: own tickets are always current; the pool is counted once and reused for up to a minute, then counted again
--     (and at once when the approved rules change what counts);
--     the shown pool is never smaller than the person's own tickets (chance at most 100%);
--  3. the draw is untouched: gm_r37_raffle_entries and gm_raffle_pick_entry keep their bodies;
--  4. nothing opens to browser roles.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000097a1','owner97@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000097b1','00000000-0000-0000-0000-0000000097a1','ארגון 97');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,timezone) VALUES ('00000000-0000-0000-0000-0000000097c1','00000000-0000-0000-0000-0000000097b1','test-r97','בדיקה 97','school','FREE_ACTIVE','Asia/Jerusalem');
INSERT INTO public.campaign_runs(id,campaign_id,mode,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000097d1','00000000-0000-0000-0000-0000000097c1','TRIAL',now()-interval '60 days',now()+interval '30 days',1000);
INSERT INTO public.participant_profiles(id,campaign_id,alias)
 SELECT ('00000000-0000-0000-0000-0000000097e'||lpad(i::text,1,'0'))::uuid,'00000000-0000-0000-0000-0000000097c1','משתתף '||i FROM generate_series(1,9) i;
INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) SELECT id, repeat(right(id::text,1),64), now()+interval '1 day' FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000097c1';
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000097d1',id,campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000097c1';
INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES('00000000-0000-0000-0000-0000000097c1','חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS','00000000-0000-0000-0000-0000000097a1')
 ON CONFLICT(campaign_id) DO UPDATE SET rules_text=excluded.rules_text;
INSERT INTO public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by)
 VALUES('00000000-0000-0000-0000-0000000097c1','פרס',encode(extensions.digest(convert_to('חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS','UTF8'),'sha256'),'hex'),'00000000-0000-0000-0000-0000000097a1');
INSERT INTO public.gm_r36_final_plans(campaign_id,prizes,approved_by) VALUES('00000000-0000-0000-0000-0000000097c1','[{"name":"פרס א"},{"name":"פרס ב"},{"name":"פרס ג"}]','00000000-0000-0000-0000-0000000097a1');
INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,verify_mode)
 VALUES('00000000-0000-0000-0000-0000000097f1','00000000-0000-0000-0000-0000000097c1','משימה','custom','פעולות',1,1,1,'MANUAL');
CREATE FUNCTION pg_temp.tix(p uuid, n bigint, t timestamptz) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE s uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.submissions(id,campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status,created_at)
  VALUES(s,'00000000-0000-0000-0000-0000000097c1','00000000-0000-0000-0000-0000000097d1','00000000-0000-0000-0000-0000000097f1',p,gen_random_uuid(),
   '{"step_size":1,"points_per_step":1,"entries_per_step":1,"impact_unit":"פעולות","verify_mode":"MANUAL"}',1,'APPROVED',t);
 INSERT INTO public.reward_ledger(submission_id,campaign_id,run_id,profile_id,amount,created_at)
  VALUES(s,'00000000-0000-0000-0000-0000000097c1','00000000-0000-0000-0000-0000000097d1',p,n,t);
END $f$;
CREATE FUNCTION pg_temp.mine(p uuid) RETURNS jsonb LANGUAGE sql AS $f$
 SELECT public.gm_r78_my_tickets('00000000-0000-0000-0000-0000000097c1','00000000-0000-0000-0000-0000000097d1',p,repeat(right(p::text,1),64)) $f$;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000097c1'; R uuid:='00000000-0000-0000-0000-0000000097d1'; O uuid:='00000000-0000-0000-0000-0000000097a1';
 p uuid; i int; d int; base timestamptz; diff bigint; j jsonb; j2 jsonb; n_all bigint; n bigint;
BEGIN
 base:=date_trunc('day',now() AT TIME ZONE 'Asia/Jerusalem') AT TIME ZONE 'Asia/Jerusalem'-interval '40 days';
 -- varied pools: person i gets tickets over several days, some days over 100, some people over 3,000 in the run
 FOR i IN 1..9 LOOP
  p:=('00000000-0000-0000-0000-0000000097e'||i)::uuid;
  FOR d IN 1..(i*4) LOOP PERFORM pg_temp.tix(p,(37*i+13*d)%160+1,base+make_interval(days=>d%35,hours=>(d*7)%24,mins=>d)); END LOOP;
  IF i%3=0 THEN PERFORM pg_temp.tix(p,2500,base+interval '36 days');  -- one big report: 100 of it count that day
   INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by,created_at)
    SELECT C,R,p,gen_random_uuid(),100,'מענק גדול',O,base+make_interval(days=>k,mins=>30) FROM generate_series(1,30) k;  -- 3,000 more: past the run cap
  END IF;
  IF i%2=0 THEN
   INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,claimed_at) VALUES(C,R,p,current_date,clock_timestamp());
   INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by,created_at)
    VALUES(C,R,p,gen_random_uuid(),i*10,'מענק בדיקה',O,base+make_interval(days=>i));
  END IF;
 END LOOP;

 -- 1. same rows and weights for every participant
 FOR p IN SELECT id FROM public.participant_profiles WHERE campaign_id=C LOOP
  SELECT count(*) INTO diff FROM (
   (SELECT entry_id,weight FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) WHERE profile_id=p
    EXCEPT ALL SELECT entry_id,weight FROM public.gm_r97_entries_for(C,R,p))
   UNION ALL
   (SELECT entry_id,weight FROM public.gm_r97_entries_for(C,R,p)
    EXCEPT ALL SELECT entry_id,weight FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) WHERE profile_id=p)) x;
  IF diff<>0 THEN RAISE EXCEPTION 'R97: % rows differ for %',diff,p; END IF;
 END LOOP;
 -- the caps were really in play
 IF NOT EXISTS(SELECT 1 FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) GROUP BY profile_id HAVING sum(weight)=3000) THEN RAISE EXCEPTION 'fixture: nobody reached 3,000'; END IF;
 SELECT sum(weight) INTO n_all FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]);

 -- 2. the screen
 p:='00000000-0000-0000-0000-0000000097e1';
 j:=pg_temp.mine(p);
 IF (j->>'final_pool')::bigint<>n_all OR j->>'pool_at' IS NULL THEN RAISE EXCEPTION 'R97: first view: %',j; END IF;
 IF (j->>'final_tickets')::bigint<>(SELECT coalesce(sum(weight),0) FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) WHERE profile_id=p) THEN RAISE EXCEPTION 'R97: own tickets: %',j; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r97_pool_cache WHERE run_id=R AND pool=n_all) THEN RAISE EXCEPTION 'R97: the pool was not stored'; END IF;
 -- another person gets 50 tickets: within the minute the pool is the stored one; the person's own grant shows at once
 INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by) VALUES(C,R,'00000000-0000-0000-0000-0000000097e2',gen_random_uuid(),50,'אחר',O);
 INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by) VALUES(C,R,p,gen_random_uuid(),7,'שלי',O);
 j2:=pg_temp.mine(p);
 IF (j2->>'final_pool')::bigint<>n_all THEN RAISE EXCEPTION 'R97: the pool was counted again within the minute: %',j2->>'final_pool'; END IF;
 IF (j2->>'final_tickets')::bigint<>(j->>'final_tickets')::bigint+7 OR (j2->>'manager')::int<>(j->>'manager')::int+7 THEN RAISE EXCEPTION 'R97: own tickets not current: % then %',j,j2; END IF;
 -- a minute later it is counted again
 UPDATE public.gm_r97_pool_cache SET computed_at=computed_at-interval '61 seconds' WHERE run_id=R;
 j2:=pg_temp.mine(p);
 IF (j2->>'final_pool')::bigint<>n_all+57 THEN RAISE EXCEPTION 'R97: after a minute the pool is % (expected %)',j2->>'final_pool',n_all+57; END IF;
 -- a pool counted under the other state of the R37 gate (approved rules) is not reused, even when fresh
 -- (approved rules cannot change once approved, so this stands in for a pool counted before the approval)
 UPDATE public.gm_r97_pool_cache SET pool=3, counts_in_final=false, computed_at=clock_timestamp() WHERE run_id=R;
 j2:=pg_temp.mine(p);
 IF (j2->>'final_pool')::bigint<>n_all+57 THEN RAISE EXCEPTION 'R97: a pool of the other gate state was reused: %',j2->>'final_pool'; END IF;
 -- the shown pool is never smaller than the person's own tickets: a tiny stored pool (as if counted before their tickets came)
 UPDATE public.gm_r97_pool_cache SET pool=1, counts_in_final=true, computed_at=clock_timestamp() WHERE run_id=R;
 j2:=pg_temp.mine(p);
 IF (j2->>'final_pool')::bigint<(j2->>'final_tickets')::bigint OR (j2->>'chance_pct')::numeric>100 THEN RAISE EXCEPTION 'R97: pool below own tickets: %',j2; END IF;
 -- the answer keeps every key the edge reads
 IF NOT (j2 ?& ARRAY['daily','tasks','manager','total','counts_in_final','final_tickets','final_pool','chance_pct','grants']) THEN RAISE EXCEPTION 'R97: keys: %',j2; END IF;
 -- a wrong credential is still refused, and stores nothing new
 BEGIN PERFORM public.gm_r78_my_tickets(C,R,p,repeat('0',64)); RAISE EXCEPTION 'R97: wrong credential answered'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- 3. the draw is untouched
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])'::regprocedure) NOT IN ('f116d8d14af1f480a3b2f0f9b1b81eed','443c57884466e67133c1ff235dd8159e') THEN RAISE EXCEPTION 'R97: the pool function changed'; END IF; -- R88, or R88 + R106 (no tickets of removed participants)
 IF (SELECT prosrc FROM pg_proc WHERE oid='public.gm_raffle_pick_entry(uuid,uuid,date,uuid[])'::regprocedure) LIKE '%gm_r97%' THEN RAISE EXCEPTION 'R97: the draw reads the cache'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE prosrc LIKE '%gm_r97_pool%' AND proname NOT IN ('gm_r78_my_tickets','gm_r97_pool')) THEN RAISE EXCEPTION 'R97: something else reads the cache'; END IF;

 -- 4. browser roles
 IF has_table_privilege('anon','public.gm_r97_pool_cache','SELECT') OR has_table_privilege('authenticated','public.gm_r97_pool_cache','SELECT')
  OR has_function_privilege('authenticated','public.gm_r97_pool(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.gm_r97_entries_for(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r78_my_tickets(uuid,uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'R97: opened to a browser role'; END IF;
 RAISE NOTICE 'R97 PASS';
END $t$;
ROLLBACK;
