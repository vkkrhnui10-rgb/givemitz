-- Disposable-PG acceptance for R81 (team dashboard returns run_id). Run after the full chain through R81. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000081a1','owner81@test'),('00000000-0000-0000-0000-0000000081a2','guide81@test'),('00000000-0000-0000-0000-0000000081a3','stranger81@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000081b1','00000000-0000-0000-0000-0000000081a1','ארגון 81');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000081c1','00000000-0000-0000-0000-0000000081b1','test-r81','בדיקה 81','school','FREE_ACTIVE');
INSERT INTO public.campaign_groups(id,campaign_id,name) VALUES ('00000000-0000-0000-0000-0000000081f1','00000000-0000-0000-0000-0000000081c1','א1');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit,created_at,status) VALUES
 ('00000000-0000-0000-0000-0000000081d1','00000000-0000-0000-0000-0000000081c1','TRIAL',now()+interval '30 days',100,now()-interval '2 days','ENDED'),
 ('00000000-0000-0000-0000-0000000081d2','00000000-0000-0000-0000-0000000081c1','TRIAL',now()+interval '30 days',100,now(),'ACTIVE');
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
 ('00000000-0000-0000-0000-0000000081c1','00000000-0000-0000-0000-0000000081a2','guide','00000000-0000-0000-0000-0000000081f1','{read,review}');
DO $t$ DECLARE j jsonb; k jsonb; BEGIN
 j:=public.gm_s45_team_dashboard('00000000-0000-0000-0000-0000000081a1','00000000-0000-0000-0000-0000000081c1');
 IF j->>'run_id' IS DISTINCT FROM '00000000-0000-0000-0000-0000000081d2' THEN RAISE EXCEPTION 'owner run_id: %', j->>'run_id'; END IF;
 k:=public.gm_s45_team_dashboard('00000000-0000-0000-0000-0000000081a2','00000000-0000-0000-0000-0000000081c1');
 IF k->>'run_id' IS DISTINCT FROM '00000000-0000-0000-0000-0000000081d2' OR k->>'group_id' IS DISTINCT FROM '00000000-0000-0000-0000-0000000081f1' OR k->>'role'<>'guide' THEN RAISE EXCEPTION 'guide view: %', k; END IF;
 IF NOT (k ? 'participants' AND k ? 'pending' AND k ? 'points' AND k ? 'impact' AND k ? 'permissions') THEN RAISE EXCEPTION 'keys changed: %', k; END IF;
 BEGIN PERFORM public.gm_s45_team_dashboard('00000000-0000-0000-0000-0000000081a3','00000000-0000-0000-0000-0000000081c1'); RAISE EXCEPTION 'stranger was allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('authenticated','public.gm_s45_team_dashboard(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.gm_s45_team_dashboard(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'client role can execute'; END IF;
 RAISE NOTICE 'R81 PASS';
END $t$;
ROLLBACK;
