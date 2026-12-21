-- R79 CANDIDATE. One read of a campaign's raffle approval state, for the campaign owner (dashboard)
-- and for an active platform operator (control console). Reads the campaign; changes nothing in it.
-- I5 (finish 2, part ה; R79 not applied, fixed in place): an operator's read of a campaign that is not their own is
-- recorded in gm_operator_audit ('raffle.reviewed'), like R82's customer view. So the function is VOLATILE (it writes).
-- Needs R27 (rules approval), R29 (daily plans), R36 (final plans). Service role only.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r27_raffle_approvals') IS NULL OR to_regclass('public.gm_r29_daily_plans') IS NULL
  OR to_regclass('public.gm_r36_final_plans') IS NULL OR to_regclass('public.gm_campaign_story') IS NULL
  OR to_regprocedure('public.gm_s42_owner(uuid,uuid)') IS NULL OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL
  OR to_regprocedure('public.gm_effective_campaign_modules(uuid)') IS NULL OR to_regclass('public.gm_platform_operators') IS NULL
  OR to_regclass('public.gm_operator_audit') IS NULL THEN
  RAISE EXCEPTION 'R79_VERSION_DRIFT: R27/R29/R36/S42/S46 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r79_raffle_review(uuid,uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'R79_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE FUNCTION public.gm_r79_raffle_review(p_actor uuid,p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; rules text; a public.gm_r27_raffle_approvals%ROWTYPE; daily jsonb; final jsonb; op boolean;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'Invalid review' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 op := EXISTS(SELECT 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active);
 IF NOT op AND NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 IF op AND NOT public.gm_s42_owner(p_actor,p_campaign) THEN  -- I5: an operator reading someone else's campaign leaves a trace
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata)
   VALUES (p_actor,'raffle.reviewed',jsonb_build_object('campaign_id',c.id,'organization_id',c.organization_id));
 END IF;
 SELECT s.rules_text INTO rules FROM public.gm_campaign_story s WHERE s.campaign_id=p_campaign;
 SELECT * INTO a FROM public.gm_r27_raffle_approvals x WHERE x.campaign_id=p_campaign;
 SELECT d.schedule INTO daily FROM public.gm_r29_daily_plans d WHERE d.campaign_id=p_campaign;
 SELECT f.prizes INTO final FROM public.gm_r36_final_plans f WHERE f.campaign_id=p_campaign;
 RETURN jsonb_build_object(
  'campaign_id',c.id,'status',c.status,'timezone',c.timezone,
  'has_run',EXISTS(SELECT 1 FROM public.campaign_runs r WHERE r.campaign_id=p_campaign),
  'private_progress',coalesce((public.gm_effective_campaign_modules(p_campaign)->>'private_progress')::boolean,false),
  'rules_text',rules,
  'rules_sha256',CASE WHEN rules IS NULL THEN NULL ELSE encode(extensions.digest(convert_to(rules,'UTF8'),'sha256'),'hex') END,
  'approval',CASE WHEN a.campaign_id IS NULL THEN NULL ELSE jsonb_build_object('prize_name',a.prize_name,'terms_sha256',a.terms_sha256,'approved_at',a.approved_at) END,
  'daily',daily,'final',final);
END $$;
REVOKE ALL ON FUNCTION public.gm_r79_raffle_review(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r79_raffle_review(uuid,uuid) TO service_role;
COMMIT;
