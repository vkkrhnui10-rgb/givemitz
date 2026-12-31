-- R125: only a task that the teacher alone marks carries reported_by in the public file.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a251','owner125@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a251'; c uuid; m1 uuid; m2 uuid; p jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R125 QA","org_kind":"school","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"Present","points":10,"repeat":"daily"},{"kind":"custom","title":"Both","points":10,"repeat":"daily"},{"kind":"custom","title":"Self","points":10,"repeat":"daily"}]}');
 SELECT id INTO m1 FROM public.missions WHERE campaign_id=c AND title='Present'; SELECT id INTO m2 FROM public.missions WHERE campaign_id=c AND title='Both';
 INSERT INTO public.gm_r63_task_modes(mission_id,campaign_id,mode) VALUES(m1,c,'teacher'),(m2,c,'both');
 SET LOCAL session_replication_role=replica; UPDATE public.campaigns SET status='FREE_ACTIVE' WHERE id=c;
 INSERT INTO public.campaign_runs(campaign_id,mode,starts_at,ends_at,participant_limit) SELECT c,'TRIAL',now()-interval '1 hour',now()+interval '2 days',10 WHERE NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=c);
 SET LOCAL session_replication_role=origin;
 p:=public.gm_public_snapshot_payload_v2(c);
 IF (SELECT x->>'reported_by' FROM jsonb_array_elements(p->'missions') x WHERE x->>'title'='Present') IS DISTINCT FROM 'teacher' THEN RAISE EXCEPTION 'teacher task: %',p->'missions'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p->'missions') x WHERE x->>'title'<>'Present' AND x->>'reported_by' IS NOT NULL) THEN RAISE EXCEPTION 'another task was marked'; END IF;
 IF jsonb_array_length(p->'missions')<>3 OR NOT (p->'missions'->0 ? 'quiz') THEN RAISE EXCEPTION 'the rest changed'; END IF;
 RAISE NOTICE 'R125 PASS';
END $t$;
ROLLBACK;
\echo PASS
