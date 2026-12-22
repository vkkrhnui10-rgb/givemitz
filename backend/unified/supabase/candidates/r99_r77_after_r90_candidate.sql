-- R99 CANDIDATE (finish 4, part א). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- R77 for a database that already has R90. Why: R77's guard checks only that its own indexes do not exist yet, and its body
-- (re)creates the three quiz Realtime policies FOR the role `authenticated`. On a database where R90 is already applied, applying R77
-- afterwards silently moves the policies back to `authenticated`: an ordinary signed-in token with quiz claims opens a quiz topic
-- again, i.e. M2 (R90) is undone. candidates/tests/r99_test.sql shows it happening.
-- Staging is NOT affected: there R77 was applied before R90 (PENDING.md), so M2 holds and R77's guard already refuses a second run.
-- This file is the safety net for any database that has R90 and not R77 (or got R77 after R90 by mistake).
-- R77 and R90 are applied files and are not edited. This candidate does R77's useful part (the five foreign-key indexes, same names
-- and definitions) and re-asserts R90's policies through R90's own gm_r90_quiz_policies(). Because the indexes then exist under
-- R77's names, R77's own guard refuses it from then on ("R77_VERSION_DRIFT: already applied"), so it can no longer undo M2.
-- If R77 was already applied after R90 by mistake, this candidate repairs the policies (same call).
-- Also adds gm_r99_quiz_policy_roles(): which roles each quiz policy is for (service role only), for the check after applying.
-- Order: on a database with R90 and without R77, apply this INSTEAD of R77. On a database with neither, the numeric order (R77, then R90)
-- is already safe. Never apply R77 after R90.
-- Guard: R72/R73/R74 present; R90 present with its exact body (md5 of gm_r90_quiz_policies); R99 not applied yet.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r72_players') IS NULL OR to_regclass('public.gm_r73_chapters') IS NULL OR to_regclass('public.gm_r74_spins') IS NULL
  OR to_regclass('public.gm_r73_book_requests') IS NULL THEN
  RAISE EXCEPTION 'R99_VERSION_DRIFT: R72/R73/R74 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r90_quiz_policies()') IS NULL THEN
  RAISE EXCEPTION 'R99_VERSION_DRIFT: R90 missing (without R90, R77 itself is the right file)' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r90_quiz_policies()'::regprocedure)<>'f7d8322b3fe5ee4f2d83733f97a360ec' THEN
  RAISE EXCEPTION 'R99_VERSION_DRIFT: gm_r90_quiz_policies is not the R90 body' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r99_quiz_policy_roles()') IS NOT NULL THEN
  RAISE EXCEPTION 'R99_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

-- R77's indexes, same names and definitions (a database that has them already keeps them)
CREATE INDEX IF NOT EXISTS gm_r77_players_profile ON public.gm_r72_players(profile_id);
CREATE INDEX IF NOT EXISTS gm_r77_chapters_holder_fk ON public.gm_r73_chapters(holder) WHERE holder IS NOT NULL;
CREATE INDEX IF NOT EXISTS gm_r77_spins_profile ON public.gm_r74_spins(profile_id);
CREATE INDEX IF NOT EXISTS gm_r77_spins_run ON public.gm_r74_spins(run_id, campaign_id);
CREATE INDEX IF NOT EXISTS gm_r77_book_run ON public.gm_r73_book_requests(run_id, campaign_id);

-- for the check after applying: {"gm_r72_quiz_listen":["gm_quiz_rt"],...}; {} when there is no realtime schema
CREATE FUNCTION public.gm_r99_quiz_policy_roles() RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce(jsonb_object_agg(p.policyname,to_jsonb(p.roles) ORDER BY p.policyname),'{}'::jsonb)
 FROM pg_catalog.pg_policies p
 WHERE p.schemaname='realtime' AND p.tablename='messages' AND p.policyname IN ('gm_r72_quiz_listen','gm_r76_reactions_send','gm_r76_reactions_listen')
$f$;
REVOKE ALL ON FUNCTION public.gm_r99_quiz_policy_roles() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r99_quiz_policy_roles() TO service_role;

-- R90's policies again (for gm_quiz_rt only); repairs a database where R77 ran after R90. No-op without realtime.messages.
SELECT public.gm_r90_quiz_policies();
COMMIT;
