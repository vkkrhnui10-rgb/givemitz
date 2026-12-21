-- Disposable-PG acceptance for R93 (finish 3, L17: no control, direction or invisible characters in a participant's name).
-- Fails without R93: a name with a right-to-left override is stored.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000093a1','owner93@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000093a1'; c uuid; r uuid; grp uuid; pa uuid; ok boolean; bad text; i int:=0;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R93 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grp FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 -- refused: right-to-left override, isolate, mark, zero-width space, BOM, soft hyphen, a control character
 FOREACH bad IN ARRAY ARRAY['אבי'||chr(8238)||'ftp.exe','דנה'||chr(8295),'יוסי'||chr(8207),'רו'||chr(8203)||'ני','שי'||chr(65279),'מי'||chr(173)||'כל','ליה'||chr(7)] LOOP
  i:=i+1; ok:=false;
  BEGIN PERFORM public.gm_enroll_with_recovery(c,r,bad,grp,repeat(to_hex(i),64)::text,repeat('d',64)); EXCEPTION WHEN OTHERS THEN ok:=SQLSTATE IN ('22023','P0001'); END;
  IF NOT ok THEN RAISE EXCEPTION 'L17: name with a hidden character stored (case %)',i; END IF;
 END LOOP;
 -- allowed: a Hebrew name, a name with an emoji sequence (zero-width joiner), spaces and a hyphen
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא בן-דוד',grp,repeat('a',64),repeat('d',64));
 PERFORM public.gm_enroll_with_recovery(c,r,'נוי '||chr(128104)||chr(8205)||chr(128105),grp,repeat('b',64),repeat('e',64));
 -- a later change of the name is checked too
 ok:=false; BEGIN UPDATE public.participant_profiles SET alias='x'||chr(8238)||'y' WHERE id=pa; EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'L17: rename to a hidden character stored'; END IF;
 UPDATE public.participant_profiles SET alias='תלמיד/ה שהוסר/ה' WHERE id=pa;   -- the R63 removal text still fits
 IF has_function_privilege('anon','public.gm_r93_alias_check()','EXECUTE') OR has_function_privilege('authenticated','public.gm_r93_alias_check()','EXECUTE') THEN
  RAISE EXCEPTION 'trigger function open to browser roles'; END IF;
 RAISE NOTICE 'R93 PASS';
END $t$;
ROLLBACK;
