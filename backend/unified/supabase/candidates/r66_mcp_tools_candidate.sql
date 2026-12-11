-- R66 candidate: GiveMitz MCP tools, phase 2 (worker "mcp"). NOT APPLIED. 2026-12-11, Claude.
-- Adds read tools and DRAFT-ONLY tools to the givemitz-mcp Edge function (S50 OAuth boundary). Redefines NO existing function.
--
-- What it adds
--  * gm_r66_mcp_calls   audit of EVERY MCP tool call (who, which OAuth client/session, which tool, which campaign, outcome).
--                       It is also the per-user rate limit (counted here, serialised per actor with an advisory lock).
--  * gm_r66_mcp_drafts  drafts prepared by Claude for a manager. A draft is inert: nothing here publishes, approves a report,
--                       grants points or boxes, sends a message or spends money. The manager opens "טיוטות מ-Claude" in the
--                       app and presses Apply (the app's normal create/save paths, with their own permission checks) or Dismiss.
--  * gm_r66_mcp_call(actor, client, session, tool, campaign, args, request)  one service_role entry for every read tool and
--                       for the context a draft tool needs. Never raises: always audits, then answers {ok,data} or {ok:false,code}.
--  * gm_r66_mcp_draft_save(...)   stores one draft, idempotent by (actor, request_id), audited, rate limited.
--  * gm_r66_drafts_list / gm_r66_draft_decide   the app inbox (campaign-api, verified Supabase Auth user).
--  * gm_r66_mcp_cleanup  bounded retention (calls 180 days, decided drafts 90 days).
--
-- Scope rules (same as the app): reads use gm_r58_read_scope (owner, or staff with 'read'; a guide is pinned to their group),
-- automations need a manager (gm_r58_automations), boxes use R56's own scope. Draft tools need the edit right of the matching
-- app screen: automations / flyer / WhatsApp = gm_r58_can_edit (owner or a campaign-wide manager with 'missions'); boxes =
-- owner only (gm_r56 box save is owner only); a new campaign draft = any allowed account (creating a campaign is open to all).
-- No tool returns a participant name, alias, code or proof. Counts and manager-written texts only.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r66_mcp_calls') IS NOT NULL OR to_regclass('public.gm_r66_mcp_drafts') IS NOT NULL
  OR to_regprocedure('public.gm_r66_mcp_call(uuid,uuid,uuid,text,uuid,jsonb,uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'R66_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid)') IS NULL OR to_regprocedure('gm_internal.mcp_session_ok(uuid,uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL OR to_regprocedure('public.gm_s42_owner(uuid,uuid)') IS NULL THEN
  RAISE EXCEPTION 'R66_VERSION_DRIFT: S42/S46/S50 boundary missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r58_analytics(uuid,uuid,integer)') IS NULL OR to_regprocedure('public.gm_r58_read_scope(uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_r58_automations(uuid,uuid)') IS NULL OR to_regprocedure('public.gm_r58_can_edit(uuid,uuid,text)') IS NULL
  OR to_regprocedure('public.gm_r58_latest_run(uuid)') IS NULL THEN
  RAISE EXCEPTION 'R66_VERSION_DRIFT: R58 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r57_campaign_blueprint(uuid)') IS NULL OR to_regprocedure('public.gm_r57_plain_json(jsonb,integer)') IS NULL THEN
  RAISE EXCEPTION 'R66_VERSION_DRIFT: R57 missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r56_box_list(uuid,uuid)') IS NULL OR to_regclass('public.gm_r30_orders') IS NULL OR to_regclass('public.gm_campaign_story') IS NULL THEN
  RAISE EXCEPTION 'R66_VERSION_DRIFT: R30/R56/S29 missing' USING errcode='55000'; END IF;
 -- The S50 read boundary is called, not redefined; it must still be the reviewed one.
 IF md5(pg_get_functiondef('public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid)'::regprocedure))<>'403c3c78c2f7cedee7ddcf003ff5509e' THEN
  RAISE EXCEPTION 'R66_VERSION_DRIFT: gm_s50_mcp_read changed' USING errcode='55000'; END IF;
END $guard$;

