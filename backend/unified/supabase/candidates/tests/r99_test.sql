-- Disposable-PG acceptance for R99 (R77 for a database that already has R90) and the R77-after-R90 check of finish 4.
-- Run after the full chain (in the chain R77 comes before R90, so the chain itself never shows the problem). Prints PASS.
-- A stand-in realtime schema (like r90_test.sql) gets R90's policies. Then, from the files themselves:
--  1. staging today = R90 applied, R77 not: R99 adds the indexes, keeps the policies on gm_quiz_rt, and R77 is refused afterwards;
--  2. the danger: R77 applied after R90 moves the policies back to `authenticated` (M2 undone: a signed-in token opens a quiz topic);
--     R99 repairs it;
--  3. a second R99 is refused; R99 without R90 is refused.
\set ON_ERROR_STOP 1
\set r77 `cat ../r77_realtime_initplan_fk_candidate.sql`
\set r99 `cat ../r99_r77_after_r90_candidate.sql`
BEGIN;
SELECT set_config('gm.r77',:'r77',true), set_config('gm.r99',:'r99',true) \g /dev/null
CREATE SCHEMA realtime;
CREATE TABLE realtime.messages(id bigserial PRIMARY KEY, topic text NOT NULL, extension text NOT NULL, payload jsonb);
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic',true) $$;
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA realtime TO authenticated; GRANT SELECT, INSERT ON realtime.messages TO authenticated;
GRANT EXECUTE ON FUNCTION realtime.topic() TO authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated;
INSERT INTO realtime.messages(topic,extension,payload) VALUES ('quiz:00000000-0000-0000-0000-0000000098a1','broadcast','{}');

-- helpers: run a candidate file's body (its own BEGIN/COMMIT lines removed), and what an ordinary signed-in token sees
CREATE FUNCTION pg_temp.apply(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN EXECUTE regexp_replace(current_setting('gm.'||k),'^(BEGIN|COMMIT);[ \t]*$','','gn'); END $f$;
CREATE FUNCTION pg_temp.signed_in_sees() RETURNS bigint LANGUAGE plpgsql AS $f$
DECLARE n bigint;
BEGIN
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","aud":"gm-quiz","sub":"5c1d6a9e-0000-4000-8000-0000000098a1","quiz_run":"00000000-0000-0000-0000-0000000098a1","quiz_role":"host"}',true);
 PERFORM set_config('realtime.topic','quiz:00000000-0000-0000-0000-0000000098a1',true);
 SET LOCAL ROLE authenticated;
 SELECT count(*) INTO n FROM realtime.messages;
 RESET ROLE;
 RETURN n;
END $f$;
CREATE FUNCTION pg_temp.forget_r77_and_r99() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
 DROP INDEX public.gm_r77_players_profile, public.gm_r77_chapters_holder_fk, public.gm_r77_spins_profile, public.gm_r77_spins_run, public.gm_r77_book_run;
 DROP FUNCTION IF EXISTS public.gm_r99_quiz_policy_roles();
END $f$;

DO $t$ DECLARE ok boolean; roles_ jsonb; BEGIN
 IF NOT public.gm_r90_quiz_policies() THEN RAISE EXCEPTION 'fixture: R90 policies not made'; END IF;
 IF pg_temp.signed_in_sees()<>0 THEN RAISE EXCEPTION 'fixture: with R90 a signed-in token already reads a quiz topic'; END IF;

 -- 1. staging today: R90 applied, R77 not
 PERFORM pg_temp.forget_r77_and_r99();
 PERFORM pg_temp.apply('r99');
 roles_:=public.gm_r99_quiz_policy_roles();
 IF roles_<>'{"gm_r72_quiz_listen":["gm_quiz_rt"],"gm_r76_reactions_send":["gm_quiz_rt"],"gm_r76_reactions_listen":["gm_quiz_rt"]}'::jsonb THEN
  RAISE EXCEPTION 'R99: policies after R99: %',roles_; END IF;
 IF to_regclass('public.gm_r77_players_profile') IS NULL OR to_regclass('public.gm_r77_book_run') IS NULL THEN RAISE EXCEPTION 'R99: indexes missing'; END IF;
 IF pg_temp.signed_in_sees()<>0 THEN RAISE EXCEPTION 'R99: a signed-in token reads a quiz topic after R99'; END IF;
 -- R77 is refused from now on, so it cannot undo M2
 ok:=false; BEGIN PERFORM pg_temp.apply('r77'); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=SQLERRM LIKE 'R77_VERSION_DRIFT%'; END;
 IF NOT ok THEN RAISE EXCEPTION 'R99: R77 was not refused after R99'; END IF;
 IF public.gm_r99_quiz_policy_roles()<>roles_ THEN RAISE EXCEPTION 'R99: the refused R77 changed the policies'; END IF;

 -- 2. the danger: R77 applied after R90 (no R99) undoes M2
 PERFORM pg_temp.forget_r77_and_r99();
 PERFORM pg_temp.apply('r77');
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname='gm_r72_quiz_listen' AND roles='{authenticated}') THEN
  RAISE EXCEPTION 'R99: expected R77-after-R90 to move the policies to authenticated (the check of finish 4 no longer reproduces)'; END IF;
 IF pg_temp.signed_in_sees()=0 THEN RAISE EXCEPTION 'R99: expected a signed-in token to open the quiz topic after R77-after-R90'; END IF;
 RAISE NOTICE 'R99: confirmed, R77 applied after R90 moves the quiz policies back to authenticated (M2 undone)';
 -- R99 repairs it (the indexes already exist under R77's names; the policies go back to gm_quiz_rt)
 PERFORM pg_temp.apply('r99');
 IF public.gm_r99_quiz_policy_roles()<>roles_ THEN RAISE EXCEPTION 'R99: repair failed: %',public.gm_r99_quiz_policy_roles(); END IF;
 IF pg_temp.signed_in_sees()<>0 THEN RAISE EXCEPTION 'R99: a signed-in token still reads a quiz topic after the repair'; END IF;

 -- 3. a second R99 is refused; R99 without R90 is refused
 ok:=false; BEGIN PERFORM pg_temp.apply('r99'); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=SQLERRM LIKE 'R99_VERSION_DRIFT: already applied%'; END;
 IF NOT ok THEN RAISE EXCEPTION 'R99: a second run was not refused'; END IF;
 DROP FUNCTION public.gm_r99_quiz_policy_roles();
 DROP FUNCTION public.gm_r90_quiz_policies();
 ok:=false; BEGIN PERFORM pg_temp.apply('r99'); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=SQLERRM LIKE 'R99_VERSION_DRIFT: R90 missing%'; END;
 IF NOT ok THEN RAISE EXCEPTION 'R99: applied without R90'; END IF;
 RAISE NOTICE 'R99 PASS';
END $t$;
ROLLBACK;
