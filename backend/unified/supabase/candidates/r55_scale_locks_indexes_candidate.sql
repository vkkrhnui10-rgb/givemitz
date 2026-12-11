-- R55 candidate: scale fixes from the local load test (W5 findings L1-L5). NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (worker 1, round 2). Needs R54 (state of gm_public_snapshot_payload_v2 after R54).
-- Never edits applied migration history. Same outputs as before (seeded data, evidence w1b_r55_identity.txt).
--  L1 gm_approve_batch: locks the batch's reports, then their participants, sorted, before the loop
--     (concurrent reviewers of one campaign no longer deadlock; per-item RETRY no longer costs deadlock_timeout).
--  L2 gm_s45_team_dashboard: campaign key on the participants/pending counts (no platform-wide scan).
--  L3 index score_ledger(profile_id): the owner's participants list sums one participant's points without
--     walking every run's ledger (also covers the unindexed FK score_ledger_profile_id_fkey).
--  L4 gm_public_snapshot_payload (v1 feed) and gm_public_snapshot_payload_v2 (feed): read the newest ledger rows
--     only, not the whole run. v2 falls back to the unchanged statement when the bounded window could cut a row.
--     v1 feed rows that share a time (one approval batch) used to come in plan order; they now come newest id first
--     (deterministic; one of the orders the old statement could already return). v2 already ordered by id.
--  L5 index impact_ledger(run_id, profile_id): participant progress sums one participant's impact rows.
-- Plain CREATE INDEX inside the transaction (CONCURRENTLY cannot run in one): brief write lock on two ledgers,
-- small on staging. Grants are unchanged (CREATE OR REPLACE keeps ACLs and owners).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r54_quiz_keys') IS NULL THEN RAISE EXCEPTION 'R55_VERSION_DRIFT: R54 not applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_approve_batch(uuid,uuid[])'::regprocedure))<>'862b74ec1cf10b733044cfd8ba87608f' THEN
  RAISE EXCEPTION 'R55_VERSION_DRIFT: gm_approve_batch changed' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_s45_team_dashboard(uuid,uuid)'::regprocedure))<>'c927db4f95410615f555ef2cf85c111c' THEN
  RAISE EXCEPTION 'R55_VERSION_DRIFT: gm_s45_team_dashboard changed' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure))<>'5af6f2ed74af1408958efa62cb7bbbb5' THEN
  RAISE EXCEPTION 'R55_VERSION_DRIFT: public snapshot v1 changed' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'3d41c8f3510d284213148d6c7662cd48' THEN
  RAISE EXCEPTION 'R55_VERSION_DRIFT: public snapshot v2 changed' USING errcode='55000'; END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.gm_approve_batch(p_owner uuid, p_submission_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid; v_result text; v_output jsonb:='[]'::jsonb; v_state text;
begin
 if p_owner is null or p_submission_ids is null or array_length(p_submission_ids,1) not between 1 and 20
    or array_position(p_submission_ids,null) is not null then
   raise exception 'Invalid approval batch' using errcode='22023';
 end if;
 -- R55 (L1): one lock order for every batch, the same order gm_approve uses per report (the report row,
 -- then its participant row), but taken up front and sorted. Two reviewers of the same campaign now wait
 -- briefly for each other instead of deadlocking (each deadlock cost deadlock_timeout and returned RETRY).
 -- Same rows gm_approve locks anyway (it locks the report before its ownership check), only earlier.
 perform 1 from public.submissions s where s.id=any(p_submission_ids) order by s.id for update;
 perform 1 from public.participant_profiles p
   where p.id in (select s.profile_id from public.submissions s where s.id=any(p_submission_ids))
   order by p.id for update;
 foreach v_id in array p_submission_ids loop
   begin
     v_result:=public.gm_approve(p_owner,v_id);
     v_output:=v_output||jsonb_build_array(jsonb_build_object(
       'submission_id',v_id,'status',v_result
     ));
   exception when others then
     get stacked diagnostics v_state=RETURNED_SQLSTATE;
     -- No raw database exception or existence/ownership detail leaks to caller.
     v_output:=v_output||jsonb_build_array(jsonb_build_object(
       'submission_id',v_id,
       'status',case when v_state in ('40001','40P01','53300','53400') then 'RETRY' else 'REJECTED' end
     ));
   end;
 end loop;
 return v_output;
end $function$;

CREATE OR REPLACE FUNCTION public.gm_s45_team_dashboard(p_actor uuid, p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE sc jsonb;g uuid;c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;
BEGIN
 -- R55 (L2): the participants/pending counts carry the campaign key, so a pooled connection's generic plan
 -- reads this campaign only, not every participant of the platform. Same counts (FKs tie run, report and profile to c).
 sc:=public.gm_s42_scope(p_actor,p_campaign,'read');g:=(sc->>'group_id')::uuid;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 RETURN jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'role',sc->>'role','group_id',g,'status',c.status,'starts_at',r.starts_at,'ends_at',r.ends_at,'permissions',CASE WHEN sc->>'role'='owner' THEN '["read","review","studio","coach","missions","participants"]'::jsonb ELSE (SELECT to_jsonb(permissions) FROM public.gm_campaign_staff WHERE campaign_id=c.id AND user_id=p_actor AND active) END,'participants',(SELECT count(*) FROM public.participations a JOIN public.participant_profiles p ON p.id=a.profile_id AND p.campaign_id=a.campaign_id WHERE a.campaign_id=c.id AND p.campaign_id=c.id AND a.run_id=r.id AND (g IS NULL OR p.group_id=g)),'pending',(SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.campaign_id=c.id AND p.campaign_id=c.id AND s.run_id=r.id AND s.status='PENDING' AND (g IS NULL OR p.group_id=g)),'impact',(SELECT coalesce(jsonb_object_agg(unit,total),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g) GROUP BY unit) x),'points',(SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g)));
