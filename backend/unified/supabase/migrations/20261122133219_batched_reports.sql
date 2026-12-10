-- GiveMitz v0.11 candidate — One DB RPC call for a batch of participant reports.
-- Apply only AFTER migrations 0001, 0002 and 0003 on ISOLATED STAGING.
-- COMMERCIAL NO-GO until PG17, concurrency, RLS and restore tests pass.
-- No new way to award points: delegates every report to authoritative gm_submit.
CREATE OR REPLACE FUNCTION public.gm_submit_batch(p_reports jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_report jsonb;
  v_output jsonb := '[]'::jsonb;
  v_submission uuid;
  v_state text;
  v_request text;
BEGIN
  IF jsonb_typeof(p_reports) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid report batch' USING errcode = '22023';
  END IF;
  IF jsonb_array_length(p_reports) < 1 OR jsonb_array_length(p_reports) > 20 THEN
    RAISE EXCEPTION 'Invalid report batch size' USING errcode = '22023';
  END IF;

  FOR v_report IN SELECT value FROM jsonb_array_elements(p_reports) LOOP
    v_request := v_report->>'client_request_id';
    BEGIN
      v_submission := public.gm_submit(
        (v_report->>'campaign_id')::uuid,
        (v_report->>'run_id')::uuid,
        (v_report->>'mission_id')::uuid,
        (v_report->>'profile_id')::uuid,
        (v_report->>'credential_hash')::text,
        v_request::uuid,
        (v_report->>'quantity')::numeric,
        v_report->'answers'
      );
      v_output := v_output || jsonb_build_array(jsonb_build_object(
        'client_request_id',v_request,'status','accepted','submission_id',v_submission
      ));
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
      -- The batch continues independently: a malformed row cannot erase other ACKs.
      -- No database exception details or private credentials appear in user-visible output.
      v_output := v_output || jsonb_build_array(jsonb_build_object(
        'client_request_id',v_request,
        'status',CASE WHEN v_state IN ('40001','40P01','53300','53400','57P01','57P02','57P03','08000','08001','08006') THEN 'retry' ELSE 'rejected' END,
        'error','הדיווח לא אושר; בדקו שהקמפיין והמשימה פעילים ופרטי הדיווח תקינים.'
      ));
    END;
  END LOOP;
  RETURN v_output;
END;
$$;
-- RPC must be available ONLY to trusted Edge code using service_role.
REVOKE ALL ON FUNCTION public.gm_submit_batch(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gm_submit_batch(jsonb) TO service_role;
