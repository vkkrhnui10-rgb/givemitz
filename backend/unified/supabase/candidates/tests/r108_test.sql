-- Behaviour test for R108. Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000108a0a1','owner108@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000108a0b1','00000000-0000-4000-8000-00000108a0a1','ארגון 108');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-4000-8000-00000108a0c1','00000000-0000-4000-8000-00000108a0b1','test-r108','בדיקה 108','youth','LIVE');
INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by) VALUES ('00000000-0000-4000-8000-00000108a0f1','00000000-0000-4000-8000-00000108a0c1','חידון','{}','[{"q":"?"}]','00000000-0000-4000-8000-00000108a0a1');
INSERT INTO public.gm_r72_runs(id,quiz_id,campaign_id,code,title,settings,questions,state,created_by) VALUES ('00000000-0000-4000-8000-000001081001','00000000-0000-4000-8000-00000108a0f1','00000000-0000-4000-8000-00000108a0c1','410108','חידון','{}','[]','LOBBY','00000000-0000-4000-8000-00000108a0a1');
INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,is_special,is_active) VALUES ('00000000-0000-4000-8000-000001082001','00000000-0000-4000-8000-00000108a0c1','גלויה','custom','פעולות',true,true),('00000000-0000-4000-8000-000001082002','00000000-0000-4000-8000-00000108a0c1','מקופסה','custom','פעולות',true,true);
INSERT INTO public.gm_r56_hidden_missions(mission_id,campaign_id) VALUES ('00000000-0000-4000-8000-000001082002','00000000-0000-4000-8000-00000108a0c1');
DO $t$ BEGIN
 IF public.gm_r72_teasers('00000000-0000-4000-8000-00000108a0c1')->0->'live'->>'code' IS DISTINCT FROM '410108' THEN RAISE EXCEPTION 'R108: an open quiz is not announced'; END IF;
 UPDATE public.gm_r72_runs SET state_at=now()-interval '4 hours' WHERE code='410108';
 IF public.gm_r72_teasers('00000000-0000-4000-8000-00000108a0c1')<>'[]' THEN RAISE EXCEPTION 'R108: a forgotten quiz is still live'; END IF;
 IF public.gm_r54_challenge_mission('00000000-0000-4000-8000-00000108a0c1',DATE '2026-12-23') IS DISTINCT FROM '00000000-0000-4000-8000-000001082001'
  OR public.gm_r54_challenge_mission('00000000-0000-4000-8000-00000108a0c1',DATE '2026-12-24') IS DISTINCT FROM '00000000-0000-4000-8000-000001082001' THEN RAISE EXCEPTION 'R108: a hidden task became the challenge'; END IF;
 IF has_function_privilege('anon','public.gm_r72_teasers(uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r54_challenge_mission(uuid,date)','EXECUTE') THEN RAISE EXCEPTION 'R108: open to the browser'; END IF;
 RAISE NOTICE 'R108 PASS';
END $t$;
ROLLBACK;
