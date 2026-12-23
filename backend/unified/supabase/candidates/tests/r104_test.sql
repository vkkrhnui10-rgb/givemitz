-- Behaviour test for R104 (who answered, and who was right, reach the big screen). Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000104a0a1','owner104@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000104a0b1','00000000-0000-4000-8000-00000104a0a1','ארגון 104');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-4000-8000-00000104a0c1','00000000-0000-4000-8000-00000104a0b1','test-r104','בדיקה 104','youth','LIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-4000-8000-00000104a0d1','00000000-0000-4000-8000-00000104a0c1','LIVE',now()+interval '9 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias) SELECT ('00000000-0000-4000-8000-0000010400'||lpad(g::text,2,'0'))::uuid,'00000000-0000-4000-8000-00000104a0c1','שחקן '||g FROM generate_series(1,15) g;
INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by) VALUES ('00000000-0000-4000-8000-00000104a0f1','00000000-0000-4000-8000-00000104a0c1','חידון','{}','[{"q":"?"}]','00000000-0000-4000-8000-00000104a0a1');
INSERT INTO public.gm_r72_runs(id,quiz_id,campaign_id,code,title,settings,questions,state,q,opened_at,ends_at,created_by,public_view) VALUES ('00000000-0000-4000-8000-000001041001','00000000-0000-4000-8000-00000104a0f1','00000000-0000-4000-8000-00000104a0c1','410104','חידון','{}','[{"q":"?"},{"q":"?"}]','QUESTION_OPEN',1,now(),now()+interval '20 seconds','00000000-0000-4000-8000-00000104a0a1','{"state":"QUESTION_OPEN"}');
INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar,removed) SELECT '00000000-0000-4000-8000-000001041001',id,'00000000-0000-4000-8000-00000104a0d1',alias,'owl.3.4',alias='שחקן 15' FROM public.participant_profiles WHERE campaign_id='00000000-0000-4000-8000-00000104a0c1';
-- 15 answers in order; an even number is right; one belongs to the question before; one player was removed
INSERT INTO public.gm_r72_answers(run_id,q,profile_id,choice,at_ms,correct,points,created_at) SELECT '00000000-0000-4000-8000-000001041001',1,('00000000-0000-4000-8000-0000010400'||lpad(g::text,2,'0'))::uuid,'{o1}',g*100,g%2=0,0,now()+make_interval(secs=>g) FROM generate_series(1,15) g;
INSERT INTO public.gm_r72_answers(run_id,q,profile_id,choice,at_ms,correct,points) VALUES ('00000000-0000-4000-8000-000001041001',0,'00000000-0000-4000-8000-000001040001','{o1}',5,true,0);
DO $t$ DECLARE x jsonb; BEGIN
 SET LOCAL ROLE service_role; x:=public.gm_r72_public('410104')->'answered'; RESET ROLE;
 IF (x->>'n')::int<>15 OR jsonb_array_length(x->'recent')<>12 AND jsonb_array_length(x->'recent')<>11 OR x->'recent'->-1->>'name'<>'שחקן 14' OR x::text ~ 'choice|o1|correct' THEN RAISE EXCEPTION 'R104 recent: %',x; END IF;
 x:=public.gm_r72_distribution('00000000-0000-4000-8000-000001041001',1);
 IF x->'right'<>'["שחקן 2","שחקן 4","שחקן 6","שחקן 8","שחקן 10","שחקן 12","שחקן 14"]' OR (x->>'answered')::int<>14 OR (x->>'correct')::int<>7 THEN RAISE EXCEPTION 'R104 right: %',x; END IF;
 UPDATE public.gm_r72_runs SET state='QUESTION_LOCKED' WHERE code='410104';
 IF public.gm_r72_public('410104')->'answered'<>'null' THEN RAISE EXCEPTION 'R104: names after the question closed'; END IF;
 IF has_function_privilege('anon','public.gm_r72_public(text)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r72_distribution(uuid,integer)','EXECUTE') THEN RAISE EXCEPTION 'R104: open to the browser'; END IF;
 RAISE NOTICE 'R104 PASS';
END $t$;
ROLLBACK;
