-- R128: hidden names in the room, real names in the organiser's report; the hours of a task; a report without a saved mode is counted.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a281','owner128@test',now()),('00000000-0000-0000-0000-00000000a282','other128@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a281'; X uuid:='00000000-0000-0000-0000-00000000a282'; c uuid; r uuid; g uuid; p uuid; q uuid; m uuid; z uuid; u uuid; j jsonb; n int; col text;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R128 QA","org_kind":"school","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"Class A","color":"sky"},{"name":"Class B","color":"sun"}],"tasks":[{"kind":"custom","title":"One","points":10,"repeat":"daily"}]}');
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='Class A'; SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 p:=public.gm_enroll(c,r,'Dana Levi',g,repeat('a',64)); q:=public.gm_enroll(c,r,'Noa Cohen',g,repeat('b',64));
 PERFORM public.gm_submit(c,r,m,p,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}'::jsonb);
 j:=public.gm_r63_stats(O,c,1);
 IF (SELECT sum((y->>'self_reports')::int) FROM jsonb_array_elements(j->'classes') k, jsonb_array_elements(k->'series') y)<>1 THEN RAISE EXCEPTION 'self reports: %',j; END IF;
 IF (public.gm_public_snapshot_payload_v2(c)->'missions'->0) ? 'report_from' THEN RAISE EXCEPTION 'hours out of nowhere'; END IF;
 INSERT INTO public.gm_r63_task_modes(mission_id,campaign_id,mode,window_start,window_end) VALUES(m,c,'self','08:00','14:30');
 IF public.gm_public_snapshot_payload_v2(c)->'missions'->0->>'report_from' IS DISTINCT FROM '08:00' OR public.gm_public_snapshot_payload_v2(c)->'missions'->0->>'report_to' IS DISTINCT FROM '14:30' THEN RAISE EXCEPTION 'hours: %',public.gm_public_snapshot_payload_v2(c)->'missions'; END IF;
 -- the report: a room that showed only numbers
 SET LOCAL session_replication_role=replica;
 u:=gen_random_uuid(); z:=gen_random_uuid();
 INSERT INTO public.gm_r72_runs SELECT (jsonb_populate_record(NULL::public.gm_r72_runs,(SELECT jsonb_object_agg(a.attname,CASE WHEN a.attname IN ('id') THEN to_jsonb(u) WHEN a.attname='campaign_id' THEN to_jsonb(c) WHEN a.attname='quiz_id' THEN to_jsonb(z) WHEN a.attname='campaign_run_id' THEN to_jsonb(r) WHEN a.attname='created_by' THEN to_jsonb(O)
   WHEN a.attname='state' THEN '"COMPLETED"'::jsonb WHEN a.attname='code' THEN '"123456"'::jsonb WHEN t.typname IN ('int4','int8','int2','numeric') THEN '0'::jsonb WHEN t.typname='bool' THEN 'false'::jsonb WHEN a.attname='questions' THEN '[]'::jsonb WHEN t.typname='jsonb' THEN '{}'::jsonb
   WHEN t.typname='uuid' THEN to_jsonb(gen_random_uuid()) WHEN t.typname LIKE 'timestamp%' THEN to_jsonb(now()) ELSE '"x"'::jsonb END) FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid WHERE a.attrelid='public.gm_r72_runs'::regclass AND a.attnum>0 AND NOT a.attisdropped))).*;
 INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar) VALUES(u,p,r,'שחקן 1','cat.1.1'),(u,q,r,'שחקן 2','cat.1.1');
 SET LOCAL session_replication_role=origin;
 j:=public.gm_r72_report(O,c,u)->'standings';
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j) y WHERE y->>'name'='Dana Levi') OR EXISTS(SELECT 1 FROM jsonb_array_elements(j) y WHERE y->>'name' LIKE 'שחקן%') THEN RAISE EXCEPTION 'report names: %',j; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.gm_r72_standings(u)) y WHERE y->>'name'='Dana Levi') THEN RAISE EXCEPTION 'the room learned a real name'; END IF;
 BEGIN PERFORM public.gm_r72_report(X,c,u); RAISE EXCEPTION 'a stranger read the report'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF position('gm:r72:join:' IN pg_get_functiondef('public.gm_r72_join(uuid,uuid,uuid,text,uuid,text)'::regprocedure))=0 THEN RAISE EXCEPTION 'no lock'; END IF;
 RAISE NOTICE 'R128 PASS';
END $t$;
ROLLBACK;
\echo PASS
