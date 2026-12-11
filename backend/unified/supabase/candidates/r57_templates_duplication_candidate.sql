-- R57 candidate: campaign generator plan, owner templates and advanced duplication. NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (worker B, generator). Needs R33 (bonus windows), R35 (creation receipts), R39, R46 (levels),
-- R48 (personal goal), R54 (flash, quiz, daily challenge) and R30 (reward shop). Never edits applied migration history.
-- Redefines NOTHING: every write below goes through the existing canonical functions (gm_create_campaign_s39,
-- gm_save_mission_s39, gm_set_campaign_levels, gm_set_campaign_story, gm_set_campaign_modules, gm_r54_*,
-- gm_set_campaign_personal_goal, gm_r33_bonus_config, gm_r30_owner, gm_s48_brand), so their validation, audit rows
-- and snapshot republish stay the single source of truth.
--  * gm_r57_campaign_plans: one owner-only plan per campaign (generator output that has no column of its own yet:
--    surprise-box plan mapped to levels, per-day WhatsApp pack, flyer briefs, certificate text, daily plan, planned
--    double hours). Plain text only (no markup, no links, no e-mail addresses). Saving a plan with double_hours on a
--    DRAFT campaign without runs applies them through R33 in the same transaction.
--  * gm_r57_campaign_templates: owner-scoped templates (org-shared later). A template is configuration only.
--    Built from a campaign by the server (never participants, reports, scores, staff, invites, media or dates).
--  * gm_r57_duplicate_campaign: atomic, idempotent (R35 receipts), owner only, audited. The new campaign is a free DRAFT
--    created by the normal path; components are chosen by the owner; the schedule (scheduled tasks, flash windows,
--    double hours) is re-based by whole days onto the new start date (wall-clock time kept, campaign time zone).
--    Scores, reports, entitlements, runs and activity start empty. Staff, invites and participants are never copied
--    (an explicit staff request is refused: there is no permission path for it yet).
-- Cost: every read is campaign- or owner-scoped through existing indexes; nothing scans the platform.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r57_campaign_plans') IS NOT NULL OR to_regclass('public.gm_r57_campaign_templates') IS NOT NULL
  OR to_regprocedure('public.gm_r57_duplicate_campaign(uuid,uuid,uuid,jsonb)') IS NOT NULL THEN
  RAISE EXCEPTION 'R57_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_campaign_creation_requests') IS NULL OR to_regclass('public.gm_r33_bonus_windows') IS NULL
  OR to_regclass('public.gm_r30_items') IS NULL OR to_regclass('public.gm_r30_shops') IS NULL OR to_regclass('public.gm_r54_quiz_keys') IS NULL
  OR to_regclass('public.gm_campaign_story') IS NULL OR to_regclass('public.gm_campaign_modules') IS NULL OR to_regclass('public.gm_campaign_brand') IS NULL OR to_regclass('public.gm_studio_documents') IS NULL
  OR to_regprocedure('public.gm_default_campaign_modules(uuid)') IS NULL THEN
  RAISE EXCEPTION 'R57_VERSION_DRIFT: R30/R33/R35/R54 or story/modules/brand tables missing' USING errcode='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='missions' AND column_name='available_until')
  OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='levels')
  OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='personal_goal_enabled')
  OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='missions' AND column_name='proof_mode') THEN
  RAISE EXCEPTION 'R57_VERSION_DRIFT: R3/R46/R48/R54 columns missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_create_campaign_s39(uuid,jsonb)') IS NULL OR to_regprocedure('public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb)') IS NULL
  OR to_regprocedure('public.gm_set_campaign_levels(uuid,uuid,jsonb)') IS NULL OR to_regprocedure('public.gm_set_campaign_story(uuid,uuid,jsonb)') IS NULL
  OR to_regprocedure('public.gm_set_campaign_modules(uuid,uuid,jsonb)') IS NULL OR to_regprocedure('public.gm_r54_flash_window(uuid,uuid,uuid,integer,timestamptz,timestamptz)') IS NULL
  OR to_regprocedure('public.gm_r54_quiz(uuid,uuid,text,uuid,integer,jsonb,text)') IS NULL OR to_regprocedure('public.gm_r54_set_daily_challenge(uuid,uuid,boolean)') IS NULL
  OR to_regprocedure('public.gm_set_campaign_personal_goal(uuid,uuid,boolean)') IS NULL OR to_regprocedure('public.gm_r33_bonus_config(uuid,uuid,text,integer,jsonb)') IS NULL
  OR to_regprocedure('public.gm_r30_owner(uuid,uuid,text,jsonb)') IS NULL OR to_regprocedure('public.gm_s48_brand(uuid,uuid,text,integer,jsonb)') IS NULL
  OR to_regprocedure('public.gm_s48_brand_valid(jsonb)') IS NULL OR to_regprocedure('public.gm_s42_owner(uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL THEN
  RAISE EXCEPTION 'R57_VERSION_DRIFT: a canonical function R57 calls is missing' USING errcode='55000'; END IF;
 -- Surprise boxes (R56): duplication copies real boxes through gm_r56_box_save and keeps hidden bonus tasks hidden.
 IF to_regclass('public.gm_r56_hidden_missions') IS NULL OR to_regprocedure('public.gm_r56_box_save(uuid,uuid,uuid,integer,jsonb)') IS NULL
  OR to_regprocedure('public.gm_r56_mission_hidden(uuid,uuid,uuid,boolean)') IS NULL THEN
  RAISE EXCEPTION 'R57_VERSION_DRIFT: R56 boxes missing' USING errcode='55000'; END IF;
END $guard$;

-- Plain text JSON: no markup, no links, no e-mail addresses, no control characters, anywhere in the document.
CREATE FUNCTION public.gm_r57_plain_json(p jsonb, p_max integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT p IS NOT NULL AND jsonb_typeof(p)='object' AND octet_length(p::text)<=p_max
  AND p::text !~ '[<>]' AND p::text !~* '(https?:|www\.|javascript:)'
  AND p::text !~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
  AND p::text !~ '\\u00(0[0-8bcef]|1[0-9a-f])'
$f$;

CREATE FUNCTION public.gm_r57_plan_valid(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $f$
DECLARE k text; w jsonb;
BEGIN
 IF NOT public.gm_r57_plain_json(p,64000) OR p->'schema' IS DISTINCT FROM '1'::jsonb THEN RETURN false; END IF;
 FOR k IN SELECT jsonb_object_keys(p) LOOP
  IF k NOT IN ('schema','source','occasion','audience','palette','boxes','messages','flyers','certificate','daily','double_hours','notes') THEN RETURN false; END IF;
 END LOOP;
 IF p ? 'source' AND (jsonb_typeof(p->'source') IS DISTINCT FROM 'string' OR p->>'source' NOT IN ('rules','template','ai','clone')) THEN RETURN false; END IF;
 IF p ? 'boxes' AND jsonb_typeof(p->'boxes') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF p ? 'messages' AND jsonb_typeof(p->'messages') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF p ? 'certificate' AND jsonb_typeof(p->'certificate') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF p ? 'palette' AND jsonb_typeof(p->'palette') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF p ? 'flyers' AND (jsonb_typeof(p->'flyers') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'flyers')>12) THEN RETURN false; END IF;
 IF p ? 'daily' AND (jsonb_typeof(p->'daily') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'daily')>31) THEN RETURN false; END IF;
 IF p ? 'notes' AND (jsonb_typeof(p->'notes') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'notes')>12) THEN RETURN false; END IF;
 IF p ? 'double_hours' THEN
  IF jsonb_typeof(p->'double_hours') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'double_hours')>5 THEN RETURN false; END IF;
  FOR w IN SELECT value FROM jsonb_array_elements(p->'double_hours') LOOP
   IF jsonb_typeof(w) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(w))<>2
    OR jsonb_typeof(w->'starts_at') IS DISTINCT FROM 'string' OR jsonb_typeof(w->'ends_at') IS DISTINCT FROM 'string'
    OR w->>'starts_at' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' OR w->>'ends_at' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$' THEN RETURN false; END IF;
  END LOOP;
 END IF;
 RETURN true;
