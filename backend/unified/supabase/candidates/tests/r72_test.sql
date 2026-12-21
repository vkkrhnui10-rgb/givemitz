-- Disposable-PG acceptance for R72 (live quiz). Run after the full chain. Prints PASS.
-- Valid path: the owner saves a quiz and starts a run; a student joins and answers the open question once, scored on the server.
-- Refusals: a stranger or a guide cannot see or save quizzes; a co-manager can host but not edit; a stale version, a bad question list,
-- a bad avatar, a wrong credential, a student who did not join, a closed question and an answer that is not an option are refused;
-- the host cannot award campaign points twice; no quiz function is executable by browser roles.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000072a1','owner72@test',now()),('00000000-0000-0000-0000-0000000072a2','mgr72@test',now()),
 ('00000000-0000-0000-0000-0000000072a3','guide72@test',now()),('00000000-0000-0000-0000-0000000072a4','x72@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000072a1'; M uuid:='00000000-0000-0000-0000-0000000072a2'; G uuid:='00000000-0000-0000-0000-0000000072a3'; X uuid:='00000000-0000-0000-0000-0000000072a4';
 c uuid; r uuid; grpa uuid; pa uuid; pb uuid; z jsonb; run jsonb; qid uuid; rid uuid; v bigint; j jsonb; ok boolean; ms bigint; ha text:=repeat('a',64); hb text:=repeat('b',64);
 qs jsonb:='[{"kind":"single","text":"2+2?","options":[{"id":"a","text":"4"},{"id":"b","text":"5"}],"correct":["a"],"points":"standard","timeSec":20}]';
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R72 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,M,'manager',NULL,ARRAY['read','review']),(c,G,'guide',grpa,ARRAY['read','review']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ha,repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'בטא',grpa,hb,repeat('e',64));

 -- quizzes: owner saves; stranger, guide and co-manager cannot save; stranger and guide cannot read
 z:=public.gm_r72_quiz_save(O,c,jsonb_build_object('title','חידון','settings','{"scoring":"fixed"}'::jsonb,'questions',qs));
 qid:=(z->>'id')::uuid;
 FOREACH v IN ARRAY ARRAY[1,2,3] LOOP
  ok:=false; BEGIN PERFORM public.gm_r72_quiz_save(CASE v WHEN 1 THEN X WHEN 2 THEN G ELSE M END,c,jsonb_build_object('title','x','settings','{}'::jsonb,'questions',qs));
  EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'save allowed for user %',v; END IF;
 END LOOP;
 ok:=false; BEGIN PERFORM public.gm_r72_quiz_list(X,c); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger listed'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_quiz_list(G,c); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'guide listed'; END IF;
 IF jsonb_array_length(public.gm_r72_quiz_list(M,c)->'quizzes')<>1 THEN RAISE EXCEPTION 'co-manager list'; END IF;
 -- a stale version is refused
 ok:=false; BEGIN PERFORM public.gm_r72_quiz_save(O,c,jsonb_build_object('id',qid,'version',7,'title','x','settings','{}'::jsonb,'questions',qs));
 EXCEPTION WHEN serialization_failure THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stale version saved'; END IF;

 -- runs: bad question list and strangers refused; the co-manager hosts
 ok:=false; BEGIN PERFORM public.gm_r72_run_start(M,c,qid,1,false,'[]','{}','{}'); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad questions started'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_run_start(X,c,qid,1,false,qs,'{}','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger started'; END IF;
 run:=public.gm_r72_run_start(M,c,qid,1,false,qs,'{"scoring":"fixed","streakBonus":false}','{}'); rid:=(run->>'run_id')::uuid;
 IF run->>'code' !~ '^[1-8][0-9]{5}$' THEN RAISE EXCEPTION 'code %',run; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_run_start(O,c,qid,1,false,qs,'{}','{}'); EXCEPTION WHEN unique_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'second open run of one quiz'; END IF;

 -- players: wrong credential and bad avatar refused; a joined player answers once, a stranger to the run cannot
 ok:=false; BEGIN PERFORM public.gm_r72_join(c,r,pa,hb,rid,'fox.1.2'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'wrong credential joined'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_join(c,r,pa,ha,rid,'<b>'); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad avatar joined'; END IF;
 PERFORM public.gm_r72_join(c,r,pa,ha,rid,'fox.1.2');
 ok:=false; BEGIN PERFORM public.gm_r72_answer(c,r,pa,ha,rid,0,ARRAY['a']); EXCEPTION WHEN check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'answered in the lobby'; END IF;
 ms:=(extract(epoch FROM clock_timestamp())*1000)::bigint;
 ok:=false; BEGIN PERFORM public.gm_r72_commit(X,c,rid,1,gen_random_uuid(),jsonb_build_object('state','QUESTION_OPEN','q',0,'opened_at',ms,'ends_at',ms+20000),'{}','{}');
 EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger hosted'; END IF;
 v:=public.gm_r72_commit(M,c,rid,1,gen_random_uuid(),jsonb_build_object('state','QUESTION_OPEN','q',0,'opened_at',ms,'ends_at',ms+20000),'{}','{}');
 ok:=false; BEGIN PERFORM public.gm_r72_answer(c,r,pb,hb,rid,0,ARRAY['a']); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'not-joined student answered'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_answer(c,r,pa,ha,rid,0,ARRAY['z']); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'unknown option accepted'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_answer(c,r,pa,ha,rid,0,ARRAY['a','b']); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'two options on a single question'; END IF;
 j:=public.gm_r72_answer(c,r,pa,ha,rid,0,ARRAY['a']); IF (j->>'repeated')::boolean THEN RAISE EXCEPTION 'first answer: %',j; END IF;
 j:=public.gm_r72_answer(c,r,pa,ha,rid,0,ARRAY['b']); IF NOT (j->>'repeated')::boolean THEN RAISE EXCEPTION 'second answer counted'; END IF;
 IF (SELECT score FROM public.gm_r72_players WHERE run_id=rid AND profile_id=pa)<>1000 OR (SELECT correct FROM public.gm_r72_answers WHERE run_id=rid AND profile_id=pa) IS NOT TRUE THEN RAISE EXCEPTION 'score'; END IF;
 -- the same host tap twice is applied once; completing awards campaign points once
 v:=public.gm_r72_commit(M,c,rid,v,'00000000-0000-0000-0000-000000007299','{"state":"COMPLETED","q":0}',jsonb_build_object('awards',jsonb_build_array(jsonb_build_object('profile_id',pa,'points',50))),'{}');
 IF public.gm_r72_commit(M,c,rid,v-1,'00000000-0000-0000-0000-000000007299','{"state":"COMPLETED","q":0}',jsonb_build_object('awards',jsonb_build_array(jsonb_build_object('profile_id',pa,'points',50))),'{}')<>v THEN RAISE EXCEPTION 'repeat tap'; END IF;
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE profile_id=pa AND reason LIKE 'חידון חי:%')<>1 THEN RAISE EXCEPTION 'awards'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_commit(M,c,rid,v,gen_random_uuid(),'{"state":"LOBBY","q":0}','{}','{}'); EXCEPTION WHEN check_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'reopened an ended run'; END IF;

 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'gm\_r72\_%'
   AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'quiz functions open to browser roles'; END IF;
 IF has_table_privilege('authenticated','public.gm_r72_answers','SELECT') OR has_table_privilege('anon','public.gm_r72_players','SELECT') THEN RAISE EXCEPTION 'quiz tables open'; END IF;
 RAISE NOTICE 'R72 PASS';
END $t$;
ROLLBACK;
