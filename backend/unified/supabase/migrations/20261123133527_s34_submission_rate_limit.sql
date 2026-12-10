-- S34 P0 abuse closure: explicit per-profile rate budgets in the DB.
-- idempotent replays never consume quota. Per-profile locks serialize simultaneous
-- new writes without serializing all 5,000 campaign viewers or all reporters.
-- No new table or per-request public viewer overhead.
DO $migration$
DECLARE src text; patched text;
 anchor text:='insert into public.submissions(';
 before_insert text:= $guard$
 -- Serialize NEW report creation by profile, not by campaign/run.
 PERFORM pg_advisory_xact_lock(hashtextextended(
    'givemitz:submit-budget:' || p_run::text || ':' || p_profile::text,34571));
 -- A retry that arrived during another transaction gets the original receipt
 -- even if the new-report quota was reached between requests.
 SELECT * INTO v_prior FROM public.submissions
  WHERE run_id=p_run AND profile_id=p_profile AND client_request_id=p_client_request_id;
 IF FOUND THEN
  IF v_prior.mission_id IS DISTINCT FROM p_mission OR
     v_prior.quantity IS DISTINCT FROM p_quantity OR
     v_prior.answers IS DISTINCT FROM p_answers THEN
   RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505';END IF;
  RETURN v_prior.id;
 END IF;
 IF (SELECT count(*) FROM public.submissions WHERE run_id=p_run AND profile_id=p_profile
      AND created_at>clock_timestamp()-interval '15 minutes')>=50 OR
    (SELECT count(*) FROM public.submissions WHERE run_id=p_run AND profile_id=p_profile
      AND created_at>clock_timestamp()-interval '24 hours')>=300 THEN
  RAISE EXCEPTION 'GIVEMITZ_REPORT_RATE_LIMIT' USING errcode='P0001';
 END IF;
 $guard$;
BEGIN
 src:=pg_get_functiondef('public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb)'::regprocedure);
 IF md5(src)<>'9fa0dbb8a7723efa965b5cff5ebc9188' OR
    (length(src)-length(replace(src,anchor,'')))<>length(anchor) THEN
  RAISE EXCEPTION 'Source-exact submit contract drift: abort' USING errcode='55000';END IF;
 patched:=replace(src,anchor,before_insert||anchor);
 EXECUTE patched;
END $migration$;
REVOKE ALL ON FUNCTION public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb)
  TO service_role;
