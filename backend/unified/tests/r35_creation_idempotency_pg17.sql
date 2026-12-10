-- Local disposable PG17, all 46+13 plan migrations applied, no providers/cron.
-- Roll back every fixture, including artificial expiry. No triggers disabled.
BEGIN;
DO $preflight$ BEGIN
 IF current_database() !~ '^givemitz_r35_qa(_[a-z0-9]{1,20})?$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.campaigns) OR EXISTS(SELECT 1 FROM cron.job WHERE active) THEN
  RAISE EXCEPTION 'Refusing non-disposable local PG17' USING errcode='55000'; END IF;
END $preflight$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c3500000-0000-4000-8000-000000000001','r35-owner@example.invalid',now()),
 ('c3500000-0000-4000-8000-000000000002','r35-other@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$
DECLARE o uuid:='c3500000-0000-4000-8000-000000000001'; f uuid:='c3500000-0000-4000-8000-000000000002';
 q uuid:=gen_random_uuid(); c uuid; c2 uuid; r uuid; r2 uuid; p uuid; p2 uuid; a jsonb; b jsonb;
 draft jsonb:='{"name":"R35 creation QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}';
BEGIN
 a:=public.gm_create_campaign_idempotent(o,q,draft);c:=(a->>'campaign_id')::uuid;
 b:=public.gm_create_campaign_idempotent(o,q,draft);
 IF a->>'replayed'<>'false' OR b->>'replayed'<>'true' OR b->>'campaign_id'<>c::text OR (SELECT count(*) FROM public.campaigns)<>1 OR (SELECT count(*) FROM public.missions WHERE campaign_id=c)<>1 THEN RAISE EXCEPTION 'Creation replay duplicated data' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_create_campaign_idempotent(o,q,draft||'{"name":"Changed draft"}');RAISE EXCEPTION 'Changed draft accepted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 c2:=(public.gm_create_campaign_idempotent(f,q,draft)->>'campaign_id')::uuid;
 IF c2=c OR (SELECT count(*) FROM public.campaigns)<>2 THEN RAISE EXCEPTION 'Owner isolation failed' USING errcode='55000';END IF;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;r2:=(public.gm_activate_free(f,c2)->>'run_id')::uuid;
 IF (public.gm_create_campaign_idempotent(o,q,draft)->>'campaign_id')::uuid<>c THEN RAISE EXCEPTION 'Replay after activation changed campaign' USING errcode='55000';END IF;
 -- No receipt/partial draft may survive a failed original creation.
 BEGIN PERFORM public.gm_create_campaign_idempotent(o,gen_random_uuid(),draft||'{"tasks":[{"kind":"custom","title":"QA task","points":1,"approval":"INVALID"}]}');RAISE EXCEPTION 'Invalid draft accepted' USING errcode='55000';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF (SELECT count(*) FROM public.gm_campaign_creation_requests)<>2 OR (SELECT count(*) FROM public.campaigns)<>2 THEN RAISE EXCEPTION 'Failed creation leaked rows' USING errcode='55000';END IF;
 a:=public.gm_enroll_idempotent(c,r,' QA A ',NULL,repeat('1',64),repeat('a',64),repeat('b',64));p:=(a->>'profile_id')::uuid;
 b:=public.gm_enroll_idempotent(c,r,'QA A',NULL,repeat('1',64),repeat('a',64),repeat('b',64));
 IF a->>'replayed'<>'false' OR b->>'replayed'<>'true' OR b->>'profile_id'<>p::text OR (SELECT count(*) FROM public.participations WHERE run_id=r)<>1 OR (SELECT count(*) FROM public.profile_credentials WHERE profile_id=p)<>1 THEN RAISE EXCEPTION 'Enrollment replay duplicated data' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_enroll_idempotent(c,r,'Changed alias',NULL,repeat('1',64),repeat('a',64),repeat('b',64));RAISE EXCEPTION 'Changed alias accepted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM public.gm_enroll_idempotent(c2,r2,'QA A',NULL,repeat('1',64),repeat('a',64),repeat('b',64));RAISE EXCEPTION 'Cross-campaign replay accepted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM public.gm_enroll_idempotent(c,r,'QA A',NULL,repeat('1',64),repeat('a',64),repeat('d',64));RAISE EXCEPTION 'Different recovery proof accepted' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 -- The same recovery RPC used by the live API rotates both secrets.
 PERFORM public.gm_recover_profile(c,p,repeat('b',64),repeat('c',64),repeat('d',64));
 BEGIN PERFORM public.gm_enroll_idempotent(c,r,'QA A',NULL,repeat('1',64),repeat('a',64),repeat('b',64));RAISE EXCEPTION 'Rotated credentials resurrected' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 p2:=(public.gm_enroll_idempotent(c,r,'QA B',NULL,repeat('2',64),repeat('e',64),repeat('f',64))->>'profile_id')::uuid;
 IF p2=p OR (SELECT count(*) FROM public.participations WHERE run_id=r)<>2 THEN RAISE EXCEPTION 'Separate operation not distinct' USING errcode='55000';END IF;
 IF EXISTS(SELECT 1 FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname IN ('gm_campaign_creation_requests','gm_enrollment_requests') AND NOT t.relrowsecurity) OR
  has_table_privilege('anon','public.gm_campaign_creation_requests','SELECT') OR has_table_privilege('authenticated','public.gm_enrollment_requests','SELECT') OR
  has_function_privilege('anon','public.gm_enroll_idempotent(uuid,uuid,text,uuid,text,text,text)','EXECUTE') OR has_function_privilege('authenticated','public.gm_create_campaign_idempotent(uuid,uuid,jsonb)','EXECUTE') OR
  has_table_privilege('service_role','public.gm_enrollment_requests','UPDATE') OR has_table_privilege('service_role','public.gm_campaign_creation_requests','DELETE') THEN RAISE EXCEPTION 'Receipt ACL regression' USING errcode='55000';END IF;
 PERFORM set_config('gmtest.r35_c',c::text,true);PERFORM set_config('gmtest.r35_r',r::text,true);
END $qa$;
RESET ROLE;
-- Only test time simulation; production functions and ACL remain unchanged.
UPDATE public.gm_enrollment_requests SET replay_until=clock_timestamp()-interval '1 second' WHERE request_sha256=repeat('2',64);
SET LOCAL ROLE service_role;
DO $expiry$ BEGIN
 BEGIN PERFORM public.gm_enroll_idempotent(current_setting('gmtest.r35_c')::uuid,current_setting('gmtest.r35_r')::uuid,'QA B',NULL,repeat('2',64),repeat('e',64),repeat('f',64));RAISE EXCEPTION 'Expired receipt accepted' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF (SELECT count(*) FROM public.gm_enrollment_requests)<>2 OR (SELECT count(*) FROM public.participations)<>2 THEN RAISE EXCEPTION 'Unexpected duplicate after rejection' USING errcode='55000';END IF;
END $expiry$;
RESET ROLE;
ROLLBACK;
SELECT 'R35_CREATION_IDEMPOTENCY_PG17_PASS' AS result;
