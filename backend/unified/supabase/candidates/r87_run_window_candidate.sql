-- R87 CANDIDATE (M6 in docs/FINISH_REPORT.md). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- "The run is open" means status='ACTIVE' AND now() < ends_at, everywhere that gives points, tickets or boxes by hand or by game.
-- Nothing moves a run to ENDED when ends_at passes, so a status check alone let these keep paying after the campaign ended:
--  * gm_r78_grant, gm_r80_staff_grant (raffle tickets): were status NOT IN ('CANCELLED','ENDED'). Outside the window: 'Run not open' (55000,
--    the edge answers RUN_CLOSED, as before for an ended run).
--  * gm_r56_box_grant (manual box, R85 body), gm_r74_spin (daily wheel), gm_r71_catch_claim ("תפוס"): outside the window 'Run is over'
--    (P2606, the edge answers RUN_OVER).
-- Each function is changed by an exact text replacement on its current body; a drifted body aborts the whole candidate (md5 of prosrc).
BEGIN;
DO $guard$ DECLARE want jsonb:='{
  "public.gm_r78_grant(uuid,uuid,uuid,uuid,integer,text,uuid)":"fa0ce988a590e35e806b930292517c52",
  "public.gm_r80_staff_grant(uuid,uuid,uuid,uuid,integer,text,uuid)":"ec0ee902e09502e2261b3839e6514482",
  "public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)":"f00ce0bd0b3daff21aab1a2c4231e0a8",
  "public.gm_r74_spin(uuid,uuid,uuid,text)":"f295897775824dcc5c66526da12ca964",
  "public.gm_r71_catch_claim(uuid,uuid,uuid,text)":"e61e7dca2fe20fe99eb181b3c828c742"}'; k text;
BEGIN
 IF to_regprocedure('public.gm_r87_run_open(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'R87_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 FOR k IN SELECT jsonb_object_keys(want) LOOP
  IF to_regprocedure(k) IS NULL THEN RAISE EXCEPTION 'R87_VERSION_DRIFT: % missing', k USING errcode='55000'; END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(k))<>want->>k THEN RAISE EXCEPTION 'R87_VERSION_DRIFT: % changed', k USING errcode='55000'; END IF;
 END LOOP;
END $guard$;

-- the one definition of "open": the run is ACTIVE and its end time has not passed
CREATE FUNCTION public.gm_r87_run_open(p_run uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND status='ACTIVE' AND clock_timestamp()<ends_at);
$f$;
REVOKE ALL ON FUNCTION public.gm_r87_run_open(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r87_run_open(uuid) TO service_role;

DO $$ DECLARE s text; t text;
 PROCEDURE_ text;
BEGIN
 -- tickets by a manager (R78/R80 body) and by a guide (R80)
 FOREACH PROCEDURE_ IN ARRAY ARRAY['public.gm_r78_grant(uuid,uuid,uuid,uuid,integer,text,uuid)','public.gm_r80_staff_grant(uuid,uuid,uuid,uuid,integer,text,uuid)'] LOOP
  s:=pg_get_functiondef(to_regprocedure(PROCEDURE_));
  t:=replace(s,'AND r.status NOT IN (''CANCELLED'',''ENDED'') FOR SHARE OF r;','AND r.status=''ACTIVE'' AND clock_timestamp()<r.ends_at FOR SHARE OF r;');
  IF t=s OR (length(s)-length(replace(s,'NOT IN (''CANCELLED'',''ENDED'') FOR SHARE OF r','')))<>length('NOT IN (''CANCELLED'',''ENDED'') FOR SHARE OF r') THEN
   RAISE EXCEPTION 'R87_VERSION_DRIFT: run check not found once in %', PROCEDURE_ USING errcode='55000'; END IF;
  EXECUTE t;
 END LOOP;
 -- manual box (R85 body): the status check stays, the end time is added right after it
 s:=pg_get_functiondef('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)'::regprocedure);
 t:=replace(s,' IF c.status NOT IN (''FREE_ACTIVE'',''LIVE'') OR r.status<>''ACTIVE'' THEN RAISE EXCEPTION ''Campaign run not active'' USING errcode=''22023''; END IF;',
  ' IF c.status NOT IN (''FREE_ACTIVE'',''LIVE'') OR r.status<>''ACTIVE'' THEN RAISE EXCEPTION ''Campaign run not active'' USING errcode=''22023''; END IF;'||chr(10)||
  ' IF clock_timestamp()>=r.ends_at THEN RAISE EXCEPTION ''Run is over'' USING errcode=''P2606''; END IF;');
 IF t=s THEN RAISE EXCEPTION 'R87_VERSION_DRIFT: box run check not found' USING errcode='55000'; END IF;
 EXECUTE t;
 -- daily wheel: right after the participant check
 s:=pg_get_functiondef('public.gm_r74_spin(uuid,uuid,uuid,text)'::regprocedure);
 t:=replace(s,' c:=public.gm_r74_participant(p_campaign,p_run,p_profile,p_credential_hash);',
  ' c:=public.gm_r74_participant(p_campaign,p_run,p_profile,p_credential_hash);'||chr(10)||
  ' IF NOT public.gm_r87_run_open(p_run) THEN RAISE EXCEPTION ''Run is over'' USING errcode=''P2606''; END IF;');
 IF t=s THEN RAISE EXCEPTION 'R87_VERSION_DRIFT: wheel participant check not found' USING errcode='55000'; END IF;
 EXECUTE t;
 -- daily catch ("תפוס"): right after the participant check
 s:=pg_get_functiondef('public.gm_r71_catch_claim(uuid,uuid,uuid,text)'::regprocedure);
 t:=replace(s,' c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);',
  ' c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);'||chr(10)||
  ' IF NOT public.gm_r87_run_open(p_run) THEN RAISE EXCEPTION ''Run is over'' USING errcode=''P2606''; END IF;');
 IF t=s THEN RAISE EXCEPTION 'R87_VERSION_DRIFT: catch participant check not found' USING errcode='55000'; END IF;
 EXECUTE t;
END $$;
COMMIT;