END $f$;

CREATE FUNCTION public.gm_r57_blueprint_valid(b jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $f$
DECLARE k text;
BEGIN
 IF NOT public.gm_r57_plain_json(b,48000) OR b->'schema' IS DISTINCT FROM '1'::jsonb THEN RETURN false; END IF;
 FOR k IN SELECT jsonb_object_keys(b) LOOP
  IF k NOT IN ('schema','source','templateId','name','description','occasion','audience','orgKind','theme','palette','competition','groupWord',
   'groups','goal','personalGoal','days','tasks','reporting','levels','boxes','daily','doubleHours','prizes','rules','messages','flyers',
   'certificate','notes','modules') THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(b->'name') IS DISTINCT FROM 'string' OR char_length(btrim(b->>'name')) NOT BETWEEN 1 AND 100 THEN RETURN false; END IF;
 IF b ? 'tasks' AND (jsonb_typeof(b->'tasks') IS DISTINCT FROM 'array' OR jsonb_array_length(b->'tasks')>100) THEN RETURN false; END IF;
 IF b ? 'groups' AND (jsonb_typeof(b->'groups') IS DISTINCT FROM 'array' OR jsonb_array_length(b->'groups')>40) THEN RETURN false; END IF;
 -- Templates carry no calendar dates: the schedule is relative (day offsets) and is placed when a campaign is made.
 IF b ? 'startDate' THEN RETURN false; END IF;
 RETURN true;
END $f$;

CREATE TABLE public.gm_r57_campaign_plans(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 plan jsonb NOT NULL CHECK (public.gm_r57_plan_valid(plan)),
 version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 2147483646),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.gm_r57_campaign_templates(
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 60 AND name=btrim(name) AND name !~ '[<>[:cntrl:]]'),
 description text NOT NULL DEFAULT '' CHECK (char_length(description)<=300 AND description !~ '[<>[:cntrl:]]'),
 blueprint jsonb NOT NULL CHECK (public.gm_r57_blueprint_valid(blueprint)),
 source_kind text NOT NULL CHECK (source_kind IN ('generator','campaign')),
 version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 2147483646),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gm_r57_templates_owner_idx ON public.gm_r57_campaign_templates(owner_id,updated_at DESC,id);
ALTER TABLE public.gm_r57_campaign_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r57_campaign_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r57_campaign_plans,public.gm_r57_campaign_templates FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_r57_campaign_plans,public.gm_r57_campaign_templates TO service_role;

-- What this database offers (the Edge adds its own flags, e.g. the AI draft adapter, which is off).
CREATE FUNCTION public.gm_r57_capabilities() RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('plan',true,'templates',true,'duplicate',true,'template_limit',50,
  'duplicate_components',jsonb_build_array('tasks','groups','points','rules','levels','goals','gamification','prizes','shop','design','flyers','messages','boxes','automations','mission_rules'),
  'never_copied',jsonb_build_array('participants','reports','scores','entitlements','runs','staff','invites','media','studio_flyers'))
$f$;

CREATE FUNCTION public.gm_r57_owned(p_owner uuid, p_campaign uuid) RETURNS public.campaigns
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_s42_owner(p_owner,p_campaign) THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN c;
END $f$;

-- Plan: read / save (owner only). Saving double_hours applies them through R33 while the campaign can still take them.
CREATE FUNCTION public.gm_r57_plan(p_owner uuid, p_campaign uuid, p_action text, p_version integer, p_plan jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.gm_r57_campaign_plans%ROWTYPE; b public.gm_r33_bonus_windows%ROWTYPE; applied text:='none'; ver integer;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('read','save') THEN RAISE EXCEPTION 'Invalid plan action' USING errcode='22023'; END IF;
 c:=public.gm_r57_owned(p_owner,p_campaign);
 IF p_action='read' THEN
  SELECT * INTO r FROM public.gm_r57_campaign_plans WHERE campaign_id=p_campaign;
  RETURN jsonb_build_object('campaign_id',p_campaign,'version',coalesce(r.version,0),'plan',r.plan,'updated_at',r.updated_at);
 END IF;
 PERFORM 1 FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 IF p_version IS NULL OR p_version<0 OR p_version>=2147483646 THEN RAISE EXCEPTION 'Invalid plan version' USING errcode='22023'; END IF;
 IF NOT coalesce(public.gm_r57_plan_valid(p_plan),false) THEN RAISE EXCEPTION 'Invalid plan' USING errcode='22023'; END IF;
 SELECT * INTO r FROM public.gm_r57_campaign_plans WHERE campaign_id=p_campaign FOR UPDATE;
 IF FOUND AND r.version=p_version+1 AND r.plan=p_plan THEN
  RETURN jsonb_build_object('campaign_id',p_campaign,'version',r.version,'changed',false,'double_hours','unchanged'); END IF;
 IF coalesce(r.version,0)<>p_version THEN RAISE EXCEPTION 'Plan version conflict' USING errcode='23505'; END IF;
 INSERT INTO public.gm_r57_campaign_plans(campaign_id,plan,version,updated_by) VALUES(p_campaign,p_plan,p_version+1,p_owner)
 ON CONFLICT(campaign_id) DO UPDATE SET plan=excluded.plan,version=excluded.version,updated_by=excluded.updated_by,updated_at=clock_timestamp()
 RETURNING * INTO r;
 IF p_plan ? 'double_hours' THEN
  SELECT * INTO b FROM public.gm_r33_bonus_windows WHERE campaign_id=p_campaign;
  IF coalesce(b.windows,'[]'::jsonb)=p_plan->'double_hours' THEN applied:='unchanged';
  ELSIF c.status='DRAFT' AND NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=p_campaign) THEN
   ver:=coalesce(b.version,0);
   -- R33 validates (future, <=24h, no overlap, <=5) and audits; an invalid window fails the whole save.
   PERFORM public.gm_r33_bonus_config(p_owner,p_campaign,'save',ver,p_plan->'double_hours'); applied:='applied';
  ELSE applied:='frozen'; END IF;
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,p_campaign,p_owner,'campaign.plan.saved',p_campaign,jsonb_build_object('version',r.version,'source',p_plan->>'source','double_hours',applied));
 RETURN jsonb_build_object('campaign_id',p_campaign,'version',r.version,'changed',true,'double_hours',applied);
END $f$;

-- Template list (no blueprint bodies: open one with gm_r57_template_get).
CREATE FUNCTION public.gm_r57_template_list(p_owner uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
BEGIN
 IF p_owner IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('templates',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'description',t.description,
  'source_kind',t.source_kind,'version',t.version,'updated_at',t.updated_at,'tasks',coalesce(jsonb_array_length(t.blueprint->'tasks'),0)) ORDER BY t.updated_at DESC,t.id)
  FROM (SELECT * FROM public.gm_r57_campaign_templates WHERE owner_id=p_owner ORDER BY updated_at DESC,id LIMIT 50) t),'[]'::jsonb),'limit',50);
END $f$;

