-- R48 candidate: private personal goal on the server + organizer switch. NOT APPLIED. Disposable PG first.
-- 2026-12-10, Claude. Needs R46 (levels). Never edits applied migration history.
--  * campaigns.personal_goal_enabled boolean NOT NULL DEFAULT true. The organizer can turn the personal goal off;
--    turning it off hides the card and refuses new goals, it never deletes what participants already chose.
--  * gm_personal_goals(run_id, profile_id) -> target (1..1,000,000 points). One row per participant per run.
--    Private: never in the public snapshot, never in an organizer read. Only the profile credential reads or writes it.
--  * gm_set_personal_goal(run, profile, credential_hash, target|NULL): NULL removes. A no-op write changes nothing.
--  * gm_participant_progress also returns goal (number|null) and goal_enabled, in the same single call as today.
--  * gm_set_campaign_personal_goal(owner, campaign, on): owner only, DRAFT/FREE_ACTIVE/LIVE; a real change marks the snapshot due once.
--  * gm_admin_campaign_record and gm_public_snapshot_payload_v2 carry personal_goal_enabled (a flag only, no participant data).
--  The personal goal is display only: it never changes points, scoring or results.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='levels') THEN
  RAISE EXCEPTION 'R48_VERSION_DRIFT: R46 not applied' USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='personal_goal_enabled')
  OR to_regclass('public.gm_personal_goals') IS NOT NULL THEN
  RAISE EXCEPTION 'R48_VERSION_DRIFT: personal goal already exists' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure))<>'5f2368f1ffb52d9163bf04bb759aef85'
  OR md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'76e4b8e21d4027f1a1cf005e4eb1e417'
  OR md5(pg_get_functiondef('public.gm_participant_progress(uuid,uuid,text)'::regprocedure))<>'c8969627b4f1cd8761a169aa7c641983' THEN
  RAISE EXCEPTION 'R48_VERSION_DRIFT: owner record, public snapshot v2 or participant progress changed' USING errcode='55000'; END IF;
END $guard$;

