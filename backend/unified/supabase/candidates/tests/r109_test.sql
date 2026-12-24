-- Behaviour test for R109. Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000109a0a1','owner109@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000109a0b1','00000000-0000-4000-8000-00000109a0a1','ארגון 109');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-4000-8000-00000109a0c1','00000000-0000-4000-8000-00000109a0b1','test-r109','בדיקה 109','youth','DRAFT');
DO $t$ DECLARE m jsonb; v uuid; code text; k integer; BEGIN
 SELECT count(*) INTO k FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc ~* 'errcode\s*=\s*''40001''';
 IF k<>0 THEN RAISE EXCEPTION 'R109: % functions still raise 40001',k; END IF;
 INSERT INTO public.gm_r72_quizzes(campaign_id,title,settings,questions,created_by,version) VALUES ('00000000-0000-4000-8000-00000109a0c1','חידון','{}','[{"q":"?"}]','00000000-0000-4000-8000-00000109a0a1',3) RETURNING id INTO v;
 INSERT INTO public.gm_r72_runs(quiz_id,campaign_id,code,title,settings,questions,state,created_by,version) VALUES (v,'00000000-0000-4000-8000-00000109a0c1','410109','חידון','{}','[]','LOBBY','00000000-0000-4000-8000-00000109a0a1',5) RETURNING id INTO v;
 BEGIN PERFORM public.gm_r72_commit('00000000-0000-4000-8000-00000109a0a1','00000000-0000-4000-8000-00000109a0c1',v,4,gen_random_uuid(),'{"state":"LOBBY"}','[]','[]'); code:='none';
 EXCEPTION WHEN OTHERS THEN code:=SQLSTATE; END;
 IF code<>'GM409' THEN RAISE EXCEPTION 'R109: a stale host action answered %',code; END IF;
 -- a refused step of a batch or an automation is still understood by whoever called it
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE proname='gm_r58_process' AND prosrc LIKE '%''40001'',''GM409''%' AND prosrc LIKE '%WHEN ''GM409'' THEN ''CONFLICT''%')
  OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE proname='gm_r57_duplicate_campaign' AND prosrc LIKE '%SQLSTATE ''GM409''%') THEN RAISE EXCEPTION 'R109: an inner caller does not know the new code'; END IF;
 IF has_function_privilege('anon','public.gm_r72_commit(uuid,uuid,uuid,bigint,uuid,jsonb,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'R109: permission changed'; END IF;
 RAISE NOTICE 'R109 PASS';
END $t$;
ROLLBACK;