CREATE FUNCTION public.gm_r57_template_get(p_owner uuid, p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE t public.gm_r57_campaign_templates%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_id IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO t FROM public.gm_r57_campaign_templates WHERE id=p_id AND owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('id',t.id,'name',t.name,'description',t.description,'source_kind',t.source_kind,'version',t.version,'updated_at',t.updated_at,'blueprint',t.blueprint);
END $f$;

CREATE FUNCTION public.gm_r57_audit_owner(p_owner uuid, p_action text, p_subject uuid, p_meta jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE v_org uuid;
BEGIN
 SELECT id INTO v_org FROM public.organizations WHERE owner_id=p_owner;
 IF v_org IS NULL THEN
  INSERT INTO public.organizations(owner_id) VALUES(p_owner) ON CONFLICT(owner_id) DO UPDATE SET display_name=public.organizations.display_name RETURNING id INTO v_org;
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(v_org,NULL,p_owner,p_action,p_subject,coalesce(p_meta,'{}'::jsonb));
END $f$;

-- Create (version 0; the same id with the same content is a replay) or update (optimistic version). 50 per owner.
CREATE FUNCTION public.gm_r57_template_save(p_owner uuid, p_id uuid, p_version integer, p_name text, p_description text, p_blueprint jsonb, p_kind text DEFAULT 'generator')
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE t public.gm_r57_campaign_templates%ROWTYPE; v_name text:=btrim(coalesce(p_name,'')); v_desc text:=btrim(coalesce(p_description,''));
BEGIN
 IF p_owner IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_id IS NULL OR p_version IS NULL OR p_version<0 OR p_version>=2147483646 OR char_length(v_name) NOT BETWEEN 2 AND 60 OR v_name ~ '[<>[:cntrl:]]'
  OR char_length(v_desc)>300 OR v_desc ~ '[<>[:cntrl:]]' OR p_kind IS NULL OR p_kind NOT IN ('generator','campaign')
  OR NOT coalesce(public.gm_r57_blueprint_valid(p_blueprint),false) THEN RAISE EXCEPTION 'Invalid template' USING errcode='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:r57:templates:'||p_owner::text,0));
 SELECT * INTO t FROM public.gm_r57_campaign_templates WHERE id=p_id FOR UPDATE;
 IF FOUND AND t.owner_id<>p_owner THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_version=0 THEN
  IF FOUND THEN
   IF t.version=1 AND t.name=v_name AND t.description=v_desc AND t.blueprint=p_blueprint AND t.source_kind=p_kind THEN
    RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',false,'replayed',true); END IF;
   RAISE EXCEPTION 'Template id already used' USING errcode='23505';
  END IF;
  IF (SELECT count(*) FROM public.gm_r57_campaign_templates WHERE owner_id=p_owner)>=50 THEN RAISE EXCEPTION 'Template limit reached' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r57_campaign_templates(id,owner_id,name,description,blueprint,source_kind) VALUES(p_id,p_owner,v_name,v_desc,p_blueprint,p_kind) RETURNING * INTO t;
  PERFORM public.gm_r57_audit_owner(p_owner,'template.created',t.id,jsonb_build_object('source_kind',p_kind));
  RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',true,'replayed',false);
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF t.version<>p_version THEN RAISE EXCEPTION 'Template version conflict' USING errcode='23505'; END IF;
 IF t.name=v_name AND t.description=v_desc AND t.blueprint=p_blueprint THEN RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',false,'replayed',false); END IF;
 UPDATE public.gm_r57_campaign_templates SET name=v_name,description=v_desc,blueprint=p_blueprint,version=version+1,updated_at=clock_timestamp() WHERE id=p_id RETURNING * INTO t;
 PERFORM public.gm_r57_audit_owner(p_owner,'template.updated',t.id,jsonb_build_object('version',t.version));
 RETURN jsonb_build_object('id',t.id,'version',t.version,'changed',true,'replayed',false);
END $f$;

CREATE FUNCTION public.gm_r57_template_delete(p_owner uuid, p_id uuid, p_version integer) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE t public.gm_r57_campaign_templates%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_id IS NULL OR p_version IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO t FROM public.gm_r57_campaign_templates WHERE id=p_id AND owner_id=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('id',p_id,'deleted',false); END IF;
 IF t.version<>p_version THEN RAISE EXCEPTION 'Template version conflict' USING errcode='23505'; END IF;
 DELETE FROM public.gm_r57_campaign_templates WHERE id=p_id;
 PERFORM public.gm_r57_audit_owner(p_owner,'template.deleted',p_id,'{}'::jsonb);
 RETURN jsonb_build_object('id',p_id,'deleted',true);
END $f$;

-- A campaign's configuration as a blueprint (camelCase, the client's Blueprint shape). Configuration ONLY: no participants,
-- reports, scores, staff, invites, media URLs, slug or dates (task schedule becomes a day offset).
CREATE FUNCTION public.gm_r57_campaign_blueprint(p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; s public.gm_campaign_story%ROWTYPE; pl jsonb; start_day date; tasks jsonb; b jsonb;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT * INTO s FROM public.gm_campaign_story WHERE campaign_id=p_campaign;
 SELECT plan INTO pl FROM public.gm_r57_campaign_plans WHERE campaign_id=p_campaign;
 start_day:=(public.gm_r57_source_start(p_campaign) AT TIME ZONE c.timezone)::date;
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key','t'||rn,'kind',m.task_kind,'title',m.title,'description',m.description,'points',m.points_per_step,
   'repeat',lower(m.repeat_mode),'dailyLimit',m.daily_limit,'approval',CASE m.verify_mode WHEN 'AUTO_TRUSTED' THEN 'auto' ELSE 'manual' END,'special',m.is_special,
   'dayOffset',CASE WHEN m.scheduled_from IS NOT NULL THEN ((m.scheduled_from AT TIME ZONE c.timezone)::date-start_day) END,
   'quiz',CASE WHEN q.correct IS NOT NULL THEN jsonb_build_object('options',m.field_schema->0->'options','correct',q.correct) END)) ORDER BY rn),'[]'::jsonb)
  INTO tasks FROM (SELECT mm.*,row_number() OVER (ORDER BY mm.created_at,mm.id) rn FROM public.missions mm WHERE mm.campaign_id=p_campaign AND mm.is_active
   -- a hidden bonus task (R56) belongs to its box; a template never turns it into an ordinary visible task (review P2-R1-04)
   AND NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=mm.id)) m
  LEFT JOIN public.gm_r54_quiz_keys q ON q.mission_id=m.id;
 b:=jsonb_build_object('schema',1,'source','clone','name',c.name,'description',c.description,'orgKind',c.org_kind,'theme',c.theme_key,
  'competition',c.competition_mode,'groupWord',c.groups_label,
  'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('name',g.name,'color',g.color) ORDER BY g.created_at,g.id) FROM public.campaign_groups g WHERE g.campaign_id=p_campaign),'[]'::jsonb),
  'goal',CASE WHEN c.goal_amount IS NOT NULL THEN jsonb_build_object('label',coalesce(c.goal_unit,'פעולות'),'target',c.goal_amount) ELSE 'null'::jsonb END,
  'personalGoal',c.personal_goal_enabled,'days',coalesce(c.duration_days,3),'tasks',tasks,'levels',coalesce(c.levels,'[]'::jsonb),
  'rules',coalesce(s.rules_text,''),
  'prizes',coalesce((SELECT jsonb_agg(jsonb_build_object('title',x->>'title','desc',x->>'description')) FROM jsonb_array_elements(s.prizes) x),'[]'::jsonb),
  'modules',jsonb_build_object('dailyChallenge',c.daily_challenge_enabled));
 IF pl IS NOT NULL THEN
  b:=b||jsonb_strip_nulls(jsonb_build_object('occasion',pl->'occasion','audience',pl->'audience','palette',pl->'palette','boxes',pl->'boxes','messages',pl->'messages',
   'flyers',pl->'flyers','certificate',pl->'certificate','daily',pl->'daily'));
 END IF;
 RETURN b;
