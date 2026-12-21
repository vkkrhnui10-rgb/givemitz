-- R91 CANDIDATE (R90 is the live-quiz role candidate in PR 19) (finish 2, part ה, L18). Two sequences keep the default grants to anon and authenticated.
-- Why: gm_r66_mcp_calls_id_seq (R66) and gm_r67_deltas_id_seq (R67) were created by bigint identity / bigserial columns
-- and still carry USAGE, SELECT and UPDATE for anon and authenticated from the schema's default privileges. Their tables
-- are locked (RLS on, no grants), so nobody can read the rows, but anyone could call nextval/setval on them: setval
-- can push an id forward or back. Found by scripts/security/catalog-audit.sql (check 5, "sequence-grants").
-- What: revoke everything on the two sequences from PUBLIC, anon and authenticated. service_role and the owner keep theirs,
-- so the SECURITY DEFINER writers (and the identity defaults) work as before. No function is replaced, so no md5 guard.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r66_mcp_calls_id_seq') IS NULL THEN RAISE EXCEPTION 'R91_VERSION_DRIFT: R66 sequence missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r67_deltas_id_seq') IS NULL THEN RAISE EXCEPTION 'R91_VERSION_DRIFT: R67 sequence missing' USING errcode='55000'; END IF;
END $guard$;
REVOKE ALL ON SEQUENCE public.gm_r66_mcp_calls_id_seq, public.gm_r67_deltas_id_seq FROM PUBLIC, anon, authenticated;
COMMIT;
