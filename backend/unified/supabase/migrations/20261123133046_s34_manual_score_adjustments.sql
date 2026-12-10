-- S34 P0: auditable, signed score corrections without mutating approved ledgers.
-- A correction is NOT an approved task or a raffle entry. No synthetic feed event.
-- Source-exact migration protects against replacing unexpected DB function versions.
CREATE TABLE public.gm_score_adjustments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 run_id uuid NOT NULL,
 profile_id uuid NOT NULL,
 request_id uuid NOT NULL,
 actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 delta bigint NOT NULL CHECK (delta BETWEEN -5000 AND 5000 AND delta<>0),
 reason text NOT NULL CHECK (char_length(reason) BETWEEN 5 AND 300),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY (run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY (profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE RESTRICT,
 UNIQUE(run_id,request_id)
);
CREATE INDEX gm_score_adjustments_profile ON public.gm_score_adjustments(run_id,profile_id);
CREATE INDEX gm_score_adjustments_recent ON public.gm_score_adjustments(run_id,created_at DESC);
ALTER TABLE public.gm_score_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_score_adjustments FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.gm_score_adjustments TO service_role;
CREATE TRIGGER immutable_gm_score_adjustments BEFORE UPDATE OR DELETE
 ON public.gm_score_adjustments FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();

-- Strictly private, signed score feed for aggregates. PostgREST roles cannot
-- select this view; it respects the caller's RLS when queried with permissions.
CREATE VIEW public.gm_effective_score_ledger WITH (security_invoker=true) AS
 SELECT id,submission_id,campaign_id,run_id,profile_id,amount,created_at
 FROM public.score_ledger
 UNION ALL
 SELECT id,NULL::uuid AS submission_id,campaign_id,run_id,profile_id,
  delta AS amount,created_at
 FROM public.gm_score_adjustments;
REVOKE ALL ON public.gm_effective_score_ledger FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.gm_effective_score_ledger TO service_role;

CREATE OR REPLACE FUNCTION public.gm_adjust_score(
 p_owner uuid,p_campaign uuid,p_run uuid,p_profile uuid,
 p_request_id uuid,p_delta bigint,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_c public.campaigns%ROWTYPE;v_r public.campaign_runs%ROWTYPE;
 v_previous public.gm_score_adjustments%ROWTYPE;v_reason text;
 v_balance bigint;v_id uuid;
BEGIN
 v_reason:=btrim(coalesce(p_reason,''));
 IF p_owner IS NULL OR p_campaign IS NULL OR p_run IS NULL OR
  p_profile IS NULL OR p_request_id IS NULL OR p_delta IS NULL OR
  p_delta=0 OR p_delta < -5000 OR p_delta>5000 OR
  char_length(v_reason) NOT BETWEEN 5 AND 300 THEN
  RAISE EXCEPTION 'Invalid score correction' USING errcode='22023';END IF;
 SELECT c.* INTO v_c FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO v_r FROM public.campaign_runs r
 WHERE r.id=p_run AND r.campaign_id=p_campaign;
 IF NOT FOUND OR v_c.status NOT IN ('FREE_ACTIVE','LIVE','ENDED') OR
    v_r.status NOT IN ('ACTIVE','ENDED') OR
    v_r.ends_at < clock_timestamp()-interval '3 days' THEN
  RAISE EXCEPTION 'Run unavailable for corrections' USING errcode='23514';END IF;
 -- All correction writers lock the SAME participant row, preventing two
 -- concurrent debits from using the same old available balance.
 PERFORM 1 FROM public.participant_profiles pp
 WHERE pp.id=p_profile AND pp.campaign_id=p_campaign AND pp.archived_at IS NULL
 FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.participations pa
   WHERE pa.run_id=p_run AND pa.profile_id=p_profile) THEN
  RAISE EXCEPTION 'Profile not in this run' USING errcode='42501';END IF;
 SELECT * INTO v_previous FROM public.gm_score_adjustments
 WHERE run_id=p_run AND request_id=p_request_id;
 IF FOUND THEN
  IF v_previous.campaign_id<>p_campaign OR v_previous.profile_id<>p_profile OR
    v_previous.actor_id<>p_owner OR v_previous.delta<>p_delta OR
    v_previous.reason<>v_reason THEN
   RAISE EXCEPTION 'Correction request already used' USING errcode='23505';END IF;
  SELECT coalesce(sum(amount),0) INTO v_balance FROM public.gm_effective_score_ledger
   WHERE run_id=p_run AND profile_id=p_profile;
  RETURN jsonb_build_object('correction_id',v_previous.id,
    'already_applied',true,'current_points',v_balance);
 END IF;
 SELECT coalesce(sum(amount),0) INTO v_balance FROM public.gm_effective_score_ledger
 WHERE run_id=p_run AND profile_id=p_profile;
 IF v_balance+p_delta<0 OR v_balance+p_delta>1000000000 THEN
  RAISE EXCEPTION 'Correction would exceed score bounds' USING errcode='23514';END IF;
 INSERT INTO public.gm_score_adjustments(campaign_id,run_id,profile_id,request_id,
    actor_id,delta,reason) VALUES(p_campaign,p_run,p_profile,p_request_id,
    p_owner,p_delta,v_reason) RETURNING id INTO v_id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 VALUES(v_c.organization_id,p_campaign,p_owner,'score.corrected',v_id,
    jsonb_build_object('run_id',p_run,'profile_id',p_profile,'delta',p_delta,'reason',v_reason));
 -- Queue the NEXT shared CDN snapshot; never query DB for each public viewer.
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,
  config_hash=NULL,published_at=NULL,updated_at=clock_timestamp()
 WHERE campaign_id=p_campaign;
 RETURN jsonb_build_object('correction_id',v_id,'already_applied',false,
    'current_points',v_balance+p_delta);
END $$;
REVOKE ALL ON FUNCTION public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)
 TO service_role;

