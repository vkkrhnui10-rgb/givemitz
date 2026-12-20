-- R82 CANDIDATE. Two operator reads for the control console home (stage 3). Active platform operators only
-- (the edge route also requires an aal2 / MFA session). Service role only.
--  * gm_r82_raffle_waiting: draft campaigns whose saved rules carry a raffle plan (a "FINAL:" line or a dated line)
--    and that have no approved rules yet: the raffles waiting for the operator's approval. At most 50, newest first.
--  * gm_r82_operator_view: a read-only picture of one customer campaign for support: settings, run, counts, tasks,
--    groups (counts and points only, no participant names or contact details), switched-on modules, raffle state,
--    reports of the last 7 days. Every view needs a reason (5..300 characters) and writes one operator audit row.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_platform_operators') IS NULL OR to_regclass('public.gm_operator_audit') IS NULL
  OR to_regclass('public.gm_campaign_story') IS NULL OR to_regclass('public.gm_r27_raffle_approvals') IS NULL
  OR to_regclass('public.gm_r29_daily_plans') IS NULL OR to_regclass('public.gm_r36_final_plans') IS NULL
  OR to_regclass('public.gm_effective_score_ledger') IS NULL OR to_regclass('public.gm_campaign_staff') IS NULL
  OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL OR to_regprocedure('public.gm_effective_campaign_modules(uuid)') IS NULL THEN
  RAISE EXCEPTION 'R82_VERSION_DRIFT: S43/S46/R27/R29/R36 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r82_operator_view(uuid,uuid,text)') IS NOT NULL THEN
  RAISE EXCEPTION 'R82_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE FUNCTION public.gm_r82_is_operator(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT p_actor IS NOT NULL AND public.gm_s46_actor_allowed(p_actor)
  AND EXISTS(SELECT 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active);
$f$;

CREATE FUNCTION public.gm_r82_raffle_waiting(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE v jsonb;
BEGIN
 IF NOT public.gm_r82_is_operator(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 WITH w AS (
  SELECT c.id,c.name,o.display_name org,s.updated_at
  FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id
  JOIN public.gm_campaign_story s ON s.campaign_id=c.id
  WHERE c.status='DRAFT' AND s.rules_text ~ '(^|\n)(FINAL:|[0-9]{4}-[0-9]{2}-[0-9]{2}:)'
   AND NOT EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals a WHERE a.campaign_id=c.id))
 SELECT jsonb_build_object('total',(SELECT count(*) FROM w),
  'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('campaign_id',x.id,'name',x.name,'organization',x.org,'saved_at',x.updated_at) ORDER BY x.updated_at DESC,x.id)
   FROM (SELECT * FROM w ORDER BY updated_at DESC,id LIMIT 50) x),'[]'::jsonb)) INTO v;
 RETURN v;
END $f$;

