-- R46 candidate: owner-defined ranks (דרגות) + owner read of the Google switch. NOT APPLIED. Disposable PG17 first.
-- 2026-12-10, Claude. Needs R44 (search_indexable). Never edits applied migration history.
--  * campaigns.levels jsonb NULL (NULL = the default ranks). CHECK through an IMMUTABLE validator: 2..8 ranks,
--    each exactly {name,icon,at}, name 1..16 chars, icon 1..8 chars, no markup/control chars, first at=0, strictly increasing, at <= 1e9.
--  * gm_set_campaign_levels(owner, campaign, levels|NULL): owner only, DRAFT/FREE_ACTIVE/LIVE only. A no-op write changes nothing
--    (no audit row, no snapshot republish) to save work at scale. A real change marks the public snapshot due once.
--  * gm_admin_campaign_record also returns search_indexable and levels ([] = default) so the dashboard unlocks both switches.
--  * gm_public_snapshot_payload_v2 carries campaign.levels (rank names/thresholds only; no participant data).
--  Ranks are display only: they never change points, scoring or results.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='search_indexable') THEN
  RAISE EXCEPTION 'R46_VERSION_DRIFT: R44 not applied' USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='levels') THEN
  RAISE EXCEPTION 'R46_VERSION_DRIFT: levels already exists' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure))<>'aeda7890999be7480a3dee7147e17b65'
  OR md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'ed79535f7bdd063789db9b4466d6cbac' THEN
  RAISE EXCEPTION 'R46_VERSION_DRIFT: owner record or public snapshot v2 changed' USING errcode='55000'; END IF;
END $guard$;

