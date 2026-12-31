-- R128 CANDIDATE (31.12.2026). Four corrections from the check of all the features. No new table, no new permission.
-- 1. gm_r72_join: with hidden names, children who joined in the same moment all got the same number ("player 1"). One join at a time per
--    room now, so every number is given once.
-- 2. gm_r72_report: the organiser's own report shows the real names (the room and the screen stay as the organiser chose). The same people
--    as before may read it: gm_r72_access. A removed participant keeps the name from the room.
-- 3. gm_r63_stats: "reported by themselves today" counted only tasks with a saved "who reports" row; a task without one is the students' own.
-- 4. gm_public_snapshot_payload_v2: the hours in which a task may be reported (report_from, report_to), so the page can say them. No personal data.
-- After it: deploy snapshot-publisher. To undo: the reverse replacements.
BEGIN;
CREATE FUNCTION public.gm_r128_hours(p_mission uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS
 $f$ SELECT coalesce((SELECT jsonb_build_object('report_from',to_char(t.window_start,'HH24:MI'),'report_to',to_char(t.window_end,'HH24:MI')) FROM public.gm_r63_task_modes t
   WHERE t.mission_id=p_mission AND t.window_start IS NOT NULL AND t.window_end IS NOT NULL),'{}'::jsonb) $f$;
REVOKE ALL ON FUNCTION public.gm_r128_hours(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r128_hours(uuid) TO service_role;
DO $g$
DECLARE x record; f regprocedure; d text;
BEGIN
 FOR x IN SELECT * FROM (VALUES
  ('public.gm_r72_join(uuid,uuid,uuid,text,uuid,text)', $a$  IF (SELECT count(*) FROM public.gm_r72_players WHERE run_id=r.id)>=2000$a$, $b$  PERFORM pg_advisory_xact_lock(hashtextextended('gm:r72:join:'||r.id::text,0)); -- R128: a number is given once
  IF (SELECT count(*) FROM public.gm_r72_players WHERE run_id=r.id)>=2000$b$),
  ('public.gm_r72_report(uuid,uuid,uuid)', $a$'standings',public.gm_r72_standings(r.id),$a$, $b$'standings',(SELECT coalesce(jsonb_agg(s.v||jsonb_build_object('name',coalesce((SELECT pp.alias FROM public.participant_profiles pp
    WHERE pp.id=(s.v->>'playerId')::uuid AND pp.campaign_id=c.id AND pp.archived_at IS NULL),s.v->>'name')) ORDER BY s.ord),'[]'::jsonb) FROM jsonb_array_elements(public.gm_r72_standings(r.id)) WITH ORDINALITY s(v,ord)),$b$),
  ('public.gm_r63_stats(uuid,uuid,integer)', $a$FROM public.submissions s JOIN public.gm_r63_task_modes t$a$, $b$FROM public.submissions s LEFT JOIN public.gm_r63_task_modes t$b$),
  ('public.gm_public_snapshot_payload_v2(uuid)', $a$'reported_by',public.gm_r125_teacher_marks(m.id))$a$, $b$'reported_by',public.gm_r125_teacher_marks(m.id))||public.gm_r128_hours(m.id)$b$)) v(sig,was,now_)
 LOOP
  f:=to_regprocedure(x.sig);
  IF f IS NULL THEN RAISE EXCEPTION 'R128_VERSION_DRIFT: % is missing',x.sig USING errcode='55000'; END IF;
  d:=pg_get_functiondef(f);
  IF (length(d)-length(replace(d,x.was,'')))/length(x.was)<>1 THEN RAISE EXCEPTION 'R128_VERSION_DRIFT: %',x.sig USING errcode='55000'; END IF;
  EXECUTE replace(d,x.was,x.now_);
 END LOOP;
END $g$;
COMMIT;
