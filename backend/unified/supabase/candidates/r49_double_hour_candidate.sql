-- R49 candidate: "שעת כפל" (double hour) started live by the organizer. NOT APPLIED. Disposable PG first.
-- 2026-12-10, Claude. Needs R33 (bonus windows) and R48. Never edits applied migration history.
-- One scoring engine: it reuses R33's gm_r33_bonus_windows and its score_ledger trigger, unchanged. A report SUBMITTED inside
-- the window is worth x2 when it is approved (even if the approval comes later); nothing else changes.
--  * gm_r49_double_hour(actor, campaign, 'read'|'start'|'stop'): owner only (R33's helpers), running campaign only.
--    start: the next hour from now, clipped to the run's end; refused while another window is open or overlaps, or with
--    less than 5 minutes left. At most 5 windows per campaign (R33's own cap, planned windows included).
--    stop: ends the open window now (reports already sent inside it stay doubled); a window stopped in its first second is removed.
--    Each real change: one audit row and one snapshot republish. read never writes.
--  * gm_public_snapshot_payload_v2 carries campaign.double_hour = the open or next window {starts_at, ends_at} or null,
--    so participants see it before it counts (R33's rule). No participant data.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r33_bonus_windows') IS NULL THEN RAISE EXCEPTION 'R49_VERSION_DRIFT: R33 not applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_personal_goals') IS NULL THEN RAISE EXCEPTION 'R49_VERSION_DRIFT: R48 not applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r49_double_hour(uuid,uuid,text)') IS NOT NULL THEN RAISE EXCEPTION 'R49_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'833ab8b347424313c5239834078675b8'
  OR md5(pg_get_functiondef('public.gm_r33_bonus_config(uuid,uuid,text,integer,jsonb)'::regprocedure))<>'66fec1b9a621998a7e30d3809611da84'
  OR md5(pg_get_functiondef('public.gm_r33_apply_bonus()'::regprocedure))<>'8220cbb4d04eadf7c3f897193cc5bc5f' THEN
  RAISE EXCEPTION 'R49_VERSION_DRIFT: snapshot v2 or R33 changed' USING errcode='55000'; END IF;
END $guard$;

CREATE FUNCTION public.gm_r49_double_hour(p_actor uuid, p_campaign uuid, p_action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; cfg public.gm_r33_bonus_windows%ROWTYPE;
 v_now timestamptz:=date_trunc('milliseconds',clock_timestamp()); v_end timestamptz; ws jsonb:='[]'::jsonb; w jsonb; open_w jsonb; changed boolean:=false;
 fmt CONSTANT text:='YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('read','start','stop') THEN RAISE EXCEPTION 'Invalid action' USING errcode='22023'; END IF;
 IF p_actor IS NULL OR p_campaign IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='read' THEN SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 ELSE SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 SELECT * INTO cfg FROM public.gm_r33_bonus_windows WHERE campaign_id=c.id;
 ws:=coalesce(cfg.windows,'[]'::jsonb);
 SELECT x INTO open_w FROM jsonb_array_elements(ws) x WHERE (x->>'starts_at')::timestamptz<=v_now AND (x->>'ends_at')::timestamptz>v_now LIMIT 1;
 IF p_action='start' THEN
  IF c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.id IS NULL OR r.status<>'ACTIVE' OR v_now<r.starts_at OR v_now>=r.ends_at THEN
   RAISE EXCEPTION 'Campaign not active' USING errcode='23514'; END IF;
  v_end:=least(v_now+interval '1 hour',date_trunc('milliseconds',r.ends_at));
  IF v_end-v_now<interval '5 minutes' THEN RAISE EXCEPTION 'Campaign ends too soon' USING errcode='23514'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(ws) x WHERE (x->>'starts_at')::timestamptz<v_end AND (x->>'ends_at')::timestamptz>v_now) THEN
   RAISE EXCEPTION 'Double hour already open' USING errcode='23505'; END IF;
  IF jsonb_array_length(ws)>=5 THEN RAISE EXCEPTION 'Double hour limit reached' USING errcode='23514'; END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'starts_at'),'[]'::jsonb) INTO ws FROM jsonb_array_elements(ws||jsonb_build_array(jsonb_build_object(
   'starts_at',to_char(v_now AT TIME ZONE 'UTC',fmt),'ends_at',to_char(v_end AT TIME ZONE 'UTC',fmt)))) x;
  changed:=true;
 ELSIF p_action='stop' THEN
  IF open_w IS NOT NULL THEN
   SELECT coalesce(jsonb_agg(CASE WHEN x=open_w THEN jsonb_build_object('starts_at',x->'starts_at','ends_at',to_char(v_now AT TIME ZONE 'UTC',fmt)) ELSE x END ORDER BY x->>'starts_at'),'[]'::jsonb)
    INTO ws FROM jsonb_array_elements(ws) x WHERE NOT (x=open_w AND (x->>'starts_at')::timestamptz>=v_now);
   changed:=true;
  END IF;
 END IF;
 IF changed THEN
  INSERT INTO public.gm_r33_bonus_windows(campaign_id,version,windows) VALUES(c.id,1,ws)
  ON CONFLICT(campaign_id) DO UPDATE SET version=public.gm_r33_bonus_windows.version+1,windows=excluded.windows;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,c.id,p_actor,CASE p_action WHEN 'start' THEN 'bonus.double_hour.started' ELSE 'bonus.double_hour.stopped' END,c.id,jsonb_build_object('windows',ws));
  UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp()
   WHERE campaign_id=c.id;
 END IF;
 SELECT x INTO open_w FROM jsonb_array_elements(ws) x WHERE (x->>'ends_at')::timestamptz>v_now ORDER BY x->>'starts_at' LIMIT 1;
 RETURN jsonb_build_object('campaign_id',c.id,'multiplier',2,'window',open_w,
  'active',open_w IS NOT NULL AND (open_w->>'starts_at')::timestamptz<=v_now,'used',jsonb_array_length(ws),'max',5,'changed',changed);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r49_double_hour(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r49_double_hour(uuid,uuid,text) TO service_role;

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
 RETURN jsonb_build_object('version',2,'slug',c.slug,'generated_at',base->'generated_at','campaign',jsonb_build_object('double_hour',(SELECT w FROM public.gm_r33_bonus_windows bw CROSS JOIN LATERAL jsonb_array_elements(bw.windows) w WHERE bw.campaign_id=c.id AND (w->>'ends_at')::timestamptz>v_now ORDER BY w->>'starts_at' LIMIT 1),'levels',c.levels,'personal_goal_enabled',c.personal_goal_enabled,'id',c.id,'name',c.name,'description',c.description,'org_kind',c.org_kind,'theme_key',CASE c.theme_key WHEN 'midnight' THEN 'night' WHEN 'mint' THEN 'garden' WHEN 'sunrise' THEN 'happy' ELSE c.theme_key END,'cover_url',c.cover_url,'logo_url',c.logo_url,'status',base->'campaign'->'status','starts_at',r.starts_at,'end_at',r.ends_at,'goal',c.goal_amount,'goal_unit',c.goal_unit,'name_privacy',privacy),'totals',base->'totals','groups',v_groups,'missions',v_missions,'feed',v_feed,'people',v_people,'modules',flags,'story',public.gm_public_campaign_story(c.id));
END $function$;

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure) NOT LIKE '%''double_hour''%'
  OR has_function_privilege('anon','public.gm_r49_double_hour(uuid,uuid,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r49_double_hour(uuid,uuid,text)','EXECUTE') THEN
  RAISE EXCEPTION 'R49 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
