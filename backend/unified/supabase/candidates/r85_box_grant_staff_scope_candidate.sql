-- R85 CANDIDATE (M4 in docs/FINISH_REPORT.md). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- Manual box grants by someone who is not the owner:
--  * only to participants of the giver's own group (a staff row with a group_id; staff without a group cannot grant at all),
--  * at most 20 manual boxes a day per giver (campaign day, campaign time zone),
--  * the journal shows the real giver: the box.granted audit row already did; the score.corrected row that the points write
--    (gm_adjust_score always runs as the owner) is re-attributed to the giver, and a per-grant row is kept in gm_r85_staff_box_grants.
-- The owner's path is unchanged. Same errors as before for a refused scope (42501). The daily cap answers P2607.
-- Drift guard: gm_r56_box_grant must be exactly the R56 body (md5 of prosrc); a second run is refused.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NULL OR to_regclass('public.gm_r56_box_grants') IS NULL
  OR to_regclass('public.gm_campaign_staff') IS NULL OR to_regprocedure('public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)') IS NULL THEN
  RAISE EXCEPTION 'R85_VERSION_DRIFT: R56/S43 missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r85_staff_box_grants') IS NOT NULL THEN RAISE EXCEPTION 'R85_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)'::regprocedure)<>'93fb1f5f1d8c877d4cede3c86f64bd6e' THEN
  RAISE EXCEPTION 'R85_VERSION_DRIFT: gm_r56_box_grant is not the R56 body' USING errcode='55000'; END IF;
END $guard$;

-- one row per manual grant by a non-owner: who really gave it, for the daily cap and for the journal
CREATE TABLE public.gm_r85_staff_box_grants(
 grant_id uuid PRIMARY KEY REFERENCES public.gm_r56_box_grants(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 run_id uuid NOT NULL,
 giver uuid NOT NULL,
 profile_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gm_r85_staff_box_grants_giver ON public.gm_r85_staff_box_grants(campaign_id,giver,created_at);
ALTER TABLE public.gm_r85_staff_box_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r85_staff_box_grants FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r85_staff_box_grants_immutable BEFORE UPDATE OR DELETE ON public.gm_r85_staff_box_grants FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();

CREATE FUNCTION public.gm_r85_daily_cap() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $f$ SELECT 20 $f$;

-- Manual grant by the owner (unchanged) or by a staff member with 'review' and a group (their group only, 20 a day).
CREATE OR REPLACE FUNCTION public.gm_r56_box_grant(p_actor uuid, p_campaign uuid, p_box uuid, p_profile uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE r public.campaign_runs%ROWTYPE; g public.gm_r56_box_grants%ROWTYPE; v_id uuid; c public.campaigns%ROWTYPE; s jsonb; v_owner boolean;
 v_group uuid; v_pgroup uuid; v_from timestamptz; v_n integer; v_adj uuid;
BEGIN
 IF p_request IS NULL OR p_box IS NULL OR p_profile IS NULL THEN RAISE EXCEPTION 'Invalid grant' USING errcode='22023'; END IF;
 s:=public.gm_r56_actor_scope(p_actor,p_campaign,'grant'); v_owner:=s->>'role'='owner';
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign run not active' USING errcode='22023'; END IF;
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE run_id=r.id AND request_id=p_request;
 IF FOUND THEN
  IF g.box_id<>p_box OR g.profile_id<>p_profile OR g.source<>'manual' OR (NOT v_owner AND g.granted_by IS DISTINCT FROM p_actor) THEN
   RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505'; END IF;
  RETURN jsonb_build_object('grant_id',g.id,'replayed',true,'points',g.points,'state',g.state);
 END IF;
 IF v_owner THEN
  -- the owner: every participant of the campaign (locks the profile row first: same lock order as approvals)
  IF NOT public.gm_s42_review_allowed(p_actor,p_campaign,p_profile) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 ELSE
  -- R85: staff only inside their own group. A staff row without a group (e.g. a co-manager) no longer grants boxes by hand.
  v_group:=(s->>'group_id')::uuid;
  IF v_group IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  SELECT group_id INTO v_pgroup FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_pgroup IS DISTINCT FROM v_group THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 END IF;
 IF c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.status<>'ACTIVE' THEN RAISE EXCEPTION 'Campaign run not active' USING errcode='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_boxes WHERE id=p_box AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT v_owner THEN
  -- one giver at a time, so two parallel requests cannot pass the daily cap together
  PERFORM pg_advisory_xact_lock(hashtextextended(p_campaign::text||p_actor::text,85));
  v_from:=date_trunc('day',clock_timestamp() AT TIME ZONE c.timezone) AT TIME ZONE c.timezone;
  SELECT count(*) INTO v_n FROM public.gm_r85_staff_box_grants WHERE campaign_id=p_campaign AND giver=p_actor AND created_at>=v_from;
  IF v_n>=public.gm_r85_daily_cap() THEN RAISE EXCEPTION 'Daily box limit reached' USING errcode='P2607'; END IF;
 END IF;
 v_id:=public.gm_r56_grant_core(p_box,r.id,p_profile,'manual',p_actor,p_request);
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE id=v_id;
 IF NOT v_owner THEN
  INSERT INTO public.gm_r85_staff_box_grants(grant_id,campaign_id,run_id,giver,profile_id) VALUES(v_id,p_campaign,r.id,p_actor,p_profile);
  -- the points went through gm_adjust_score, which writes its journal row as the owner: name the real giver there
  SELECT id INTO v_adj FROM public.gm_score_adjustments WHERE run_id=r.id AND request_id=v_id;
  IF v_adj IS NOT NULL THEN
   UPDATE public.audit_events SET actor_id=p_actor, metadata=metadata||jsonb_build_object('given_by','staff','box_grant_id',v_id)
    WHERE campaign_id=p_campaign AND action='score.corrected' AND subject_id=v_adj;
  END IF;
 END IF;
 RETURN jsonb_build_object('grant_id',g.id,'replayed',false,'points',g.points,'state',g.state);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.gm_r85_daily_cap() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r85_daily_cap() TO service_role;
COMMIT;
