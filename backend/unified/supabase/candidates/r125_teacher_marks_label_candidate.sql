-- R125 CANDIDATE (31.12.2026). A task that the teacher marks showed a child "I did it!", and the press was refused.
-- The public file now says of such a task reported_by = 'teacher', and the page writes "the teacher marks" instead of the button.
-- One small helper and one exact text replacement inside gm_public_snapshot_payload_v2; same signature, grants and every other key. No personal data.
-- After it: deploy snapshot-publisher (it lets the new key through). In either order nothing breaks. To undo: the reverse replacement.
BEGIN;
-- the task modes stay closed to every role: one small question is answered, about one task
CREATE FUNCTION public.gm_r125_teacher_marks(p_mission uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS
 $f$ SELECT t.mode FROM public.gm_r63_task_modes t WHERE t.mission_id=p_mission AND t.mode='teacher' $f$;
REVOKE ALL ON FUNCTION public.gm_r125_teacher_marks(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r125_teacher_marks(uuid) TO service_role;
DO $g$
DECLARE f regprocedure:=to_regprocedure('public.gm_public_snapshot_payload_v2(uuid)'); d text; a text:=$a$'quiz',EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys k WHERE k.mission_id=m.id)$a$;
BEGIN
 IF f IS NULL OR to_regclass('public.gm_r63_task_modes') IS NULL THEN RAISE EXCEPTION 'R125_VERSION_DRIFT: missing' USING errcode='55000'; END IF;
 d:=pg_get_functiondef(f);
 IF position('reported_by' IN d)>0 OR (length(d)-length(replace(d,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'R125_VERSION_DRIFT: payload' USING errcode='55000'; END IF;
 EXECUTE replace(d,a,a||$b$,'reported_by',public.gm_r125_teacher_marks(m.id)$b$);
END $g$;
COMMIT;