-- ============================================================ tables
CREATE TABLE public.gm_r66_mcp_calls(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,
 client_id uuid NOT NULL,
 session_id uuid NOT NULL,
 tool text NOT NULL CHECK (tool ~ '^[a-z][a-z_]{2,39}$'),
 phase text NOT NULL CHECK (phase IN ('call','context','save')),
 campaign_id uuid,
 request_id uuid,
 outcome text NOT NULL CHECK (outcome IN ('ok','unauthorized','forbidden','limited','invalid','unavailable','not_found')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gm_r66_mcp_calls_actor_idx ON public.gm_r66_mcp_calls(actor_id,created_at DESC);
CREATE INDEX gm_r66_mcp_calls_time_idx ON public.gm_r66_mcp_calls(created_at);

CREATE TABLE public.gm_r66_mcp_drafts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 campaign_id uuid REFERENCES public.campaigns(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('campaign','automations','boxes','flyer_brief','whatsapp_pack')),
 title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120 AND title !~ '[<>[:cntrl:]]'),
 summary text NOT NULL DEFAULT '' CHECK (char_length(summary)<=400 AND summary !~ '[<>]' AND summary !~ '[\x01-\x09\x0B-\x1F\x7F]'),
 prompt text NOT NULL DEFAULT '' CHECK (char_length(prompt)<=600 AND prompt !~ '[<>[:cntrl:]]'),
 payload jsonb NOT NULL CHECK (public.gm_r57_plain_json(payload,48000)),
 client_id uuid NOT NULL,
 request_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','applied','dismissed')),
 applied_ref uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decided_at timestamptz,
 decided_by uuid,
 UNIQUE (owner_id,request_id),
 CHECK ((kind='campaign')=(campaign_id IS NULL)),
 CHECK ((status='pending')=(decided_at IS NULL))
);
CREATE INDEX gm_r66_mcp_drafts_owner_idx ON public.gm_r66_mcp_drafts(owner_id,created_at DESC) WHERE campaign_id IS NULL;
CREATE INDEX gm_r66_mcp_drafts_campaign_idx ON public.gm_r66_mcp_drafts(campaign_id,created_at DESC) WHERE campaign_id IS NOT NULL;

ALTER TABLE public.gm_r66_mcp_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r66_mcp_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r66_mcp_calls,public.gm_r66_mcp_drafts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.gm_r66_mcp_calls,public.gm_r66_mcp_drafts TO service_role;

