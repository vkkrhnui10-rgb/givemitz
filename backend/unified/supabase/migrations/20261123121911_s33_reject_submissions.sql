-- S33 final audit: owner-only, atomic, idempotent rejection of pending reports.
-- Rejections never mint or revoke score/impact/reward ledger entries.
-- The reason is private; no public CDN projection reads submissions or audits.
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS decision_reason text;
ALTER TABLE public.submissions
  ADD CONSTRAINT gm_submissions_decision_reason_length
  CHECK (decision_reason IS NULL OR char_length(decision_reason) BETWEEN 3 AND 300);

CREATE OR REPLACE FUNCTION public.gm_reject_submission(
  p_owner uuid,p_submission uuid,p_reason text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE v_s public.submissions%ROWTYPE;v_org uuid;v_reason text;
BEGIN
  v_reason:=btrim(coalesce(p_reason,''));
  IF p_owner IS NULL OR p_submission IS NULL OR
     char_length(v_reason) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Invalid rejection request' USING errcode='22023';
  END IF;
  -- Serializes a reject-vs-approve race on the exact same report row.
  SELECT * INTO v_s FROM public.submissions WHERE id=p_submission FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report unavailable' USING errcode='42501';END IF;
  SELECT c.organization_id INTO v_org
  FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id
  WHERE c.id=v_s.campaign_id AND o.owner_id=p_owner;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report unavailable' USING errcode='42501';END IF;
  IF v_s.status='REJECTED' THEN
    IF v_s.decision_reason IS DISTINCT FROM v_reason THEN
      RAISE EXCEPTION 'Rejection reason already recorded' USING errcode='23514';
    END IF;
    RETURN 'ALREADY_REJECTED';
  END IF;
  IF v_s.status<>'PENDING' THEN
    RAISE EXCEPTION 'Report already decided' USING errcode='23514';
  END IF;
  UPDATE public.submissions SET
    status='REJECTED',decided_by=p_owner,decided_at=clock_timestamp(),
    decision_reason=v_reason
  WHERE id=v_s.id;
  INSERT INTO public.audit_events(
    organization_id,campaign_id,actor_id,action,subject_id,metadata
  ) VALUES(
    v_org,v_s.campaign_id,p_owner,'submission.rejected',v_s.id,
    jsonb_build_object('reason',v_reason)
  );
  RETURN 'REJECTED';
END $$;
REVOKE ALL ON FUNCTION public.gm_reject_submission(uuid,uuid,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_reject_submission(uuid,uuid,text)
  TO service_role;
