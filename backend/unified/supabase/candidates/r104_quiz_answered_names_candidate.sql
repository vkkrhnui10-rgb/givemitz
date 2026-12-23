-- R104 CANDIDATE. Disposable PG first, then staging after the owner's "כן".
-- The big screen of a LIVE quiz never learned who answers: its stored view is written when the question opens (0 answers) and
-- answers do not rewrite it. Now its own read also carries the count and the last names of the open question (one screen reads,
-- never the players), and the split at the reveal carries the names of the fastest who were right. Names only, never a choice.
-- Exact text replacement on the R72 bodies; guard = md5.
BEGIN;
DO $g$ DECLARE s text; a text; BEGIN
 IF to_regprocedure('public.gm_r72_public(text)') IS NULL OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r72_public(text)'::regprocedure)<>'4f7039abf8ad10a9b2edbac21edf7031'
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r72_distribution(uuid,integer)'::regprocedure)<>'42d24f7b9d552c1a783ff6c38b8d55da' THEN
  RAISE EXCEPTION 'R104_VERSION_DRIFT: not the R72 bodies (or R104 already applied)' USING errcode='55000'; END IF;
 s:=pg_get_functiondef('public.gm_r72_public(text)'::regprocedure); a:='''lobby'',CASE WHEN r.state=''LOBBY''';
 IF length(s)-length(replace(s,a,''))<>length(a) THEN RAISE EXCEPTION 'R104_VERSION_DRIFT: public' USING errcode='55000'; END IF;
 EXECUTE replace(s,a,$x$'answered',CASE WHEN r.state='QUESTION_OPEN' THEN jsonb_build_object('n',(SELECT count(*) FROM public.gm_r72_answers WHERE run_id=r.id AND q=r.q),
   'recent',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'avatar',avatar) ORDER BY created_at),'[]'::jsonb) FROM (SELECT p.name,p.avatar,an.created_at FROM public.gm_r72_answers an JOIN public.gm_r72_players p ON p.run_id=an.run_id AND p.profile_id=an.profile_id AND NOT p.removed WHERE an.run_id=r.id AND an.q=r.q ORDER BY an.created_at DESC LIMIT 12) y)) END,
  $x$||a);
 s:=pg_get_functiondef('public.gm_r72_distribution(uuid,integer)'::regprocedure); a:='''answered'',(SELECT count(*) FROM ans)';
 IF length(s)-length(replace(s,a,''))<>length(a) THEN RAISE EXCEPTION 'R104_VERSION_DRIFT: distribution' USING errcode='55000'; END IF;
 EXECUTE replace(s,a,$x$'right',(SELECT coalesce(jsonb_agg(name ORDER BY at_ms,name),'[]'::jsonb) FROM (SELECT p.name,ans.at_ms FROM ans JOIN public.gm_r72_players p ON p.run_id=ans.run_id AND p.profile_id=ans.profile_id WHERE ans.correct ORDER BY ans.at_ms,p.name LIMIT 12) y),
 $x$||a);
END $g$;
COMMIT;
