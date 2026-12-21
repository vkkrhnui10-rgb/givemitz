-- R94 CANDIDATE (finish 3, part א: L20). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- gm_r63_admin, action 'settings', wrote the whole request body (up to 400 KB) into audit_events.metadata. Now only the three
-- checked fields are recorded (bonus_student_daily, bonus_teacher_daily, undo_minutes). The 400 KB request limit stays, because the
-- same function also takes the class-list import. Changed by an exact text replacement on the R63 body (md5 of prosrc).
-- Needs: R63 (applied on staging).
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r63_admin(uuid,uuid,text,jsonb)') IS NULL THEN RAISE EXCEPTION 'R94_VERSION_DRIFT: R63 missing' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r63_admin(uuid,uuid,text,jsonb)'::regprocedure)<>'857da427fd4baee4dd60a5d5d0c61def' THEN
  RAISE EXCEPTION 'R94_VERSION_DRIFT: gm_r63_admin changed (or R94 already applied)' USING errcode='55000'; END IF;
END $guard$;

DO $$ DECLARE s text; t text; BEGIN
 s:=pg_get_functiondef('public.gm_r63_admin(uuid,uuid,text,jsonb)'::regprocedure);
 t:=replace(s,'''school.settings'',p_args);',
  '''school.settings'',jsonb_build_object(''bonus_student_daily'',p_args->''bonus_student_daily'',''bonus_teacher_daily'',p_args->''bonus_teacher_daily'',''undo_minutes'',p_args->''undo_minutes''));  -- R94 (L20)');
 IF t=s THEN RAISE EXCEPTION 'R94_VERSION_DRIFT: settings audit line not found' USING errcode='55000'; END IF;
 EXECUTE t;
END $$;
COMMIT;