-- ============================================================ helpers
CREATE FUNCTION public.gm_r66_group(p_tool text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT CASE
  WHEN p_tool IN ('list_campaigns','campaign_summary','draft_message','campaign_analytics','pending_reviews_count','campaign_rules','campaign_tasks',
                  'campaign_levels','boxes_overview','automation_rules','shop_orders_pending','capabilities') THEN 'read'
  WHEN p_tool IN ('generate_campaign_draft','suggest_automations','suggest_boxes','draft_flyer_brief','draft_whatsapp_pack') THEN 'draft'
 END
$f$;

CREATE FUNCTION public.gm_r66_draft_kind(p_tool text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT CASE p_tool WHEN 'generate_campaign_draft' THEN 'campaign' WHEN 'suggest_automations' THEN 'automations' WHEN 'suggest_boxes' THEN 'boxes'
  WHEN 'draft_flyer_brief' THEN 'flyer_brief' WHEN 'draft_whatsapp_pack' THEN 'whatsapp_pack' END
$f$;

-- Who may prepare / see / decide a draft of this kind in this campaign (the edit right of the matching app screen).
CREATE FUNCTION public.gm_r66_can_draft(p_actor uuid, p_campaign uuid, p_kind text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RETURN false; END IF;
 IF p_kind='campaign' THEN RETURN p_campaign IS NULL; END IF;
 IF p_campaign IS NULL OR NOT EXISTS(SELECT 1 FROM public.campaigns WHERE id=p_campaign) THEN RETURN false; END IF;
 IF p_kind='boxes' THEN RETURN public.gm_s42_owner(p_actor,p_campaign); END IF;
 IF p_kind IN ('automations','flyer_brief','whatsapp_pack') THEN RETURN public.gm_r58_can_edit(p_actor,p_campaign,'prepare_flyer'); END IF;
 RETURN false;
END $f$;

-- Kind-specific shape of a stored draft (defense in depth; the Edge builds it with the app's own generator core and the
-- app re-validates on Apply through the normal save paths). No action that grants points/boxes or publishes is accepted.
CREATE FUNCTION public.gm_r66_payload_valid(p_kind text, p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $f$
DECLARE x jsonb;
BEGIN
 IF NOT public.gm_r57_plain_json(p,48000) THEN RETURN false; END IF;
 IF p_kind='campaign' THEN
  RETURN jsonb_typeof(p->'blueprint')='object' AND p->'blueprint'->'schema'='1'::jsonb AND jsonb_typeof(p->'blueprint'->'tasks')='array'
   AND jsonb_array_length(p->'blueprint'->'tasks') BETWEEN 1 AND 12 AND jsonb_typeof(p->'blueprint'->'name')='string';
 ELSIF p_kind='automations' THEN
  IF jsonb_typeof(p->'rules')<>'array' OR jsonb_array_length(p->'rules') NOT BETWEEN 1 AND 8 THEN RETURN false; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(p->'rules') LOOP
   IF jsonb_typeof(x->'rule')<>'object' OR coalesce(x->'rule'->>'action','') NOT IN ('show_banner','prepare_whatsapp','prepare_flyer','prepare_certificates','double_hour','open_challenge')
    OR coalesce(x->'rule'->>'trigger','') NOT IN ('campaign_start','campaign_end','specific_time','specific_day','goal_reached','activity_drop','ranking_change','new_record','special_event')
   THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
 ELSIF p_kind='boxes' THEN
  IF jsonb_typeof(p->'plan')<>'object' OR jsonb_typeof(p->'plan'->'items')<>'array' OR jsonb_array_length(p->'plan'->'items') NOT BETWEEN 1 AND 8 THEN RETURN false; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(p->'plan'->'items') LOOP
   IF coalesce(x->>'reveal','') NOT IN ('message','badge','bonus-task') OR jsonb_typeof(x->'level')<>'number' THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
 ELSIF p_kind='flyer_brief' THEN
  RETURN jsonb_typeof(p->'briefs')='array' AND jsonb_array_length(p->'briefs') BETWEEN 1 AND 3;
 ELSIF p_kind='whatsapp_pack' THEN
  RETURN jsonb_typeof(p->'messages')='array' AND jsonb_array_length(p->'messages') BETWEEN 1 AND 14;
 END IF;
 RETURN false;
END $f$;

-- Per-user limits over all OAuth clients: 60 tool calls per 5 minutes; 10 drafts per 10 minutes and 40 per day.
-- Returns NULL when allowed, else the seconds until a slot frees. Refused calls do not count (no lock-out spiral).
CREATE FUNCTION public.gm_r66_limit(p_actor uuid, p_phase text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE n integer; oldest timestamptz; v_now timestamptz:=clock_timestamp();
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('gm_r66_mcp:'||p_actor::text,66));
 IF p_phase='save' THEN
  SELECT count(*),min(created_at) INTO n,oldest FROM (SELECT created_at FROM public.gm_r66_mcp_calls WHERE actor_id=p_actor AND phase='save' AND outcome='ok'
    AND created_at>v_now-interval '10 minutes' ORDER BY created_at DESC LIMIT 10) z;
  IF n>=10 THEN RETURN greatest(1,ceil(extract(epoch FROM oldest+interval '10 minutes'-v_now)))::integer; END IF;
  SELECT count(*),min(created_at) INTO n,oldest FROM (SELECT created_at FROM public.gm_r66_mcp_calls WHERE actor_id=p_actor AND phase='save' AND outcome='ok'
    AND created_at>v_now-interval '1 day' ORDER BY created_at DESC LIMIT 40) z;
  IF n>=40 THEN RETURN least(86400,greatest(1,ceil(extract(epoch FROM oldest+interval '1 day'-v_now))))::integer; END IF;
 ELSE
  SELECT count(*),min(created_at) INTO n,oldest FROM (SELECT created_at FROM public.gm_r66_mcp_calls WHERE actor_id=p_actor AND phase IN ('call','context')
    AND outcome<>'limited' AND created_at>v_now-interval '5 minutes' ORDER BY created_at DESC LIMIT 60) z;
  IF n>=60 THEN RETURN greatest(1,ceil(extract(epoch FROM oldest+interval '5 minutes'-v_now)))::integer; END IF;
 END IF;
 RETURN NULL;
END $f$;

CREATE FUNCTION public.gm_r66_audit(p_actor uuid, p_client uuid, p_session uuid, p_tool text, p_phase text, p_campaign uuid, p_request uuid, p_outcome text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $f$
 INSERT INTO public.gm_r66_mcp_calls(actor_id,client_id,session_id,tool,phase,campaign_id,request_id,outcome)
 VALUES(p_actor,p_client,p_session,CASE WHEN p_tool ~ '^[a-z][a-z_]{2,39}$' THEN p_tool ELSE 'unknown_tool' END,p_phase,p_campaign,p_request,p_outcome)
$f$;

CREATE FUNCTION public.gm_r66_code(p_state text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT CASE WHEN p_state='42501' THEN 'forbidden' WHEN p_state IN ('PGRST202','42883','42P01') THEN 'unavailable'
  WHEN p_state IN ('22023','22P02','23514') THEN 'invalid' WHEN p_state='P0002' THEN 'not_found' ELSE 'unavailable' END
$f$;

-- ============================================================ read tools (and the context of draft tools)
CREATE FUNCTION public.gm_r66_read(p_actor uuid, p_client uuid, p_session uuid, p_tool text, p_campaign uuid, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE sc jsonb; g uuid; c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; a jsonb; x jsonb; v_days integer; owner_ boolean;
BEGIN
 IF p_tool='capabilities' THEN
  RETURN jsonb_build_object('version',66,'read',true,'draft',true,'boxes',to_regprocedure('public.gm_r56_box_list(uuid,uuid)') IS NOT NULL);
 END IF;
 IF p_tool IN ('list_campaigns','campaign_summary','draft_message') THEN
  RETURN public.gm_s50_mcp_read(p_actor,p_client,p_session,CASE p_tool WHEN 'list_campaigns' THEN 'list' WHEN 'campaign_summary' THEN 'summary' ELSE 'draft' END,p_campaign);
 END IF;
 IF p_campaign IS NULL THEN RAISE EXCEPTION 'campaign required' USING errcode='22023'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_tool='campaign_analytics' THEN
  v_days:=coalesce((p_args->>'days')::integer,14);
  IF v_days NOT BETWEEN 7 AND 92 THEN RAISE EXCEPTION 'days' USING errcode='22023'; END IF;
  a:=public.gm_r58_analytics(p_actor,p_campaign,v_days);
  RETURN (a-'ranking_trend'-'run_id')||jsonb_build_object('tasks',(SELECT coalesce(jsonb_agg(t),'[]'::jsonb) FROM (SELECT t FROM jsonb_array_elements(coalesce(a->'tasks','[]'::jsonb)) t LIMIT 30) z));
 END IF;
 IF p_tool IN ('pending_reviews_count','campaign_rules','campaign_tasks','campaign_levels','shop_orders_pending') THEN
  sc:=public.gm_r58_read_scope(p_actor,p_campaign); g:=(sc->>'group_id')::uuid; owner_:=sc->>'role'='owner';
  r:=public.gm_r58_latest_run(p_campaign);
  IF p_tool='pending_reviews_count' THEN
   SELECT jsonb_build_object('campaign_id',c.id,'scope',jsonb_build_object('role',sc->>'role','group_scoped',g IS NOT NULL),'run_status',r.status,
     'pending',count(*),'oldest_pending_at',min(s.created_at),'pending_over_24h',count(*) FILTER (WHERE s.created_at<clock_timestamp()-interval '24 hours'))
    INTO x FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=c.id
    WHERE r.id IS NOT NULL AND s.run_id=r.id AND s.status='PENDING' AND p.archived_at IS NULL AND (g IS NULL OR p.group_id=g);
   RETURN x;
  ELSIF p_tool='shop_orders_pending' THEN
   SELECT jsonb_build_object('campaign_id',c.id,'scope',jsonb_build_object('role',sc->>'role','group_scoped',g IS NOT NULL),
     'shop_enabled',coalesce((SELECT enabled FROM public.gm_r30_shops WHERE campaign_id=c.id),false),
     'pending',count(*) FILTER (WHERE o.state='RESERVED'),'fulfilled',count(*) FILTER (WHERE o.state='FULFILLED'),'oldest_pending_at',min(o.created_at) FILTER (WHERE o.state='RESERVED'))
    INTO x FROM public.gm_r30_orders o JOIN public.participant_profiles p ON p.id=o.profile_id AND p.campaign_id=c.id
    WHERE r.id IS NOT NULL AND o.run_id=r.id AND o.campaign_id=c.id AND (g IS NULL OR p.group_id=g);
   RETURN x;
  ELSIF p_tool='campaign_rules' THEN
   RETURN (SELECT jsonb_build_object('campaign_id',c.id,'name',c.name,'status',c.status,'rules_text',coalesce(s.rules_text,''),
     'prizes',coalesce((SELECT jsonb_agg(jsonb_build_object('title',z->>'title','description',z->>'description')) FROM jsonb_array_elements(coalesce(s.prizes,'[]'::jsonb)) z),'[]'::jsonb),
     'competition',c.competition_mode,'personal_goal_enabled',c.personal_goal_enabled,'daily_challenge_enabled',c.daily_challenge_enabled,
     'goal',CASE WHEN c.goal_amount IS NULL THEN NULL ELSE jsonb_build_object('unit',c.goal_unit,'amount',c.goal_amount) END)
    FROM (SELECT 1) one LEFT JOIN public.gm_campaign_story s ON s.campaign_id=c.id);
  ELSIF p_tool='campaign_tasks' THEN
   RETURN jsonb_build_object('campaign_id',c.id,'tasks',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'description',left(m.description,300),
     'kind',m.task_kind,'points',m.points_per_step,'repeat',lower(m.repeat_mode),'daily_limit',m.daily_limit,
     'approval',CASE m.verify_mode WHEN 'AUTO_TRUSTED' THEN 'auto' ELSE 'manual' END,'special',m.is_special,'active',m.is_active,
     'opens_at',m.scheduled_from,'closes_at',m.available_until) ORDER BY m.created_at,m.id),'[]'::jsonb)
    FROM (SELECT * FROM public.missions mm WHERE mm.campaign_id=c.id
      AND (owner_ OR NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=mm.id)) ORDER BY mm.created_at,mm.id LIMIT 100) m));
  ELSE -- campaign_levels
   RETURN jsonb_build_object('campaign_id',c.id,'levels',coalesce(c.levels,'[]'::jsonb),'personal_goal_enabled',c.personal_goal_enabled,
     'goal',CASE WHEN c.goal_amount IS NULL THEN NULL ELSE jsonb_build_object('unit',c.goal_unit,'amount',c.goal_amount) END);
  END IF;
 END IF;
 IF p_tool='boxes_overview' THEN
  a:=public.gm_r56_box_list(p_actor,p_campaign);
  -- counts only: never the rewards' content, codes or code counts
  RETURN jsonb_build_object('campaign_id',c.id,'role',a->>'role','editable',a->'editable','locks',a->'locks',
   'total',jsonb_array_length(a->'boxes'),'active',(SELECT count(*) FROM jsonb_array_elements(a->'boxes') b WHERE (b->>'active')::boolean),
   'granted',(SELECT coalesce(sum((b->>'granted_count')::bigint),0) FROM jsonb_array_elements(a->'boxes') b),
   'opened',(SELECT coalesce(sum((b->>'opened_count')::bigint),0) FROM jsonb_array_elements(a->'boxes') b),
   'boxes',(SELECT coalesce(jsonb_agg(jsonb_build_object('title',b->>'title','design',b->>'design','trigger',b->'trigger','active',b->'active',
     'reward_kinds',(SELECT coalesce(jsonb_agg(DISTINCT w->>'kind'),'[]'::jsonb) FROM jsonb_array_elements(b->'rewards') w),
     'granted',b->'granted_count','opened',b->'opened_count','max_grants',b->'max_grants','prize_stock',b->'prize_stock','prize_reserved',b->'prize_reserved')),'[]'::jsonb)
    FROM jsonb_array_elements(a->'boxes') b));
 END IF;
 IF p_tool='automation_rules' THEN
  a:=public.gm_r58_automations(p_actor,p_campaign);
  RETURN jsonb_build_object('campaign_id',c.id,'role',a->>'role','timezone',a->>'timezone',
   'rules',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',z->>'name','trigger',z->>'trigger','trigger_params',z->'trigger_params','action',z->>'action',
     'action_params',z->'action_params','active',z->'active','fired_count',z->'fired_count','last_fired_at',z->'last_fired_at')),'[]'::jsonb) FROM jsonb_array_elements(a->'rules') z),
   'upcoming',jsonb_array_length(a->'upcoming'),'pending_prepared_drafts',jsonb_array_length(a->'drafts'),'double_hour',a->'double_hour','external_send',false);
 END IF;
 RAISE EXCEPTION 'Invalid MCP tool' USING errcode='22023';