END $function$;

CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload(p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c public.campaigns%rowtype; r public.campaign_runs%rowtype;
 v_now timestamptz:=clock_timestamp();
 v_count bigint;v_points bigint;v_approved bigint;v_impact numeric;v_by_unit jsonb;v_groups jsonb;v_feed jsonb;v_missions jsonb;v_group_options jsonb;
begin
  select * into c from public.campaigns where id=p_campaign
    and status in ('FREE_ACTIVE','LIVE','ENDED');
  if not found then return null;end if;
  select * into r from public.campaign_runs where campaign_id=p_campaign
    order by created_at desc limit 1;
  if not found then return null;end if;
  select count(*) into v_count from public.participations where run_id=r.id;
  select coalesce(sum(amount),0),count(*) FILTER (WHERE submission_id IS NOT NULL) into v_points,v_approved
    from public.gm_effective_score_ledger where run_id=r.id;
  -- Never add hours, chapters and actions into one misleading 'impact' number.
  select coalesce(sum(amount),0) into v_impact from public.impact_ledger
    where run_id=r.id and c.goal_unit is not null and unit=c.goal_unit;
  select coalesce(jsonb_agg(jsonb_build_object('unit',t.unit,'amount',t.amount)
      order by t.unit),'[]'::jsonb) into v_by_unit
    from (select unit,sum(amount) amount from public.impact_ledger
      where run_id=r.id group by unit order by unit limit 25) t;
  v_groups:=public.gm_group_totals(c.id,r.id);
  select coalesce(jsonb_agg(jsonb_build_object('kind','approved_task',
      'minute',t.event_minute,'mission',t.title) order by t.event_minute desc,t.created_at desc,t.id desc),'[]'::jsonb)
    into v_feed
  from (
    -- R55 (L4): walk this run's newest ledger rows (gm_score_recent_idx) and stop at 6. Adjustments have no report,
    -- so they never joined here; a run's ledger row always joins its report and mission (provenance and mission FKs).
    -- Rows with the same time (one approval batch) are now taken newest id first instead of in plan order.
    select date_trunc('minute',s.created_at) as event_minute,m.title,s.created_at,s.id
    from (select l.id,l.created_at,l.submission_id from public.score_ledger l
          where l.run_id=r.id and l.created_at<=v_now-interval '120 seconds'
          order by l.created_at desc,l.id desc limit 6) s
    join public.submissions sub on sub.id=s.submission_id and sub.run_id=r.id
    join public.missions m on m.id=sub.mission_id and m.campaign_id=c.id
    order by s.created_at desc,s.id desc
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,
    'impact_unit',impact_unit,'field_schema',field_schema,'verify_mode',verify_mode,
    'description',description,'repeat_mode',repeat_mode,'daily_limit',daily_limit,
    'scheduled_from',scheduled_from,'is_special',is_special,'proof_mode',proof_mode)
    order by created_at,id),'[]'::jsonb) into v_missions
    from (select id,title,impact_unit,field_schema,verify_mode,description,
      repeat_mode,daily_limit,scheduled_from,is_special,proof_mode,created_at
      from public.missions where campaign_id=c.id and is_active=true
      order by created_at,id limit 100) public_missions;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]'::jsonb)
    into v_group_options from public.campaign_groups where campaign_id=c.id;
  return jsonb_build_object(
    'version',1,'slug',c.slug,'generated_at',v_now,
    'campaign',jsonb_build_object('name',c.name,'status',
      case when v_now>=r.ends_at or c.status='ENDED' then 'ENDED'
           when v_now<r.starts_at then 'UPCOMING' else 'RUNNING' end,
      'goal',c.goal_amount,'goal_unit',c.goal_unit,'end_at',r.ends_at),
    'totals',jsonb_build_object('participants',v_count,'points',v_points,
       'approved_reports',v_approved,'goal_impact',v_impact,'by_unit',v_by_unit),
    'groups',v_groups,'feed',v_feed,
    'config',jsonb_build_object('campaign_id',c.id,'strategy',c.strategy,
      'description',c.description,'theme_key',c.theme_key,'name_privacy',c.name_privacy,
      'run',case when v_now>=r.ends_at or c.status='ENDED' then null
        else jsonb_build_object('id',r.id,'starts_at',r.starts_at,
          'ends_at',r.ends_at,'mode',r.mode) end,
      'missions',v_missions,'group_options',v_group_options)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload_v2(p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE; base jsonb; v_groups jsonb; v_missions jsonb; v_feed jsonb; v_people jsonb:='[]'; flags jsonb; privacy text; v_now timestamptz:=clock_timestamp(); group_count integer; v_challenge jsonb;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign AND status IN ('FREE_ACTIVE','LIVE','ENDED'); IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1; IF NOT FOUND THEN RETURN NULL;END IF;
 base:=public.gm_public_snapshot_payload(c.id); IF base IS NULL THEN RETURN NULL;END IF;
 flags:=public.gm_effective_campaign_modules(c.id); IF flags IS NULL THEN RETURN NULL;END IF;
 privacy:=CASE WHEN c.name_privacy IN ('full','initials') THEN c.name_privacy ELSE 'hidden' END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g->'id','name',g->'name','color',g->'color','points',g->'points','participants',g->'participants')),'[]') INTO v_groups FROM jsonb_array_elements(base->'groups') g;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'description',m.description,'impact_unit',m.impact_unit,'task_kind',m.task_kind,'repeat_mode',lower(m.repeat_mode),'daily_limit',m.daily_limit,'is_special',m.is_special,'scheduled_from',m.scheduled_from,'verify_mode',m.verify_mode,'field_schema',m.field_schema,'proof_mode',m.proof_mode,'points_per_step',m.points_per_step,'available_until',m.available_until,'quiz',EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys k WHERE k.mission_id=m.id)) ORDER BY m.created_at,m.id),'[]') INTO v_missions FROM (SELECT * FROM public.missions WHERE campaign_id=c.id AND is_active ORDER BY created_at,id LIMIT 100) m;
 IF coalesce((flags->>'approved_activity_feed')::boolean,false) THEN
  -- R55 (L4): read the run's 200 newest ledger rows (gm_score_recent_idx) before the joins, not the whole run.
  -- Exact: if fewer than 12 of them qualify and the run has older rows, the unbounded statement (unchanged) runs.
  SELECT coalesce(jsonb_agg(jsonb_build_object('mission',f.title,'points',f.amount,'group_id',f.group_id,'minute',f.event_minute)||CASE WHEN privacy='hidden' THEN '{}'::jsonb ELSE jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(f.alias,1)||'.' ELSE f.alias END) END ORDER BY f.created_at DESC,f.id DESC),'[]') INTO v_feed FROM (
   SELECT l.id,l.created_at,date_trunc('minute',l.created_at) AS event_minute,l.amount,l.group_id,m.title,p.alias FROM (SELECT l0.* FROM public.score_ledger l0 WHERE l0.campaign_id=c.id AND l0.run_id=r.id AND l0.created_at<=v_now-interval '120 seconds' ORDER BY l0.created_at DESC,l0.id DESC LIMIT 200) l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=c.id JOIN public.participant_profiles p ON p.id=l.profile_id AND p.campaign_id=c.id AND p.archived_at IS NULL WHERE l.campaign_id=c.id AND l.run_id=r.id AND l.created_at<=v_now-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 12
  ) f;
  IF jsonb_array_length(v_feed)<12 AND EXISTS(SELECT 1 FROM public.score_ledger l1 WHERE l1.campaign_id=c.id AND l1.run_id=r.id AND l1.created_at<=v_now-interval '120 seconds' OFFSET 200) THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('mission',f.title,'points',f.amount,'group_id',f.group_id,'minute',f.event_minute)||CASE WHEN privacy='hidden' THEN '{}'::jsonb ELSE jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(f.alias,1)||'.' ELSE f.alias END) END ORDER BY f.created_at DESC,f.id DESC),'[]') INTO v_feed FROM (
     SELECT l.id,l.created_at,date_trunc('minute',l.created_at) AS event_minute,l.amount,l.group_id,m.title,p.alias FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=c.id JOIN public.participant_profiles p ON p.id=l.profile_id AND p.campaign_id=c.id AND p.archived_at IS NULL WHERE l.campaign_id=c.id AND l.run_id=r.id AND l.created_at<=v_now-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 12
    ) f;
  END IF;
 ELSE v_feed:='[]';END IF;
 IF privacy<>'hidden' AND coalesce((flags->>'individual_leaderboard')::boolean,false) THEN
  SELECT count(*) INTO group_count FROM public.campaign_groups WHERE campaign_id=c.id;
  WITH scores AS (SELECT p.id,p.alias,p.group_id,coalesce(sum(l.amount),0) points FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id AND p.archived_at IS NULL LEFT JOIN public.gm_effective_score_ledger l ON l.profile_id=p.id AND l.run_id=r.id AND l.campaign_id=c.id AND (group_count=0 OR l.group_id=p.group_id) WHERE pa.run_id=r.id AND pa.campaign_id=c.id AND (group_count=0 OR p.group_id IS NOT NULL) GROUP BY p.id,p.alias,p.group_id), ranked AS (SELECT *,row_number() OVER(PARTITION BY group_id ORDER BY points DESC,id) rn FROM scores)
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(alias,1)||'.' ELSE alias END,'group_id',group_id,'points',points) ORDER BY group_id NULLS FIRST,points DESC,id),'[]') INTO v_people FROM ranked WHERE rn<=CASE WHEN group_count=0 THEN 20 WHEN group_count>10 THEN 5 ELSE 8 END;
 END IF;
 -- R54: today's and the next 2 campaign-local days of the daily challenge (no scheduler: the client picks the covering entry).
 IF c.daily_challenge_enabled THEN
  SELECT CASE WHEN count(x.mid)=0 THEN NULL ELSE jsonb_build_object('multiplier',2,'days',jsonb_agg(jsonb_build_object('mission_id',x.mid,'starts_at',x.d::timestamp AT TIME ZONE c.timezone,'ends_at',(x.d+1)::timestamp AT TIME ZONE c.timezone) ORDER BY x.d) FILTER (WHERE x.mid IS NOT NULL)) END
   INTO v_challenge FROM (SELECT d,public.gm_r54_challenge_mission(c.id,d) mid FROM generate_series(0,2) i, LATERAL (SELECT (v_now AT TIME ZONE c.timezone)::date+i AS d) dd) x;
 END IF;
 RETURN jsonb_build_object('version',2,'slug',c.slug,'generated_at',base->'generated_at','campaign',jsonb_build_object('daily_challenge',v_challenge,'reward_shop',coalesce((SELECT s.enabled FROM public.gm_r30_shops s WHERE s.campaign_id=c.id),false),'double_hour',(SELECT w FROM public.gm_r33_bonus_windows bw CROSS JOIN LATERAL jsonb_array_elements(bw.windows) w WHERE bw.campaign_id=c.id AND (w->>'ends_at')::timestamptz>v_now ORDER BY w->>'starts_at' LIMIT 1),'levels',c.levels,'personal_goal_enabled',c.personal_goal_enabled,'id',c.id,'name',c.name,'description',c.description,'org_kind',c.org_kind,'theme_key',CASE c.theme_key WHEN 'midnight' THEN 'night' WHEN 'mint' THEN 'garden' WHEN 'sunrise' THEN 'happy' ELSE c.theme_key END,'cover_url',c.cover_url,'logo_url',c.logo_url,'status',base->'campaign'->'status','starts_at',r.starts_at,'end_at',r.ends_at,'goal',c.goal_amount,'goal_unit',c.goal_unit,'name_privacy',privacy),'totals',base->'totals','groups',v_groups,'missions',v_missions,'feed',v_feed,'people',v_people,'modules',flags,'story',public.gm_public_campaign_story(c.id));
