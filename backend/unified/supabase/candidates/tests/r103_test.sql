-- Behaviour test for R103 (live quiz by phone call). Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000103a0a1','owner103@test'),('00000000-0000-4000-8000-00000103a0a2','x103@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000103a0b1','00000000-0000-4000-8000-00000103a0a1','ארגון 103');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,strategy) VALUES ('00000000-0000-4000-8000-00000103a0c1','00000000-0000-4000-8000-00000103a0b1','test-r103','בדיקה 103','youth','LIVE','competition');
INSERT INTO public.campaign_groups(id,campaign_id,name) VALUES ('00000000-0000-4000-8000-00000103a011','00000000-0000-4000-8000-00000103a0c1','אריות'),('00000000-0000-4000-8000-00000103a012','00000000-0000-4000-8000-00000103a0c1','נמרים');
INSERT INTO public.campaign_runs(id,campaign_id,mode,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-4000-8000-00000103a0d1','00000000-0000-4000-8000-00000103a0c1','LIVE',now()-interval '1 hour',now()+interval '9 days',2);
INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by) VALUES ('00000000-0000-4000-8000-00000103a0f1','00000000-0000-4000-8000-00000103a0c1','חידון','{}','[{"q":"?"}]','00000000-0000-4000-8000-00000103a0a1');
INSERT INTO public.gm_r72_runs(id,quiz_id,campaign_id,code,title,settings,questions,state,created_by,public_view) VALUES ('00000000-0000-4000-8000-000001031001','00000000-0000-4000-8000-00000103a0f1','00000000-0000-4000-8000-00000103a0c1','310103','חידון',
 '{"scoring":"accuracy","streakBonus":false,"lateJoin":true}','[{"id":"q1","kind":"single","text":"?","options":[{"id":"o1","text":"א"},{"id":"o2","text":"ב"}],"correct":["o2"],"timeSec":20,"points":"standard"}]','LOBBY','00000000-0000-4000-8000-00000103a0a1','{"state":"LOBBY"}');
SET LOCAL ROLE service_role;
DO $t$
DECLARE O uuid:='00000000-0000-4000-8000-00000103a0a1'; C uuid:='00000000-0000-4000-8000-00000103a0c1'; A text:=repeat('a',64); B text:=repeat('b',64); D text:=repeat('d',64); x jsonb; p uuid;
BEGIN
 IF public.gm_r103_phone_step('399999',A,NULL,NULL,NULL)->>'step'<>'NO_GAME' THEN RAISE EXCEPTION 'R103: unknown code'; END IF;
 IF public.gm_r103_phone_step('310103',A,NULL,NULL,NULL)->>'step'<>'OFF' THEN RAISE EXCEPTION 'R103: open by default'; END IF;
 BEGIN PERFORM public.gm_r103_phone_setting('00000000-0000-4000-8000-00000103a0a2',C,true); RAISE EXCEPTION 'R103: a stranger switched it on'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.gm_r103_phone_setting(O,C,true)<>'{"enabled":true,"callers":0}' THEN RAISE EXCEPTION 'R103 setting'; END IF;
 x:=public.gm_r103_phone_step('310103',A,NULL,NULL,NULL); IF x->>'step'<>'GROUP' OR x->'groups'<>'["אריות","נמרים"]' THEN RAISE EXCEPTION 'R103 groups: %',x; END IF;
 IF public.gm_r103_phone_step('310103',A,7,NULL,NULL)->>'step'<>'GROUP' THEN RAISE EXCEPTION 'R103: a group that does not exist'; END IF;
 x:=public.gm_r103_phone_step('310103',A,2,NULL,NULL); IF x->>'step'<>'PLAY' OR x->>'name'<>'מתקשר 1' OR (x->>'new')::boolean IS NOT TRUE OR x#>>'{state,me,player,name}'<>'מתקשר 1' THEN RAISE EXCEPTION 'R103 enter: %',x; END IF;
 x:=public.gm_r103_phone_step('310103',A,1,NULL,NULL); IF (x->>'new')::boolean OR x->>'name'<>'מתקשר 1' THEN RAISE EXCEPTION 'R103: a second step made a second person: %',x; END IF;
 IF public.gm_r103_phone_step('310103',B,1,NULL,NULL)->>'name'<>'מתקשר 2' THEN RAISE EXCEPTION 'R103: second caller'; END IF;
 x:=public.gm_r103_phone_step('310103',D,1,NULL,NULL); IF x->>'step'<>'CLOSED' OR x->>'reason'<>'FULL' THEN RAISE EXCEPTION 'R103: the plan limit: %',x; END IF;
 RESET ROLE; IF (SELECT callers FROM public.gm_r103_phone WHERE campaign_id=C)<>2 THEN RAISE EXCEPTION 'R103: a refused caller was counted'; END IF;
 IF (SELECT group_id FROM public.participant_profiles WHERE alias='מתקשר 1' AND campaign_id=C)<>'00000000-0000-4000-8000-00000103a012' THEN RAISE EXCEPTION 'R103: wrong group'; END IF;
 UPDATE public.gm_r72_runs SET state='QUESTION_OPEN',opened_at=clock_timestamp()-interval '2 seconds',ends_at=clock_timestamp()+interval '18 seconds'; SET LOCAL ROLE service_role;
 x:=public.gm_r103_phone_step('310103',A,2,0,ARRAY[2]); IF jsonb_array_length(x#>'{state,me,answers}')<>1 OR (x#>>'{state,me,answers,0,correct}')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R103 answer: %',x; END IF;
 x:=public.gm_r103_phone_step('310103',A,2,0,ARRAY[1]); IF (x#>>'{state,me,answers,0,correct}')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R103: the first answer changed'; END IF;
 x:=public.gm_r103_phone_step('310103',B,1,0,ARRAY[1,6]); IF x->>'step'<>'PLAY' OR jsonb_array_length(x#>'{state,me,answers}')<>0 THEN RAISE EXCEPTION 'R103: an answer that does not exist: %',x; END IF;
 RESET ROLE;
 SELECT profile_id INTO p FROM public.gm_r103_callers WHERE campaign_id=C AND phone_key=A; UPDATE public.participant_profiles SET archived_at=now() WHERE id=p;
 IF EXISTS(SELECT 1 FROM public.gm_r103_callers WHERE profile_id=p) THEN RAISE EXCEPTION 'R103: a removed participant kept the phone link'; END IF;
 IF has_function_privilege('authenticated','public.gm_r103_phone_step(text,text,integer,integer,integer[])','EXECUTE') OR has_function_privilege('anon','public.gm_r103_phone_setting(uuid,uuid,boolean)','EXECUTE') OR has_table_privilege('anon','public.gm_r103_callers','SELECT') THEN RAISE EXCEPTION 'R103: open to the browser'; END IF;
 RAISE NOTICE 'R103 PASS';
END $t$;
ROLLBACK;