END $f$;

-- Context for a draft tool: checks the edit right first, then returns what the Edge's generator core needs.
CREATE FUNCTION public.gm_r66_context(p_actor uuid, p_client uuid, p_session uuid, p_tool text, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE k text:=public.gm_r66_draft_kind(p_tool); c public.campaigns%ROWTYPE; d jsonb;
BEGIN
 IF k IS NULL OR k='campaign' THEN RAISE EXCEPTION 'Invalid MCP tool' USING errcode='22023'; END IF;
 IF NOT public.gm_r66_can_draft(p_actor,p_campaign,k) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 IF k='whatsapp_pack' THEN d:=public.gm_s50_mcp_read(p_actor,p_client,p_session,'draft',p_campaign); END IF;
 RETURN jsonb_build_object('campaign_id',c.id,'name',c.name,'status',c.status,'timezone',c.timezone,'blueprint',public.gm_r57_campaign_blueprint(c.id),
  'levels',coalesce(jsonb_array_length(c.levels),0),'boxes_module',to_regprocedure('public.gm_r56_box_list(uuid,uuid)') IS NOT NULL,'message_facts',d);
END $f$;

-- The ONE service_role entry for read tools and draft context. Never raises: audits every call, answers {ok,data}|{ok,code}.
CREATE FUNCTION public.gm_r66_mcp_call(p_actor uuid, p_client uuid, p_session uuid, p_tool text, p_campaign uuid, p_args jsonb, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE grp text:=public.gm_r66_group(p_tool); ph text; wait_ integer; d jsonb; code text; v_state text;
BEGIN
 ph:=CASE WHEN grp='draft' THEN 'context' ELSE 'call' END;
 IF p_actor IS NULL OR p_client IS NULL OR p_session IS NULL THEN RETURN jsonb_build_object('ok',false,'code','unauthorized'); END IF;
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT gm_internal.mcp_session_ok(p_actor,p_client,p_session) THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,ph,p_campaign,p_request,'unauthorized');
  RETURN jsonb_build_object('ok',false,'code','unauthorized'); END IF;
 IF grp IS NULL OR grp='draft' AND p_tool='generate_campaign_draft' OR (p_args IS NOT NULL AND (jsonb_typeof(p_args)<>'object' OR octet_length(p_args::text)>2000)) THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,ph,p_campaign,p_request,'invalid');
  RETURN jsonb_build_object('ok',false,'code','invalid'); END IF;
 wait_:=public.gm_r66_limit(p_actor,ph);
 IF wait_ IS NOT NULL THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,ph,p_campaign,p_request,'limited');
  RETURN jsonb_build_object('ok',false,'code','limited','retry_after',wait_); END IF;
 BEGIN
  d:=CASE WHEN grp='draft' THEN public.gm_r66_context(p_actor,p_client,p_session,p_tool,p_campaign) ELSE public.gm_r66_read(p_actor,p_client,p_session,p_tool,p_campaign,coalesce(p_args,'{}'::jsonb)) END;
 EXCEPTION WHEN others THEN
  GET STACKED DIAGNOSTICS v_state=RETURNED_SQLSTATE;
  code:=public.gm_r66_code(v_state);
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,ph,p_campaign,p_request,code);
  RETURN jsonb_build_object('ok',false,'code',code);
 END;
 PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,ph,p_campaign,p_request,'ok');
 RETURN jsonb_build_object('ok',true,'data',d);
