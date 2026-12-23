-- Behaviour test for R102 (an organiser deletes the account). Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000102a0a1','owner102@test'),('00000000-0000-4000-8000-00000102a0a2','other102@test'),('00000000-0000-4000-8000-00000102a0a3','op102@test');
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-4000-8000-00000102a0a3',true);
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000102a0b1','00000000-0000-4000-8000-00000102a0a1','ארגון 102'),('00000000-0000-4000-8000-00000102a0b2','00000000-0000-4000-8000-00000102a0a2','ארגון אחר');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,description) VALUES
 ('00000000-0000-4000-8000-00000102a0c1','00000000-0000-4000-8000-00000102a0b1','test-r102-a','קמפיין של דן','youth','LIVE','תיאור'),
 ('00000000-0000-4000-8000-00000102a0c3','00000000-0000-4000-8000-00000102a0b1','test-r102-d','טיוטה','youth','DRAFT',''),
 ('00000000-0000-4000-8000-00000102a0c2','00000000-0000-4000-8000-00000102a0b2','test-r102-b','קמפיין אחר','youth','LIVE','');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-4000-8000-00000102a0d1','00000000-0000-4000-8000-00000102a0c1','LIVE',now()+interval '30 days',100),('00000000-0000-4000-8000-00000102a0d2','00000000-0000-4000-8000-00000102a0c2','LIVE',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(campaign_id,alias) SELECT '00000000-0000-4000-8000-00000102a0c1','ילד '||g FROM generate_series(1,5) g;
INSERT INTO public.participant_profiles(campaign_id,alias) VALUES ('00000000-0000-4000-8000-00000102a0c2','שכן');
INSERT INTO public.gm_r2_public_media(campaign_id,owner_id,request_id,kind,object_key,public_url,content_type,bytes,sha256,ready) VALUES ('00000000-0000-4000-8000-00000102a0c1','00000000-0000-4000-8000-00000102a0a1','00000000-0000-4000-8000-00000102aaa1','cover','campaigns/00000000-0000-4000-8000-00000102a0c1/cover-00000000-0000-4000-8000-00000102aaa1.png','https://m.example.com/x.png','image/png',10,repeat('a',64),true);
INSERT INTO public.gm_r72_quizzes(campaign_id,title,settings,questions,created_by) VALUES ('00000000-0000-4000-8000-00000102a0c1','החידון של דן','{}','[{"q":"סוד"}]','00000000-0000-4000-8000-00000102a0a1');
SET LOCAL ROLE service_role; -- exactly what the Edge function may do
DO $t$
DECLARE U uuid:='00000000-0000-4000-8000-00000102a0a1'; x jsonb; k text[]; n integer:=0;
BEGIN
 x:=public.gm_r102_account(U,'status'); IF x->>'blocker'<>'RUNNING_CAMPAIGN' OR (x->>'pending')::boolean OR (x->>'participants')::int<>5 OR (x->>'campaigns')::int<>2 THEN RAISE EXCEPTION 'R102 status: %',x; END IF;
 BEGIN PERFORM public.gm_r102_account(U,'request'); RAISE EXCEPTION 'R102: accepted with a running campaign'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r102_account('00000000-0000-4000-8000-00000102a0a3','request'); RAISE EXCEPTION 'R102: accepted an operator'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r102_account(gen_random_uuid(),'status'); RAISE EXCEPTION 'R102: accepted a stranger'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE; UPDATE public.campaign_runs SET status='ENDED',starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' WHERE id='00000000-0000-4000-8000-00000102a0d1'; UPDATE public.campaigns SET status='ENDED' WHERE id='00000000-0000-4000-8000-00000102a0c1'; SET LOCAL ROLE service_role;
 x:=public.gm_r102_account(U,'request'); IF NOT (x->>'cancellable')::boolean OR (x->>'due_at')::timestamptz NOT BETWEEN now()+interval '13 days 23 hours' AND now()+interval '14 days 1 hour' THEN RAISE EXCEPTION 'R102 request: %',x; END IF;
 IF public.gm_r102_account(U,'request')->>'due_at'<>x->>'due_at' THEN RAISE EXCEPTION 'R102: asking twice moved the date'; END IF;
 IF public.gm_r102_account_step(2)<>'{"idle":true}' THEN RAISE EXCEPTION 'R102: started before the date'; END IF;
 IF (public.gm_r102_account(U,'cancel')->>'pending')::boolean THEN RAISE EXCEPTION 'R102: cancel failed'; END IF;
 PERFORM public.gm_r102_account(U,'request'); UPDATE public.gm_r102_account_deletions SET due_at=now()-interval '1 minute' WHERE user_id=U;
 LOOP x:=public.gm_r102_account_step(2); n:=n+1; EXIT WHEN x ? 'emptied' OR n>9;
  IF n=1 AND ((public.gm_r102_account(U,'cancel')->>'pending')::boolean IS NOT TRUE) THEN RAISE EXCEPTION 'R102: cancelled after it began'; END IF; END LOOP;
 IF n<>3 OR x->>'emptied'<>U::text THEN RAISE EXCEPTION 'R102 steps: % %',n,x; END IF;
 IF public.gm_r102_account_step(2)<>'{"idle":true}' THEN RAISE EXCEPTION 'R102: the closing step is not leased'; END IF;
 IF NOT public.gm_r102_account_done(U) OR public.gm_r102_account_done(U) THEN RAISE EXCEPTION 'R102 done'; END IF;
 k:=public.gm_r102_media_claim(5); IF cardinality(k)<>1 OR cardinality(public.gm_r102_media_claim(5))<>0 OR NOT public.gm_r102_media_done(k[1]) THEN RAISE EXCEPTION 'R102 media: %',k; END IF;
 RESET ROLE;
 IF EXISTS(SELECT 1 FROM public.participant_profiles WHERE campaign_id='00000000-0000-4000-8000-00000102a0c1' AND alias LIKE 'ילד%') OR EXISTS(SELECT 1 FROM public.gm_r72_quizzes WHERE title LIKE '%דן%' OR questions::text LIKE '%סוד%')
  OR EXISTS(SELECT 1 FROM public.campaigns WHERE organization_id='00000000-0000-4000-8000-00000102a0b1' AND (name<>'קמפיין שנמחק' OR status<>'CANCELLED' OR public_revoked_at IS NULL OR slug LIKE 'test%')) OR EXISTS(SELECT 1 FROM public.organizations WHERE display_name='ארגון 102') THEN RAISE EXCEPTION 'R102: something with a name stayed'; END IF;
 IF (SELECT alias FROM public.participant_profiles WHERE campaign_id='00000000-0000-4000-8000-00000102a0c2')<>'שכן' OR (SELECT status FROM public.campaigns WHERE id='00000000-0000-4000-8000-00000102a0c2')<>'LIVE' THEN RAISE EXCEPTION 'R102: another account changed'; END IF;
 IF has_function_privilege('authenticated','public.gm_r102_account(uuid,text)','EXECUTE') OR has_function_privilege('anon','public.gm_r102_account_step(integer)','EXECUTE') OR has_table_privilege('authenticated','public.gm_r102_account_deletions','SELECT') THEN RAISE EXCEPTION 'R102: open to the browser'; END IF;
 RAISE NOTICE 'R102 PASS';
END $t$;
ROLLBACK;
