-- Behaviour test for R101 (a page whose run ended long ago is published again after a removal, once). Run after the full chain. Prints PASS.
-- Fails without R101: the old page is never claimed, so the removed name stays public.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-00000101a0a1','owner101@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-00000101a0b1','00000000-0000-0000-0000-00000101a0a1','ארגון 101');
-- an ordinary campaign, not a school
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-00000101a0c1','00000000-0000-0000-0000-00000101a0b1','test-r101','בדיקה 101','community','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-00000101a0d1','00000000-0000-0000-0000-00000101a0c1','TRIAL',now()-interval '40 days',now()-interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES ('00000000-0000-0000-0000-00000101a0e1','00000000-0000-0000-0000-00000101a0c1','נועה כהן');
UPDATE public.gm_public_snapshot_jobs SET published_at=now()-interval '30 days',next_due_at=now()-interval '29 days',updated_at=now()-interval '30 days',failures=0,leased_until=NULL WHERE campaign_id='00000000-0000-0000-0000-00000101a0c1';
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000101a0a1'; C uuid:='00000000-0000-0000-0000-00000101a0c1'; n int; ok boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_public_snapshot_jobs WHERE campaign_id=C) THEN RAISE EXCEPTION 'R101: no publish job for the campaign'; END IF;
 -- nobody asked: an old published page is left alone
 SELECT count(*) INTO n FROM public.gm_claim_public_snapshots(50) x WHERE x.campaign_id=C;
 IF n<>0 THEN RAISE EXCEPTION 'R101: an old page was claimed without a reason'; END IF;
 -- a stranger cannot remove anybody
 ok:=false; BEGIN PERFORM public.gm_r63_admin(gen_random_uuid(),C,'remove-student','{"profile_id":"00000000-0000-0000-0000-00000101a0e1"}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R101: a stranger removed a participant'; END IF;
 -- the owner removes a participant of an ordinary campaign, and the old page is published again
 PERFORM public.gm_r63_admin(O,C,'remove-student','{"profile_id":"00000000-0000-0000-0000-00000101a0e1"}');
 IF EXISTS(SELECT 1 FROM public.participant_profiles WHERE campaign_id=C AND (alias='נועה כהן' OR archived_at IS NULL)) THEN RAISE EXCEPTION 'R101: the name stayed'; END IF;
 IF public.gm_public_snapshot_payload(C)::text LIKE '%נועה כהן%' THEN RAISE EXCEPTION 'R101: the name is in the new page'; END IF;
 -- the whole block is one statement, so its clock stands still: move the due time behind it
 IF EXISTS(SELECT 1 FROM public.gm_public_snapshot_jobs WHERE campaign_id=C AND published_at IS NOT NULL) THEN RAISE EXCEPTION 'R101: the removal did not ask for a republish'; END IF;
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=next_due_at-interval '1 minute' WHERE campaign_id=C;
 SELECT count(*) INTO n FROM public.gm_claim_public_snapshots(50) x WHERE x.campaign_id=C;
 IF n<>1 THEN RAISE EXCEPTION 'R101: the old page was not claimed after a removal (%)',n; END IF;
 -- once only: after the publish it rests again
 UPDATE public.gm_public_snapshot_jobs SET published_at=now(),next_due_at=now()-interval '1 second',leased_until=NULL WHERE campaign_id=C;
 SELECT count(*) INTO n FROM public.gm_claim_public_snapshots(50) x WHERE x.campaign_id=C;
 IF n<>0 THEN RAISE EXCEPTION 'R101: the old page is claimed again and again'; END IF;
 IF has_function_privilege('anon','public.gm_claim_public_snapshots(integer)','EXECUTE') OR has_function_privilege('authenticated','public.gm_claim_public_snapshots(integer)','EXECUTE') OR NOT has_function_privilege('service_role','public.gm_claim_public_snapshots(integer)','EXECUTE') THEN RAISE EXCEPTION 'R101: wrong permissions'; END IF;
 RAISE NOTICE 'R101 PASS';
END $t$;
ROLLBACK;