END $f$;

-- ============================================================ draft save (idempotent, audited, rate limited)
CREATE FUNCTION public.gm_r66_mcp_draft_save(p_actor uuid, p_client uuid, p_session uuid, p_tool text, p_campaign uuid, p_request uuid,
 p_title text, p_summary text, p_payload jsonb, p_prompt text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE k text:=public.gm_r66_draft_kind(p_tool); dr public.gm_r66_mcp_drafts%ROWTYPE; wait_ integer; c public.campaigns%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_client IS NULL OR p_session IS NULL THEN RETURN jsonb_build_object('ok',false,'code','unauthorized'); END IF;
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT gm_internal.mcp_session_ok(p_actor,p_client,p_session) THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'unauthorized');
  RETURN jsonb_build_object('ok',false,'code','unauthorized'); END IF;
 IF k IS NULL OR p_request IS NULL OR (k='campaign')<>(p_campaign IS NULL) THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'invalid');
  RETURN jsonb_build_object('ok',false,'code','invalid'); END IF;
 IF NOT public.gm_r66_can_draft(p_actor,p_campaign,k) THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'forbidden');
  RETURN jsonb_build_object('ok',false,'code','forbidden'); END IF;
 -- idempotent: the same request id returns the stored draft (also after a lost answer), never a second one
 SELECT * INTO dr FROM public.gm_r66_mcp_drafts WHERE owner_id=p_actor AND request_id=p_request;
 IF FOUND THEN
  IF dr.kind<>k OR dr.campaign_id IS DISTINCT FROM p_campaign THEN
   PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'invalid');
   RETURN jsonb_build_object('ok',false,'code','invalid'); END IF;
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'ok');
  RETURN jsonb_build_object('ok',true,'data',jsonb_build_object('draft_id',dr.id,'status',dr.status,'replayed',true,'kind',dr.kind));
 END IF;
 IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 120 OR p_title ~ '[<>[:cntrl:]]'
  OR char_length(coalesce(p_summary,''))>400 OR coalesce(p_summary,'') ~ '[<>]' OR coalesce(p_summary,'') ~ '[\x01-\x09\x0B-\x1F\x7F]'
  OR char_length(coalesce(p_prompt,''))>600 OR coalesce(p_prompt,'') ~ '[<>[:cntrl:]]' OR (k<>'campaign' AND coalesce(p_prompt,'')<>'')
  OR NOT coalesce(public.gm_r66_payload_valid(k,p_payload),false) THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'invalid');
  RETURN jsonb_build_object('ok',false,'code','invalid'); END IF;
 wait_:=public.gm_r66_limit(p_actor,'save');
 IF wait_ IS NOT NULL THEN
  PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'limited');
  RETURN jsonb_build_object('ok',false,'code','limited','retry_after',wait_); END IF;
 -- at most 30 pending drafts per inbox: the oldest pending one goes first (it stays audited)
 IF (SELECT count(*) FROM public.gm_r66_mcp_drafts WHERE status='pending' AND ((p_campaign IS NULL AND campaign_id IS NULL AND owner_id=p_actor) OR campaign_id=p_campaign))>=30 THEN
  UPDATE public.gm_r66_mcp_drafts SET status='dismissed',decided_at=clock_timestamp(),decided_by=p_actor WHERE id=(SELECT id FROM public.gm_r66_mcp_drafts
   WHERE status='pending' AND ((p_campaign IS NULL AND campaign_id IS NULL AND owner_id=p_actor) OR campaign_id=p_campaign) ORDER BY created_at,id LIMIT 1);
 END IF;
 INSERT INTO public.gm_r66_mcp_drafts(owner_id,campaign_id,kind,title,summary,prompt,payload,client_id,request_id)
  VALUES(p_actor,p_campaign,k,btrim(p_title),coalesce(p_summary,''),coalesce(p_prompt,''),p_payload,p_client,p_request) RETURNING * INTO dr;
 IF p_campaign IS NOT NULL THEN
  SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,c.id,p_actor,'mcp.draft.created',dr.id,jsonb_build_object('kind',k,'client_id',p_client));
 END IF;
 PERFORM public.gm_r66_audit(p_actor,p_client,p_session,p_tool,'save',p_campaign,p_request,'ok');
 RETURN jsonb_build_object('ok',true,'data',jsonb_build_object('draft_id',dr.id,'status',dr.status,'replayed',false,'kind',dr.kind));