CREATE FUNCTION public.gm_r46_levels_valid(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $f$
DECLARE e jsonb; prev bigint:=-1; n int:=0; v_at bigint;
BEGIN
 IF p IS NULL OR jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 2 AND 8 OR octet_length(p::text)>1200 THEN RETURN false; END IF;
 FOR e IN SELECT x FROM jsonb_array_elements(p) AS t(x) LOOP
  IF jsonb_typeof(e)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(e))<>3 OR NOT (e ? 'name' AND e ? 'icon' AND e ? 'at') THEN RETURN false; END IF;
  IF jsonb_typeof(e->'name')<>'string' OR jsonb_typeof(e->'icon')<>'string' OR jsonb_typeof(e->'at')<>'number' THEN RETURN false; END IF;
  IF char_length(e->>'name') NOT BETWEEN 1 AND 16 OR e->>'name'<>btrim(e->>'name') OR char_length(e->>'icon') NOT BETWEEN 1 AND 8
   OR (e->>'name')||(e->>'icon') ~ '[<>[:cntrl:]]' OR (e->>'at') !~ '^[0-9]{1,10}$' THEN RETURN false; END IF;
  v_at:=(e->>'at')::bigint;
  IF v_at>1000000000 OR (n=0 AND v_at<>0) OR v_at<=prev THEN RETURN false; END IF;
  prev:=v_at; n:=n+1;
 END LOOP;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r46_levels_valid(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r46_levels_valid(jsonb) TO service_role;

ALTER TABLE public.campaigns ADD COLUMN levels jsonb,
 ADD CONSTRAINT campaigns_levels_valid CHECK (levels IS NULL OR public.gm_r46_levels_valid(levels));

CREATE FUNCTION public.gm_set_campaign_levels(p_owner uuid, p_campaign uuid, p_levels jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; v jsonb:=CASE WHEN p_levels IS NULL OR p_levels='null'::jsonb THEN NULL ELSE p_levels END;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'INVALID_ARGUMENT' USING errcode='22023'; END IF;
 IF v IS NOT NULL AND NOT public.gm_r46_levels_valid(v) THEN RAISE EXCEPTION 'Invalid levels' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id
  WHERE ca.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign is closed for changes' USING errcode='42501'; END IF;
 IF c.levels IS NOT DISTINCT FROM v THEN RETURN jsonb_build_object('campaign_id',c.id,'levels',coalesce(v,'[]'::jsonb),'changed',false); END IF;
 UPDATE public.campaigns SET levels=v, updated_at=clock_timestamp() WHERE id=c.id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'campaign.levels.updated',c.id,jsonb_build_object('count',coalesce(jsonb_array_length(v),0)));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp()
  WHERE campaign_id=c.id;
 RETURN jsonb_build_object('campaign_id',c.id,'levels',coalesce(v,'[]'::jsonb),'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_set_campaign_levels(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_set_campaign_levels(uuid,uuid,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.gm_admin_campaign_record(p_owner uuid, p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; e jsonb; g jsonb;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 e:=jsonb_build_object('plan_code',c.plan_code,'participant_limit',r.participant_limit,'starts_at',r.starts_at,'ends_at',r.ends_at,'run_id',r.id,'run_status',r.status);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'color',color) ORDER BY created_at,id),'[]') INTO g FROM public.campaign_groups WHERE campaign_id=c.id;
 RETURN jsonb_build_object('search_indexable',c.search_indexable,'levels',coalesce(c.levels,'[]'::jsonb))||jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'status',c.status,'org_kind',c.org_kind,'plan_code',c.plan_code,'goal_unit',c.goal_unit,'goal_amount',c.goal_amount,'strategy',c.strategy,'competition',c.competition_mode,'theme_key',c.theme_key,'description',c.description,'cover_url',c.cover_url,'logo_url',c.logo_url,'name_privacy',c.name_privacy,'config_revision',c.config_revision,'version',c.config_revision,'revision',c.config_revision,'created_at',c.created_at,'duration_days',c.duration_days,'duration_hours',c.duration_days*24,'start_mode',c.start_mode,'requested_start_date',c.requested_start_date,'groups',g,'entitlement',e)||e;
END $function$;

CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload_v2(p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE; base jsonb; v_groups jsonb; v_missions jsonb; v_feed jsonb; v_people jsonb:='[]'; flags jsonb; privacy text; v_now timestamptz:=clock_timestamp(); group_count integer;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign AND status IN ('FREE_ACTIVE','LIVE','ENDED'); IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1; IF NOT FOUND THEN RETURN NULL;END IF;
 base:=public.gm_public_snapshot_payload(c.id); IF base IS NULL THEN RETURN NULL;END IF;
 flags:=public.gm_effective_campaign_modules(c.id); IF flags IS NULL THEN RETURN NULL;END IF;
 privacy:=CASE WHEN c.name_privacy IN ('full','initials') THEN c.name_privacy ELSE 'hidden' END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g->'id','name',g->'name','color',g->'color','points',g->'points','participants',g->'participants')),'[]') INTO v_groups FROM jsonb_array_elements(base->'groups') g;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'description',m.description,'impact_unit',m.impact_unit,'task_kind',m.task_kind,'repeat_mode',lower(m.repeat_mode),'daily_limit',m.daily_limit,'is_special',m.is_special,'scheduled_from',m.scheduled_from,'verify_mode',m.verify_mode,'field_schema',m.field_schema) ORDER BY m.created_at,m.id),'[]') INTO v_missions FROM (SELECT * FROM public.missions WHERE campaign_id=c.id AND is_active ORDER BY created_at,id LIMIT 100) m;
 IF coalesce((flags->>'approved_activity_feed')::boolean,false) THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('mission',f.title,'points',f.amount,'group_id',f.group_id,'minute',f.event_minute)||CASE WHEN privacy='hidden' THEN '{}'::jsonb ELSE jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(f.alias,1)||'.' ELSE f.alias END) END ORDER BY f.created_at DESC,f.id DESC),'[]') INTO v_feed FROM (
   SELECT l.id,l.created_at,date_trunc('minute',l.created_at) AS event_minute,l.amount,l.group_id,m.title,p.alias FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=c.id JOIN public.participant_profiles p ON p.id=l.profile_id AND p.campaign_id=c.id AND p.archived_at IS NULL WHERE l.campaign_id=c.id AND l.run_id=r.id AND l.created_at<=v_now-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 12
  ) f;
 ELSE v_feed:='[]';END IF;
 IF privacy<>'hidden' AND coalesce((flags->>'individual_leaderboard')::boolean,false) THEN
  SELECT count(*) INTO group_count FROM public.campaign_groups WHERE campaign_id=c.id;
  WITH scores AS (SELECT p.id,p.alias,p.group_id,coalesce(sum(l.amount),0) points FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id AND p.archived_at IS NULL LEFT JOIN public.gm_effective_score_ledger l ON l.profile_id=p.id AND l.run_id=r.id AND l.campaign_id=c.id AND (group_count=0 OR l.group_id=p.group_id) WHERE pa.run_id=r.id AND pa.campaign_id=c.id AND (group_count=0 OR p.group_id IS NOT NULL) GROUP BY p.id,p.alias,p.group_id), ranked AS (SELECT *,row_number() OVER(PARTITION BY group_id ORDER BY points DESC,id) rn FROM scores)
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(alias,1)||'.' ELSE alias END,'group_id',group_id,'points',points) ORDER BY group_id NULLS FIRST,points DESC,id),'[]') INTO v_people FROM ranked WHERE rn<=CASE WHEN group_count=0 THEN 20 WHEN group_count>10 THEN 5 ELSE 8 END;
 END IF;
 RETURN jsonb_build_object('version',2,'slug',c.slug,'generated_at',base->'generated_at','campaign',jsonb_build_object('levels',c.levels,'id',c.id,'name',c.name,'description',c.description,'org_kind',c.org_kind,'theme_key',CASE c.theme_key WHEN 'midnight' THEN 'night' WHEN 'mint' THEN 'garden' WHEN 'sunrise' THEN 'happy' ELSE c.theme_key END,'cover_url',c.cover_url,'logo_url',c.logo_url,'status',base->'campaign'->'status','starts_at',r.starts_at,'end_at',r.ends_at,'goal',c.goal_amount,'goal_unit',c.goal_unit,'name_privacy',privacy),'totals',base->'totals','groups',v_groups,'missions',v_missions,'feed',v_feed,'people',v_people,'modules',flags,'story',public.gm_public_campaign_story(c.id));
END $function$;

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure) NOT LIKE '%''levels''%'
  OR pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure) NOT LIKE '%''levels'',c.levels%'
  OR has_function_privilege('anon','public.gm_set_campaign_levels(uuid,uuid,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_set_campaign_levels(uuid,uuid,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'R46 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