ALTER TABLE public.campaigns ADD COLUMN personal_goal_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE public.gm_personal_goals(
 run_id uuid NOT NULL REFERENCES public.campaign_runs(id) ON DELETE CASCADE,
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 target integer NOT NULL CHECK(target BETWEEN 1 AND 1000000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(run_id,profile_id)
);
ALTER TABLE public.gm_personal_goals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_personal_goals FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_personal_goals TO service_role;
CREATE INDEX gm_personal_goals_profile_idx ON public.gm_personal_goals(profile_id);

CREATE FUNCTION public.gm_set_personal_goal(p_run uuid, p_profile uuid, p_credential_hash text, p_target integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; old integer;
BEGIN
 IF p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$'
  OR (p_target IS NOT NULL AND p_target NOT BETWEEN 1 AND 1000000) THEN RAISE EXCEPTION 'Invalid goal' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.profile_credentials pc
  JOIN public.participant_profiles pp ON pp.id=pc.profile_id AND pp.archived_at IS NULL
  JOIN public.campaign_runs r ON r.campaign_id=pp.campaign_id AND r.id=p_run
  JOIN public.participations pa ON pa.run_id=r.id AND pa.profile_id=pp.id
  JOIN public.campaigns ca ON ca.id=pp.campaign_id
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now()
  LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 SELECT target INTO old FROM public.gm_personal_goals WHERE run_id=p_run AND profile_id=p_profile;
 IF old IS NOT DISTINCT FROM p_target THEN RETURN jsonb_build_object('goal',p_target,'changed',false); END IF;
 -- Removing is always allowed (it only deletes the participant's own private row). Setting needs the switch on and an open campaign.
 IF p_target IS NULL THEN
  DELETE FROM public.gm_personal_goals WHERE run_id=p_run AND profile_id=p_profile;
  RETURN jsonb_build_object('goal',NULL,'changed',true);
 END IF;
 IF NOT c.personal_goal_enabled OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Personal goal is off' USING errcode='23514'; END IF;
 INSERT INTO public.gm_personal_goals(run_id,profile_id,target) VALUES(p_run,p_profile,p_target)
 ON CONFLICT(run_id,profile_id) DO UPDATE SET target=excluded.target,updated_at=clock_timestamp();
 RETURN jsonb_build_object('goal',p_target,'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_set_personal_goal(uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_set_personal_goal(uuid,uuid,text,integer) TO service_role;

CREATE FUNCTION public.gm_set_campaign_personal_goal(p_owner uuid, p_campaign uuid, p_on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_on IS NULL THEN RAISE EXCEPTION 'INVALID_ARGUMENT' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id
  WHERE ca.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign is closed for changes' USING errcode='42501'; END IF;
 IF c.personal_goal_enabled=p_on THEN RETURN jsonb_build_object('campaign_id',c.id,'personal_goal_enabled',p_on,'changed',false); END IF;
 UPDATE public.campaigns SET personal_goal_enabled=p_on, updated_at=clock_timestamp() WHERE id=c.id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'campaign.personal_goal.updated',c.id,jsonb_build_object('on',p_on));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp()
  WHERE campaign_id=c.id;
 RETURN jsonb_build_object('campaign_id',c.id,'personal_goal_enabled',p_on,'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_set_campaign_personal_goal(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_set_campaign_personal_goal(uuid,uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.gm_participant_progress(p_run uuid, p_profile uuid, p_credential_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
 if not exists(select 1 from public.profile_credentials pc
   join public.participant_profiles pp on pp.id=pc.profile_id
   join public.campaign_runs r on r.campaign_id=pp.campaign_id
   where pc.profile_id=p_profile and r.id=p_run and pc.token_hash=p_credential_hash
   and exists(select 1 from public.participations pa where pa.run_id=p_run and pa.profile_id=p_profile)
   and pc.revoked_at is null and pc.expires_at>now() and pp.archived_at is null) then
  raise exception 'Unauthorized profile' using errcode='42501';end if;
 select jsonb_build_object(
  'score',coalesce((select sum(amount) from public.gm_effective_score_ledger where run_id=p_run and profile_id=p_profile),0),
  'entries',coalesce((select sum(amount) from public.reward_ledger where run_id=p_run and profile_id=p_profile),0),
  'impact',coalesce((select sum(amount) from public.impact_ledger where run_id=p_run and profile_id=p_profile),0),
  'approved', (select count(*) from public.submissions where run_id=p_run and profile_id=p_profile and status='APPROVED'),
  'pending', (select count(*) from public.submissions where run_id=p_run and profile_id=p_profile and status='PENDING'),
  'goal_enabled', (select ca.personal_goal_enabled from public.campaign_runs r join public.campaigns ca on ca.id=r.campaign_id where r.id=p_run),
  'goal', (select g.target from public.gm_personal_goals g join public.campaign_runs r on r.id=g.run_id join public.campaigns ca on ca.id=r.campaign_id
           where g.run_id=p_run and g.profile_id=p_profile and ca.personal_goal_enabled))
 into v_result;
 return v_result;
end $function$;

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
 RETURN jsonb_build_object('search_indexable',c.search_indexable,'levels',coalesce(c.levels,'[]'::jsonb),'personal_goal_enabled',c.personal_goal_enabled)||jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'status',c.status,'org_kind',c.org_kind,'plan_code',c.plan_code,'goal_unit',c.goal_unit,'goal_amount',c.goal_amount,'strategy',c.strategy,'competition',c.competition_mode,'theme_key',c.theme_key,'description',c.description,'cover_url',c.cover_url,'logo_url',c.logo_url,'name_privacy',c.name_privacy,'config_revision',c.config_revision,'version',c.config_revision,'revision',c.config_revision,'created_at',c.created_at,'duration_days',c.duration_days,'duration_hours',c.duration_days*24,'start_mode',c.start_mode,'requested_start_date',c.requested_start_date,'groups',g,'entitlement',e)||e;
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
 RETURN jsonb_build_object('version',2,'slug',c.slug,'generated_at',base->'generated_at','campaign',jsonb_build_object('levels',c.levels,'personal_goal_enabled',c.personal_goal_enabled,'id',c.id,'name',c.name,'description',c.description,'org_kind',c.org_kind,'theme_key',CASE c.theme_key WHEN 'midnight' THEN 'night' WHEN 'mint' THEN 'garden' WHEN 'sunrise' THEN 'happy' ELSE c.theme_key END,'cover_url',c.cover_url,'logo_url',c.logo_url,'status',base->'campaign'->'status','starts_at',r.starts_at,'end_at',r.ends_at,'goal',c.goal_amount,'goal_unit',c.goal_unit,'name_privacy',privacy),'totals',base->'totals','groups',v_groups,'missions',v_missions,'feed',v_feed,'people',v_people,'modules',flags,'story',public.gm_public_campaign_story(c.id));
END $function$;

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure) NOT LIKE '%''personal_goal_enabled''%'
  OR pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure) NOT LIKE '%''personal_goal_enabled'',c.personal_goal_enabled%'
  OR pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure) LIKE '%gm_personal_goals%'
  OR has_function_privilege('anon','public.gm_set_personal_goal(uuid,uuid,text,integer)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_set_personal_goal(uuid,uuid,text,integer)','EXECUTE')
  OR has_function_privilege('anon','public.gm_set_campaign_personal_goal(uuid,uuid,boolean)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_set_campaign_personal_goal(uuid,uuid,boolean)','EXECUTE')
  OR has_table_privilege('anon','public.gm_personal_goals','SELECT') OR has_table_privilege('authenticated','public.gm_personal_goals','SELECT') THEN
  RAISE EXCEPTION 'R48 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