END $f$;

-- When the source campaign started (or was meant to): its latest run, else its requested date, else creation time.
CREATE FUNCTION public.gm_r57_source_start(p_campaign uuid) RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce((SELECT r.starts_at FROM public.campaign_runs r WHERE r.campaign_id=c.id ORDER BY r.starts_at DESC,r.id LIMIT 1),
  (c.requested_start_date::timestamp AT TIME ZONE c.timezone), c.created_at) FROM public.campaigns c WHERE c.id=p_campaign
$f$;

CREATE FUNCTION public.gm_r57_template_from_campaign(p_owner uuid, p_campaign uuid, p_id uuid, p_name text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; b jsonb;
BEGIN
 c:=public.gm_r57_owned(p_owner,p_campaign);
 b:=public.gm_r57_campaign_blueprint(p_campaign);
 -- A campaign may hold text a template refuses (e.g. a link in rules): refuse clearly instead of saving a half template.
 IF NOT coalesce(public.gm_r57_blueprint_valid(b),false) THEN RAISE EXCEPTION 'Campaign cannot become a template' USING errcode='23514'; END IF;
 RETURN public.gm_r57_template_save(p_owner,p_id,0,coalesce(nullif(btrim(p_name),''),left(c.name,60)),'',b,'campaign');
END $f$;

-- Day-based re-base onto a new start day (wall-clock time in the campaign time zone is kept).
CREATE FUNCTION public.gm_r57_rebase(p_at timestamptz, p_from date, p_to date, p_tz text) RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT CASE WHEN p_at IS NULL THEN NULL ELSE ((p_at AT TIME ZONE p_tz)+((p_to-p_from)*interval '1 day')) AT TIME ZONE p_tz END
$f$;

-- What can be duplicated from this campaign (only components that exist are offered).
CREATE FUNCTION public.gm_r57_duplicate_preview(p_owner uuid, p_source uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; s public.gm_campaign_story%ROWTYPE; pl jsonb; m jsonb; mods jsonb; bonus jsonb; shop integer; has_brand boolean;
 n_boxes integer; n_rules integer:=0; n_mrules integer:=0;
BEGIN
 c:=public.gm_r57_owned(p_owner,p_source);
 SELECT count(*) INTO n_boxes FROM public.gm_r56_boxes WHERE campaign_id=p_source;
 IF to_regclass('public.gm_r58_rules') IS NOT NULL THEN
  EXECUTE 'SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=$1 AND archived_at IS NULL' INTO n_rules USING p_source; END IF;
 IF to_regclass('public.gm_r59_mission_rules') IS NOT NULL THEN
  EXECUTE 'SELECT count(*) FROM public.gm_r59_mission_rules WHERE campaign_id=$1' INTO n_mrules USING p_source; END IF;
 SELECT * INTO s FROM public.gm_campaign_story WHERE campaign_id=p_source;
 SELECT plan INTO pl FROM public.gm_r57_campaign_plans WHERE campaign_id=p_source;
 SELECT overrides INTO mods FROM public.gm_campaign_modules WHERE campaign_id=p_source;
 SELECT windows INTO bonus FROM public.gm_r33_bonus_windows WHERE campaign_id=p_source;
 SELECT count(*) INTO shop FROM public.gm_r30_items WHERE campaign_id=p_source;
 SELECT b.brand IS NOT NULL INTO has_brand FROM public.gm_campaign_brand b WHERE b.campaign_id=p_source;
 SELECT jsonb_build_object('count',count(*) FILTER (WHERE is_active AND NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=missions.id)),
  'hidden',count(*) FILTER (WHERE is_active AND EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=missions.id)),
  'scheduled',count(*) FILTER (WHERE is_active AND scheduled_from IS NOT NULL),
  'flash',count(*) FILTER (WHERE is_active AND available_until IS NOT NULL),'quiz',count(*) FILTER (WHERE is_active AND EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys q WHERE q.mission_id=missions.id)))
  INTO m FROM public.missions WHERE campaign_id=p_source;
 RETURN jsonb_build_object('campaign_id',c.id,'name',c.name,'status',c.status,'source_start',public.gm_r57_source_start(p_source),'timezone',c.timezone,
  'components',jsonb_build_object(
   'tasks',m,
   'groups',jsonb_build_object('count',(SELECT count(*) FROM public.campaign_groups WHERE campaign_id=p_source)),
   'points',jsonb_build_object('present',(m->>'count')::int>0),
   'rules',jsonb_build_object('present',coalesce(s.rules_text,'')<>''),
   'levels',jsonb_build_object('count',coalesce(jsonb_array_length(c.levels),0)),
   'goals',jsonb_build_object('present',c.goal_amount IS NOT NULL OR c.personal_goal_enabled),
   'gamification',jsonb_build_object('present',coalesce(mods,'{}'::jsonb)<>'{}'::jsonb OR c.daily_challenge_enabled OR coalesce(jsonb_array_length(bonus),0)>0,'double_hours',coalesce(jsonb_array_length(bonus),0)),
   'prizes',jsonb_build_object('count',coalesce(jsonb_array_length(s.prizes),0)),
   'shop',jsonb_build_object('count',shop),
   'design',jsonb_build_object('present',true,'brand',coalesce(has_brand,false)),
   'flyers',jsonb_build_object('count',coalesce(jsonb_array_length(pl->'flyers'),0)),
   'messages',jsonb_build_object('present',pl ? 'messages' OR pl ? 'certificate'),
   -- real counts (review P2-R1-04): definitions only are copied; grants, opens, codes and runs never are
   'boxes',jsonb_build_object('present',n_boxes>0 OR coalesce(pl ? 'boxes',false),'count',n_boxes,'plan',coalesce(pl ? 'boxes',false),
     'codes_not_copied',EXISTS(SELECT 1 FROM public.gm_r56_boxes b WHERE b.campaign_id=p_source AND b.rewards @> '[{"kind":"code"}]')),
   'automations',jsonb_build_object('present',n_rules>0,'count',n_rules,'copied_paused',true),
   'mission_rules',jsonb_build_object('present',n_mrules>0,'count',n_mrules)),
  'never_copied',jsonb_build_array('participants','reports','scores','entitlements','runs','staff','invites','media','studio_flyers'));
END $f$;

