-- R100 CANDIDATE (fixes the r89 finding of finish 4). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- "Remove a student" (gm_r63_erase) cleared the student's name from the live quiz snapshot (gm_r72_runs.public_view) by replacing
-- EVERY string equal to the name. A student named "ירושלים" also erased the answer "ירושלים" from the quiz screen.
-- Now only a player's name is replaced: a string under the key "name", anywhere in the snapshot, at any depth. The question, the
-- answers, the explanation and the quiz title have no such key, so they never change. The host is not a player: the top-level
-- "host" object is left as it is. A new list of players added later is still covered, because the key decides and not a fixed path.
-- The player's own row (gm_r72_players) and everything else in gm_r63_erase stay exactly as R89 left them.
-- Exact text replacement on the R89 body; guard = md5 of prosrc (checked on 2026-12-22: the repo chain and staging have the same body).
-- Needs: R72, R89.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r63_erase(uuid,uuid,uuid)') IS NULL OR to_regclass('public.gm_r72_runs') IS NULL THEN
  RAISE EXCEPTION 'R100_VERSION_DRIFT: R63/R72 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r100_scrub_name(jsonb,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'R100_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r63_erase(uuid,uuid,uuid)'::regprocedure) <>'4a6c76d8569b7f5c8142c4f2bf04b243' THEN
  RAISE EXCEPTION 'R100_VERSION_DRIFT: gm_r63_erase is not the R89 body' USING errcode='55000'; END IF;
END $guard$;

-- p_view with every string under a "name" key that is exactly p_old replaced by p_new; everything else is returned unchanged
CREATE FUNCTION public.gm_r100_scrub_name(p_view jsonb, p_old text, p_new text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $f$
BEGIN
 IF jsonb_typeof(p_view)='object' THEN
  RETURN COALESCE((SELECT jsonb_object_agg(e.key,CASE WHEN e.key='name' AND e.value=to_jsonb(p_old) THEN to_jsonb(p_new) ELSE public.gm_r100_scrub_name(e.value,p_old,p_new) END) FROM jsonb_each(p_view) e),'{}'::jsonb);
 ELSIF jsonb_typeof(p_view)='array' THEN
  RETURN COALESCE((SELECT jsonb_agg(public.gm_r100_scrub_name(e.value,p_old,p_new) ORDER BY e.ordinality) FROM jsonb_array_elements(p_view) WITH ORDINALITY e),'[]'::jsonb);
 END IF;
 RETURN p_view;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r100_scrub_name(jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;

DO $$ DECLARE s text; t text; a text:='SET public_view=replace(public_view::text,to_jsonb(v_old)::text,to_jsonb(''תלמיד/ה שהוסר/ה''::text)::text)::jsonb'; BEGIN
 s:=pg_get_functiondef('public.gm_r63_erase(uuid,uuid,uuid)'::regprocedure);
 IF length(s)-length(replace(s,a,''))<>length(a) THEN RAISE EXCEPTION 'R100_VERSION_DRIFT: snapshot line not found once' USING errcode='55000'; END IF;
 t:=replace(s,a,'SET public_view=public.gm_r100_scrub_name(public_view-''host'',v_old,''תלמיד/ה שהוסר/ה'')||CASE WHEN public_view?''host'' THEN jsonb_build_object(''host'',public_view->''host'') ELSE ''{}''::jsonb END');
 EXECUTE t;
END $$;
COMMIT;
