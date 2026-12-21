-- R90 CANDIDATE (M2 in docs/FINISH_REPORT.md). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- Live quiz Realtime tokens stop being account tokens. The edge (live-quiz.mjs channelFor) now signs them with:
--   role gm_quiz_rt, aud gm-quiz, a random sub (never the user's or participant's id), quiz_run, quiz_role, 15 minutes.
-- This candidate makes that role real and gives it ONLY the three quiz broadcast policies (moved from `authenticated`, R77 bodies):
--  * gm_quiz_rt: NOLOGIN NOINHERIT, no table, view or function privilege in public (a PostgREST call with it sees nothing);
--  * on realtime.messages (Supabase only): listen to quiz:<run>, send reactions to quizrx:<run> as a player, listen to them as host/screen.
--  * an ordinary signed-in token (role authenticated) no longer opens a quiz topic at all.
-- Order: apply R90, then deploy campaign-api (and campaign-workspace). Between the two steps live quizzes fall back to polling (no break).
-- The policies are (re)made by gm_r90_quiz_policies(), called here when realtime.messages exists (a disposable PG has none; its test
-- creates a stand-in realtime schema and calls the same function). Guard: R72/R76/R77 applied, and R90 not applied yet.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r72_runs') IS NULL OR to_regclass('public.gm_r72_players') IS NULL THEN
  RAISE EXCEPTION 'R90_VERSION_DRIFT: R72 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r90_quiz_policies()') IS NOT NULL THEN
  RAISE EXCEPTION 'R90_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

-- roles belong to the whole server, not one database: create it once
DO $role$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gm_quiz_rt') THEN CREATE ROLE gm_quiz_rt NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE; END IF;
END $role$;
-- Supabase switches to the role named in the token through `authenticator`, which must be allowed to become it
DO $r$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticator') THEN EXECUTE 'GRANT gm_quiz_rt TO authenticator'; END IF;
END $r$;
-- nothing in public: no table, sequence or function (functions are revoked from PUBLIC one by one in this project; this makes sure)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gm_quiz_rt;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM gm_quiz_rt;

CREATE FUNCTION public.gm_r90_quiz_policies() RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $f$
BEGIN
 IF to_regclass('realtime.messages') IS NULL THEN RETURN false; END IF;
 EXECUTE 'GRANT USAGE ON SCHEMA realtime TO gm_quiz_rt';
 EXECUTE 'GRANT SELECT, INSERT ON realtime.messages TO gm_quiz_rt';
 IF to_regprocedure('realtime.topic()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION realtime.topic() TO gm_quiz_rt'; END IF;
 EXECUTE 'GRANT USAGE ON SCHEMA auth TO gm_quiz_rt';
 EXECUTE 'GRANT EXECUTE ON FUNCTION auth.jwt() TO gm_quiz_rt';
 DROP POLICY IF EXISTS gm_r72_quiz_listen ON realtime.messages;
 DROP POLICY IF EXISTS gm_r76_reactions_send ON realtime.messages;
 DROP POLICY IF EXISTS gm_r76_reactions_listen ON realtime.messages;
 -- same rules as R77, for the quiz role only (and the token must say it is a quiz token)
 EXECUTE $p$CREATE POLICY gm_r72_quiz_listen ON realtime.messages FOR SELECT TO gm_quiz_rt
  USING (realtime.messages.extension='broadcast' AND (select auth.jwt())->>'aud'='gm-quiz'
   AND (select realtime.topic()) = 'quiz:' || coalesce((select auth.jwt())->>'quiz_run',''))$p$;
 EXECUTE $p$CREATE POLICY gm_r76_reactions_send ON realtime.messages FOR INSERT TO gm_quiz_rt
  WITH CHECK (realtime.messages.extension='broadcast' AND (select auth.jwt())->>'aud'='gm-quiz'
   AND (select realtime.topic()) = 'quizrx:' || coalesce((select auth.jwt())->>'quiz_run','')
   AND coalesce((select auth.jwt())->>'quiz_role','')='player')$p$;
 EXECUTE $p$CREATE POLICY gm_r76_reactions_listen ON realtime.messages FOR SELECT TO gm_quiz_rt
  USING (realtime.messages.extension='broadcast' AND (select auth.jwt())->>'aud'='gm-quiz'
   AND (select realtime.topic()) = 'quizrx:' || coalesce((select auth.jwt())->>'quiz_run','')
   AND coalesce((select auth.jwt())->>'quiz_role','') IN ('host','screen'))$p$;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r90_quiz_policies() FROM PUBLIC,anon,authenticated,gm_quiz_rt;
SELECT public.gm_r90_quiz_policies();
COMMIT;