-- Synchronize all approved score consumers atomically. Existing functions are
-- pinned to the exact S33/S34 DB revision; a drifted function aborts migration.
-- Each replacement changes only score source, never auth, privacy or rewards.
DO $audit$
DECLARE r record;v_def text;v_new text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('gm_admin_campaign_analytics(uuid,uuid)','5d319a1b3f14918a5ba0273317eda2d1',1),
  ('gm_claim_public_snapshots(integer)','4a466a35b46094af848d455dbd92fe28',1),
  ('gm_participant_private_rank(uuid,uuid,text)','bca7ff61bb168b5c9ba764761e4c1fe5',1),
  ('gm_participant_progress(uuid,uuid,text)','cba5d71e329ea6dd572453f2afa16c13',1),
  ('gm_public_snapshot_payload(uuid)','c5a5a6e68866416385eed4d249e10d4e',3)
 ) AS x(signature,expected_md5,references_expected) LOOP
  v_def:=pg_get_functiondef(('public.'||r.signature)::regprocedure);
  IF md5(v_def)<>r.expected_md5 THEN
   RAISE EXCEPTION 'Source-exact aggregate dependency changed: %',r.signature USING errcode='55000';END IF;
  IF ((length(v_def)-length(replace(v_def,'public.score_ledger','')))/length('public.score_ledger'))<>r.references_expected
   THEN RAISE EXCEPTION 'Score source count changed: %',r.signature USING errcode='55000';END IF;
  v_new:=replace(v_def,'public.score_ledger','public.gm_effective_score_ledger');
  IF r.signature='gm_public_snapshot_payload(uuid)' THEN
   IF position('coalesce(sum(amount),0),count(*)' in lower(v_new))=0 THEN
     RAISE EXCEPTION 'Approved report counter contract changed' USING errcode='55000';END IF;
   -- Corrections contribute points but MUST NOT increase approved report count.
   v_new:=replace(v_new,'coalesce(sum(amount),0),count(*)',
      'coalesce(sum(amount),0),count(*) FILTER (WHERE submission_id IS NOT NULL)');
  END IF;
  EXECUTE v_new;
 END LOOP;
END $audit$;

-- Do not accidentally make a dynamically replaced DEFINER function public.
REVOKE ALL ON FUNCTION public.gm_public_snapshot_payload(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_claim_public_snapshots(integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_participant_progress(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_participant_private_rank(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_admin_campaign_analytics(uuid,uuid) FROM PUBLIC,anon,authenticated;