END $f$;

-- ============================================================ app inbox (campaign-api; verified Supabase Auth user)
CREATE FUNCTION public.gm_r66_draft_json(d public.gm_r66_mcp_drafts) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('id',d.id,'campaign_id',d.campaign_id,'kind',d.kind,'title',d.title,'summary',d.summary,'prompt',d.prompt,'payload',d.payload,
  'status',d.status,'applied_ref',d.applied_ref,'created_at',d.created_at,'decided_at',d.decided_at,'mine',true)
$f$;

CREATE FUNCTION public.gm_r66_drafts_list(p_actor uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
DECLARE owner_ boolean; edit_ boolean;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_campaign IS NULL THEN
  RETURN jsonb_build_object('campaign_id',NULL,'drafts',(SELECT coalesce(jsonb_agg(public.gm_r66_draft_json(d) ORDER BY d.created_at DESC,d.id),'[]'::jsonb)
   FROM (SELECT * FROM public.gm_r66_mcp_drafts x WHERE x.owner_id=p_actor AND x.campaign_id IS NULL
     AND (x.status='pending' OR x.decided_at>clock_timestamp()-interval '7 days') ORDER BY x.created_at DESC,x.id LIMIT 40) d));
 END IF;
 owner_:=public.gm_s42_owner(p_actor,p_campaign); edit_:=public.gm_r58_can_edit(p_actor,p_campaign,'prepare_flyer');
 IF NOT edit_ THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'role',CASE WHEN owner_ THEN 'owner' ELSE 'manager' END,
  'drafts',(SELECT coalesce(jsonb_agg(public.gm_r66_draft_json(d)||jsonb_build_object('mine',d.owner_id=p_actor) ORDER BY d.created_at DESC,d.id),'[]'::jsonb)
   FROM (SELECT * FROM public.gm_r66_mcp_drafts x WHERE x.campaign_id=p_campaign AND (owner_ OR x.kind<>'boxes')
     AND (x.status='pending' OR x.decided_at>clock_timestamp()-interval '7 days') ORDER BY x.created_at DESC,x.id LIMIT 40) d));