CREATE FUNCTION public.gm_r57_duplicate_campaign(p_owner uuid, p_source uuid, p_request uuid, p_options jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; s public.gm_campaign_story%ROWTYPE; pl jsonb; comp jsonb; k text; opt jsonb:=p_options;
 v_hash text; rec public.gm_campaign_creation_requests%ROWTYPE; n uuid; draft jsonb; v_name text; v_start text; new_day date; src_day date;
 copy_tasks boolean; copy_groups boolean; copy_points boolean; competition text; m record; mid uuid; spec jsonb; ver integer; q public.gm_r54_quiz_keys%ROWTYPE;
 fs timestamptz; fe timestamptz; skipped jsonb:='[]'::jsonb; copied jsonb:='{}'::jsonb; story jsonb:='{}'::jsonb; mods jsonb; bonus jsonb; w jsonb; wins jsonb:='[]'::jsonb;
 shop public.gm_r30_shops%ROWTYPE; it record; br jsonb; newplan jsonb; cnt integer:=0; quiz_n integer:=0; flash_n integer:=0;
 copy_boxes boolean; idmap jsonb:='{}'::jsonb; boxmap jsonb:='{}'::jsonb; hidden_new uuid[]:='{}'; bx record; rr jsonb; rw jsonb; trg jsonb; ok boolean;
 ru record; tp jsonb; ap jsonb; res jsonb; mr record; req jsonb; v_req_id text;
BEGIN
 IF p_request IS NULL OR jsonb_typeof(opt) IS DISTINCT FROM 'object' OR octet_length(opt::text)>2000 THEN RAISE EXCEPTION 'Invalid duplication request' USING errcode='22023'; END IF;
 FOR k IN SELECT jsonb_object_keys(opt) LOOP
  IF k NOT IN ('name','start','components','staff','participants') THEN RAISE EXCEPTION 'Invalid duplication option' USING errcode='22023'; END IF;
 END LOOP;
 -- Never without an explicit decision AND a permission path: there is none yet, so an explicit request is refused.
 IF coalesce(opt->'staff','false'::jsonb)<>'false'::jsonb OR coalesce(opt->'participants','false'::jsonb)<>'false'::jsonb THEN
  RAISE EXCEPTION 'Staff and participants are never copied' USING errcode='0A000'; END IF;
 comp:=coalesce(opt->'components','{}'::jsonb);
 IF jsonb_typeof(comp) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid components' USING errcode='22023'; END IF;
 FOR k IN SELECT jsonb_object_keys(comp) LOOP
  IF k NOT IN ('tasks','groups','points','rules','levels','goals','automations','boxes','gamification','prizes','shop','design','flyers','messages','mission_rules')
   OR jsonb_typeof(comp->k)<>'boolean' THEN RAISE EXCEPTION 'Invalid component' USING errcode='22023'; END IF;
 END LOOP;
 c:=public.gm_r57_owned(p_owner,p_source);
 v_hash:=encode(sha256(convert_to(jsonb_build_array('r57-duplicate',p_source,opt)::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:create:'||p_owner::text||':'||p_request::text,0));
 SELECT * INTO rec FROM public.gm_campaign_creation_requests WHERE owner_id=p_owner AND request_id=p_request;
 IF FOUND THEN
  IF rec.draft_sha256<>v_hash THEN RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505'; END IF;
  IF rec.campaign_id IS NULL OR NOT public.gm_s42_owner(p_owner,rec.campaign_id) THEN RAISE EXCEPTION 'Creation receipt unavailable' USING errcode='42501'; END IF;
  RETURN jsonb_build_object('campaign_id',rec.campaign_id,'source_campaign_id',p_source,'replayed',true);
 END IF;
 PERFORM 1 FROM public.campaigns WHERE id=p_source FOR SHARE;
 SELECT * INTO s FROM public.gm_campaign_story WHERE campaign_id=p_source;
 SELECT plan INTO pl FROM public.gm_r57_campaign_plans WHERE campaign_id=p_source;

 copy_tasks:=coalesce((comp->>'tasks')::boolean,true); copy_groups:=coalesce((comp->>'groups')::boolean,true); copy_points:=coalesce((comp->>'points')::boolean,true);
 copy_boxes:=coalesce((comp->>'boxes')::boolean,true);
 v_name:=btrim(coalesce(opt->>'name',left(c.name,92)||' (עותק)'));
 IF char_length(v_name) NOT BETWEEN 3 AND 100 OR v_name ~ '[<>[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid campaign name' USING errcode='22023'; END IF;
 v_start:=coalesce(opt->>'start','now');
 IF v_start='now' THEN new_day:=(clock_timestamp() AT TIME ZONE c.timezone)::date;
 ELSIF v_start ~ '^\d{4}-\d{2}-\d{2}$' THEN
  new_day:=v_start::date;
  IF new_day<(clock_timestamp() AT TIME ZONE c.timezone)::date OR new_day>(clock_timestamp() AT TIME ZONE c.timezone)::date+365 THEN RAISE EXCEPTION 'Invalid start date' USING errcode='22023'; END IF;
 ELSE RAISE EXCEPTION 'Invalid start date' USING errcode='22023'; END IF;
 src_day:=(public.gm_r57_source_start(p_source) AT TIME ZONE c.timezone)::date;
 competition:=c.competition_mode;
 IF NOT copy_groups OR NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE campaign_id=p_source) THEN
  competition:=CASE c.competition_mode WHEN 'both' THEN 'personal' WHEN 'group' THEN 'none' ELSE c.competition_mode END; END IF;

 -- 1) The normal creation path (free DRAFT, at most 72 hours: a longer campaign is extended by the normal paid flow).
 draft:=jsonb_build_object('name',v_name,'org_kind',c.org_kind,'competition',competition,
  'theme_key',CASE WHEN coalesce((comp->>'design')::boolean,true) THEN c.theme_key ELSE 'branch' END,
  'duration_hours',CASE WHEN coalesce(c.duration_days,3)>=3 THEN 72 WHEN c.duration_days=2 THEN 48 ELSE 24 END,
  'start_mode',CASE WHEN v_start='now' THEN 'now' ELSE v_start END,
  'goal',CASE WHEN coalesce((comp->>'goals')::boolean,true) AND c.goal_amount IS NOT NULL THEN jsonb_build_object('label',coalesce(c.goal_unit,'פעולות'),'target',c.goal_amount) ELSE 'null'::jsonb END,
  'groups',CASE WHEN competition IN ('group','both') THEN coalesce((SELECT jsonb_agg(jsonb_build_object('name',g.name,'color',g.color) ORDER BY g.created_at,g.id) FROM public.campaign_groups g WHERE g.campaign_id=p_source),'[]'::jsonb) ELSE '[]'::jsonb END,
  'description',CASE WHEN coalesce((comp->>'design')::boolean,true) THEN c.description ELSE '' END,
  'name_privacy',c.name_privacy,
  -- tasks are saved one by one below (exact id mapping); the base path needs one activity, removed right after
  'activities',jsonb_build_array('custom'),'customActivity','R57 placeholder');
 n:=public.gm_create_campaign_s39(p_owner,draft);
 IF c.groups_label IS DISTINCT FROM 'קבוצות' THEN UPDATE public.campaigns SET groups_label=c.groups_label WHERE id=n; END IF;
 copied:=copied||jsonb_build_object('groups',(SELECT count(*) FROM public.campaign_groups WHERE campaign_id=n));

 -- 2) Tasks through the canonical mission save (verify mode, proof mode, schedule re-based by days).
 DELETE FROM public.missions WHERE campaign_id=n;
 IF copy_tasks THEN
  FOR m IN SELECT * FROM public.missions WHERE campaign_id=p_source AND is_active ORDER BY created_at,id LIMIT 100 LOOP
   -- A hidden bonus task (R56) travels only with the boxes, and stays hidden in the copy (review P2-R1-04).
   IF EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=m.id) AND NOT copy_boxes THEN
    skipped:=skipped||jsonb_build_array(jsonb_build_object('component','tasks','item',m.title,'reason','hidden_bonus_task_needs_boxes')); CONTINUE; END IF;
   mid:=gen_random_uuid();
   spec:=jsonb_build_object('title',m.title,'activity_key',m.activity_key,'impact_unit',m.impact_unit,'step_size',m.step_size,
    'points_per_step',CASE WHEN copy_points THEN m.points_per_step ELSE 10 END,'entries_per_step',m.entries_per_step,
    'field_schema',CASE WHEN EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys qq WHERE qq.mission_id=m.id) THEN '[{"id":"quantity","type":"number","required":true}]'::jsonb ELSE m.field_schema END,
    'verify_mode',m.verify_mode,'is_active',true,'description',m.description,'task_kind',m.task_kind,'repeat_mode',m.repeat_mode,
    'daily_limit',to_jsonb(m.daily_limit),'is_special',m.is_special,'proof_mode',m.proof_mode,
    'scheduled_from',CASE WHEN m.scheduled_from IS NULL OR m.available_until IS NOT NULL THEN 'null'::jsonb
      ELSE to_jsonb(to_char(public.gm_r57_rebase(m.scheduled_from,src_day,new_day,c.timezone) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) END);
   PERFORM public.gm_save_mission_s39(p_owner,n,mid,0,spec); cnt:=cnt+1;
   idmap:=idmap||jsonb_build_object(m.id::text,mid::text);
   IF EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=m.id) THEN
    PERFORM public.gm_r56_mission_hidden(p_owner,n,mid,true); hidden_new:=hidden_new||mid; END IF;
   SELECT * INTO q FROM public.gm_r54_quiz_keys WHERE mission_id=m.id;
   IF q.mission_id IS NOT NULL THEN
    PERFORM public.gm_r54_quiz(p_owner,n,'save',mid,1,m.field_schema->0->'options',q.correct); quiz_n:=quiz_n+1;
   END IF;
   IF m.available_until IS NOT NULL THEN
    fs:=public.gm_r57_rebase(m.scheduled_from,src_day,new_day,c.timezone); fe:=public.gm_r57_rebase(m.available_until,src_day,new_day,c.timezone);
    IF fe>clock_timestamp() AND fe>coalesce(fs,clock_timestamp()) AND fe-coalesce(fs,clock_timestamp())<=interval '7 days' AND (fs IS NULL OR fs<=clock_timestamp()+interval '60 days') THEN
     SELECT version INTO ver FROM public.missions WHERE id=mid;
     PERFORM public.gm_r54_flash_window(p_owner,n,mid,ver,fs,fe); flash_n:=flash_n+1;
    ELSE skipped:=skipped||jsonb_build_array(jsonb_build_object('component','tasks','item',m.title,'reason','flash_window_out_of_range')); END IF;
   END IF;
  END LOOP;
 END IF;
 IF cnt=0 THEN
  -- A campaign needs at least one task: the same default the wizard uses.
  PERFORM public.gm_save_mission_s39(p_owner,n,gen_random_uuid(),0,jsonb_build_object('title','מעשה טוב','activity_key','kindness','impact_unit','פעולות','task_kind','good-deed','repeat_mode','UNLIMITED','points_per_step',10));
  IF copy_tasks THEN skipped:=skipped||jsonb_build_array(jsonb_build_object('component','tasks','reason','source_has_no_active_tasks')); END IF;
 END IF;
 copied:=copied||jsonb_build_object('tasks',cnt,'quiz_keys',quiz_n,'flash_windows',flash_n);

 -- 3) Levels, rules and prizes through their own canonical functions.
 IF coalesce((comp->>'levels')::boolean,true) AND coalesce(jsonb_array_length(c.levels),0)>=2 THEN
  PERFORM public.gm_set_campaign_levels(p_owner,n,c.levels); copied:=copied||jsonb_build_object('levels',jsonb_array_length(c.levels)); END IF;
 IF coalesce((comp->>'rules')::boolean,true) AND coalesce(s.rules_text,'')<>'' THEN story:=story||jsonb_build_object('rules',s.rules_text); END IF;
 IF coalesce((comp->>'prizes')::boolean,true) AND coalesce(jsonb_array_length(s.prizes),0)>0 THEN story:=story||jsonb_build_object('prizes',s.prizes); END IF;
 IF story<>'{}'::jsonb THEN PERFORM public.gm_set_campaign_story(p_owner,n,story); copied:=copied||jsonb_build_object('story',(SELECT jsonb_agg(x) FROM jsonb_object_keys(story) x)); END IF;
 IF coalesce((comp->>'goals')::boolean,true) AND c.personal_goal_enabled IS DISTINCT FROM (SELECT personal_goal_enabled FROM public.campaigns WHERE id=n) THEN
  PERFORM public.gm_set_campaign_personal_goal(p_owner,n,c.personal_goal_enabled); END IF;

 -- 4) Gamification: module switches (raffles stay locked and are never copied), daily challenge, planned double hours.
 IF coalesce((comp->>'gamification')::boolean,true) THEN
  SELECT overrides INTO mods FROM public.gm_campaign_modules WHERE campaign_id=p_source;
  mods:=coalesce(mods,'{}'::jsonb)-'daily_surprise_button'-'random_raffle'-'raffle_tickets';
  IF competition NOT IN ('group','both') THEN mods:=mods-'group_leaderboard'-'leader_change_alert'-'team_challenges'; END IF;
  -- A switch the NEW campaign cannot carry (e.g. goal bar without a goal) is left out, not forced.
  SELECT mods-coalesce(array_agg(d.key),'{}'::text[]) INTO mods FROM jsonb_each(public.gm_default_campaign_modules(n)) d
   WHERE d.key IN ('goal_progress','group_leaderboard','streaks') AND d.value='false'::jsonb AND mods->d.key='true'::jsonb;
  IF NOT coalesce((mods->>'group_leaderboard')::boolean,(public.gm_default_campaign_modules(n)->>'group_leaderboard')::boolean,false) THEN mods:=mods-'leader_change_alert'-'team_challenges'; END IF;
  IF mods<>'{}'::jsonb THEN PERFORM public.gm_set_campaign_modules(p_owner,n,mods); END IF;
  IF c.daily_challenge_enabled THEN PERFORM public.gm_r54_set_daily_challenge(p_owner,n,true); END IF;
  SELECT windows INTO bonus FROM public.gm_r33_bonus_windows WHERE campaign_id=p_source;
  FOR w IN SELECT value FROM jsonb_array_elements(coalesce(bonus,'[]'::jsonb)) LOOP
   fs:=public.gm_r57_rebase((w->>'starts_at')::timestamptz,src_day,new_day,c.timezone); fe:=public.gm_r57_rebase((w->>'ends_at')::timestamptz,src_day,new_day,c.timezone);
   IF fs>=clock_timestamp() THEN wins:=wins||jsonb_build_array(jsonb_build_object('starts_at',to_char(fs AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'ends_at',to_char(fe AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
   ELSE skipped:=skipped||jsonb_build_array(jsonb_build_object('component','gamification','item',w->>'starts_at','reason','double_hour_in_the_past')); END IF;
  END LOOP;
  IF jsonb_array_length(wins)>0 THEN PERFORM public.gm_r33_bonus_config(p_owner,n,'save',0,wins); END IF;
  copied:=copied||jsonb_build_object('modules',(SELECT count(*) FROM jsonb_object_keys(mods)),'daily_challenge',c.daily_challenge_enabled,'double_hours',jsonb_array_length(wins));
 END IF;

 -- 5) Reward shop items (configuration only: no orders, images stay with the source campaign's media).
 IF coalesce((comp->>'shop')::boolean,true) THEN
  SELECT * INTO shop FROM public.gm_r30_shops WHERE campaign_id=p_source;
  IF shop.campaign_id IS NOT NULL THEN
   PERFORM public.gm_r30_owner(p_owner,n,'toggle',jsonb_build_object('enabled',shop.enabled,'version',0)); cnt:=0;
   FOR it IN SELECT * FROM public.gm_r30_items WHERE campaign_id=p_source ORDER BY id LIMIT 50 LOOP
    PERFORM public.gm_r30_owner(p_owner,n,'save-item',jsonb_build_object('id',gen_random_uuid(),'version',0,'name',it.name,'description',it.description,
     'points',it.points,'stock',it.stock,'active',it.active,'per_profile_limit',it.per_profile_limit)); cnt:=cnt+1;
    IF it.image_request_id IS NOT NULL THEN skipped:=skipped||jsonb_build_array(jsonb_build_object('component','shop','item',it.name,'reason','image_not_copied')); END IF;
   END LOOP;
   copied:=copied||jsonb_build_object('shop_items',cnt);
  END IF;
 END IF;

 -- 6) Design: theme and description came with the draft; the brand kit is copied when it is still valid. Pictures are not copied.
 IF coalesce((comp->>'design')::boolean,true) THEN
  SELECT brand INTO br FROM public.gm_campaign_brand WHERE campaign_id=p_source;
  IF br IS NOT NULL AND public.gm_s48_brand_valid(br) THEN PERFORM public.gm_s48_brand(p_owner,n,'save',0,br); copied:=copied||'{"brand":true}'::jsonb;
  ELSIF br IS NOT NULL THEN skipped:=skipped||'[{"component":"design","reason":"brand_kit_invalid"}]'::jsonb; END IF;
  IF c.cover_url IS NOT NULL OR c.logo_url IS NOT NULL THEN skipped:=skipped||'[{"component":"design","reason":"pictures_not_copied"}]'::jsonb; END IF;
 END IF;

 -- 7) Generator plan sections (flyer briefs, message pack and certificate text, surprise-box plan). Dates are dropped.
 IF pl IS NOT NULL THEN
  newplan:=jsonb_build_object('schema',1,'source','clone');
  FOREACH k IN ARRAY ARRAY['occasion','audience','palette','daily','notes'] LOOP IF pl ? k THEN newplan:=newplan||jsonb_build_object(k,pl->k); END IF; END LOOP;
  IF coalesce((comp->>'flyers')::boolean,true) AND pl ? 'flyers' THEN newplan:=newplan||jsonb_build_object('flyers',pl->'flyers'); END IF;
  IF coalesce((comp->>'messages')::boolean,true) THEN
   IF pl ? 'messages' THEN newplan:=newplan||jsonb_build_object('messages',pl->'messages'); END IF;
   IF pl ? 'certificate' THEN newplan:=newplan||jsonb_build_object('certificate',pl->'certificate'); END IF;
  END IF;
  IF coalesce((comp->>'boxes')::boolean,true) AND pl ? 'boxes' THEN newplan:=newplan||jsonb_build_object('boxes',pl->'boxes'); END IF;
  PERFORM public.gm_r57_plan(p_owner,n,'save',0,newplan);
 END IF;
 -- 8) Real surprise boxes (R56): definitions only, through gm_r56_box_save (its validation, hiding and audit). Grants, opens,
 --    code pools, stock use and history are never copied; ids of tasks are mapped to the copy.
 IF copy_boxes THEN
  cnt:=0;
  FOR bx IN SELECT * FROM public.gm_r56_boxes WHERE campaign_id=p_source ORDER BY created_at,id LOOP
   ok:=true; rw:='[]'::jsonb;
   FOR rr IN SELECT value FROM jsonb_array_elements(bx.rewards) LOOP
    IF rr->>'kind'='unlock_mission' THEN
     IF idmap ? (rr->>'mission_id') THEN rr:=jsonb_set(rr,'{mission_id}',idmap->(rr->>'mission_id')); ELSE ok:=false; END IF;
    END IF;
    rw:=rw||jsonb_build_array(rr);
   END LOOP;
   trg:=jsonb_strip_nulls(jsonb_build_object('kind',bx.trigger_kind,'value',bx.trigger_value));
   IF bx.trigger_kind='special_mission' THEN
    IF idmap ? bx.trigger_mission::text THEN trg:=trg||jsonb_build_object('mission_id',idmap->(bx.trigger_mission::text)); ELSE ok:=false; END IF;
   END IF;
   IF NOT ok THEN skipped:=skipped||jsonb_build_array(jsonb_build_object('component','boxes','item',bx.title,'reason','task_not_copied')); CONTINUE; END IF;
   BEGIN
    res:=public.gm_r56_box_save(p_owner,n,NULL,NULL,jsonb_strip_nulls(jsonb_build_object('design',bx.design,'title',bx.title,'teaser',bx.teaser,'rewards',rw,'trigger',trg,
      'prize_stock',bx.prize_stock,'max_grants',bx.max_grants,'active',bx.active)));
    boxmap:=boxmap||jsonb_build_object(bx.id::text,res->'box'->>'id'); cnt:=cnt+1;
    IF bx.rewards @> '[{"kind":"code"}]' THEN skipped:=skipped||jsonb_build_array(jsonb_build_object('component','boxes','item',bx.title,'reason','codes_not_copied')); END IF;
   EXCEPTION WHEN SQLSTATE '22023' OR SQLSTATE '23514' OR SQLSTATE 'P2302' THEN
    skipped:=skipped||jsonb_build_array(jsonb_build_object('component','boxes','item',bx.title,'reason','invalid_in_copy'));
   END;
  END LOOP;
  copied:=copied||jsonb_build_object('boxes',cnt,'hidden_tasks',cardinality(hidden_new));
 END IF;

 -- 9) Automation rules (R58): definitions only, saved through gm_r58_rule_save and PAUSED (the owner resumes them); never their
 --    queue, runs, drafts or counters. A rule that names a task or box that was not copied is skipped with that reason.
 IF coalesce((comp->>'automations')::boolean,false) THEN
  IF to_regclass('public.gm_r58_rules') IS NULL THEN skipped:=skipped||'[{"component":"automations","reason":"module_absent"}]'::jsonb;
  ELSE
   cnt:=0;
   FOR ru IN EXECUTE 'SELECT id,name,trigger_kind,trigger_params,action_kind,action_params FROM public.gm_r58_rules WHERE campaign_id=$1 AND archived_at IS NULL ORDER BY created_at,id' USING p_source LOOP
    tp:=ru.trigger_params; ap:=ru.action_params; ok:=true;
    IF tp ? 'mission_id' THEN IF idmap ? (tp->>'mission_id') THEN tp:=jsonb_set(tp,'{mission_id}',idmap->(tp->>'mission_id')); ELSE ok:=false; END IF; END IF;
    IF ap ? 'mission_id' THEN IF idmap ? (ap->>'mission_id') THEN ap:=jsonb_set(ap,'{mission_id}',idmap->(ap->>'mission_id')); ELSE ok:=false; END IF; END IF;
    IF ap ? 'box_id' THEN IF boxmap ? (ap->>'box_id') THEN ap:=jsonb_set(ap,'{box_id}',boxmap->(ap->>'box_id')); ELSE ok:=false; END IF; END IF;
    IF NOT ok THEN skipped:=skipped||jsonb_build_array(jsonb_build_object('component','automations','item',ru.name,'reason','linked_item_not_copied')); CONTINUE; END IF;
    BEGIN
     EXECUTE 'SELECT public.gm_r58_rule_save($1,$2,''save'',$3)' INTO res USING p_owner,n,
      jsonb_build_object('name',ru.name,'trigger',ru.trigger_kind,'trigger_params',tp,'action',ru.action_kind,'action_params',ap);
     EXECUTE 'SELECT public.gm_r58_rule_save($1,$2,''pause'',$3)' INTO res USING p_owner,n,jsonb_build_object('id',res->>'id','version',(res->>'version')::int);
     cnt:=cnt+1;
    EXCEPTION WHEN SQLSTATE '22023' OR SQLSTATE '23514' OR SQLSTATE '42501' OR SQLSTATE '40001' THEN
     skipped:=skipped||jsonb_build_array(jsonb_build_object('component','automations','item',ru.name,'reason','invalid_in_copy'));
    END;
   END LOOP;
   IF cnt=0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(skipped) z WHERE z->>'component'='automations') THEN
    skipped:=skipped||'[{"component":"automations","reason":"none_in_source"}]'::jsonb; END IF;
   copied:=copied||jsonb_build_object('automations',cnt,'automations_paused',true);
  END IF;
 END IF;

 -- 10) Task rules (R59: multi-step, group/shared target, required tasks), mapped to the copied tasks, through their own save.
 IF copy_tasks AND coalesce((comp->>'mission_rules')::boolean,true) AND to_regclass('public.gm_r59_mission_rules') IS NOT NULL THEN
  cnt:=0;
  FOR mr IN EXECUTE 'SELECT r.mission_id,r.kind,r.steps,r.target,r.requires,m.title FROM public.gm_r59_mission_rules r JOIN public.missions m ON m.id=r.mission_id WHERE r.campaign_id=$1 ORDER BY m.created_at,m.id' USING p_source LOOP
   ok:=idmap ? mr.mission_id::text; req:='[]'::jsonb;
   FOREACH v_req_id IN ARRAY coalesce(mr.requires::text[],'{}') LOOP
    IF idmap ? v_req_id THEN req:=req||jsonb_build_array(idmap->v_req_id); ELSE ok:=false; END IF;
   END LOOP;
   IF NOT ok THEN skipped:=skipped||jsonb_build_array(jsonb_build_object('component','mission_rules','item',mr.title,'reason','task_not_copied')); CONTINUE; END IF;
   BEGIN
    EXECUTE 'SELECT public.gm_r59_save_mission_rules($1,$2,$3,0,$4)' INTO res USING p_owner,n,(idmap->>(mr.mission_id::text))::uuid,
     jsonb_strip_nulls(jsonb_build_object('kind',mr.kind,'steps',mr.steps,'target',mr.target,'requires',req));
    cnt:=cnt+1;
   EXCEPTION WHEN SQLSTATE '22023' OR SQLSTATE '23505' OR SQLSTATE '23514' THEN
    skipped:=skipped||jsonb_build_array(jsonb_build_object('component','mission_rules','item',mr.title,'reason','invalid_in_copy'));
   END;
  END LOOP;
  copied:=copied||jsonb_build_object('mission_rules',cnt);
 END IF;
 IF EXISTS(SELECT 1 FROM public.gm_studio_documents WHERE campaign_id=p_source) THEN skipped:=skipped||'[{"component":"flyers","reason":"saved_studio_flyers_not_copied"}]'::jsonb; END IF;

 INSERT INTO public.gm_campaign_creation_requests(owner_id,request_id,draft_sha256,campaign_id) VALUES(p_owner,p_request,v_hash,n);
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES
  (c.organization_id,n,p_owner,'campaign.duplicated',n,jsonb_build_object('source_campaign_id',p_source,'components',comp,'start',v_start,'copied',copied)),
  (c.organization_id,p_source,p_owner,'campaign.duplicated_to',n,jsonb_build_object('campaign_id',n));
 RETURN jsonb_build_object('campaign_id',n,'source_campaign_id',p_source,'replayed',false,'start_day',new_day,'copied',copied,'skipped',skipped);
