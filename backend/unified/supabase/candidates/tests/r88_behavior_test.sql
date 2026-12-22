-- Behaviour test for R88 (raffle ticket caps in the final pool; applied on staging). Run after the full chain. Prints PASS.
-- Positive: exactly 100 task tickets in one day all count; a participant's odds (gm_r78_my_tickets) read the same capped pool.
-- Refused: the 101st task ticket of a day does not count, also when the day's tickets come from several reports (60 + 60 -> 100);
--   tickets beyond 3,000 in a run do not count, whatever their source (a manager grant after the cap counts 0).
-- Boundary: the day is the campaign's day: tickets one minute before and one minute after the campaign's midnight are two days
--   (100 + 100); exactly 3,000 in a run count; a daily draw (one day) is not capped by the final-pool rules.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-00000088b0a1','owner88b@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-00000088b0b1','00000000-0000-0000-0000-00000088b0a1','ארגון 88ב');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,timezone) VALUES ('00000000-0000-0000-0000-00000088b0c1','00000000-0000-0000-0000-00000088b0b1','test-r88b','בדיקה 88ב','school','FREE_ACTIVE','Asia/Jerusalem');
INSERT INTO public.campaign_runs(id,campaign_id,mode,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-00000088b0d1','00000000-0000-0000-0000-00000088b0c1','TRIAL',now()-interval '60 days',now()+interval '30 days',1000);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-00000088b0e1','00000000-0000-0000-0000-00000088b0c1','מאה'),
 ('00000000-0000-0000-0000-00000088b0e2','00000000-0000-0000-0000-00000088b0c1','מפוצל'),
 ('00000000-0000-0000-0000-00000088b0e3','00000000-0000-0000-0000-00000088b0c1','חצות'),
 ('00000000-0000-0000-0000-00000088b0e4','00000000-0000-0000-0000-00000088b0c1','שלושת אלפים');
INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) SELECT id, repeat(right(id::text,1),64), now()+interval '1 day' FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-00000088b0c1';
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-00000088b0d1',id,campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-00000088b0c1';
INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES('00000000-0000-0000-0000-00000088b0c1','חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS','00000000-0000-0000-0000-00000088b0a1')
 ON CONFLICT(campaign_id) DO UPDATE SET rules_text=excluded.rules_text;
INSERT INTO public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by)
 VALUES('00000000-0000-0000-0000-00000088b0c1','פרס',encode(extensions.digest(convert_to('חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS','UTF8'),'sha256'),'hex'),'00000000-0000-0000-0000-00000088b0a1');
INSERT INTO public.gm_r36_final_plans(campaign_id,prizes,approved_by) VALUES('00000000-0000-0000-0000-00000088b0c1','[{"name":"פרס א"},{"name":"פרס ב"},{"name":"פרס ג"}]','00000000-0000-0000-0000-00000088b0a1');
INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,verify_mode)
 VALUES('00000000-0000-0000-0000-00000088b0f1','00000000-0000-0000-0000-00000088b0c1','משימה','custom','פעולות',1,1,1,'MANUAL');

-- one approved report with a ledger row of n tickets at time t
CREATE FUNCTION pg_temp.tix(p uuid, n bigint, t timestamptz) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE s uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.submissions(id,campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status,created_at)
  VALUES(s,'00000000-0000-0000-0000-00000088b0c1','00000000-0000-0000-0000-00000088b0d1','00000000-0000-0000-0000-00000088b0f1',p,gen_random_uuid(),
   '{"step_size":1,"points_per_step":1,"entries_per_step":1,"impact_unit":"פעולות","verify_mode":"MANUAL"}',1,'APPROVED',t);
 INSERT INTO public.reward_ledger(submission_id,campaign_id,run_id,profile_id,amount,created_at)
  VALUES(s,'00000000-0000-0000-0000-00000088b0c1','00000000-0000-0000-0000-00000088b0d1',p,n,t);