END $function$;

CREATE INDEX IF NOT EXISTS gm_score_ledger_profile_idx ON public.score_ledger(profile_id);
CREATE INDEX IF NOT EXISTS gm_impact_ledger_run_profile_idx ON public.impact_ledger(run_id, profile_id);

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_approve_batch(uuid,uuid[])'::regprocedure) NOT LIKE '%order by s.id for update%'
  OR pg_get_functiondef('public.gm_approve_batch(uuid,uuid[])'::regprocedure) NOT LIKE '%order by p.id for update%'
  OR pg_get_functiondef('public.gm_s45_team_dashboard(uuid,uuid)'::regprocedure) NOT LIKE '%WHERE a.campaign_id=c.id AND p.campaign_id=c.id AND a.run_id=r.id%'
  OR pg_get_functiondef('public.gm_s45_team_dashboard(uuid,uuid)'::regprocedure) NOT LIKE '%WHERE s.campaign_id=c.id AND p.campaign_id=c.id AND s.run_id=r.id%'
  OR pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure) LIKE '%gm_effective_score_ledger s%'
  OR pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure) NOT LIKE '%LIMIT 200) l JOIN%'
  OR to_regclass('public.gm_score_ledger_profile_idx') IS NULL OR to_regclass('public.gm_impact_ledger_run_profile_idx') IS NULL
  OR has_function_privilege('anon','public.gm_approve_batch(uuid,uuid[])','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_public_snapshot_payload_v2(uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'R55 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
