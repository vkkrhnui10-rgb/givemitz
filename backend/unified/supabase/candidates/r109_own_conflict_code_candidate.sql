-- R109 CANDIDATE (Duet part 10, checked on the code 24.12.2026). NOT APPLIED. After R105-R108.
-- PostgREST repeats a call by itself for as long as the database answers SQLSTATE 40001 ("serialization failure, try again").
-- Our functions used that code for answers that never change by repeating: "someone else edited this", "these chapters are
-- taken", "the quiz has already moved on". Each such answer became an endless loop on the database until the request timed out.
-- Our own answer gets our own code, GM409. The real 40001 of PostgreSQL stays, and is still repeated.
-- Only the literal code changes, in every function that raises it. No table, no signature, no permission changes.
-- The Edge functions of this version know both codes, so they are deployed BEFORE this file is applied.
BEGIN;
DO $g$ BEGIN
 IF to_regprocedure('public.gm_r107_end_now(uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'R109: apply R105-R108 first' USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc LIKE '%GM409%') THEN RAISE EXCEPTION 'R109 already applied' USING errcode='55000'; END IF;
END $g$;
DO $m$ DECLARE f record; d text; n integer:=0; BEGIN
 FOR f IN SELECT oid,pg_get_functiondef(oid) def FROM pg_proc WHERE pronamespace='public'::regnamespace AND prokind='f' AND prosrc LIKE '%''40001''%' LOOP
  -- what we raise ourselves
  d:=regexp_replace(f.def,$r$(errcode\s*=\s*)'40001'$r$,$r$\1'GM409'$r$,'gi');
  d:=replace(d,$r$'Conflicting report retry; please retry' THEN '40001'$r$,$r$'Conflicting report retry; please retry' THEN 'GM409'$r$);
  -- whoever listened for 40001 listens for both
  d:=regexp_replace(d,$r$SQLSTATE '40001'$r$,$r$SQLSTATE '40001' OR SQLSTATE 'GM409'$r$,'g');
  d:=replace(d,$r$WHEN '40001' THEN 'CONFLICT'$r$,$r$WHEN '40001' THEN 'CONFLICT' WHEN 'GM409' THEN 'CONFLICT'$r$);
  d:=regexp_replace(d,$r$([(,]\s*)'40001'$r$,$r$\1'40001','GM409'$r$,'g');
  IF d<>f.def THEN EXECUTE d; n:=n+1; END IF;
 END LOOP;
 IF n<14 THEN RAISE EXCEPTION 'R109: only % functions changed',n USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosrc ~* 'errcode\s*=\s*''40001''') THEN RAISE EXCEPTION 'R109: a function still raises 40001'; END IF;
END $m$;
COMMIT;
