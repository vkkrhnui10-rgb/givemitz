-- R49 double hour, STAGING VARIANT: one transaction, rolled back (BEGIN..ROLLBACK), no data kept.
-- Same assertions as r49_double_hour_pg17.sql. That file needs separate transactions because
-- submissions.created_at is transaction time (now()) while the window uses clock_timestamp().
-- Here one synthetic clock fixture (owner role, inside the rolled-back transaction) sets the
-- in-window report's created_at to clock_timestamp(); the scoring path itself is unchanged.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c4900000-0000-4000-8000-000000000001','r49owner@example.invalid',now()),('c4900000-0000-4000-8000-000000000002','r49other@example.invalid',now());
CREATE TEMP TABLE r49 AS SELECT NULL::uuid cid, NULL::uuid rid, NULL::uuid pid, NULL::uuid m, NULL::uuid s1, NULL::uuid s2;
GRANT ALL ON r49 TO service_role;
SET ROLE service_role;
-- 1. A running campaign, one participant. Before anything: read writes nothing; foreign owner refused; draft refused.
DO $$ DECLARE o uuid:='c4900000-0000-4000-8000-000000000001'; x uuid:='c4900000-0000-4000-8000-000000000002'; c uuid; run uuid; p uuid; r jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R49 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":10,"repeat":"unlimited"}]}');
 BEGIN PERFORM public.gm_r49_double_hour(o,c,'start'); RAISE EXCEPTION 'draft started a double hour'; EXCEPTION WHEN check_violation THEN NULL; END;
 run:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,run,'QA A',NULL,repeat('9',64),repeat('8',64));
 r:=public.gm_r49_double_hour(o,c,'read');
 IF r->>'active'<>'false' OR r->'window'<>'null'::jsonb OR r->>'changed'<>'false' OR (r->>'used')::int<>0 THEN RAISE EXCEPTION 'read: %', r; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r33_bonus_windows WHERE campaign_id=c) THEN RAISE EXCEPTION 'read wrote'; END IF;
 BEGIN PERFORM public.gm_r49_double_hour(x,c,'start'); RAISE EXCEPTION 'foreign owner started'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r49_double_hour(o,c,'boom'); RAISE EXCEPTION 'bad action'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 IF public.gm_public_snapshot_payload_v2(c)->'campaign'->'double_hour'<>'null'::jsonb THEN RAISE EXCEPTION 'snapshot shows a window before any'; END IF;
 -- a report submitted BEFORE the double hour
 UPDATE r49 SET cid=c, rid=run, pid=p, m=(SELECT id FROM public.missions WHERE campaign_id=c LIMIT 1);
 UPDATE r49 SET s1=public.gm_submit(c,run,(SELECT m FROM r49),p,repeat('9',64),gen_random_uuid(),1,'{"quantity":1}'::jsonb);
END $$;
-- 2. Open the double hour (its own transaction).
DO $$ DECLARE o uuid:='c4900000-0000-4000-8000-000000000001'; c uuid:=(SELECT cid FROM r49); r jsonb;
BEGIN
 r:=public.gm_r49_double_hour(o,c,'start');
 IF r->>'active'<>'true' OR r->>'changed'<>'true' OR (r->>'used')::int<>1 OR r->>'multiplier'<>'2'
  OR (r->'window'->>'ends_at')::timestamptz-(r->'window'->>'starts_at')::timestamptz<>interval '1 hour' THEN RAISE EXCEPTION 'start: %', r; END IF;
 BEGIN PERFORM public.gm_r49_double_hour(o,c,'start'); RAISE EXCEPTION 'second open window'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF public.gm_public_snapshot_payload_v2(c)->'campaign'->'double_hour' IS DISTINCT FROM r->'window' THEN RAISE EXCEPTION 'snapshot does not show the window'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='bonus.double_hour.started')<>1 THEN RAISE EXCEPTION 'audit'; END IF;
END $$;
SELECT pg_sleep(0.05);
-- 3. A report submitted INSIDE the window (later transaction).
DO $$ BEGIN
 UPDATE r49 SET s2=public.gm_submit(cid,rid,m,pid,repeat('9',64),gen_random_uuid(),1,'{"quantity":1}'::jsonb);
END $$;
-- synthetic clock fixture: the report above carries transaction time; move it into the open window.
RESET ROLE;
UPDATE public.submissions SET created_at=clock_timestamp() WHERE id=(SELECT s2 FROM r49);
SET ROLE service_role;
-- 4. Approve both: only the one sent inside the window is doubled; R48/R33 ledger stays one engine.
DO $$ DECLARE o uuid:='c4900000-0000-4000-8000-000000000001'; a1 bigint; a2 bigint; b2 bigint;
BEGIN
 PERFORM public.gm_approve(o,(SELECT s1 FROM r49)); PERFORM public.gm_approve(o,(SELECT s2 FROM r49));
 SELECT amount INTO a1 FROM public.score_ledger WHERE submission_id=(SELECT s1 FROM r49);
 SELECT amount,gm_r33_bonus_base INTO a2,b2 FROM public.score_ledger WHERE submission_id=(SELECT s2 FROM r49);
 IF a1<>10 OR a2<>20 OR b2<>10 THEN RAISE EXCEPTION 'scoring: before=% inside=% base=%', a1, a2, b2; END IF;
END $$;
-- 5. Stop early; a later report is single again; stop twice is a no-op; limit of 5.
DO $$ DECLARE o uuid:='c4900000-0000-4000-8000-000000000001'; c uuid:=(SELECT cid FROM r49); r jsonb; i int;
BEGIN
 r:=public.gm_r49_double_hour(o,c,'stop');
 IF r->>'active'<>'false' OR r->'window'<>'null'::jsonb OR r->>'changed'<>'true' THEN RAISE EXCEPTION 'stop: %', r; END IF;
 IF public.gm_r49_double_hour(o,c,'stop')->>'changed'<>'false' THEN RAISE EXCEPTION 'second stop wrote'; END IF;
 IF public.gm_public_snapshot_payload_v2(c)->'campaign'->'double_hour'<>'null'::jsonb THEN RAISE EXCEPTION 'snapshot still shows a stopped window'; END IF;
 FOR i IN 1..4 LOOP PERFORM public.gm_r49_double_hour(o,c,'start'); PERFORM pg_sleep(0.01); PERFORM public.gm_r49_double_hour(o,c,'stop'); PERFORM pg_sleep(0.01); END LOOP;
 IF (public.gm_r49_double_hour(o,c,'read')->>'used')::int<>5 THEN RAISE EXCEPTION 'used count'; END IF;
 BEGIN PERFORM public.gm_r49_double_hour(o,c,'start'); RAISE EXCEPTION 'sixth window'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_function_privilege('anon','public.gm_r49_double_hour(uuid,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r49_double_hour(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'exposed'; END IF;
END $$;
RESET ROLE;
SELECT 'R49 STAGING PASS';
ROLLBACK;