END $f$;

-- AI draft quota (review P2-R1-13): even while the AI adapter is off, every call to a paid provider first takes one unit of the
-- caller's daily quota here (UTC day, one row per user and day, nothing else stored). The Edge refuses with 429 when none is left.
CREATE TABLE public.gm_r57_ai_draft_uses(
 user_id uuid NOT NULL,
 day date NOT NULL,
 uses integer NOT NULL DEFAULT 0 CHECK (uses BETWEEN 0 AND 1000),
 PRIMARY KEY (user_id,day)
);
ALTER TABLE public.gm_r57_ai_draft_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r57_ai_draft_uses FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.gm_r57_ai_draft_take(p_actor uuid, p_daily_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE v_day date:=(clock_timestamp() AT TIME ZONE 'UTC')::date; v_lim integer:=least(greatest(coalesce(p_daily_limit,20),1),200); v_uses integer;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 INSERT INTO public.gm_r57_ai_draft_uses(user_id,day,uses) VALUES(p_actor,v_day,1)
 ON CONFLICT (user_id,day) DO UPDATE SET uses=public.gm_r57_ai_draft_uses.uses+1 WHERE public.gm_r57_ai_draft_uses.uses<v_lim
 RETURNING uses INTO v_uses;
 -- old days carry no information: drop this user's earlier rows (bounded, own rows only)
 DELETE FROM public.gm_r57_ai_draft_uses WHERE user_id=p_actor AND day<v_day;
 IF v_uses IS NULL THEN RETURN jsonb_build_object('allowed',false,'used',v_lim,'limit',v_lim,'resets_at',((v_day+1)::timestamp AT TIME ZONE 'UTC')); END IF;
 RETURN jsonb_build_object('allowed',true,'used',v_uses,'limit',v_lim,'resets_at',((v_day+1)::timestamp AT TIME ZONE 'UTC'));
END $f$;
REVOKE ALL ON FUNCTION public.gm_r57_ai_draft_take(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r57_ai_draft_take(uuid,integer) TO service_role;

REVOKE ALL ON FUNCTION public.gm_r57_plain_json(jsonb,integer), public.gm_r57_plan_valid(jsonb), public.gm_r57_blueprint_valid(jsonb),
 public.gm_r57_capabilities(), public.gm_r57_owned(uuid,uuid), public.gm_r57_plan(uuid,uuid,text,integer,jsonb), public.gm_r57_template_list(uuid),
 public.gm_r57_template_get(uuid,uuid), public.gm_r57_audit_owner(uuid,text,uuid,jsonb), public.gm_r57_template_save(uuid,uuid,integer,text,text,jsonb,text),
 public.gm_r57_template_delete(uuid,uuid,integer), public.gm_r57_campaign_blueprint(uuid), public.gm_r57_source_start(uuid),
 public.gm_r57_template_from_campaign(uuid,uuid,uuid,text), public.gm_r57_rebase(timestamptz,date,date,text),
 public.gm_r57_duplicate_preview(uuid,uuid), public.gm_r57_duplicate_campaign(uuid,uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r57_capabilities(), public.gm_r57_plan(uuid,uuid,text,integer,jsonb), public.gm_r57_template_list(uuid),
 public.gm_r57_template_get(uuid,uuid), public.gm_r57_template_save(uuid,uuid,integer,text,text,jsonb,text), public.gm_r57_template_delete(uuid,uuid,integer),
 public.gm_r57_template_from_campaign(uuid,uuid,uuid,text), public.gm_r57_duplicate_preview(uuid,uuid), public.gm_r57_duplicate_campaign(uuid,uuid,uuid,jsonb) TO service_role;

DO $verify$ BEGIN
 IF to_regclass('public.gm_r57_campaign_plans') IS NULL OR to_regclass('public.gm_r57_campaign_templates') IS NULL
  OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.gm_r57_campaign_templates'::regclass)
  OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.gm_r57_campaign_plans'::regclass)
  OR has_table_privilege('anon','public.gm_r57_campaign_templates','SELECT') OR has_table_privilege('authenticated','public.gm_r57_campaign_plans','SELECT')
  OR has_function_privilege('anon','public.gm_r57_duplicate_campaign(uuid,uuid,uuid,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r57_template_save(uuid,uuid,integer,text,text,jsonb,text)','EXECUTE')
  OR NOT has_function_privilege('service_role','public.gm_r57_duplicate_campaign(uuid,uuid,uuid,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r57_ai_draft_take(uuid,integer)','EXECUTE') OR has_table_privilege('service_role','public.gm_r57_ai_draft_uses','SELECT') THEN
  RAISE EXCEPTION 'R57_VERIFY_FAILED' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
