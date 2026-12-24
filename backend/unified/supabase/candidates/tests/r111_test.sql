-- Behaviour test for R111. Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000111a0a1','owner111@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000111a0b1','00000000-0000-4000-8000-00000111a0a1','ארגון 111');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,strategy) VALUES ('00000000-0000-4000-8000-00000111a0c1','00000000-0000-4000-8000-00000111a0b1','test-r111','מקום','youth','LIVE','together');
INSERT INTO public.campaign_runs(id,campaign_id,mode,status,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-4000-8000-00000111a0f1','00000000-0000-4000-8000-00000111a0c1','LIVE','ACTIVE',now()-interval '1 hour',now()+interval '5 days',2);
DO $t$ DECLARE c uuid:='00000000-0000-4000-8000-00000111a0c1'; r uuid:='00000000-0000-4000-8000-00000111a0f1'; a uuid; full_ boolean:=false; BEGIN
 a:=public.gm_enroll(c,r,'דנה',NULL,repeat('a',64)); PERFORM public.gm_enroll(c,r,'יוסי',NULL,repeat('b',64));
 BEGIN PERFORM public.gm_enroll(c,r,'שלישי',NULL,repeat('c',64)); EXCEPTION WHEN check_violation THEN full_:=true; END;
 IF NOT full_ THEN RAISE EXCEPTION 'R111: the limit is not kept'; END IF;
 UPDATE public.participant_profiles SET archived_at=now() WHERE id=a;
 IF public.gm_r111_people(r)<>1 THEN RAISE EXCEPTION 'R111: a removed person is still counted'; END IF;
 PERFORM public.gm_enroll(c,r,'שלישי',NULL,repeat('c',64));
 full_:=false;
 BEGIN PERFORM public.gm_enroll(c,r,'רביעי',NULL,repeat('d',64)); EXCEPTION WHEN check_violation THEN full_:=true; END;
 IF NOT full_ THEN RAISE EXCEPTION 'R111: one removal opened more than one place'; END IF;
 IF has_function_privilege('anon','public.gm_r111_people(uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r111_people(uuid)','EXECUTE') THEN RAISE EXCEPTION 'R111: open to the browser'; END IF;
 RAISE NOTICE 'R111 PASS';
END $t$;
ROLLBACK;