END $f$;

-- Apply / dismiss. "applied" only records that the manager applied it through the app's normal paths (the app made the
-- campaign / rules / boxes itself, with their own checks). Same op twice = no change. A decided draft never reopens.
CREATE FUNCTION public.gm_r66_draft_decide(p_actor uuid, p_draft uuid, p_op text, p_ref uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE d public.gm_r66_mcp_drafts%ROWTYPE; c public.campaigns%ROWTYPE; org uuid;
BEGIN
 IF p_op NOT IN ('applied','dismissed') OR p_draft IS NULL THEN RAISE EXCEPTION 'Invalid decision' USING errcode='22023'; END IF;
 SELECT * INTO d FROM public.gm_r66_mcp_drafts WHERE id=p_draft FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT (CASE WHEN d.campaign_id IS NULL THEN d.owner_id=p_actor AND public.gm_s46_actor_allowed(p_actor) ELSE public.gm_r66_can_draft(p_actor,d.campaign_id,d.kind) END) THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF d.status<>'pending' THEN
  IF d.status=p_op THEN RETURN public.gm_r66_draft_json(d)||jsonb_build_object('changed',false); END IF;
  RAISE EXCEPTION 'Draft already decided' USING errcode='23514';
 END IF;
 -- a new campaign made from a draft must be the actor's own (the reference is informational, never trusted for access)
 IF p_ref IS NOT NULL AND d.kind='campaign' AND NOT public.gm_s42_owner(p_actor,p_ref) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 UPDATE public.gm_r66_mcp_drafts SET status=p_op,decided_at=clock_timestamp(),decided_by=p_actor,applied_ref=CASE WHEN p_op='applied' THEN p_ref END
  WHERE id=d.id RETURNING * INTO d;
 SELECT * INTO c FROM public.campaigns WHERE id=coalesce(d.campaign_id,CASE WHEN p_op='applied' THEN p_ref END);
 IF FOUND THEN
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,c.id,p_actor,'mcp.draft.'||p_op,d.id,jsonb_build_object('kind',d.kind));
 END IF;
 RETURN public.gm_r66_draft_json(d)||jsonb_build_object('changed',true);
END $f$;

