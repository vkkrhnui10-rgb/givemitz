-- Behaviour test for R90 (M2: the live quiz Realtime role; applied on staging). Run after the full chain. Prints PASS.
-- Like r90_test.sql, a small stand-in realtime schema (messages + topic()) gets its policies from R90's own gm_r90_quiz_policies().
-- Positive: the host listens to its run and to its reactions; making the policies again (a second call) changes nothing.
-- Refused: a topic that only starts with the run id (quiz:<run>x); a non-broadcast extension (presence); a player sending reactions to
--   another run; a role written differently ("Player"); a token with no quiz_role sends nothing; a token with no quiz_run reads no run;
--   the quiz role cannot run gm_r90_quiz_policies itself.
-- Boundary: the quiz audience must be exact ("gm-quiz", not "gm-quiz " or ["gm-quiz"]).
\set ON_ERROR_STOP 1
BEGIN;
CREATE SCHEMA realtime;
CREATE TABLE realtime.messages(id bigserial PRIMARY KEY, topic text NOT NULL, extension text NOT NULL, payload jsonb);
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic',true) $$;
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA realtime TO authenticated; GRANT SELECT, INSERT ON realtime.messages TO authenticated; GRANT USAGE ON SEQUENCE realtime.messages_id_seq TO authenticated, gm_quiz_rt;
GRANT EXECUTE ON FUNCTION realtime.topic() TO authenticated;
INSERT INTO realtime.messages(topic,extension,payload) VALUES
 ('quiz:00000000-0000-0000-0000-0000000090b1','broadcast','{}'),('quiz:00000000-0000-0000-0000-0000000090b1x','broadcast','{}'),
 ('quiz:00000000-0000-0000-0000-0000000090b1','presence','{}'),('quizrx:00000000-0000-0000-0000-0000000090b1','broadcast','{"e":"👏"}'),('quiz:','broadcast','{}');
DO $t$ BEGIN
 IF NOT public.gm_r90_quiz_policies() THEN RAISE EXCEPTION 'R90 behaviour: policies not made'; END IF;
 -- positive: a second call makes the same three policies
 IF NOT public.gm_r90_quiz_policies() THEN RAISE EXCEPTION 'R90 behaviour: second call failed'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='realtime' AND tablename='messages')<>3
  OR (SELECT count(*) FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND roles='{gm_quiz_rt}')<>3 THEN RAISE EXCEPTION 'R90 behaviour: policies after a second call'; END IF;
 IF has_function_privilege('gm_quiz_rt','public.gm_r90_quiz_policies()','EXECUTE') OR has_function_privilege('authenticated','public.gm_r90_quiz_policies()','EXECUTE') THEN
  RAISE EXCEPTION 'R90 behaviour: the policy maker is open to a client role'; END IF;
END $t$;

SET LOCAL ROLE gm_quiz_rt;
-- the host of run B1
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","sub":"5c1d6a9e-0000-4000-8000-0000000000b1","quiz_run":"00000000-0000-0000-0000-0000000090b1","quiz_role":"host"}',true);
DO $t$ DECLARE n int; ok boolean; BEGIN
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090b1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n=0 THEN RAISE EXCEPTION 'R90 behaviour: the host cannot listen to its run'; END IF;
 -- (the policies judge the subscriber's topic, realtime.topic(); Realtime itself delivers only that topic's messages)
 SELECT count(*) INTO n FROM realtime.messages WHERE extension<>'broadcast'; IF n<>0 THEN RAISE EXCEPTION 'R90 behaviour: a presence message was readable'; END IF;
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090b1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n=0 THEN RAISE EXCEPTION 'R90 behaviour: host cannot listen to reactions'; END IF;
 -- refused: a topic that only starts with the run id
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090b1x',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'R90 behaviour: a longer topic was readable'; END IF;
 -- refused: a host does not send reactions
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090b1',true);
 ok:=false; BEGIN INSERT INTO realtime.messages(topic,extension,payload) VALUES('quizrx:00000000-0000-0000-0000-0000000090b1','broadcast','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R90 behaviour: the host sent a reaction'; END IF;
END $t$;
-- refused: a player of B1 sending to B2's reactions; a role written "Player"; no quiz_role
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","quiz_run":"00000000-0000-0000-0000-0000000090b1","quiz_role":"player"}',true);
DO $t$ DECLARE ok boolean; BEGIN
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090b2',true);
 ok:=false; BEGIN INSERT INTO realtime.messages(topic,extension,payload) VALUES('quizrx:00000000-0000-0000-0000-0000000090b2','broadcast','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R90 behaviour: a player sent reactions to another run'; END IF;
 -- a player of its own run: yes, but only as broadcast
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090b1',true);
 INSERT INTO realtime.messages(topic,extension,payload) VALUES('quizrx:00000000-0000-0000-0000-0000000090b1','broadcast','{"e":"🔥"}');
 ok:=false; BEGIN INSERT INTO realtime.messages(topic,extension,payload) VALUES('quizrx:00000000-0000-0000-0000-0000000090b1','presence','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R90 behaviour: a player sent a presence message'; END IF;
END $t$;
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","quiz_run":"00000000-0000-0000-0000-0000000090b1","quiz_role":"Player"}',true);
DO $t$ DECLARE ok boolean; BEGIN
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090b1',true);
 ok:=false; BEGIN INSERT INTO realtime.messages(topic,extension,payload) VALUES('quizrx:00000000-0000-0000-0000-0000000090b1','broadcast','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R90 behaviour: role "Player" sent a reaction'; END IF;
END $t$;
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","quiz_run":"00000000-0000-0000-0000-0000000090b1"}',true);
DO $t$ DECLARE ok boolean; n int; BEGIN
 PERFORM set_config('realtime.topic','quizrx:00000000-0000-0000-0000-0000000090b1',true);
 ok:=false; BEGIN INSERT INTO realtime.messages(topic,extension,payload) VALUES('quizrx:00000000-0000-0000-0000-0000000090b1','broadcast','{}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R90 behaviour: a token with no quiz_role sent a reaction'; END IF;
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'R90 behaviour: a token with no quiz_role read reactions'; END IF;
END $t$;
-- refused: no quiz_run -> no run topic (only the empty "quiz:" topic, where nothing is ever sent)
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz","quiz_role":"host"}',true);
DO $t$ DECLARE n int; BEGIN
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090b1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'R90 behaviour: a token with no quiz_run read a run'; END IF;
END $t$;
-- boundary: the audience must be exactly "gm-quiz"
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":"gm-quiz ","quiz_run":"00000000-0000-0000-0000-0000000090b1","quiz_role":"host"}',true);
DO $t$ DECLARE n int; BEGIN
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090b1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'R90 behaviour: audience "gm-quiz " accepted'; END IF;
END $t$;
SELECT set_config('request.jwt.claims','{"role":"gm_quiz_rt","aud":["gm-quiz"],"quiz_run":"00000000-0000-0000-0000-0000000090b1","quiz_role":"host"}',true);
DO $t$ DECLARE n int; BEGIN
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000090b1',true);
 SELECT count(*) INTO n FROM realtime.messages; IF n<>0 THEN RAISE EXCEPTION 'R90 behaviour: audience ["gm-quiz"] accepted'; END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'R90 behaviour PASS'; END $t$;
ROLLBACK;
