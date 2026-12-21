-- R89 CANDIDATE (M8 in docs/FINISH_REPORT.md). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- "Remove a student" (gm_r63_erase) also clears the live quiz tables, which R72 added after R63:
--  * gm_r72_players: the name becomes 'תלמיד/ה שהוסר/ה' and the player is marked removed (out of the lobby and the standings);
--  * gm_r72_runs.public_view (the snapshot every player and the projector screen read): every string that is exactly the old name
--    becomes 'תלמיד/ה שהוסר/ה', in every run of the campaign;
--  * so gm_r72_public (the projector, up to 2 hours after a run) shows no copy of the name.
-- Added by an exact text replacement just before the audit row of gm_r63_erase; drift guard on its body (md5 of prosrc).
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r63_erase(uuid,uuid,uuid)') IS NULL OR to_regclass('public.gm_r72_players') IS NULL OR to_regclass('public.gm_r72_runs') IS NULL THEN
  RAISE EXCEPTION 'R89_VERSION_DRIFT: R63/R72 missing' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r63_erase(uuid,uuid,uuid)'::regprocedure)<>'68eac43b4ad1ede1afd67c46e54f6c43' THEN
  RAISE EXCEPTION 'R89_VERSION_DRIFT: gm_r63_erase is not the R63 body (or R89 already applied)' USING errcode='55000'; END IF;
END $guard$;

DO $$ DECLARE s text; t text; a text:=' INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)'||chr(10)||
  '  VALUES(c.organization_id,p_campaign,p_actor,''school.student_removed''';
BEGIN
 s:=pg_get_functiondef('public.gm_r63_erase(uuid,uuid,uuid)'::regprocedure);
 IF (length(s)-length(replace(s,a,'')))<>length(a) THEN RAISE EXCEPTION 'R89_VERSION_DRIFT: audit row not found once' USING errcode='55000'; END IF;
 t:=replace(s,a,
  ' -- R89: the live quiz kept its own copy of the name (players list and the public snapshot of each run)'||chr(10)||
  ' UPDATE public.gm_r72_players SET name=''תלמיד/ה שהוסר/ה'', removed=true WHERE profile_id=p_profile AND (name<>''תלמיד/ה שהוסר/ה'' OR NOT removed);'||chr(10)||
  ' IF v_old IS NOT NULL THEN'||chr(10)||
  '  UPDATE public.gm_r72_runs SET public_view=replace(public_view::text,to_jsonb(v_old)::text,to_jsonb(''תלמיד/ה שהוסר/ה''::text)::text)::jsonb'||chr(10)||
  '   WHERE campaign_id=p_campaign AND public_view IS NOT NULL AND strpos(public_view::text,to_jsonb(v_old)::text)>0;'||chr(10)||
  ' END IF;'||chr(10)||a);
 EXECUTE t;
END $$;
COMMIT;
