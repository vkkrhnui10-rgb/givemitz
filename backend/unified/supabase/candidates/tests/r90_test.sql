-- Disposable-PG acceptance for R90 (M2: the quiz Realtime role). Run after the full chain. Prints PASS.
-- A disposable PG has no Supabase Realtime, so this test makes a small stand-in realtime schema (messages + topic()) and asks R90's
-- own gm_r90_quiz_policies() to put the policies on it, exactly as on Supabase.
-- Attacks that must fail: a quiz token reads a public table (a full API session); a quiz token of one run listens to another run;
-- a projector/host token sends reactions; an ordinary signed-in token (role authenticated) opens a quiz topic.
\set ON_ERROR_STOP 1
BEGIN;
CREATE SCHEMA realtime;
CREATE TABLE realtime.messages(id bigserial PRIMARY KEY, topic text NOT NULL, extension text NOT NULL, payload jsonb);
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic',true) $$;
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA realtime TO authenticated; GRANT SELECT, INSERT ON realtime.messages TO authenticated; GRANT USAGE ON SEQUENCE realtime.messages_id_seq TO authenticated, gm_quiz_rt;
GRANT EXECUTE ON FUNCTION realtime.topic() TO authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated;
INSERT INTO realtime.messages(topic,extension,payload) VALUES ('quiz:00000000-0000-0000-0000-0000000090a1','broadcast','{}'),('quiz:00000000-0000-0000-0000-0000000090a2','broadcast','{}'),
 ('quizrx:00000000-0000-0000-0000-0000000090a1','broadcast','{}');
DO $t$ BEGIN IF NOT public.gm_r90_quiz_policies() THEN RAISE EXCEPTION 'policies not made'; END IF; END $t$;
-- the role exists, cannot log in, and is not a superuser or owner of anything
DO $t$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gm_quiz_rt' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolinherit) THEN RAISE EXCEPTION 'role shape'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND 'gm_quiz_rt'=ANY(roles))<>3 THEN RAISE EXCEPTION 'quiz policies not on gm_quiz_rt'; END IF;
 IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname LIKE 'gm_r7%' AND 'authenticated'=ANY(roles)) THEN RAISE EXCEPTION 'quiz policies still on authenticated'; END IF;
END $t$;

-- a player token of run A
SET LOCAL ROLE gm_quiz_rt;
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","sub":"5c1d6a9e-0000-4000-8000-000000000001","quiz_run":"00000000-0000-0000-0000-0000000090a1","quiz_role":"player"}',true);
DO $t$ DECLARE n int; ok boolean;
BEGIN
 -- attack 1: the token is no API session: no table in public
 ok:=false; BEGIN PERFORM 1 FROM public.campaigns LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'quiz token read campaigns'; END IF;
 ok:=false; BEGIN PERFORM 1 FROM public.participant_profiles LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'quiz token read profiles'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r72_public('189001'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'quiz token ran a quiz function'; END IF;
 -- its own run: yes; attack 2: another run: nothing
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090a1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n=0 THEN RAISE EXCEPTION 'own run topic closed'; END IF;
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090a2',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'other run readable'; END IF;
 -- a player sends reactions on its run, and cannot read them
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090a1',true);
 INSERT INTO realtime.messages(topic,extension,payload) VALUES ('quizrx:00000000-0000-0000-0000-0000000090a1','broadcast','{"e":"👏"}');
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'player reads reactions'; END IF;
END $t$;
-- the projector token: listens to reactions, attack 3: cannot send
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","sub":"5c1d6a9e-0000-4000-8000-000000000002","quiz_run":"00000000-0000-0000-0000-0000000090a1","quiz_role":"screen"}',true);
DO $t$ DECLARE n int; ok boolean;
BEGIN
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090a1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<1 THEN RAISE EXCEPTION 'screen cannot listen to reactions'; END IF;
 ok:=false; BEGIN INSERT INTO realtime.messages(topic,extension,payload) VALUES ('quizrx:00000000-0000-0000-0000-0000000090a1','broadcast','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'screen sent a reaction'; END IF;
END $t$;
-- a token with the quiz claims but without the quiz audience: nothing
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"authenticated","quiz_run":"00000000-0000-0000-0000-0000000090a1","quiz_role":"host"}',true);
DO $t$ DECLARE n int; BEGIN
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090a1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'wrong audience reads'; END IF;
END $t$;
RESET ROLE;
-- attack 4: an ordinary signed-in token (role authenticated), even with quiz claims, opens no quiz topic any more
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"role":"authenticated","aud":"gm-quiz","sub":"5c1d6a9e-0000-4000-8000-000000000003","quiz_run":"00000000-0000-0000-0000-0000000090a1","quiz_role":"host"}',true);
DO $t$ DECLARE n int; BEGIN
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090a1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'authenticated token opened a quiz topic'; END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'R90 PASS'; END $t$;
ROLLBACK;
