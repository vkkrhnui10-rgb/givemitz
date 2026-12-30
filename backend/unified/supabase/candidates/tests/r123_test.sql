-- R123: the live quiz and the daily catch follow the campaign's name privacy.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000123a1','owner123@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000123a1'; c uuid; r uuid; g uuid; p uuid[]; h text[]:=ARRAY[repeat('a',64),repeat('b',64),repeat('c',64)]; run jsonb; rid uuid; qid uuid; n text; i int; box uuid; m text;
 qs jsonb:='[{"kind":"single","text":"2+2?","options":[{"id":"a","text":"4"},{"id":"b","text":"5"}],"correct":["a"],"points":"standard","timeSec":20}]';
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R123 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 p:=ARRAY[public.gm_enroll_with_recovery(c,r,'אלפא',g,h[1],repeat('d',64)),public.gm_enroll_with_recovery(c,r,'בטא',g,h[2],repeat('e',64)),public.gm_enroll_with_recovery(c,r,'גמא',g,h[3],repeat('f',64))];
 qid:=(public.gm_r72_quiz_save(O,c,jsonb_build_object('title','חידון','settings','{"scoring":"fixed"}'::jsonb,'questions',qs))->>'id')::uuid;
 run:=public.gm_r72_run_start(O,c,qid,1,false,qs,'{"scoring":"fixed","streakBonus":false}','{}'); rid:=(run->>'run_id')::uuid;
 FOR i IN 1..3 LOOP
  UPDATE public.campaigns SET name_privacy=(ARRAY['full','initials','hidden'])[i] WHERE id=c;
  PERFORM public.gm_r72_join(c,r,p[i],h[i],rid,'fox.1.2');
  SELECT name INTO n FROM public.gm_r72_players WHERE run_id=rid AND profile_id=p[i];
  IF n IS DISTINCT FROM (ARRAY['אלפא','ב.','שחקן 3'])[i] THEN RAISE EXCEPTION 'quiz name %: %',i,n; END IF;
 END LOOP;
 -- coming back does not reveal it either
 PERFORM public.gm_r72_join(c,r,p[3],h[3],rid,'fox.1.3');
 IF (SELECT name FROM public.gm_r72_players WHERE run_id=rid AND profile_id=p[3])<>'שחקן 3' THEN RAISE EXCEPTION 'rejoin'; END IF;
 IF public.gm_r123_shown_name('hidden','אלפא')||public.gm_r123_shown_name(NULL,'אלפא') LIKE '%אלפא%' THEN RAISE EXCEPTION 'helper leaks'; END IF;
 IF has_function_privilege('anon','public.gm_r123_shown_name(text,text)','execute') OR has_function_privilege('authenticated','public.gm_r72_join(uuid,uuid,uuid,text,uuid,text)','execute') THEN RAISE EXCEPTION 'grants'; END IF;
 -- the daily catch: a stored win of today, seen by somebody else
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"תפוס","rewards":[{"kind":"points","amount":30}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',24,'box_id',box));
 INSERT INTO public.gm_r71_catch_wins(campaign_id,day,run_id,profile_id) SELECT c,s.day_,r,p[1] FROM public.gm_r71_schedule(c,0,24) s;
 FOR i IN 1..3 LOOP
  UPDATE public.campaigns SET name_privacy=(ARRAY['full','initials','hidden'])[i] WHERE id=c;
  n:=public.gm_r71_catch_state(c,r,p[2],h[2])->>'winner';
  IF n IS DISTINCT FROM (ARRAY['אלפא','א.','משתתף/ת'])[i] THEN RAISE EXCEPTION 'catch name %: %',i,n; END IF;
 END LOOP;
 IF (public.gm_r71_catch_state(c,r,p[1],h[1])->>'you_won')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'you_won'; END IF;
 SELECT prosrc INTO m FROM pg_proc WHERE oid='public.gm_r71_catch_state(uuid,uuid,uuid,text)'::regprocedure;
 IF m !~ 'gm_r123_shown_name\(c\.name_privacy' OR m !~ 'archived_at IS NULL' THEN RAISE EXCEPTION 'catch'; END IF;
 RAISE NOTICE 'PASS';
END $t$;
ROLLBACK;
\echo PASS
