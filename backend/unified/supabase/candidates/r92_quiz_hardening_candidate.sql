-- R92 CANDIDATE (finish 3, part א: L13 join code, L21 size limits). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- L13: the 6-digit game code of a live quiz run was made with random(); now it comes from extensions.gen_random_bytes (CSPRNG),
--      same format ^[1-8][0-9]{5}$, same retry on a clash. Changed by an exact text replacement on the R72 body (md5 of prosrc).
-- L21: the run's settings, host and public_view (broadcast to every player) had no size limit. CHECK constraints, NOT VALID so
--      existing rows are not re-checked: settings and host up to 8 KB, public_view up to 16 KB. The engine's real views are far below
--      that (5 leaders, 24 lobby names, one question of at most 240 + 6x90 characters). A bigger write fails with 23514 (INVALID_INPUT).
--      The allowed-keys list from the finding is NOT done here (see the PR: the view's keys change with the engine).
-- Needs: R72 (applied on staging 2026-12-15), R76.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)') IS NULL OR to_regclass('public.gm_r72_runs') IS NULL THEN
  RAISE EXCEPTION 'R92_VERSION_DRIFT: R72 missing' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)'::regprocedure) NOT IN ('40ce5c8ccc7f77766c4464c62548315e','59e5ce36abc158ab6ac14d613d179386') THEN  -- repo body / staging body (same code, comments stripped)
  RAISE EXCEPTION 'R92_VERSION_DRIFT: gm_r72_run_start changed (or R92 already applied)' USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conname='gm_r92_runs_public_view_size') THEN RAISE EXCEPTION 'R92_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

DO $$ DECLARE s text; t text; BEGIN
 s:=pg_get_functiondef('public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)'::regprocedure);
 t:=replace(s,'  v_code:=(1+floor(random()*8))::int::text||lpad(floor(random()*100000)::int::text,5,''0'');',
  '  v_code:=(100000+mod((''x''||encode(extensions.gen_random_bytes(6),''hex''))::bit(48)::bigint,800000))::text;  -- R92 (L13): CSPRNG, 100000..899999');
 IF t=s THEN RAISE EXCEPTION 'R92_VERSION_DRIFT: code line not found' USING errcode='55000'; END IF;
 EXECUTE t;
END $$;

ALTER TABLE public.gm_r72_runs
 ADD CONSTRAINT gm_r92_runs_settings_size CHECK(octet_length(settings::text)<=8192) NOT VALID,
 ADD CONSTRAINT gm_r92_runs_host_size CHECK(octet_length(host::text)<=8192) NOT VALID,
 ADD CONSTRAINT gm_r92_runs_public_view_size CHECK(public_view IS NULL OR octet_length(public_view::text)<=16384) NOT VALID;
COMMIT;