END $f$;
CREATE FUNCTION pg_temp.final(p uuid) RETURNS bigint LANGUAGE sql AS $f$
 SELECT coalesce(sum(weight),0) FROM public.gm_r37_raffle_entries('00000000-0000-0000-0000-00000088b0c1','00000000-0000-0000-0000-00000088b0d1',NULL,ARRAY[]::uuid[]) WHERE profile_id=p $f$;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-00000088b0c1'; R uuid:='00000000-0000-0000-0000-00000088b0d1'; O uuid:='00000000-0000-0000-0000-00000088b0a1';
 P100 uuid:='00000000-0000-0000-0000-00000088b0e1'; PSPLIT uuid:='00000000-0000-0000-0000-00000088b0e2'; PMID uuid:='00000000-0000-0000-0000-00000088b0e3';
 P3K uuid:='00000000-0000-0000-0000-00000088b0e4'; mid timestamptz; base timestamptz; i int; j jsonb; n bigint;
BEGIN
 IF NOT public.gm_r37_task_final(C) THEN RAISE EXCEPTION 'fixture: the final-pool gate is closed'; END IF;
 mid:=date_trunc('day',now() AT TIME ZONE 'Asia/Jerusalem') AT TIME ZONE 'Asia/Jerusalem';  -- the campaign's last midnight
 base:=mid-interval '20 days';
 -- positive: exactly 100 in a day
 PERFORM pg_temp.tix(P100,100,base+interval '10 hours');
 IF pg_temp.final(P100)<>100 THEN RAISE EXCEPTION 'R88 behaviour: 100 in a day counted %',pg_temp.final(P100); END IF;
 -- refused: the 101st
 PERFORM pg_temp.tix(P100,1,base+interval '11 hours');
 IF pg_temp.final(P100)<>100 THEN RAISE EXCEPTION 'R88 behaviour: the 101st ticket of a day counted'; END IF;
 -- refused: two reports 60 + 60 in one day -> 100 (the second weighs 40)
 PERFORM pg_temp.tix(PSPLIT,60,base+interval '9 hours'); PERFORM pg_temp.tix(PSPLIT,60,base+interval '12 hours');
 IF pg_temp.final(PSPLIT)<>100 THEN RAISE EXCEPTION 'R88 behaviour: 60+60 counted %',pg_temp.final(PSPLIT); END IF;
 -- boundary: one minute before and one minute after the campaign's midnight are two days
 PERFORM pg_temp.tix(PMID,150,base-interval '1 minute'); PERFORM pg_temp.tix(PMID,150,base+interval '1 minute');
 IF pg_temp.final(PMID)<>200 THEN RAISE EXCEPTION 'R88 behaviour: around midnight counted % (expected 100+100)',pg_temp.final(PMID); END IF;
 -- boundary: exactly 3,000 in a run (30 days of 100)
 FOR i IN 1..30 LOOP PERFORM pg_temp.tix(P3K,100,base-interval '30 days'+make_interval(days=>i)); END LOOP;
 IF pg_temp.final(P3K)<>3000 THEN RAISE EXCEPTION 'R88 behaviour: 3,000 in a run counted %',pg_temp.final(P3K); END IF;
 -- refused: anything beyond 3,000 in the run, from any source: a daily bonus and a manager grant after the cap count 0
 INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,claimed_at) VALUES(C,R,P3K,current_date,clock_timestamp());
 PERFORM public.gm_r78_grant(O,C,R,P3K,50,'אחרי התקרה',gen_random_uuid());
 IF pg_temp.final(P3K)<>3000 THEN RAISE EXCEPTION 'R88 behaviour: the run cap let % through',pg_temp.final(P3K); END IF;
 -- boundary: a daily draw is not shaped by the final caps (one bonus ticket today)
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,current_date,ARRAY[]::uuid[]) WHERE profile_id=P3K;
 IF n<>1 THEN RAISE EXCEPTION 'R88 behaviour: the daily pool for today is % (expected 1)',n; END IF;
 -- positive: the participant's odds read the capped pool
 j:=public.gm_r78_my_tickets(C,R,P100,repeat(right(P100::text,1),64));
 -- (its "tasks"/"total" stay the raw 101; "final_tickets" and "final_pool" are the capped numbers the draw uses)
 IF (j->>'final_tickets')::bigint<>100 OR (j->>'final_pool')::bigint<>3400 THEN RAISE EXCEPTION 'R88 behaviour: my tickets: %',j; END IF;
 SELECT sum(weight) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]);
 IF n<>100+100+200+3000 THEN RAISE EXCEPTION 'R88 behaviour: pool % (expected 3,400)',n; END IF;
 RAISE NOTICE 'R88 behaviour PASS';
END $t$;
ROLLBACK;