-- Bounded retention (run by the operator or a scheduler; nothing calls it automatically).
CREATE FUNCTION public.gm_r66_mcp_cleanup(p_limit integer DEFAULT 5000) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE a integer; b integer;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50000 THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023'; END IF;
 DELETE FROM public.gm_r66_mcp_calls WHERE id IN (SELECT id FROM public.gm_r66_mcp_calls WHERE created_at<clock_timestamp()-interval '180 days' ORDER BY created_at LIMIT p_limit);
 GET DIAGNOSTICS a=ROW_COUNT;
 DELETE FROM public.gm_r66_mcp_drafts WHERE id IN (SELECT id FROM public.gm_r66_mcp_drafts WHERE status<>'pending' AND decided_at<clock_timestamp()-interval '90 days' LIMIT p_limit);
 GET DIAGNOSTICS b=ROW_COUNT;
 RETURN jsonb_build_object('calls',a,'drafts',b);
END $f$;

DO $acl$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['public.gm_r66_group(text)','public.gm_r66_draft_kind(text)','public.gm_r66_can_draft(uuid,uuid,text)','public.gm_r66_payload_valid(text,jsonb)',
  'public.gm_r66_limit(uuid,text)','public.gm_r66_audit(uuid,uuid,uuid,text,text,uuid,uuid,text)','public.gm_r66_code(text)',
  'public.gm_r66_read(uuid,uuid,uuid,text,uuid,jsonb)','public.gm_r66_context(uuid,uuid,uuid,text,uuid)',
  'public.gm_r66_mcp_call(uuid,uuid,uuid,text,uuid,jsonb,uuid)','public.gm_r66_mcp_draft_save(uuid,uuid,uuid,text,uuid,uuid,text,text,jsonb,text)',
  'public.gm_r66_draft_json(public.gm_r66_mcp_drafts)','public.gm_r66_drafts_list(uuid,uuid)','public.gm_r66_draft_decide(uuid,uuid,text,uuid)','public.gm_r66_mcp_cleanup(integer)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f);
 END LOOP;
 -- service_role reaches only the entry points; the helpers stay internal (called by the definer functions)
 FOREACH f IN ARRAY ARRAY['public.gm_r66_mcp_call(uuid,uuid,uuid,text,uuid,jsonb,uuid)','public.gm_r66_mcp_draft_save(uuid,uuid,uuid,text,uuid,uuid,text,text,jsonb,text)',
  'public.gm_r66_drafts_list(uuid,uuid)','public.gm_r66_draft_decide(uuid,uuid,text,uuid)','public.gm_r66_mcp_cleanup(integer)'] LOOP
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f);
 END LOOP;
 FOREACH f IN ARRAY ARRAY['public.gm_r66_group(text)','public.gm_r66_draft_kind(text)','public.gm_r66_can_draft(uuid,uuid,text)','public.gm_r66_payload_valid(text,jsonb)',
  'public.gm_r66_limit(uuid,text)','public.gm_r66_audit(uuid,uuid,uuid,text,text,uuid,uuid,text)','public.gm_r66_code(text)',
  'public.gm_r66_read(uuid,uuid,uuid,text,uuid,jsonb)','public.gm_r66_context(uuid,uuid,uuid,text,uuid)','public.gm_r66_draft_json(public.gm_r66_mcp_drafts)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM service_role',f);
 END LOOP;
END $acl$;

-- ============================================================ verify
DO $verify$ BEGIN
 IF to_regclass('public.gm_r66_mcp_calls') IS NULL OR to_regclass('public.gm_r66_mcp_drafts') IS NULL THEN RAISE EXCEPTION 'R66 verify: tables'; END IF;
 IF has_function_privilege('authenticated','public.gm_r66_mcp_call(uuid,uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE')
  OR has_function_privilege('anon','public.gm_r66_drafts_list(uuid,uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r66_read(uuid,uuid,uuid,text,uuid,jsonb)','EXECUTE')
  OR NOT has_function_privilege('service_role','public.gm_r66_mcp_draft_save(uuid,uuid,uuid,text,uuid,uuid,text,text,jsonb,text)','EXECUTE') THEN
  RAISE EXCEPTION 'R66 verify: grants'; END IF;
 IF has_table_privilege('authenticated','public.gm_r66_mcp_drafts','SELECT') OR has_table_privilege('service_role','public.gm_r66_mcp_drafts','INSERT') THEN
  RAISE EXCEPTION 'R66 verify: table grants'; END IF;
 IF public.gm_r66_payload_valid('automations','{"rules":[{"rule":{"trigger":"participant_joined","action":"grant_bonus"}}]}'::jsonb)
  OR public.gm_r66_payload_valid('automations','{"rules":[{"rule":{"trigger":"campaign_start","action":"publish_message"}}]}'::jsonb) THEN
  RAISE EXCEPTION 'R66 verify: payload allowlist'; END IF;
END $verify$;
COMMIT;
