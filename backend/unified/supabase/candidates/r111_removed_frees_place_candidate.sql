-- R111 CANDIDATE (Duet round 2, F-DAY-01, 24.12.2026). NOT APPLIED. After R110.
-- A participant the organiser removed kept a place in the package: the dashboard said "2 of 3" and the next child was refused with
-- "full". Every count of people in a run now goes through one function that leaves removed profiles out: joining (site and phone),
-- student cards, the operator's capacity warning, and the number shown on the page, the dashboard and the results.
-- Text replacement with an exact number of places per function: anything else on the server stops the whole transaction.
BEGIN;
CREATE FUNCTION public.gm_r111_people(p_run uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
 SELECT count(*) FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id WHERE pa.run_id=p_run AND pp.archived_at IS NULL
$f$;
REVOKE ALL ON FUNCTION public.gm_r111_people(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r111_people(uuid) TO service_role;
DO $m$
DECLARE w record; f regprocedure; s text; n int;
 re_paren constant text:='\(SELECT count\(\*\) FROM public\.participations(?: p)? WHERE (?:campaign_id=c\.id AND )?(?:p\.)?run_id=(\(public\.gm_r63_active_run\(p_campaign\)\)\.id|[A-Za-z_.]+)\)';
 re_into constant text:='select count\(\*\) into (v_n|v_count) from public\.participations where run_id=(p_run|r\.id);';
BEGIN
 FOR w IN SELECT * FROM (VALUES ('gm_enroll',1),('gm_r103_phone_step',1),('gm_r63_on_run',1),('gm_r63_admin',3),('gm_r60_admin',1),('gm_public_snapshot_payload',1),
  ('gm_admin_campaign_analytics',1),('gm_s42_coach',1),('gm_r21_result_snapshot',1),('gm_r58_facts',1)) v(fn,places) LOOP
  SELECT p.oid::regprocedure INTO STRICT f FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=w.fn;
  s:=pg_get_functiondef(f);
  SELECT (SELECT count(*) FROM regexp_matches(s,re_paren,'g'))+(SELECT count(*) FROM regexp_matches(s,re_into,'g')) INTO n;
  IF n<>w.places THEN RAISE EXCEPTION 'R111_VERSION_DRIFT: % has % places, expected %',w.fn,n,w.places USING errcode='55000'; END IF;
  EXECUTE regexp_replace(regexp_replace(s,re_paren,'public.gm_r111_people(\1)','g'),re_into,'\1:=public.gm_r111_people(\2);','g');
 END LOOP;
END $m$;
COMMIT;
