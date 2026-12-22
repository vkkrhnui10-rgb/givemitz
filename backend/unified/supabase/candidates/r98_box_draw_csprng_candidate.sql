-- R98 CANDIDATE (L14 for a database that already has R70). Disposable PG first, then staging after the owner's "כן".
-- R70 was applied on staging on 2026-12-21 with random(); finish 3 (PR 23) then edited r70 in place. An applied candidate is never
-- edited, so r70 is back to the applied text and this file delivers the change: the box draw takes a whole number in [0, v_tot)
-- from extensions.gen_random_bytes with rejection sampling, like gm_raffle_pick_entry. Odds are unchanged.
-- Exact text replacement on the R70 body, guard = md5 of prosrc. Needs: R70. (R97 is reserved for the ticket screen.)
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'R98_VERSION_DRIFT: R56 missing' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)'::regprocedure)<>'0b392626cfd8b84fe6d78154a0ed0308' THEN
  RAISE EXCEPTION 'R98_VERSION_DRIFT: gm_r56_grant_core is not the R70 body (or R98 already applied)' USING errcode='55000'; END IF;
END $guard$;

DO $$ DECLARE s text; t text; a text:=' v_i integer:=0; v_drawn text;'; b text:='  v_x:=random()*v_tot; v_i:=0;'; BEGIN
 s:=pg_get_functiondef('public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)'::regprocedure);
 IF length(s)-length(replace(s,a,''))<>length(a) OR length(s)-length(replace(s,b,''))<>length(b) THEN
  RAISE EXCEPTION 'R98_VERSION_DRIFT: draw lines not found once' USING errcode='55000'; END IF;
 t:=replace(s,a,' v_i integer:=0; v_e bytea; v_lim numeric; v_k integer; v_drawn text;');
 t:=replace(t,b,
  '  -- R98 (L14): a whole number in [0, v_tot) from the CSPRNG, unbiased (rejection sampling)'||chr(10)||
  '  v_lim:=floor(18446744073709551616::numeric/v_tot)*v_tot;'||chr(10)||
  '  LOOP v_e:=extensions.gen_random_bytes(8); v_x:=0; FOR v_k IN 0..7 LOOP v_x:=v_x*256+get_byte(v_e,v_k); END LOOP; EXIT WHEN v_x<v_lim; END LOOP;'||chr(10)||
  '  v_x:=mod(v_x,v_tot); v_i:=0;');
 EXECUTE t;
END $$;
COMMIT;