CREATE FUNCTION public.gm_r82_operator_view(p_actor uuid,p_campaign uuid,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; o public.organizations%ROWTYPE; v_reason text; v_tz text;
BEGIN
 IF p_campaign IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_r82_is_operator(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 v_reason:=btrim(coalesce(p_reason,''));
 IF char_length(v_reason) NOT BETWEEN 5 AND 300 OR v_reason ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Reason required' USING errcode='22023'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 SELECT * INTO o FROM public.organizations WHERE id=c.organization_id;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 v_tz:=CASE WHEN EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=c.timezone) THEN c.timezone ELSE 'Asia/Jerusalem' END;
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata)
  VALUES (p_actor,'campaign.viewed',jsonb_build_object('campaign_id',c.id,'organization_id',c.organization_id,'reason',v_reason));
 RETURN jsonb_build_object(
  'campaign',jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'status',c.status,'plan',c.plan_code,'kind',c.org_kind,'timezone',c.timezone,
    'created_at',c.created_at,'competition',c.competition_mode,'name_privacy',c.name_privacy,'public_listing',c.public_listing,'goal_unit',c.goal_unit,'goal_amount',c.goal_amount),
  'organization',jsonb_build_object('id',o.id,'name',o.display_name,'created_at',o.created_at,
    'suspended',EXISTS(SELECT 1 FROM public.gm_account_suspensions s WHERE s.user_id=o.owner_id AND s.suspended)),
  'run',CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object('mode',r.mode,'status',r.status,'starts_at',r.starts_at,'ends_at',r.ends_at,'limit',r.participant_limit) END,
  'counts',jsonb_build_object(
    'participants',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT count(*) FROM public.participations p WHERE p.run_id=r.id AND p.campaign_id=c.id) END,
    'pending',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT count(*) FROM public.submissions s WHERE s.campaign_id=c.id AND s.run_id=r.id AND s.status='PENDING') END,
    'approved',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT count(*) FROM public.submissions s WHERE s.campaign_id=c.id AND s.run_id=r.id AND s.status='APPROVED') END,
    'rejected',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT count(*) FROM public.submissions s WHERE s.campaign_id=c.id AND s.run_id=r.id AND s.status='REJECTED') END,
    'points',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger l WHERE l.run_id=r.id AND l.campaign_id=c.id) END,
    'staff',(SELECT coalesce(jsonb_object_agg(role,n),'{}'::jsonb) FROM (SELECT role,count(*) n FROM public.gm_campaign_staff WHERE campaign_id=c.id AND active GROUP BY role) z)),
  'tasks',coalesce((SELECT jsonb_agg(jsonb_build_object('title',m.title,'points',m.points_per_step,'tickets',m.entries_per_step,'active',m.is_active,'repeat',m.repeat_mode,
    'verify',m.verify_mode,'proof',m.proof_mode,'special',m.is_special) ORDER BY m.created_at,m.id) FROM (SELECT * FROM public.missions WHERE campaign_id=c.id ORDER BY created_at,id LIMIT 100) m),'[]'::jsonb),
  'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('name',g.name,
    'participants',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT count(*) FROM public.participations p JOIN public.participant_profiles pp ON pp.id=p.profile_id AND pp.campaign_id=c.id WHERE p.run_id=r.id AND pp.group_id=g.id) END,
    'points',CASE WHEN r.id IS NULL THEN 0 ELSE (SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger l WHERE l.run_id=r.id AND l.group_id=g.id) END) ORDER BY g.created_at,g.id)
    FROM (SELECT * FROM public.campaign_groups WHERE campaign_id=c.id ORDER BY created_at,id LIMIT 100) g),'[]'::jsonb),
  'modules',public.gm_effective_campaign_modules(c.id),
  'raffle',jsonb_build_object(
    'rules_saved',EXISTS(SELECT 1 FROM public.gm_campaign_story s WHERE s.campaign_id=c.id AND s.rules_text ~ '(^|\n)(FINAL:|[0-9]{4}-[0-9]{2}-[0-9]{2}:)'),
    'approved',EXISTS(SELECT 1 FROM public.gm_r27_raffle_approvals a WHERE a.campaign_id=c.id),
    'daily_plan',EXISTS(SELECT 1 FROM public.gm_r29_daily_plans d WHERE d.campaign_id=c.id),
    'final_plan',EXISTS(SELECT 1 FROM public.gm_r36_final_plans f WHERE f.campaign_id=c.id)),
  'week',CASE WHEN r.id IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('day',d,'reports',n) ORDER BY d) FROM (
    SELECT (s.created_at AT TIME ZONE v_tz)::date d,count(*) n FROM public.submissions s
    WHERE s.campaign_id=c.id AND s.run_id=r.id AND s.created_at>=clock_timestamp()-interval '7 days' GROUP BY 1) w),'[]'::jsonb) END);
END $f$;

REVOKE ALL ON FUNCTION public.gm_r82_is_operator(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r82_raffle_waiting(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r82_operator_view(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r82_is_operator(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_r82_raffle_waiting(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_r82_operator_view(uuid,uuid,text) TO service_role;
COMMIT;
