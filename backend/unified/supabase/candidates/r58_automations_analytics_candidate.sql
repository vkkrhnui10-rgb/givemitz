-- R58 candidate: real analytics (server aggregates), automations center, organization view and ownership transfer. NOT APPLIED.
-- 2026-12-11, Claude (worker D "ops", phase 2). Needs R55 (and so R54, R49, R48, R46, R33, R30/R31, S42/S45/S46). Disposable PG first.
-- Redefines NO existing function (only new gm_r58_* functions, tables, indexes and AFTER triggers), so the drift guard checks
-- presence/absence of objects only. Never edits applied migration history.
--
-- Package 1, analytics: every number comes from one aggregate pass over ONE campaign's latest run (indexed by run/campaign),
--   never from a sample and never from a platform-wide scan. Owner and staff with 'read' (S42 scope); a group guide sees only
--   their group, in every section. Times are campaign-local (campaigns.timezone, default Asia/Jerusalem).
--   gm_r58_analytics (overview), gm_r58_participants (paged), gm_r58_org_overview (owner's campaigns, comparison + shared goals).
--   Extension point for modules that do not exist yet (boxes): gm_r58_analytics_ext, redefinable later without touching this file.
-- Package 2, automations: rules (WHEN + WHAT) in gm_r58_rules; ONE due queue gm_r58_queue (rule, occurrence_key UNIQUE =
--   exactly-once), processed by ONE global tick gm_r58_tick(limit) (FOR UPDATE SKIP LOCKED, bounded per call), invoked by the
--   existing scheduler job (see backend/operations/r58_automation_scheduler_template.sql; nothing is scheduled here).
--   Canonical events enqueue inline with a one-probe check (participations insert = joined; score_ledger insert = task completed /
--   level; gm_score_adjustments insert = level; campaign_runs insert/update = start/end times). Execution happens in the tick, never
--   inside an approval. Actions use the canonical paths only: gm_adjust_score (bonus), gm_r49_double_hour (double hour, R49 limits;
--   R33/R54 triggers keep x2 max), gm_r54_set_daily_challenge, gm_set_campaign_story (banner / page message), missions (open task).
--   Box grant calls R56's gm_r56_box_grant (guarded by to_regprocedure: skipped BOX_MODULE_ABSENT without R56). WhatsApp / flyer / certificates only create DRAFTS; nothing is ever sent.
--   Every run is logged (gm_r58_runs) and audited (audit_events 'automation.run'); failures stay for the platform admin.
-- Package 4: gm_r58_org_goals (shared goal across the owner's campaigns), gm_r58_transfers (two-step ownership transfer, audited).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r58_rules') IS NOT NULL OR to_regclass('public.gm_r58_queue') IS NOT NULL OR to_regprocedure('public.gm_r58_tick(integer)') IS NOT NULL THEN
  RAISE EXCEPTION 'R58_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_s42_scope(uuid,uuid,text)') IS NULL OR to_regprocedure('public.gm_s42_owner(uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_s45_manage_allowed(uuid,uuid,text)') IS NULL OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL
  OR to_regprocedure('public.gm_s46_operator(uuid)') IS NULL OR to_regprocedure('public.gm_s42_verified_email(uuid)') IS NULL
  OR to_regprocedure('public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)') IS NULL
  OR to_regprocedure('public.gm_r49_double_hour(uuid,uuid,text)') IS NULL OR to_regprocedure('public.gm_r54_set_daily_challenge(uuid,uuid,boolean)') IS NULL
  OR to_regprocedure('public.gm_set_campaign_story(uuid,uuid,jsonb)') IS NULL OR to_regprocedure('public.gm_story_plain_text(text,integer)') IS NULL
  OR to_regclass('public.gm_effective_score_ledger') IS NULL OR to_regclass('public.gm_r30_orders') IS NULL OR to_regclass('public.gm_r30_shops') IS NULL
  OR to_regclass('public.gm_campaign_story') IS NULL OR to_regclass('public.gm_r33_bonus_windows') IS NULL THEN
  RAISE EXCEPTION 'R58_VERSION_DRIFT: S42/S45/S46, R30, R33, R49, R54 or the story module missing' USING errcode='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='levels')
  OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='missions' AND column_name='available_until')
  OR to_regclass('public.gm_r47_submissions_queue_idx') IS NULL OR to_regclass('public.gm_r58_submissions_run_stats_idx') IS NOT NULL THEN
  RAISE EXCEPTION 'R58_VERSION_DRIFT: R46/R47/R54 schema missing' USING errcode='55000'; END IF;
 -- One definition of trigger points and levels for boxes and automations (review P2-R1-02) lives in R56.
 IF to_regclass('public.gm_r56_derived_requests') IS NULL OR to_regprocedure('public.gm_r56_trigger_points(uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_r56_level_at(jsonb,integer)') IS NULL OR to_regprocedure('public.gm_r56_goal_fanout(integer,uuid)') IS NULL THEN
  RAISE EXCEPTION 'R58_VERSION_DRIFT: R56 trigger points missing' USING errcode='55000'; END IF;
END $guard$;

-- ============================================================ indexes for the analytics passes (campaign/run-scoped only)
-- Index-only scan of one run's reports (time, who, which task, status): the day/hour/retention/task/participant passes.
CREATE INDEX gm_r58_submissions_run_stats_idx ON public.submissions(run_id,created_at) INCLUDE (profile_id,mission_id,status);

-- ============================================================ tables
CREATE TABLE public.gm_r58_rules(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60 AND name !~ '[<>[:cntrl:]]'),
 trigger_kind text NOT NULL CHECK (trigger_kind IN ('campaign_start','campaign_end','specific_time','specific_day','goal_reached','level_reached',
   'new_record','participant_joined','activity_drop','task_completed','ranking_change','special_event')),
 trigger_params jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(trigger_params)='object' AND octet_length(trigger_params::text)<=600),
 action_kind text NOT NULL CHECK (action_kind IN ('open_task','open_challenge','show_banner','grant_bonus','grant_box','double_hour',
   'prepare_flyer','prepare_whatsapp','prepare_certificates','publish_message')),
 action_params jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(action_params)='object' AND octet_length(action_params::text)<=2000),
 active boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1 CHECK (version>=1),
 created_by uuid NOT NULL, updated_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 archived_at timestamptz, fired_count integer NOT NULL DEFAULT 0, last_fired_at timestamptz
);
CREATE INDEX gm_r58_rules_campaign_idx ON public.gm_r58_rules(campaign_id,created_at) WHERE archived_at IS NULL;
-- The inline check on canonical events reads only this partial index (one probe per event; empty for most campaigns).
CREATE INDEX gm_r58_rules_event_idx ON public.gm_r58_rules(campaign_id,trigger_kind)
 WHERE active AND archived_at IS NULL AND trigger_kind IN ('participant_joined','task_completed','level_reached','campaign_start','campaign_end','specific_day');

CREATE TABLE public.gm_r58_queue(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 rule_id uuid NOT NULL REFERENCES public.gm_r58_rules(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 occurrence_key text NOT NULL CHECK (char_length(occurrence_key) BETWEEN 1 AND 120),
 kind text NOT NULL CHECK (kind IN ('fire','watch')),
 next_due_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'due' CHECK (status IN ('due','done','failed','skipped','cancelled')),
 attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
 subject_profile uuid,
 state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(state)='object' AND octet_length(state::text)<=2000),
 last_code text CHECK (last_code IS NULL OR char_length(last_code)<=60),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), done_at timestamptz,
 CONSTRAINT gm_r58_queue_once UNIQUE (rule_id,occurrence_key)
);
CREATE INDEX gm_r58_queue_due_idx ON public.gm_r58_queue(next_due_at,id) WHERE status='due';
CREATE INDEX gm_r58_queue_campaign_idx ON public.gm_r58_queue(campaign_id,next_due_at) WHERE status='due';

CREATE TABLE public.gm_r58_runs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 queue_id uuid NOT NULL REFERENCES public.gm_r58_queue(id) ON DELETE CASCADE,
 rule_id uuid NOT NULL REFERENCES public.gm_r58_rules(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 rule_name text NOT NULL, occurrence_key text NOT NULL, attempt smallint NOT NULL,
 trigger_kind text NOT NULL, action_kind text NOT NULL,
 via text NOT NULL CHECK (via IN ('tick','manual')),
 status text NOT NULL CHECK (status IN ('done','failed','skipped')),
 code text NOT NULL CHECK (char_length(code) BETWEEN 1 AND 60),
 detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(detail::text)<=4000),
 -- platform admin only (never returned to owners/staff): SQLSTATE and a bounded server message of a failure
 error_state text, error_message text CHECK (error_message IS NULL OR char_length(error_message)<=300),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT gm_r58_runs_once UNIQUE (queue_id,attempt)
);
CREATE INDEX gm_r58_runs_campaign_idx ON public.gm_r58_runs(campaign_id,created_at DESC);
CREATE INDEX gm_r58_runs_failed_idx ON public.gm_r58_runs(created_at DESC) WHERE status='failed';

CREATE TABLE public.gm_r58_drafts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 rule_id uuid REFERENCES public.gm_r58_rules(id) ON DELETE SET NULL,
 run_queue_id uuid UNIQUE,
 kind text NOT NULL CHECK (kind IN ('flyer','whatsapp','certificates')),
 title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
 body text NOT NULL CHECK (char_length(body)<=2000),
 data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(data::text)<=12000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), dismissed_at timestamptz
);
CREATE INDEX gm_r58_drafts_campaign_idx ON public.gm_r58_drafts(campaign_id,created_at DESC);

CREATE TABLE public.gm_r58_scheduler(
 id smallint PRIMARY KEY DEFAULT 1 CHECK (id=1),
 last_tick_at timestamptz NOT NULL, last_result jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE public.gm_r58_org_goals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60 AND name !~ '[<>[:cntrl:]]'),
 unit text NOT NULL CHECK (char_length(unit) BETWEEN 1 AND 60),
 amount numeric(14,2) NOT NULL CHECK (amount>0 AND amount<=1000000000),
 campaign_ids uuid[] NOT NULL CHECK (cardinality(campaign_ids) BETWEEN 1 AND 50),
 version integer NOT NULL DEFAULT 1,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gm_r58_org_goals_org_idx ON public.gm_r58_org_goals(organization_id,created_at);

CREATE TABLE public.gm_r58_transfers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 from_org uuid NOT NULL REFERENCES public.organizations(id),
 email text NOT NULL CHECK (email=lower(email) AND char_length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
 token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','cancelled','declined')),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL, decided_at timestamptz, decided_by uuid
);
CREATE UNIQUE INDEX gm_r58_transfers_one_pending ON public.gm_r58_transfers(campaign_id) WHERE status='pending';
CREATE INDEX gm_r58_transfers_email_idx ON public.gm_r58_transfers(email) WHERE status='pending';
-- Staff a transfer paused (review P2-R1-12): staff are never moved silently. At acceptance every staff membership of the campaign is
-- paused (gm_campaign_staff.active=false) and listed here; the NEW owner confirms or drops each one.
CREATE TABLE public.gm_r58_transfer_staff(
 transfer_id uuid NOT NULL REFERENCES public.gm_r58_transfers(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 user_id uuid NOT NULL,
 role text NOT NULL,
 decided text CHECK (decided IS NULL OR decided IN ('confirmed','dropped')),
 decided_at timestamptz, decided_by uuid,
 PRIMARY KEY (transfer_id,user_id)
);
CREATE INDEX gm_r58_transfer_staff_open_idx ON public.gm_r58_transfer_staff(campaign_id) WHERE decided IS NULL;

DO $acl$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['gm_r58_rules','gm_r58_queue','gm_r58_runs','gm_r58_drafts','gm_r58_scheduler','gm_r58_org_goals','gm_r58_transfers','gm_r58_transfer_staff'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated',t);
 END LOOP;
END $acl$;

-- ============================================================ scope helpers
-- Read scope: owner, or active staff with 'read' (S42). Returns {role, group_id}; a guide carries their group.
CREATE FUNCTION public.gm_r58_read_scope(p_actor uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $f$
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN public.gm_s42_scope(p_actor,p_campaign,'read');
END $f$;

-- Edit scope for automations: the owner for everything; a campaign-wide manager with 'missions' for messages, drafts and tasks.
-- Points, boxes, double hours and the daily challenge stay owner-only (they act with the owner's authority).
CREATE FUNCTION public.gm_r58_can_edit(p_actor uuid, p_campaign uuid, p_action text) RETURNS boolean
LANGUAGE plpgsql SET search_path TO '' AS $f$
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RETURN false; END IF;
 IF public.gm_s42_owner(p_actor,p_campaign) THEN RETURN true; END IF;
 IF p_action IN ('grant_bonus','grant_box','double_hour','open_challenge') THEN RETURN false; END IF;
 RETURN public.gm_s45_manage_allowed(p_actor,p_campaign,'missions');
END $f$;

CREATE FUNCTION public.gm_r58_latest_run(p_campaign uuid) RETURNS public.campaign_runs
LANGUAGE sql STABLE SET search_path TO '' AS $f$
 SELECT r FROM public.campaign_runs r WHERE r.campaign_id=p_campaign ORDER BY r.created_at DESC,r.id DESC LIMIT 1
$f$;

-- ============================================================ analytics
-- Totals of one run, optionally one group. The same definitions everywhere (overview, org view, tests):
-- participants = run participations of non-archived profiles; reports = their submissions in the run; points = effective ledger.
CREATE FUNCTION public.gm_r58_run_totals(p_campaign uuid, p_run uuid, p_group uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $f$
 WITH prof AS (
  SELECT p.id FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id
  WHERE pa.run_id=p_run AND pa.campaign_id=p_campaign AND p.campaign_id=p_campaign AND p.archived_at IS NULL AND (p_group IS NULL OR p.group_id=p_group)),
 s AS (
  SELECT s.profile_id,s.status,s.created_at FROM public.submissions s JOIN prof ON prof.id=s.profile_id WHERE s.run_id=p_run),
 l AS (
  SELECT coalesce(sum(x.amount),0) AS points FROM (
   SELECT sl.profile_id,sl.amount FROM public.score_ledger sl WHERE sl.run_id=p_run
   UNION ALL SELECT a.profile_id,a.delta FROM public.gm_score_adjustments a WHERE a.run_id=p_run) x JOIN prof ON prof.id=x.profile_id)
 SELECT jsonb_build_object(
  'participants',(SELECT count(*) FROM prof),
  'active_participants',(SELECT count(DISTINCT profile_id) FROM s WHERE status<>'REJECTED'),
  'reports',(SELECT count(*) FROM s),
  'pending',(SELECT count(*) FROM s WHERE status='PENDING'),
  'approved',(SELECT count(*) FROM s WHERE status='APPROVED'),
  'rejected',(SELECT count(*) FROM s WHERE status='REJECTED'),
  'points',(SELECT points FROM l),
  'last_report_at',(SELECT max(created_at) FROM s),
  'dormant_participants',(SELECT count(*) FROM (SELECT profile_id FROM s WHERE status<>'REJECTED' GROUP BY profile_id
     HAVING max(created_at)<clock_timestamp()-interval '72 hours') d))
$f$;

-- Extension point: modules added later (e.g. boxes, worker A) redefine this to add their counters. Must stay run/group-scoped.
CREATE FUNCTION public.gm_r58_analytics_ext(p_campaign uuid, p_run uuid, p_group uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $f$ SELECT jsonb_build_object('boxes',NULL) $f$;

CREATE FUNCTION public.gm_r58_analytics(p_actor uuid, p_campaign uuid, p_days integer DEFAULT 31) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE sc jsonb; g uuid; c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; tz text; v_days int; v_now timestamptz:=clock_timestamp();
 d_from date; d_to date; core jsonb; trend jsonb; shop jsonb; goal jsonb; impact jsonb;
BEGIN
 sc:=public.gm_r58_read_scope(p_actor,p_campaign); g:=(sc->>'group_id')::uuid;
 v_days:=least(greatest(coalesce(p_days,31),7),92);
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 tz:=coalesce(nullif(c.timezone,''),'Asia/Jerusalem');
 r:=public.gm_r58_latest_run(c.id);
 IF r.id IS NULL THEN
  RETURN jsonb_build_object('version',1,'campaign_id',c.id,'available',false,'reason','NO_RUN','campaign_status',c.status,
   'scope',jsonb_build_object('role',sc->>'role','group_id',g),'timezone',tz,'generated_at',v_now);
 END IF;
 d_to:=least((v_now AT TIME ZONE tz)::date,(r.ends_at AT TIME ZONE tz)::date);
 d_from:=greatest(d_to-(v_days-1),(r.starts_at AT TIME ZONE tz)::date);
 IF d_from>d_to THEN d_from:=d_to; END IF;

 -- ONE pass over this run's reports (index-only on gm_r58_submissions_run_stats_idx), then every section aggregates it.
 WITH s AS MATERIALIZED (
  SELECT s.profile_id,s.mission_id,s.status,(s.created_at AT TIME ZONE tz) AS lt,p.group_id
  FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=c.id
  WHERE s.run_id=r.id AND p.archived_at IS NULL AND (g IS NULL OR p.group_id=g)),
 days AS (SELECT dd::date AS d FROM generate_series(d_from::timestamp,d_to::timestamp,interval '1 day') dd),
 firsts AS (SELECT profile_id,min(lt::date) AS d0 FROM s WHERE status<>'REJECTED' GROUP BY 1),
 per AS (SELECT lt::date AS d,count(*) AS reports,count(*) FILTER (WHERE status='APPROVED') AS approved,count(*) FILTER (WHERE status='REJECTED') AS rejected,
   count(*) FILTER (WHERE status='PENDING') AS pending,count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED') AS active
   FROM s WHERE lt>=d_from::timestamp AND lt<(d_to+1)::timestamp GROUP BY 1),
 fresh AS (SELECT d0 AS d,count(*) AS n FROM firsts WHERE d0 BETWEEN d_from AND d_to GROUP BY 1),
 hrs AS (SELECT extract(hour FROM lt)::int AS h,count(*) n,count(*) FILTER (WHERE status='APPROVED') a FROM s GROUP BY 1),
 dws AS (SELECT extract(dow FROM lt)::int AS d,count(*) n FROM s GROUP BY 1),
 tk AS (SELECT mission_id,count(*) n,count(*) FILTER (WHERE status='APPROVED') a,count(*) FILTER (WHERE status='REJECTED') rj,
   count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED') p FROM s GROUP BY 1),
 ga AS (SELECT group_id,count(*) n,count(*) FILTER (WHERE status='APPROVED') a,count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED') act FROM s WHERE group_id IS NOT NULL GROUP BY 1),
 members AS (SELECT p.group_id,count(*) n FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id
   WHERE pa.run_id=r.id AND pa.campaign_id=c.id AND p.archived_at IS NULL AND p.group_id IS NOT NULL AND (g IS NULL OR p.group_id=g) GROUP BY 1),
 pts AS (SELECT p.group_id,sum(x.amount) pts FROM (SELECT profile_id,amount FROM public.score_ledger WHERE run_id=r.id
   UNION ALL SELECT profile_id,delta FROM public.gm_score_adjustments WHERE run_id=r.id) x
   JOIN public.participant_profiles p ON p.id=x.profile_id AND p.archived_at IS NULL AND p.group_id IS NOT NULL AND (g IS NULL OR p.group_id=g) GROUP BY 1)
 SELECT jsonb_build_object(
  'by_day',(SELECT coalesce(jsonb_agg(jsonb_build_object('date',to_char(days.d,'YYYY-MM-DD'),'reports',coalesce(per.reports,0),'approved',coalesce(per.approved,0),
     'rejected',coalesce(per.rejected,0),'pending',coalesce(per.pending,0),'active',coalesce(per.active,0),'new',coalesce(fresh.n,0),
     'returning',greatest(coalesce(per.active,0)-coalesce(fresh.n,0),0)) ORDER BY days.d),'[]'::jsonb)
    FROM days LEFT JOIN per ON per.d=days.d LEFT JOIN fresh ON fresh.d=days.d),
  'by_hour',(SELECT jsonb_agg(jsonb_build_object('hour',gh.hh,'reports',coalesce(hrs.n,0),'approved',coalesce(hrs.a,0)) ORDER BY gh.hh) FROM generate_series(0,23) AS gh(hh) LEFT JOIN hrs ON hrs.h=gh.hh),
  'by_weekday',(SELECT jsonb_agg(jsonb_build_object('dow',gd.dd,'reports',coalesce(dws.n,0)) ORDER BY gd.dd) FROM generate_series(0,6) AS gd(dd) LEFT JOIN dws ON dws.d=gd.dd),
  -- every task of the campaign, also the ones never reported (a recommendation reads those)
  'tasks',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'kind',m.task_kind,'active',m.is_active,'reports',coalesce(tk.n,0),
     'approved',coalesce(tk.a,0),'rejected',coalesce(tk.rj,0),'participants',coalesce(tk.p,0)) ORDER BY coalesce(tk.a,0) DESC,m.created_at,m.id),'[]'::jsonb)
    FROM (SELECT * FROM public.missions WHERE campaign_id=c.id ORDER BY created_at,id LIMIT 100) m LEFT JOIN tk ON tk.mission_id=m.id),
  -- groups (a guide: only their own group)
  'groups',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',cg.id,'name',cg.name,'color',cg.color,'participants',coalesce(members.n,0),
     'active',coalesce(ga.act,0),'reports',coalesce(ga.n,0),'approved',coalesce(ga.a,0),'points',coalesce(pts.pts,0)) ORDER BY coalesce(pts.pts,0) DESC,cg.name,cg.id),'[]'::jsonb)
    FROM public.campaign_groups cg LEFT JOIN members ON members.group_id=cg.id LEFT JOIN ga ON ga.group_id=cg.id LEFT JOIN pts ON pts.group_id=cg.id
    WHERE cg.campaign_id=c.id AND (g IS NULL OR cg.id=g)))
 INTO core;

 -- Ranking trend: cumulative points per group per local day (top 8 groups), counted from the start of the run.
 WITH daily AS (SELECT p.group_id,(x.created_at AT TIME ZONE tz)::date AS d,sum(x.amount) pts FROM (
    SELECT profile_id,amount,created_at FROM public.score_ledger WHERE run_id=r.id
    UNION ALL SELECT profile_id,delta,created_at FROM public.gm_score_adjustments WHERE run_id=r.id) x
   JOIN public.participant_profiles p ON p.id=x.profile_id AND p.archived_at IS NULL AND p.group_id IS NOT NULL AND (g IS NULL OR p.group_id=g) GROUP BY 1,2),
 top AS (SELECT group_id FROM daily GROUP BY 1 ORDER BY sum(pts) DESC,group_id LIMIT 8),
 days AS (SELECT dd::date AS d FROM generate_series(d_from::timestamp,d_to::timestamp,interval '1 day') dd),
 base AS (SELECT group_id,sum(pts) b FROM daily WHERE d<d_from GROUP BY 1),
 cum AS (SELECT t.group_id,days.d,coalesce(base.b,0)+sum(coalesce(daily.pts,0)) OVER (PARTITION BY t.group_id ORDER BY days.d) AS v
   FROM top t CROSS JOIN days LEFT JOIN daily ON daily.group_id=t.group_id AND daily.d=days.d LEFT JOIN base ON base.group_id=t.group_id)
 SELECT jsonb_build_object('days',(SELECT coalesce(jsonb_agg(to_char(d,'YYYY-MM-DD') ORDER BY d),'[]'::jsonb) FROM days),
   'series',coalesce((SELECT jsonb_agg(jsonb_build_object('group_id',cg.id,'name',cg.name,'color',cg.color,
     'points',(SELECT jsonb_agg(cum.v ORDER BY cum.d) FROM cum WHERE cum.group_id=cg.id)) ORDER BY cg.name,cg.id)
    FROM public.campaign_groups cg WHERE cg.campaign_id=c.id AND cg.id IN (SELECT group_id FROM top)),'[]'::jsonb))
 INTO trend;

 -- Prize redemptions (reward shop orders never touch the score ledger).
 WITH o AS (SELECT o.item_name,o.state,o.points,o.profile_id FROM public.gm_r30_orders o JOIN public.participant_profiles p ON p.id=o.profile_id AND p.campaign_id=c.id
   WHERE o.run_id=r.id AND o.campaign_id=c.id AND (g IS NULL OR p.group_id=g))
 SELECT jsonb_build_object('enabled',coalesce((SELECT enabled FROM public.gm_r30_shops WHERE campaign_id=c.id),false),
   'orders',(SELECT count(*) FROM o),'reserved',(SELECT count(*) FROM o WHERE state='RESERVED'),'fulfilled',(SELECT count(*) FROM o WHERE state='FULFILLED'),
   'cancelled',(SELECT count(*) FROM o WHERE state='CANCELLED'),'points_spent',(SELECT coalesce(sum(points),0) FROM o WHERE state<>'CANCELLED'),
   'buyers',(SELECT count(DISTINCT profile_id) FROM o WHERE state<>'CANCELLED'),
   'top_items',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',z.item_name,'orders',z.n) ORDER BY z.n DESC,z.item_name),'[]'::jsonb)
     FROM (SELECT item_name,count(*) n FROM o WHERE state<>'CANCELLED' GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 5) z))
 INTO shop;

 SELECT coalesce(jsonb_agg(jsonb_build_object('unit',unit,'amount',amount) ORDER BY unit),'[]'::jsonb) INTO impact FROM (
  SELECT il.unit,sum(il.amount) amount FROM public.impact_ledger il JOIN public.participant_profiles p ON p.id=il.profile_id AND p.archived_at IS NULL
  WHERE il.run_id=r.id AND (g IS NULL OR p.group_id=g) GROUP BY il.unit ORDER BY il.unit LIMIT 25) z;
 goal:=jsonb_build_object('unit',c.goal_unit,'amount',c.goal_amount,
  'progress',CASE WHEN c.goal_unit IS NULL THEN NULL ELSE coalesce((SELECT (x->>'amount')::numeric FROM jsonb_array_elements(impact) x WHERE x->>'unit'=c.goal_unit),0) END,
  'scope',CASE WHEN g IS NULL THEN 'campaign' ELSE 'group' END);

 RETURN jsonb_build_object('version',1,'campaign_id',c.id,'available',true,'run_id',r.id,'campaign_status',c.status,'run_status',r.status,
  'starts_at',r.starts_at,'ends_at',r.ends_at,'timezone',tz,'scope',jsonb_build_object('role',sc->>'role','group_id',g),
  'totals',public.gm_r58_run_totals(c.id,r.id,g),'goal',goal,'impact_by_unit',impact)||core||jsonb_build_object(
  'ranking_trend',trend,'shop',shop,'extensions',public.gm_r58_analytics_ext(c.id,r.id,g),
  'window',jsonb_build_object('from',to_char(d_from,'YYYY-MM-DD'),'to',to_char(d_to,'YYYY-MM-DD')),'generated_at',v_now);
END $f$;

-- Participants, one page (server-sorted). Filters: all | active | inactive (no counted report) | dormant (none in 72h).
CREATE FUNCTION public.gm_r58_participants(p_actor uuid, p_campaign uuid, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE sc jsonb; g uuid; fg uuid; r public.campaign_runs%ROWTYPE; v_filter text; v_sort text; v_limit int; v_offset int; v_q text; rows_ jsonb; v_total bigint;
BEGIN
 IF p_args IS NULL OR jsonb_typeof(p_args)<>'object' OR octet_length(p_args::text)>600 THEN RAISE EXCEPTION 'Invalid participants query' USING errcode='22023'; END IF;
 sc:=public.gm_r58_read_scope(p_actor,p_campaign); g:=(sc->>'group_id')::uuid;
 v_filter:=coalesce(p_args->>'filter','all'); v_sort:=coalesce(p_args->>'sort','points');
 v_limit:=coalesce((p_args->>'limit')::int,50); v_offset:=coalesce((p_args->>'offset')::int,0); v_q:=nullif(btrim(coalesce(p_args->>'q','')),'');
 IF v_filter NOT IN ('all','active','inactive','dormant') OR v_sort NOT IN ('points','reports','last','name') OR v_limit NOT BETWEEN 1 AND 500
  OR v_offset NOT BETWEEN 0 AND 100000 OR char_length(coalesce(v_q,''))>40 THEN RAISE EXCEPTION 'Invalid participants query' USING errcode='22023'; END IF;
 IF p_args ? 'group_id' AND p_args->>'group_id' IS NOT NULL THEN fg:=(p_args->>'group_id')::uuid; END IF;
 IF g IS NOT NULL THEN fg:=g; END IF;  -- a guide never reads outside their group
 r:=public.gm_r58_latest_run(p_campaign);
 IF r.id IS NULL THEN RETURN jsonb_build_object('rows','[]'::jsonb,'total',0,'next_offset',NULL); END IF;
 WITH prof AS (SELECT p.id,p.alias,p.group_id,pa.created_at AS joined_at FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id
   WHERE pa.run_id=r.id AND pa.campaign_id=p_campaign AND p.archived_at IS NULL AND (fg IS NULL OR p.group_id=fg)
     AND (v_q IS NULL OR strpos(lower(p.alias),lower(v_q))>0)),
 s AS (SELECT s.profile_id,count(*) n,count(*) FILTER (WHERE s.status='APPROVED') a,count(*) FILTER (WHERE s.status='REJECTED') rj,
   count(*) FILTER (WHERE s.status='PENDING') pe,max(s.created_at) FILTER (WHERE s.status<>'REJECTED') last_at,min(s.created_at) FILTER (WHERE s.status<>'REJECTED') first_at
   FROM public.submissions s JOIN prof ON prof.id=s.profile_id WHERE s.run_id=r.id GROUP BY 1),
 l AS (SELECT x.profile_id,sum(x.amount) pts FROM (SELECT profile_id,amount FROM public.score_ledger WHERE run_id=r.id
   UNION ALL SELECT profile_id,delta FROM public.gm_score_adjustments WHERE run_id=r.id) x JOIN prof ON prof.id=x.profile_id GROUP BY 1),
 j AS (SELECT prof.*,coalesce(l.pts,0) pts,coalesce(s.n,0) n,coalesce(s.a,0) a,coalesce(s.rj,0) rj,coalesce(s.pe,0) pe,s.last_at,s.first_at
   FROM prof LEFT JOIN s ON s.profile_id=prof.id LEFT JOIN l ON l.profile_id=prof.id),
 f AS (SELECT * FROM j WHERE v_filter='all' OR (v_filter='active' AND last_at IS NOT NULL) OR (v_filter='inactive' AND last_at IS NULL)
   OR (v_filter='dormant' AND last_at<clock_timestamp()-interval '72 hours')),
 o AS (SELECT f.*,row_number() OVER (ORDER BY
    CASE WHEN v_sort='points' THEN -f.pts WHEN v_sort='reports' THEN -(f.n-f.rj) ELSE 0 END,
    CASE WHEN v_sort='last' THEN f.last_at END DESC NULLS LAST,
    CASE WHEN v_sort='name' THEN f.alias END, f.id) AS rn FROM f)
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('profile_id',o.id,'alias',o.alias,'group_id',o.group_id,'points',o.pts,'reports',o.n-o.rj,
   'approved',o.a,'rejected',o.rj,'pending',o.pe,'last_at',o.last_at,'first_at',o.first_at,'joined_at',o.joined_at,'rank',o.rn) ORDER BY o.rn),'[]'::jsonb)
   FROM o WHERE o.rn>v_offset AND o.rn<=v_offset+v_limit),(SELECT count(*) FROM f)
 INTO rows_,v_total;
 RETURN jsonb_build_object('rows',rows_,'total',v_total,'offset',v_offset,'limit',v_limit,
  'next_offset',CASE WHEN v_offset+v_limit<v_total THEN v_offset+v_limit END,'scope',jsonb_build_object('role',sc->>'role','group_id',g));
END $f$;

-- Organization view (owner only): every campaign of the owner's organization, compared, plus shared goals.
CREATE FUNCTION public.gm_r58_org_overview(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE o public.organizations%ROWTYPE; camps jsonb; goals jsonb;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO o FROM public.organizations WHERE owner_id=p_actor;
 IF NOT FOUND THEN RETURN jsonb_build_object('version',1,'organization',NULL,'campaigns','[]'::jsonb,'goals','[]'::jsonb); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'status',c.status,'starts_at',r.starts_at,'ends_at',r.ends_at,
   'goal',jsonb_build_object('unit',c.goal_unit,'amount',c.goal_amount,'progress',CASE WHEN c.goal_unit IS NULL OR r.id IS NULL THEN NULL ELSE
     (SELECT coalesce(sum(il.amount),0) FROM public.impact_ledger il JOIN public.participant_profiles p ON p.id=il.profile_id AND p.archived_at IS NULL
      WHERE il.run_id=r.id AND il.unit=c.goal_unit) END),
   'totals',CASE WHEN r.id IS NULL THEN NULL ELSE public.gm_r58_run_totals(c.id,r.id,NULL) END) ORDER BY c.created_at DESC,c.id),'[]'::jsonb)
 INTO camps FROM (SELECT * FROM public.campaigns WHERE organization_id=o.id ORDER BY created_at DESC,id LIMIT 100) c
 LEFT JOIN LATERAL (SELECT * FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) r ON true;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',gl.id,'name',gl.name,'unit',gl.unit,'amount',gl.amount,'version',gl.version,
   'parts',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',c.id,'name',c.name,'amount',coalesce(x.amount,0)) ORDER BY coalesce(x.amount,0) DESC,c.name),'[]'::jsonb)
     FROM public.campaigns c LEFT JOIN LATERAL (SELECT sum(il.amount) amount FROM public.impact_ledger il
       WHERE il.run_id=(public.gm_r58_latest_run(c.id)).id AND il.unit=gl.unit) x ON true
     WHERE c.id=ANY(gl.campaign_ids) AND c.organization_id=o.id)) ORDER BY gl.created_at),'[]'::jsonb)
 INTO goals FROM public.gm_r58_org_goals gl WHERE gl.organization_id=o.id;
 RETURN jsonb_build_object('version',1,'organization',jsonb_build_object('id',o.id,'name',o.display_name),'campaigns',camps,'goals',goals,'generated_at',clock_timestamp());
END $f$;

-- Shared goal across several campaigns of the same organization. op: save (id null = new) | remove.
CREATE FUNCTION public.gm_r58_org_goal(p_actor uuid, p_op text, p_goal jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE o public.organizations%ROWTYPE; v_id uuid; v_ids uuid[]; v_name text; v_unit text; v_amount numeric; v_version int; cur public.gm_r58_org_goals%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) OR p_op NOT IN ('save','remove') OR p_goal IS NULL OR jsonb_typeof(p_goal)<>'object'
  OR octet_length(p_goal::text)>4000 THEN RAISE EXCEPTION 'Invalid goal' USING errcode='22023'; END IF;
 SELECT * INTO o FROM public.organizations WHERE owner_id=p_actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 v_id:=nullif(p_goal->>'id','')::uuid; v_version:=coalesce((p_goal->>'version')::int,0);
 IF v_id IS NOT NULL THEN
  SELECT * INTO cur FROM public.gm_r58_org_goals WHERE id=v_id AND organization_id=o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  IF cur.version<>v_version THEN RAISE EXCEPTION 'Goal changed by another editor' USING errcode='40001'; END IF;
 END IF;
 IF p_op='remove' THEN
  IF v_id IS NULL THEN RAISE EXCEPTION 'Invalid goal' USING errcode='22023'; END IF;
  DELETE FROM public.gm_r58_org_goals WHERE id=v_id;
  INSERT INTO public.audit_events(organization_id,actor_id,action,subject_id) VALUES(o.id,p_actor,'org.goal.removed',v_id);
  RETURN jsonb_build_object('removed',v_id);
 END IF;
 v_name:=btrim(coalesce(p_goal->>'name','')); v_unit:=btrim(coalesce(p_goal->>'unit','')); v_amount:=(p_goal->>'amount')::numeric;
 IF jsonb_typeof(p_goal->'campaign_ids')<>'array' THEN RAISE EXCEPTION 'Invalid goal' USING errcode='22023'; END IF;
 SELECT array_agg(DISTINCT x::uuid) INTO v_ids FROM jsonb_array_elements_text(p_goal->'campaign_ids') x;
 IF NOT public.gm_story_plain_text(v_name,60) OR char_length(v_unit) NOT BETWEEN 1 AND 60 OR v_unit ~ '[<>[:cntrl:]]' OR v_amount IS NULL OR v_amount<=0 OR v_amount>1000000000
  OR v_ids IS NULL OR cardinality(v_ids) NOT BETWEEN 1 AND 50
  OR EXISTS(SELECT 1 FROM unnest(v_ids) x WHERE NOT EXISTS(SELECT 1 FROM public.campaigns c WHERE c.id=x AND c.organization_id=o.id)) THEN
  RAISE EXCEPTION 'Invalid goal' USING errcode='22023'; END IF;
 IF v_id IS NULL THEN
  IF (SELECT count(*) FROM public.gm_r58_org_goals WHERE organization_id=o.id)>=10 THEN RAISE EXCEPTION 'Goal limit reached' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r58_org_goals(organization_id,name,unit,amount,campaign_ids,created_by) VALUES(o.id,v_name,v_unit,v_amount,v_ids,p_actor) RETURNING * INTO cur;
 ELSE
  UPDATE public.gm_r58_org_goals SET name=v_name,unit=v_unit,amount=v_amount,campaign_ids=v_ids,version=version+1,updated_at=clock_timestamp() WHERE id=v_id RETURNING * INTO cur;
 END IF;
 INSERT INTO public.audit_events(organization_id,actor_id,action,subject_id,metadata) VALUES(o.id,p_actor,'org.goal.saved',cur.id,jsonb_build_object('campaigns',cardinality(v_ids)));
 RETURN jsonb_build_object('id',cur.id,'version',cur.version);
END $f$;

-- ============================================================ ownership transfer (two steps, audited)
-- start {campaign_id,email,token_hash,confirm_name} (owner) -> the owner hands the one-time link to the recipient themselves;
-- accept/decline {token_hash} (signed-in recipient whose VERIFIED e-mail matches); cancel/status {campaign_id} (owner); incoming (recipient).
-- Review P2-R1-12 (money and staff are never moved silently):
--  * start and accept are refused while the campaign has a purchase that was PAID but not activated (VERIFIED payment order without a
--    gm_paid_redemptions row) or an OPEN payment exception (R60): those are settled (activated, refunded or resolved) first.
--  * Purchase history stays attached to the campaign (the new owner sees the campaign's orders), and the previous owner keeps read
--    access to the receipts they paid: op 'past-receipts' (orders of campaigns their organization transferred away, created before the
--    transfer was accepted; amounts, plan, dates and provider reference only).
--  * Staff: at acceptance every staff membership is PAUSED and listed in gm_r58_transfer_staff; the new owner confirms ('staff-confirm')
--    or drops ('staff-drop') each one ({campaign_id,user_id}); 'status' lists the paused staff.
CREATE FUNCTION public.gm_r58_transfer_blocker(p_campaign uuid) RETURNS text
LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
DECLARE v_open boolean:=false;
BEGIN
 IF EXISTS(SELECT 1 FROM public.payment_orders po WHERE po.campaign_id=p_campaign AND po.state='PENDING') THEN RETURN 'PAYMENT_PENDING'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_orders po WHERE po.campaign_id=p_campaign AND po.state='VERIFIED'
   AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id)) THEN RETURN 'PAID_NOT_ACTIVATED'; END IF;
 IF to_regclass('public.gm_r60_payment_exceptions') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.gm_r60_payment_exceptions e WHERE e.status=''OPEN'' AND (e.campaign_id=$1 OR e.order_id IN (SELECT po.id FROM public.payment_orders po WHERE po.campaign_id=$1)))'
   INTO v_open USING p_campaign;
  IF v_open THEN RETURN 'PAYMENT_EXCEPTION_OPEN'; END IF;
 END IF;
 RETURN NULL;
END $f$;

CREATE FUNCTION public.gm_r58_transfer(p_actor uuid, p_op text, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.campaigns%ROWTYPE; t public.gm_r58_transfers%ROWTYPE; v_email text; v_org uuid; v_old uuid; v_cid uuid; v_block text; v_user uuid; n int;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) OR p_op NOT IN ('start','cancel','status','incoming','accept','decline','staff-confirm','staff-drop','past-receipts')
  OR p_args IS NULL OR jsonb_typeof(p_args)<>'object' OR octet_length(p_args::text)>1000 THEN RAISE EXCEPTION 'Invalid transfer' USING errcode='22023'; END IF;
 IF p_op='past-receipts' THEN
  -- The previous owner's own receipts of campaigns their organization handed over (read only, newest first, bounded).
  RETURN jsonb_build_object('receipts',(SELECT coalesce(jsonb_agg(x.j ORDER BY x.at DESC),'[]'::jsonb) FROM (
   SELECT po.created_at at,jsonb_build_object('order_id',po.id,'campaign_id',po.campaign_id,'campaign_name',ca.name,'plan',po.plan_code,'kind',po.purchase_kind,
    'amount_agorot',po.amount_agorot,'state',po.state,'paid_at',po.verified_at,'created_at',po.created_at,'provider_reference',po.provider_reference,
    'transferred_at',tr.decided_at) j
   FROM public.gm_r58_transfers tr JOIN public.organizations o ON o.id=tr.from_org AND o.owner_id=p_actor
   JOIN public.payment_orders po ON po.campaign_id=tr.campaign_id AND po.created_at<tr.decided_at AND po.state IN ('VERIFIED','REFUNDED')
   JOIN public.campaigns ca ON ca.id=tr.campaign_id
   WHERE tr.status='accepted' ORDER BY po.created_at DESC LIMIT 100) x));
 END IF;
 IF p_op IN ('staff-confirm','staff-drop') THEN
  v_cid:=(p_args->>'campaign_id')::uuid; v_user:=(p_args->>'user_id')::uuid;
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=v_cid AND o.owner_id=p_actor FOR UPDATE OF ca;
  IF NOT FOUND OR v_user IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  UPDATE public.gm_r58_transfer_staff SET decided=CASE p_op WHEN 'staff-confirm' THEN 'confirmed' ELSE 'dropped' END,decided_at=clock_timestamp(),decided_by=p_actor
   WHERE campaign_id=c.id AND user_id=v_user AND decided IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n=0 THEN RAISE EXCEPTION 'Staff unavailable' USING errcode='42501'; END IF;
  IF p_op='staff-confirm' THEN
   UPDATE public.gm_campaign_staff SET active=true WHERE campaign_id=c.id AND user_id=v_user;
  ELSE
   DELETE FROM public.gm_campaign_staff WHERE campaign_id=c.id AND user_id=v_user AND NOT active;
  END IF;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(c.organization_id,c.id,p_actor,'campaign.transfer.'||p_op,v_user);
  RETURN jsonb_build_object('campaign_id',c.id,'user_id',v_user,'decided',CASE p_op WHEN 'staff-confirm' THEN 'confirmed' ELSE 'dropped' END);
 END IF;
 IF p_op IN ('start','cancel','status') THEN
  v_cid:=(p_args->>'campaign_id')::uuid;
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=v_cid AND o.owner_id=p_actor FOR UPDATE OF ca;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  UPDATE public.gm_r58_transfers SET status='cancelled',decided_at=clock_timestamp(),decided_by=p_actor WHERE campaign_id=c.id AND status='pending' AND expires_at<=clock_timestamp();
  SELECT * INTO t FROM public.gm_r58_transfers WHERE campaign_id=c.id AND status='pending';
  IF p_op='status' THEN
   RETURN jsonb_build_object('campaign_id',c.id,'pending',CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object('email',t.email,'expires_at',t.expires_at,'created_at',t.created_at) END,
    'blocked',public.gm_r58_transfer_blocker(c.id),
    'paused_staff',(SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',x.user_id,'role',x.role,'email',public.gm_s42_verified_email(x.user_id)) ORDER BY x.role,x.user_id),'[]'::jsonb)
      FROM public.gm_r58_transfer_staff x WHERE x.campaign_id=c.id AND x.decided IS NULL));
  END IF;
  IF p_op='cancel' THEN
   IF t.id IS NULL THEN RETURN jsonb_build_object('campaign_id',c.id,'cancelled',false); END IF;
   UPDATE public.gm_r58_transfers SET status='cancelled',decided_at=clock_timestamp(),decided_by=p_actor WHERE id=t.id;
   INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(c.organization_id,c.id,p_actor,'campaign.transfer.cancelled',t.id);
   RETURN jsonb_build_object('campaign_id',c.id,'cancelled',true);
  END IF;
  -- start
  v_email:=lower(btrim(coalesce(p_args->>'email','')));
  IF t.id IS NOT NULL THEN RAISE EXCEPTION 'Transfer already pending' USING errcode='23505'; END IF;
  IF coalesce(p_args->>'confirm_name','')<>c.name THEN RAISE EXCEPTION 'Transfer confirmation mismatch' USING errcode='22023'; END IF;
  IF v_email=public.gm_s42_verified_email(p_actor) THEN RAISE EXCEPTION 'Transfer to self' USING errcode='22023'; END IF;
  IF c.status NOT IN ('DRAFT','PAID_READY','LIVE','ENDED','TRIAL_ENDED') OR EXISTS(SELECT 1 FROM public.organizations WHERE free_campaign_id=c.id) THEN
   RAISE EXCEPTION 'Campaign cannot be transferred' USING errcode='23514'; END IF;
  v_block:=public.gm_r58_transfer_blocker(c.id);
  IF v_block IS NOT NULL THEN RAISE EXCEPTION 'Campaign cannot be transferred: %',v_block USING errcode='23514'; END IF;
  INSERT INTO public.gm_r58_transfers(campaign_id,from_org,email,token_hash,created_by,expires_at)
   VALUES(c.id,c.organization_id,v_email,p_args->>'token_hash',p_actor,clock_timestamp()+interval '72 hours') RETURNING * INTO t;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,c.id,p_actor,'campaign.transfer.started',t.id,jsonb_build_object('expires_at',t.expires_at));
  RETURN jsonb_build_object('campaign_id',c.id,'expires_at',t.expires_at);
 END IF;
 v_email:=public.gm_s42_verified_email(p_actor);
 IF v_email IS NULL THEN RAISE EXCEPTION 'Verified e-mail required' USING errcode='42501'; END IF;
 IF p_op='incoming' THEN
  RETURN jsonb_build_object('incoming',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_name',ca.name,'from',o.display_name,'expires_at',x.expires_at) ORDER BY x.created_at),'[]'::jsonb)
   FROM public.gm_r58_transfers x JOIN public.campaigns ca ON ca.id=x.campaign_id JOIN public.organizations o ON o.id=x.from_org
   WHERE x.email=v_email AND x.status='pending' AND x.expires_at>clock_timestamp()));
 END IF;
 SELECT campaign_id INTO v_cid FROM public.gm_r58_transfers WHERE token_hash=p_args->>'token_hash';
 PERFORM 1 FROM public.campaigns WHERE id=v_cid FOR UPDATE;
 SELECT * INTO t FROM public.gm_r58_transfers WHERE token_hash=p_args->>'token_hash' FOR UPDATE;
 IF NOT FOUND OR t.status<>'pending' OR t.expires_at<=clock_timestamp() OR t.email IS DISTINCT FROM v_email THEN
  RAISE EXCEPTION 'Transfer unavailable' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=t.campaign_id;
 IF c.organization_id<>t.from_org OR public.gm_s42_owner(p_actor,c.id) THEN RAISE EXCEPTION 'Transfer unavailable' USING errcode='42501'; END IF;
 IF p_op='decline' THEN
  UPDATE public.gm_r58_transfers SET status='declined',decided_at=clock_timestamp(),decided_by=p_actor WHERE id=t.id;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(t.from_org,c.id,p_actor,'campaign.transfer.declined',t.id);
  RETURN jsonb_build_object('campaign_id',c.id,'declined',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.organizations WHERE free_campaign_id=c.id) THEN
  RAISE EXCEPTION 'Campaign cannot be transferred' USING errcode='23514'; END IF;
 v_block:=public.gm_r58_transfer_blocker(c.id);
 IF v_block IS NOT NULL THEN RAISE EXCEPTION 'Campaign cannot be transferred: %',v_block USING errcode='23514'; END IF;
 SELECT id INTO v_org FROM public.organizations WHERE owner_id=p_actor FOR UPDATE;
 IF v_org IS NULL THEN INSERT INTO public.organizations(owner_id) VALUES(p_actor) RETURNING id INTO v_org; END IF;
 v_old:=c.organization_id;
 UPDATE public.campaigns SET organization_id=v_org,updated_at=clock_timestamp() WHERE id=c.id;
 -- The new owner is no longer staff; the previous owner keeps no access (they may be invited back as staff).
 DELETE FROM public.gm_campaign_staff WHERE campaign_id=c.id AND user_id=p_actor;
 -- Staff are never moved silently: every remaining membership is paused until the new owner confirms or drops it.
 INSERT INTO public.gm_r58_transfer_staff(transfer_id,campaign_id,user_id,role)
  SELECT t.id,c.id,s.user_id,s.role FROM public.gm_campaign_staff s WHERE s.campaign_id=c.id AND s.active;
 UPDATE public.gm_campaign_staff SET active=false WHERE campaign_id=c.id AND active;
 UPDATE public.gm_r58_transfers SET status='accepted',decided_at=clock_timestamp(),decided_by=p_actor WHERE id=t.id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES
  (v_old,c.id,p_actor,'campaign.transfer.accepted',t.id,jsonb_build_object('to_org',v_org,'from_org',v_old)),
  (v_org,c.id,p_actor,'campaign.transfer.received',t.id,jsonb_build_object('to_org',v_org,'from_org',v_old,
    'staff_paused',(SELECT count(*) FROM public.gm_r58_transfer_staff WHERE transfer_id=t.id)));
 RETURN jsonb_build_object('campaign_id',c.id,'accepted',true,'staff_paused',(SELECT count(*) FROM public.gm_r58_transfer_staff WHERE transfer_id=t.id));
END $f$;

-- ============================================================ automations: validation and scheduling
CREATE FUNCTION public.gm_r58_participant_trigger(p_trigger text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$ SELECT p_trigger IN ('participant_joined','task_completed','level_reached') $f$;

CREATE FUNCTION public.gm_r58_next_weekly(p_tz text, p_days integer[], p_time text, p_after timestamptz) RETURNS timestamptz
LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
DECLARE d date:=(p_after AT TIME ZONE p_tz)::date; i int; t timestamptz;
BEGIN
 FOR i IN 0..8 LOOP
  IF extract(dow FROM d+i)::int=ANY(p_days) THEN
   t:=((d+i)::timestamp+p_time::time) AT TIME ZONE p_tz;
   IF t>p_after THEN RETURN t; END IF;
  END IF;
 END LOOP;
 RETURN NULL;
END $f$;

-- Plain text for the public page (gm_story_plain_text rules: <=220, no tags, links or control characters).
-- Templates (WhatsApp) may hold line breaks; never markup or links other than the {קישור} placeholder filled on the device.
CREATE FUNCTION public.gm_r58_validate(p_campaign uuid, p_trigger text, p_tp jsonb, p_action text, p_ap jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
DECLARE c public.campaigns%ROWTYPE; tp jsonb:='{}'::jsonb; ap jsonb:='{}'::jsonb; k text; v_days int[]; v_n int; v_at timestamptz; v_txt text; v_box uuid; v_ok boolean;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 IF p_tp IS NULL OR jsonb_typeof(p_tp)<>'object' OR p_ap IS NULL OR jsonb_typeof(p_ap)<>'object' THEN RAISE EXCEPTION 'Invalid automation' USING errcode='22023'; END IF;
 -- The action must fit the trigger: points and boxes go to ONE participant; messages, drafts, tasks and double hours are campaign-wide.
 IF public.gm_r58_participant_trigger(p_trigger) <> (p_action IN ('grant_bonus','grant_box')) THEN RAISE EXCEPTION 'Invalid automation: action does not fit trigger' USING errcode='22023'; END IF;
 CASE p_trigger
  WHEN 'campaign_start' THEN v_n:=coalesce((p_tp->>'after_minutes')::int,0); IF v_n NOT BETWEEN 0 AND 10080 THEN RAISE EXCEPTION 'Invalid automation: minutes' USING errcode='22023'; END IF; tp:=jsonb_build_object('after_minutes',v_n);
  WHEN 'campaign_end' THEN v_n:=coalesce((p_tp->>'before_minutes')::int,0); IF v_n NOT BETWEEN 0 AND 10080 THEN RAISE EXCEPTION 'Invalid automation: minutes' USING errcode='22023'; END IF; tp:=jsonb_build_object('before_minutes',v_n);
  WHEN 'specific_time' THEN
   BEGIN v_at:=(p_tp->>'at')::timestamptz; EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid automation: time' USING errcode='22023'; END;
   IF v_at IS NULL OR v_at<=clock_timestamp() OR v_at>clock_timestamp()+interval '400 days' THEN RAISE EXCEPTION 'Invalid automation: time' USING errcode='22023'; END IF;
   tp:=jsonb_build_object('at',to_char(v_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  WHEN 'specific_day' THEN
   IF jsonb_typeof(p_tp->'weekdays')<>'array' OR coalesce(p_tp->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'Invalid automation: day' USING errcode='22023'; END IF;
   SELECT array_agg(DISTINCT x::int ORDER BY x::int) INTO v_days FROM jsonb_array_elements_text(p_tp->'weekdays') x;
   IF v_days IS NULL OR cardinality(v_days) NOT BETWEEN 1 AND 7 OR EXISTS(SELECT 1 FROM unnest(v_days) d WHERE d NOT BETWEEN 0 AND 6) THEN RAISE EXCEPTION 'Invalid automation: day' USING errcode='22023'; END IF;
   tp:=jsonb_build_object('weekdays',to_jsonb(v_days),'time',p_tp->>'time');
  WHEN 'goal_reached' THEN v_n:=coalesce((p_tp->>'percent')::int,100);
   IF v_n NOT IN (25,50,75,100) OR c.goal_amount IS NULL OR c.goal_unit IS NULL THEN RAISE EXCEPTION 'Invalid automation: goal' USING errcode='22023'; END IF; tp:=jsonb_build_object('percent',v_n);
  WHEN 'level_reached' THEN v_n:=(p_tp->>'level')::int;
   IF c.levels IS NULL OR v_n IS NULL OR v_n<1 OR v_n>=jsonb_array_length(c.levels) THEN RAISE EXCEPTION 'Invalid automation: level' USING errcode='22023'; END IF; tp:=jsonb_build_object('level',v_n);
  WHEN 'activity_drop' THEN v_n:=coalesce((p_tp->>'percent')::int,50);
   IF v_n NOT BETWEEN 20 AND 90 THEN RAISE EXCEPTION 'Invalid automation: percent' USING errcode='22023'; END IF; tp:=jsonb_build_object('percent',v_n);
  WHEN 'task_completed' THEN
   IF p_tp->>'mission_id' IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM public.missions WHERE id=(p_tp->>'mission_id')::uuid AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Invalid automation: task' USING errcode='22023'; END IF;
    tp:=jsonb_build_object('mission_id',lower(p_tp->>'mission_id'));
   END IF;
  WHEN 'ranking_change' THEN IF NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE campaign_id=p_campaign) THEN RAISE EXCEPTION 'Invalid automation: groups required' USING errcode='22023'; END IF;
  WHEN 'new_record','participant_joined','special_event' THEN NULL;
  ELSE RAISE EXCEPTION 'Invalid automation: trigger' USING errcode='22023';
 END CASE;
 CASE p_action
  WHEN 'open_task' THEN
   IF NOT EXISTS(SELECT 1 FROM public.missions WHERE id=(p_ap->>'mission_id')::uuid AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Invalid automation: task' USING errcode='22023'; END IF;
   ap:=jsonb_build_object('mission_id',lower(p_ap->>'mission_id'));
  WHEN 'show_banner','publish_message' THEN
   v_txt:=btrim(coalesce(p_ap->>'text',''));
   IF NOT public.gm_story_plain_text(v_txt,220) THEN RAISE EXCEPTION 'Invalid automation: text' USING errcode='22023'; END IF;
   ap:=jsonb_build_object('text',v_txt);
   IF p_action='show_banner' THEN v_n:=coalesce((p_ap->>'hours')::int,24); IF v_n NOT BETWEEN 1 AND 72 THEN RAISE EXCEPTION 'Invalid automation: hours' USING errcode='22023'; END IF; ap:=ap||jsonb_build_object('hours',v_n); END IF;
  WHEN 'grant_bonus' THEN v_n:=(p_ap->>'points')::int; IF v_n IS NULL OR v_n NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid automation: points' USING errcode='22023'; END IF; ap:=jsonb_build_object('points',v_n);
  WHEN 'prepare_whatsapp' THEN
   v_txt:=btrim(coalesce(p_ap->>'template',''));
   IF char_length(v_txt)>600 OR v_txt ~ '[<>]' OR v_txt ~* '(https?://|www\.)' OR v_txt ~ '[\x01-\x09\x0B-\x1F\x7F]' THEN RAISE EXCEPTION 'Invalid automation: template' USING errcode='22023'; END IF;
   ap:=jsonb_build_object('template',v_txt);
  WHEN 'prepare_flyer' THEN
   v_txt:=btrim(coalesce(p_ap->>'note',''));
   IF v_txt<>'' AND NOT public.gm_story_plain_text(v_txt,200) THEN RAISE EXCEPTION 'Invalid automation: note' USING errcode='22023'; END IF;
   ap:=jsonb_build_object('note',v_txt);
  WHEN 'prepare_certificates' THEN v_n:=coalesce((p_ap->>'top')::int,10); IF v_n NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid automation: top' USING errcode='22023'; END IF; ap:=jsonb_build_object('top',v_n);
  WHEN 'grant_box' THEN
   -- With the boxes module (R56) the rule names ONE box of this campaign; it is given through R56's own grant function.
   -- Without it the rule is kept as a stub that is skipped (BOX_MODULE_ABSENT) when it fires.
   IF to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL THEN
    BEGIN v_box:=(p_ap->>'box_id')::uuid; EXCEPTION WHEN others THEN v_box:=NULL; END;
    IF v_box IS NULL THEN RAISE EXCEPTION 'Invalid automation: box' USING errcode='22023'; END IF;
    EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.gm_r56_boxes WHERE id=$1 AND campaign_id=$2)' INTO v_ok USING v_box,p_campaign;
    IF NOT v_ok THEN RAISE EXCEPTION 'Invalid automation: box' USING errcode='22023'; END IF;
    ap:=jsonb_build_object('box_id',lower(v_box::text));
   END IF;
  WHEN 'open_challenge','double_hour' THEN NULL;
  ELSE RAISE EXCEPTION 'Invalid automation: action' USING errcode='22023';
 END CASE;
 RETURN jsonb_build_object('trigger_params',tp,'action_params',ap);
END $f$;

-- (Re)build the time-based and watch queue items of one rule. Event items (join/task/level) are never touched here.
CREATE FUNCTION public.gm_r58_schedule(p_rule uuid) RETURNS void
LANGUAGE plpgsql SET search_path TO '' AS $f$
DECLARE ru public.gm_r58_rules%ROWTYPE; c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; v_at timestamptz; v_key text; v_now timestamptz:=clock_timestamp(); tz text; w timestamptz;
BEGIN
 SELECT * INTO ru FROM public.gm_r58_rules WHERE id=p_rule FOR UPDATE;
 UPDATE public.gm_r58_queue SET status='cancelled',updated_at=v_now WHERE rule_id=p_rule AND status='due' AND occurrence_key ~ '^(start|end|at|day|watch):';
 IF ru.id IS NULL OR NOT ru.active OR ru.archived_at IS NOT NULL THEN RETURN; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=ru.campaign_id; tz:=coalesce(nullif(c.timezone,''),'Asia/Jerusalem');
 r:=public.gm_r58_latest_run(c.id);
 IF ru.trigger_kind='campaign_start' AND r.id IS NOT NULL THEN v_at:=r.starts_at+make_interval(mins=>(ru.trigger_params->>'after_minutes')::int); v_key:='start:'||r.id;
 ELSIF ru.trigger_kind='campaign_end' AND r.id IS NOT NULL THEN v_at:=r.ends_at-make_interval(mins=>(ru.trigger_params->>'before_minutes')::int); v_key:='end:'||r.id;
 ELSIF ru.trigger_kind='specific_time' THEN v_at:=(ru.trigger_params->>'at')::timestamptz; v_key:='at:'||(ru.trigger_params->>'at');
 ELSIF ru.trigger_kind='specific_day' AND r.id IS NOT NULL THEN
  w:=public.gm_r58_next_weekly(tz,ARRAY(SELECT jsonb_array_elements_text(ru.trigger_params->'weekdays')::int),ru.trigger_params->>'time',greatest(v_now,r.starts_at)-interval '1 second');
  IF w IS NOT NULL AND w<r.ends_at THEN v_at:=w; v_key:='day:'||to_char((w AT TIME ZONE tz)::date,'YYYY-MM-DD'); END IF;
 ELSIF ru.trigger_kind IN ('goal_reached','new_record','activity_drop','ranking_change') THEN v_at:=v_now; v_key:='watch:'||ru.version;
 END IF;
 -- Never fire in the past by surprise: a time that already passed (more than a minute ago) is not scheduled.
 IF v_key IS NULL OR v_at<v_now-interval '1 minute' THEN RETURN; END IF;
 INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at)
  VALUES(ru.id,ru.campaign_id,v_key,CASE WHEN v_key LIKE 'watch:%' THEN 'watch' ELSE 'fire' END,v_at)
 ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO UPDATE SET status='due',next_due_at=excluded.next_due_at,updated_at=v_now
  WHERE public.gm_r58_queue.status IN ('due','cancelled');
END $f$;

-- ============================================================ automations: owner/manager API
CREATE FUNCTION public.gm_r58_rule_json(ru public.gm_r58_rules) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $f$
 SELECT jsonb_build_object('id',ru.id,'name',ru.name,'trigger',ru.trigger_kind,'trigger_params',ru.trigger_params,'action',ru.action_kind,
  'action_params',ru.action_params,'active',ru.active,'version',ru.version,'fired_count',ru.fired_count,'last_fired_at',ru.last_fired_at,'created_at',ru.created_at)
$f$;

CREATE FUNCTION public.gm_r58_automations(p_actor uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE owner_ boolean; mgr boolean; dh jsonb; c public.campaigns%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 owner_:=public.gm_s42_owner(p_actor,p_campaign); mgr:=owner_ OR public.gm_s45_manage_allowed(p_actor,p_campaign,'missions');
 IF NOT mgr THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT jsonb_build_object('used',coalesce(jsonb_array_length(windows),0),'max',5) INTO dh FROM public.gm_r33_bonus_windows WHERE campaign_id=p_campaign;
 RETURN jsonb_build_object('version',1,'campaign_id',p_campaign,'role',CASE WHEN owner_ THEN 'owner' ELSE 'manager' END,'timezone',coalesce(nullif(c.timezone,''),'Asia/Jerusalem'),
  'rules',(SELECT coalesce(jsonb_agg(public.gm_r58_rule_json(ru) ORDER BY ru.created_at,ru.id),'[]'::jsonb) FROM public.gm_r58_rules ru WHERE ru.campaign_id=p_campaign AND ru.archived_at IS NULL),
  'upcoming',(SELECT coalesce(jsonb_agg(jsonb_build_object('rule_id',q.rule_id,'key',q.occurrence_key,'kind',q.kind,'due_at',q.next_due_at,'attempts',q.attempts) ORDER BY q.next_due_at,q.id),'[]'::jsonb)
    FROM (SELECT * FROM public.gm_r58_queue WHERE campaign_id=p_campaign AND status='due' ORDER BY next_due_at,id LIMIT 60) q),
  'runs',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'rule_id',x.rule_id,'rule_name',x.rule_name,'key',x.occurrence_key,'trigger',x.trigger_kind,'action',x.action_kind,
     'status',x.status,'code',x.code,'detail',x.detail,'via',x.via,'at',x.created_at) ORDER BY x.created_at DESC,x.id),'[]'::jsonb)
    FROM (SELECT * FROM public.gm_r58_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id LIMIT 50) x),
  'drafts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'kind',d.kind,'title',d.title,'body',d.body,'data',d.data,'at',d.created_at) ORDER BY d.created_at DESC,d.id),'[]'::jsonb)
    FROM (SELECT * FROM public.gm_r58_drafts WHERE campaign_id=p_campaign AND dismissed_at IS NULL ORDER BY created_at DESC,id LIMIT 20) d),
  'double_hour',coalesce(dh,jsonb_build_object('used',0,'max',5)),
  'capabilities',jsonb_build_object('grant_box',to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL,'owner_actions',owner_,
     'levels',coalesce(jsonb_array_length(c.levels),0),'goal',c.goal_amount IS NOT NULL AND c.goal_unit IS NOT NULL,'groups',EXISTS(SELECT 1 FROM public.campaign_groups WHERE campaign_id=p_campaign),
     'external_send',false),
  'scheduler',jsonb_build_object('last_tick_at',(SELECT last_tick_at FROM public.gm_r58_scheduler WHERE id=1)),
  'limits',jsonb_build_object('rules',30,'bonus_max',500,'banner_hours_max',72));
END $f$;

-- Save (version 0 = new) / pause / resume / archive. Optimistic lock on version.
CREATE FUNCTION public.gm_r58_rule_save(p_actor uuid, p_campaign uuid, p_op text, p_rule jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.campaigns%ROWTYPE; ru public.gm_r58_rules%ROWTYPE; v jsonb; v_id uuid; v_version int; v_name text; v_trigger text; v_action text;
BEGIN
 IF p_op NOT IN ('save','pause','resume','archive') OR p_rule IS NULL OR jsonb_typeof(p_rule)<>'object' OR octet_length(p_rule::text)>3000 THEN RAISE EXCEPTION 'Invalid automation' USING errcode='22023'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 v_id:=nullif(p_rule->>'id','')::uuid; v_version:=coalesce((p_rule->>'version')::int,0);
 IF v_id IS NOT NULL THEN
  SELECT * INTO ru FROM public.gm_r58_rules WHERE id=v_id AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.gm_r58_can_edit(p_actor,p_campaign,ru.action_kind) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  IF ru.version<>v_version THEN RAISE EXCEPTION 'Automation changed by another editor' USING errcode='40001'; END IF;
 ELSIF p_op<>'save' THEN RAISE EXCEPTION 'Invalid automation' USING errcode='22023';
 END IF;
 IF c.status IN ('CANCELLED') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 IF p_op='save' THEN
  v_trigger:=p_rule->>'trigger'; v_action:=p_rule->>'action'; v_name:=btrim(coalesce(p_rule->>'name',''));
  IF NOT public.gm_r58_can_edit(p_actor,p_campaign,v_action) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 60 OR v_name ~ '[<>[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid automation: name' USING errcode='22023'; END IF;
  v:=public.gm_r58_validate(p_campaign,v_trigger,coalesce(p_rule->'trigger_params','{}'::jsonb),v_action,coalesce(p_rule->'action_params','{}'::jsonb));
  IF v_id IS NULL THEN
   IF (SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=p_campaign AND archived_at IS NULL)>=30 THEN RAISE EXCEPTION 'Automation limit reached' USING errcode='23514'; END IF;
   INSERT INTO public.gm_r58_rules(campaign_id,name,trigger_kind,trigger_params,action_kind,action_params,created_by,updated_by)
    VALUES(p_campaign,v_name,v_trigger,v->'trigger_params',v_action,v->'action_params',p_actor,p_actor) RETURNING * INTO ru;
  ELSE
   UPDATE public.gm_r58_rules SET name=v_name,trigger_kind=v_trigger,trigger_params=v->'trigger_params',action_kind=v_action,action_params=v->'action_params',
    version=version+1,updated_by=p_actor,updated_at=clock_timestamp() WHERE id=v_id RETURNING * INTO ru;
  END IF;
 ELSIF p_op IN ('pause','resume') THEN
  UPDATE public.gm_r58_rules SET active=(p_op='resume'),version=version+1,updated_by=p_actor,updated_at=clock_timestamp() WHERE id=v_id RETURNING * INTO ru;
  IF p_op='pause' THEN UPDATE public.gm_r58_queue SET status='cancelled',updated_at=clock_timestamp() WHERE rule_id=v_id AND status='due'; END IF;
 ELSE
  UPDATE public.gm_r58_rules SET active=false,archived_at=clock_timestamp(),version=version+1,updated_by=p_actor,updated_at=clock_timestamp() WHERE id=v_id RETURNING * INTO ru;
  UPDATE public.gm_r58_queue SET status='cancelled',updated_at=clock_timestamp() WHERE rule_id=v_id AND status='due';
 END IF;
 PERFORM public.gm_r58_schedule(ru.id);
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_actor,'automation.rule.'||p_op,ru.id,jsonb_build_object('trigger',ru.trigger_kind,'action',ru.action_kind,'version',ru.version));
 RETURN public.gm_r58_rule_json(ru);
END $f$;

CREATE FUNCTION public.gm_r58_draft_dismiss(p_actor uuid, p_campaign uuid, p_draft uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 IF NOT public.gm_r58_can_edit(p_actor,p_campaign,'prepare_flyer') THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 UPDATE public.gm_r58_drafts SET dismissed_at=coalesce(dismissed_at,clock_timestamp()) WHERE id=p_draft AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('id',p_draft,'dismissed',true);
END $f$;

-- ============================================================ automations: execution
-- Facts for drafts and placeholders: never a participant name on a public text.
CREATE FUNCTION public.gm_r58_facts(p_campaign uuid, p_run uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $f$
 SELECT jsonb_build_object('campaign',c.name,
  'participants',(SELECT count(*) FROM public.participations WHERE run_id=p_run),
  'approved',(SELECT count(*) FROM public.submissions WHERE run_id=p_run AND campaign_id=p_campaign AND status='APPROVED'),
  'leader',(SELECT cg.name FROM public.campaign_groups cg JOIN (SELECT group_id,sum(amount) s FROM public.gm_effective_score_ledger WHERE run_id=p_run AND group_id IS NOT NULL GROUP BY 1) x
     ON x.group_id=cg.id WHERE cg.campaign_id=p_campaign ORDER BY x.s DESC,cg.name LIMIT 1),
  'goal_percent',CASE WHEN c.goal_amount IS NULL OR c.goal_unit IS NULL THEN NULL ELSE
     floor(100*coalesce((SELECT sum(amount) FROM public.impact_ledger WHERE run_id=p_run AND unit=c.goal_unit),0)/c.goal_amount) END,
  'days_left',(SELECT greatest(0,ceil(extract(epoch FROM r.ends_at-clock_timestamp())/86400))::int FROM public.campaign_runs r WHERE r.id=p_run))
 FROM public.campaigns c WHERE c.id=p_campaign
$f$;

CREATE FUNCTION public.gm_r58_fill(p_text text, p_facts jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
 SELECT replace(replace(replace(replace(replace(replace(p_text,
  '{קמפיין}',coalesce(p_facts->>'campaign','')),'{משתתפים}',coalesce(p_facts->>'participants','0')),'{דיווחים}',coalesce(p_facts->>'approved','0')),
  '{קבוצה_מובילה}',coalesce(p_facts->>'leader','')),'{יעד}',coalesce((p_facts->>'goal_percent')||'%','')),'{ימים}',coalesce(p_facts->>'days_left',''))
$f$;

-- One action. Returns {status: done|skipped, code, detail}. Raises on unexpected failure (the caller records and retries).
CREATE FUNCTION public.gm_r58_act(q public.gm_r58_queue, ru public.gm_r58_rules) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; v_owner uuid; v_now timestamptz:=clock_timestamp(); res jsonb; facts jsonb; v_txt text; anns jsonb; v_end timestamptz;
 v_req uuid:=md5('gm_r58:'||q.id::text)::uuid; m public.missions%ROWTYPE; v_on boolean;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=q.campaign_id;
 SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id=c.organization_id;
 r:=public.gm_r58_latest_run(c.id);
 IF v_owner IS NULL OR NOT public.gm_s46_actor_allowed(v_owner) THEN RETURN jsonb_build_object('status','skipped','code','OWNER_UNAVAILABLE'); END IF;
 IF ru.action_kind IN ('prepare_flyer','prepare_whatsapp','prepare_certificates') THEN
  IF r.id IS NULL THEN RETURN jsonb_build_object('status','skipped','code','NO_RUN'); END IF;
  facts:=public.gm_r58_facts(c.id,r.id);
  IF ru.action_kind='prepare_whatsapp' THEN
   v_txt:=coalesce(nullif(ru.action_params->>'template',''),'עדכון מ{קמפיין}: כבר {משתתפים} משתתפים ו-{דיווחים} מעשים טובים! מצטרפים כאן: {קישור}');
   INSERT INTO public.gm_r58_drafts(campaign_id,rule_id,run_queue_id,kind,title,body,data)
    VALUES(c.id,ru.id,q.id,'whatsapp',left(ru.name,120),left(public.gm_r58_fill(v_txt,facts),2000),jsonb_build_object('facts',facts)) ON CONFLICT (run_queue_id) DO NOTHING;
  ELSIF ru.action_kind='prepare_flyer' THEN
   INSERT INTO public.gm_r58_drafts(campaign_id,rule_id,run_queue_id,kind,title,body,data)
    VALUES(c.id,ru.id,q.id,'flyer',left(ru.name,120),coalesce(nullif(ru.action_params->>'note',''),'פלייר עדכון'),jsonb_build_object('facts',facts)) ON CONFLICT (run_queue_id) DO NOTHING;
  ELSE
   INSERT INTO public.gm_r58_drafts(campaign_id,rule_id,run_queue_id,kind,title,body,data)
   SELECT c.id,ru.id,q.id,'certificates',left(ru.name,120),'תעודות למצטיינים',jsonb_build_object('facts',facts,'people',coalesce(jsonb_agg(jsonb_build_object('alias',z.alias,'group',z.gname,'points',z.pts) ORDER BY z.pts DESC,z.alias),'[]'::jsonb))
   FROM (SELECT p.alias,cg.name gname,sum(x.amount) pts FROM public.gm_effective_score_ledger x JOIN public.participant_profiles p ON p.id=x.profile_id AND p.archived_at IS NULL
     LEFT JOIN public.campaign_groups cg ON cg.id=p.group_id WHERE x.run_id=r.id GROUP BY p.id,p.alias,cg.name HAVING sum(x.amount)>0 ORDER BY 3 DESC,1 LIMIT (ru.action_params->>'top')::int) z
   ON CONFLICT (run_queue_id) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('status','done','code','DRAFT_READY');
 END IF;
 -- Everything else acts on a running campaign only.
 IF c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.id IS NULL OR r.status<>'ACTIVE' OR v_now<r.starts_at OR v_now>=r.ends_at THEN
  RETURN jsonb_build_object('status','skipped','code','CAMPAIGN_NOT_ACTIVE'); END IF;
 CASE ru.action_kind
  WHEN 'grant_bonus' THEN
   -- Derived points (R56 registry): the bonus counts for the score, never for a box or automation trigger (no chain).
   INSERT INTO public.gm_r56_derived_requests(run_id,request_id,source) VALUES(r.id,v_req,'automation') ON CONFLICT DO NOTHING;
   res:=public.gm_adjust_score(v_owner,c.id,r.id,q.subject_profile,v_req,(ru.action_params->>'points')::bigint,left('אוטומציה: '||ru.name,300));
   RETURN jsonb_build_object('status','done','code',CASE WHEN (res->>'already_applied')::boolean THEN 'ALREADY_APPLIED' ELSE 'BONUS_GRANTED' END,
    'detail',jsonb_build_object('points',(ru.action_params->>'points')::int));
  WHEN 'grant_box' THEN
   IF to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NULL THEN RETURN jsonb_build_object('status','skipped','code','BOX_MODULE_ABSENT'); END IF;
   IF ru.action_params->>'box_id' IS NULL THEN RETURN jsonb_build_object('status','skipped','code','BOX_NOT_SET'); END IF;
   -- The canonical grant path (R56: caller scope, run, idempotent per request id = this occurrence, stock/codes/limits, points through
   -- gm_adjust_score inside gm_r56_grant_core). A box that cannot be given now (inactive, limit, stock, codes) is a final skip.
   BEGIN
    EXECUTE 'SELECT public.gm_r56_box_grant($1,$2,$3,$4,$5)' INTO res USING v_owner,c.id,(ru.action_params->>'box_id')::uuid,q.subject_profile,v_req;
   EXCEPTION WHEN SQLSTATE 'P2601' THEN RETURN jsonb_build_object('status','skipped','code','BOX_UNAVAILABLE'); END;
   RETURN jsonb_build_object('status','done','code',CASE WHEN (res->>'replayed')::boolean THEN 'ALREADY_APPLIED' ELSE 'BOX_GRANTED' END,
    'detail',jsonb_build_object('grant_id',res->>'grant_id'));
  WHEN 'double_hour' THEN
   res:=public.gm_r49_double_hour(v_owner,c.id,'start');
   RETURN jsonb_build_object('status','done','code','DOUBLE_HOUR_STARTED','detail',jsonb_build_object('window',res->'window','used',res->'used','max',res->'max'));
  WHEN 'open_challenge' THEN
   res:=public.gm_r54_set_daily_challenge(v_owner,c.id,true);
   RETURN jsonb_build_object('status','done','code',CASE WHEN (res->>'changed')::boolean THEN 'CHALLENGE_OPENED' ELSE 'ALREADY_OPEN' END);
  WHEN 'open_task' THEN
   SELECT * INTO m FROM public.missions WHERE id=(ru.action_params->>'mission_id')::uuid AND campaign_id=c.id FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('status','skipped','code','TASK_MISSING'); END IF;
   IF m.is_active AND (m.scheduled_from IS NULL OR m.scheduled_from<=v_now) THEN RETURN jsonb_build_object('status','done','code','ALREADY_OPEN'); END IF;
   UPDATE public.missions SET is_active=true,scheduled_from=CASE WHEN scheduled_from>v_now THEN v_now ELSE scheduled_from END,version=version+1 WHERE id=m.id;
   INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
    VALUES(c.organization_id,c.id,v_owner,'mission.opened',m.id,jsonb_build_object('by','automation','rule_id',ru.id));
   UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=v_now WHERE campaign_id=c.id;
   RETURN jsonb_build_object('status','done','code','TASK_OPENED');
  WHEN 'show_banner','publish_message' THEN
   facts:=public.gm_r58_facts(c.id,r.id);
   v_txt:=public.gm_r58_fill(ru.action_params->>'text',facts);
   IF NOT public.gm_story_plain_text(v_txt,220) THEN RETURN jsonb_build_object('status','skipped','code','TEXT_INVALID'); END IF;
   v_end:=CASE WHEN ru.action_kind='show_banner' THEN least(v_now+make_interval(hours=>(ru.action_params->>'hours')::int),v_now+interval '31 days')
               ELSE least(greatest(r.ends_at,v_now+interval '1 hour'),v_now+interval '31 days') END;
   -- Keep the newest announcements that are still running; at most 4 (the story limit). The new one is always kept.
   SELECT coalesce(jsonb_agg(x ORDER BY x->>'starts_at'),'[]'::jsonb) INTO anns FROM (
    SELECT x FROM jsonb_array_elements(coalesce((SELECT announcements FROM public.gm_campaign_story WHERE campaign_id=c.id),'[]'::jsonb)) x
    WHERE (x->>'ends_at')::timestamptz>v_now ORDER BY x->>'starts_at' DESC LIMIT 3) y(x);
   anns:=anns||jsonb_build_array(jsonb_build_object('text',v_txt,'starts_at',to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
     'ends_at',to_char(v_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
   PERFORM public.gm_set_campaign_story(v_owner,c.id,jsonb_build_object('announcements',anns));
   SELECT coalesce((public.gm_effective_campaign_modules(c.id)->>'campaign_notifications')::boolean,false) INTO v_on;
   RETURN jsonb_build_object('status','done','code',CASE WHEN v_on THEN 'MESSAGE_PUBLISHED' ELSE 'MESSAGE_SAVED_HIDDEN' END,'detail',jsonb_build_object('ends_at',v_end,'visible',v_on));
  ELSE RETURN jsonb_build_object('status','skipped','code','UNKNOWN_ACTION');
 END CASE;
END $f$;

-- Watch items: evaluate one campaign condition, enqueue a fire item when met, return the next check time (NULL = finished).
CREATE FUNCTION public.gm_r58_watch(q public.gm_r58_queue, ru public.gm_r58_rules) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; tz text; v_now timestamptz:=clock_timestamp(); v_key text; st jsonb:=q.state;
 v_prog numeric; v_today date; v_cnt bigint; v_best bigint; v_last bigint; v_prev numeric; v_leader uuid; v_next timestamptz;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=q.campaign_id; tz:=coalesce(nullif(c.timezone,''),'Asia/Jerusalem');
 r:=public.gm_r58_latest_run(c.id);
 IF c.status IN ('ENDED','CANCELLED','TRIAL_ENDED') OR (r.id IS NOT NULL AND r.ends_at<v_now) THEN RETURN jsonb_build_object('next',NULL,'code','CAMPAIGN_OVER'); END IF;
 IF c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.id IS NULL OR r.starts_at>v_now THEN RETURN jsonb_build_object('next',v_now+interval '30 minutes','state',st); END IF;
 CASE ru.trigger_kind
  WHEN 'goal_reached' THEN
   SELECT coalesce(sum(amount),0) INTO v_prog FROM public.impact_ledger WHERE run_id=r.id AND unit=c.goal_unit;
   IF c.goal_amount IS NOT NULL AND v_prog*100>=c.goal_amount*(ru.trigger_params->>'percent')::int THEN v_key:='goal:'||(ru.trigger_params->>'percent'); v_next:=NULL;
   ELSE v_next:=v_now+interval '5 minutes'; END IF;
  WHEN 'new_record' THEN
   v_today:=(v_now AT TIME ZONE tz)::date;
   IF (st->>'best_for') IS DISTINCT FROM v_today::text THEN
    SELECT coalesce(max(n),0) INTO v_best FROM (SELECT count(*) n FROM public.submissions WHERE run_id=r.id AND status<>'REJECTED'
      AND created_at<(v_today::timestamp AT TIME ZONE tz) GROUP BY (created_at AT TIME ZONE tz)::date) z;
    st:=st||jsonb_build_object('best_for',v_today::text,'best',v_best);
   END IF;
   SELECT count(*) INTO v_cnt FROM public.submissions WHERE run_id=r.id AND status<>'REJECTED' AND created_at>=(v_today::timestamp AT TIME ZONE tz);
   IF v_cnt>=5 AND v_cnt>(st->>'best')::bigint THEN v_key:='record:'||v_today; END IF;
   v_next:=v_now+interval '15 minutes';
  WHEN 'activity_drop' THEN
   -- Checked once a day at 20:00 campaign time, after 4 full days of the campaign.
   IF (st->>'checked') IS NOT NULL AND r.starts_at<=v_now-interval '96 hours' THEN
    SELECT count(*) FILTER (WHERE created_at>=v_now-interval '24 hours'),count(*) FILTER (WHERE created_at<v_now-interval '24 hours')/3.0 INTO v_last,v_prev
    FROM public.submissions WHERE run_id=r.id AND status<>'REJECTED' AND created_at>=v_now-interval '96 hours';
    IF v_prev>=5 AND v_last<v_prev*(100-(ru.trigger_params->>'percent')::int)/100.0 THEN v_key:='drop:'||(v_now AT TIME ZONE tz)::date; END IF;
   END IF;
   st:=st||jsonb_build_object('checked',true);
   v_next:=public.gm_r58_next_weekly(tz,ARRAY[0,1,2,3,4,5,6],'20:00',v_now);
  WHEN 'ranking_change' THEN
   SELECT CASE WHEN z.s1>0 AND (z.s2 IS NULL OR z.s2<z.s1) THEN z.g1 END INTO v_leader FROM (
    SELECT (array_agg(group_id ORDER BY s DESC,group_id))[1] g1,(array_agg(s ORDER BY s DESC,group_id))[1] s1,(array_agg(s ORDER BY s DESC,group_id))[2] s2
    FROM (SELECT group_id,sum(amount) s FROM public.gm_effective_score_ledger WHERE run_id=r.id AND group_id IS NOT NULL GROUP BY 1) y) z;
   IF v_leader IS NOT NULL AND (st->>'leader') IS NOT NULL AND (st->>'leader')::uuid<>v_leader THEN
    v_key:='leader:'||(coalesce((st->>'changes')::int,0)+1); st:=st||jsonb_build_object('changes',coalesce((st->>'changes')::int,0)+1);
   END IF;
   IF v_leader IS NOT NULL THEN st:=st||jsonb_build_object('leader',v_leader); END IF;
   v_next:=v_now+interval '10 minutes';
  ELSE RETURN jsonb_build_object('next',NULL,'code','NOT_A_WATCH');
 END CASE;
 IF v_key IS NOT NULL THEN
  INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at) VALUES(ru.id,c.id,v_key,'fire',v_now)
  ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO NOTHING;
 END IF;
 RETURN jsonb_build_object('next',v_next,'state',st,'fired',v_key);
END $f$;

-- Process ONE queue item that the caller has locked. Exactly-once: only a 'due' item runs; the status change commits with the action.
CREATE FUNCTION public.gm_r58_process(p_queue uuid, p_via text) RETURNS text
LANGUAGE plpgsql SET search_path TO '' AS $f$
DECLARE q public.gm_r58_queue%ROWTYPE; ru public.gm_r58_rules%ROWTYPE; res jsonb; w jsonb; v_status text; v_code text; v_state text; v_msg text;
 c public.campaigns%ROWTYPE; v_next timestamptz; tz text; r public.campaign_runs%ROWTYPE; v_now timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO q FROM public.gm_r58_queue WHERE id=p_queue FOR UPDATE;
 IF NOT FOUND OR q.status<>'due' THEN RETURN 'noop'; END IF;
 SELECT * INTO ru FROM public.gm_r58_rules WHERE id=q.rule_id;
 IF NOT ru.active OR ru.archived_at IS NOT NULL THEN
  UPDATE public.gm_r58_queue SET status='cancelled',updated_at=v_now WHERE id=q.id; RETURN 'cancelled'; END IF;
 IF q.kind='watch' THEN
  BEGIN
   w:=public.gm_r58_watch(q,ru);
   IF w->>'next' IS NULL THEN UPDATE public.gm_r58_queue SET status='done',done_at=v_now,last_code=left(coalesce(w->>'code','DONE'),60),updated_at=v_now WHERE id=q.id;
   ELSE UPDATE public.gm_r58_queue SET next_due_at=(w->>'next')::timestamptz,state=coalesce(w->'state',state),updated_at=v_now WHERE id=q.id; END IF;
   RETURN 'watched';
  EXCEPTION WHEN OTHERS THEN
   GET STACKED DIAGNOSTICS v_state=RETURNED_SQLSTATE,v_msg=MESSAGE_TEXT;
   -- attempts counts watch failures over the item's life; after 10 the watch stops (and stays visible as failed).
   UPDATE public.gm_r58_queue SET next_due_at=v_now+interval '15 minutes',last_code='WATCH_FAILED',updated_at=v_now,
    status=CASE WHEN attempts+1>=10 THEN 'failed' ELSE 'due' END WHERE id=q.id;
   INSERT INTO public.gm_r58_runs(queue_id,rule_id,campaign_id,rule_name,occurrence_key,attempt,trigger_kind,action_kind,via,status,code,error_state,error_message)
    VALUES(q.id,ru.id,q.campaign_id,ru.name,q.occurrence_key,least(q.attempts+1,10),ru.trigger_kind,ru.action_kind,p_via,'failed','WATCH_FAILED',v_state,left(v_msg,300))
    ON CONFLICT ON CONSTRAINT gm_r58_runs_once DO NOTHING;
   UPDATE public.gm_r58_queue SET attempts=least(attempts+1,10) WHERE id=q.id;
   RETURN 'failed';
  END;
 END IF;
 BEGIN
  res:=public.gm_r58_act(q,ru);
  v_status:=res->>'status'; v_code:=res->>'code';
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state=RETURNED_SQLSTATE,v_msg=MESSAGE_TEXT;
  -- A business rule said no (limit, overlap, not allowed, invalid): final, never retried. Anything else: retried up to 3 times.
  IF v_state IN ('23514','23505','22023','42501','P2302','P2103','40001') THEN
   v_status:='skipped'; v_code:=CASE v_state WHEN '23505' THEN 'CONFLICT' WHEN '42501' THEN 'NOT_ALLOWED' WHEN '22023' THEN 'INVALID' WHEN 'P2302' THEN 'LOCKED' WHEN '40001' THEN 'CONFLICT' ELSE 'REFUSED' END;
  ELSE v_status:='failed'; v_code:='ACTION_FAILED'; END IF;
  res:=jsonb_build_object('detail',jsonb_build_object('reason',CASE WHEN v_status='skipped' THEN left(v_msg,120) END));
 END;
 INSERT INTO public.gm_r58_runs(queue_id,rule_id,campaign_id,rule_name,occurrence_key,attempt,trigger_kind,action_kind,via,status,code,detail,error_state,error_message)
  VALUES(q.id,ru.id,q.campaign_id,ru.name,q.occurrence_key,least(q.attempts+1,10),ru.trigger_kind,ru.action_kind,p_via,v_status,left(v_code,60),
   jsonb_strip_nulls(coalesce(res->'detail','{}'::jsonb)),CASE WHEN v_status<>'done' THEN v_state END,CASE WHEN v_status='failed' THEN left(v_msg,300) END);
 SELECT * INTO c FROM public.campaigns WHERE id=q.campaign_id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,NULL,'automation.run',ru.id,jsonb_build_object('status',v_status,'code',v_code,'action',ru.action_kind,'key',q.occurrence_key,'via',p_via));
 IF v_status='failed' AND q.attempts+1<3 THEN
  UPDATE public.gm_r58_queue SET attempts=attempts+1,next_due_at=v_now+make_interval(mins=>5*(q.attempts+1)),last_code=v_code,updated_at=v_now WHERE id=q.id;
 ELSE
  UPDATE public.gm_r58_queue SET status=v_status,attempts=attempts+1,last_code=v_code,done_at=v_now,updated_at=v_now WHERE id=q.id;
 END IF;
 IF v_status='done' THEN UPDATE public.gm_r58_rules SET fired_count=fired_count+1,last_fired_at=v_now WHERE id=ru.id; END IF;
 -- A weekly rule books its next occurrence once this one is settled (done, skipped or finally failed).
 IF ru.trigger_kind='specific_day' AND q.occurrence_key LIKE 'day:%' AND NOT (v_status='failed' AND q.attempts+1<3) THEN
  tz:=coalesce(nullif(c.timezone,''),'Asia/Jerusalem'); r:=public.gm_r58_latest_run(c.id);
  v_next:=public.gm_r58_next_weekly(tz,ARRAY(SELECT jsonb_array_elements_text(ru.trigger_params->'weekdays')::int),ru.trigger_params->>'time',
   greatest(q.next_due_at,v_now,((substring(q.occurrence_key FROM 5)::date+1)::timestamp AT TIME ZONE tz)-interval '1 second'));
  IF v_next IS NOT NULL AND r.id IS NOT NULL AND v_next<r.ends_at THEN
   INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at) VALUES(ru.id,c.id,'day:'||to_char((v_next AT TIME ZONE tz)::date,'YYYY-MM-DD'),'fire',v_next)
   ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO NOTHING;
  END IF;
 END IF;
 RETURN v_status;
END $f$;

-- THE tick: one global, bounded call. Two ticks at once never run the same item (SKIP LOCKED + status check + UNIQUE key).
CREATE FUNCTION public.gm_r58_tick(p_limit integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_lim int:=least(greatest(coalesce(p_limit,30),1),200); q record; v text; n_done int:=0; n_skip int:=0; n_fail int:=0; n_watch int:=0; n int:=0; out jsonb;
BEGIN
 FOR q IN SELECT id FROM public.gm_r58_queue WHERE status='due' AND next_due_at<=clock_timestamp() ORDER BY next_due_at,id LIMIT v_lim FOR UPDATE SKIP LOCKED LOOP
  BEGIN
   v:=public.gm_r58_process(q.id,'tick');
  EXCEPTION WHEN OTHERS THEN
   -- A broken item never blocks the others: it is parked as failed (visible to the platform admin).
   UPDATE public.gm_r58_queue SET status='failed',last_code='PROCESS_ERROR',attempts=least(attempts+1,10),updated_at=clock_timestamp() WHERE id=q.id;
   v:='failed';
  END;
  n:=n+1;
  IF v='done' THEN n_done:=n_done+1; ELSIF v='skipped' THEN n_skip:=n_skip+1; ELSIF v='failed' THEN n_fail:=n_fail+1; ELSIF v='watched' THEN n_watch:=n_watch+1; END IF;
 END LOOP;
 -- Campaign-wide and group goal boxes reached since the last tick are given to everyone in their scope (R56, bounded, idempotent).
 out:=jsonb_build_object('processed',n,'done',n_done,'skipped',n_skip,'failed',n_fail,'watched',n_watch,'at',clock_timestamp(),
  'box_goals',public.gm_r56_goal_fanout(200,NULL));
 INSERT INTO public.gm_r58_scheduler(id,last_tick_at,last_result) VALUES(1,clock_timestamp(),out)
 ON CONFLICT (id) DO UPDATE SET last_tick_at=excluded.last_tick_at,last_result=excluded.last_result;
 RETURN out;
END $f$;

-- Owner/manager "run now" for one campaign (works without the scheduler; same exactly-once path, bounded to 20 items).
CREATE FUNCTION public.gm_r58_run_due(p_actor uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE q record; v text; n int:=0; n_done int:=0;
BEGIN
 IF NOT public.gm_r58_can_edit(p_actor,p_campaign,'prepare_flyer') THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 FOR q IN SELECT id FROM public.gm_r58_queue WHERE campaign_id=p_campaign AND status='due' AND next_due_at<=clock_timestamp() ORDER BY next_due_at,id LIMIT 20 FOR UPDATE SKIP LOCKED LOOP
  v:=public.gm_r58_process(q.id,'manual'); n:=n+1; IF v='done' THEN n_done:=n_done+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('processed',n,'done',n_done,'box_goals',public.gm_r56_goal_fanout(200,p_campaign));
END $f$;

-- Special event: the manager presses "now". p_request makes a retry the same occurrence (exactly-once).
CREATE FUNCTION public.gm_r58_fire_manual(p_actor uuid, p_campaign uuid, p_rule uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE ru public.gm_r58_rules%ROWTYPE; v_q uuid; v text; x public.gm_r58_runs%ROWTYPE;
BEGIN
 IF p_request IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT * INTO ru FROM public.gm_r58_rules WHERE id=p_rule AND campaign_id=p_campaign AND archived_at IS NULL;
 IF NOT FOUND OR NOT public.gm_r58_can_edit(p_actor,p_campaign,ru.action_kind) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF ru.trigger_kind<>'special_event' OR NOT ru.active THEN RAISE EXCEPTION 'Automation is not a manual event' USING errcode='22023'; END IF;
 INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at) VALUES(ru.id,p_campaign,'manual:'||p_request,'fire',clock_timestamp())
 ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO NOTHING RETURNING id INTO v_q;
 IF v_q IS NULL THEN SELECT id INTO v_q FROM public.gm_r58_queue WHERE rule_id=ru.id AND occurrence_key='manual:'||p_request; END IF;
 v:=public.gm_r58_process(v_q,'manual');
 SELECT * INTO x FROM public.gm_r58_runs WHERE queue_id=v_q ORDER BY attempt DESC LIMIT 1;
 RETURN jsonb_build_object('rule_id',ru.id,'status',coalesce(x.status,'due'),'code',x.code,'replayed',v='noop');
END $f$;

-- Platform admin (operator, S46): recent failures across all campaigns, bounded.
CREATE FUNCTION public.gm_r58_platform_failures(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 RETURN jsonb_build_object('scheduler',(SELECT jsonb_build_object('last_tick_at',last_tick_at,'last_result',last_result) FROM public.gm_r58_scheduler WHERE id=1),
  'failures',(SELECT coalesce(jsonb_agg(jsonb_build_object('campaign_id',x.campaign_id,'rule_name',x.rule_name,'action',x.action_kind,'code',x.code,
    'state',x.error_state,'message',x.error_message,'attempt',x.attempt,'at',x.created_at) ORDER BY x.created_at DESC),'[]'::jsonb)
   FROM (SELECT * FROM public.gm_r58_runs WHERE status='failed' ORDER BY created_at DESC LIMIT 100) x),
  'due_backlog',(SELECT count(*) FROM public.gm_r58_queue WHERE status='due' AND next_due_at<clock_timestamp()-interval '10 minutes'));
END $f$;

-- ============================================================ inline event checks (cheap: one partial-index probe)
CREATE FUNCTION public.gm_r58_on_join() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r58_rules WHERE campaign_id=NEW.campaign_id AND active AND archived_at IS NULL AND trigger_kind='participant_joined') THEN RETURN NULL; END IF;
 INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at,subject_profile)
 SELECT ru.id,NEW.campaign_id,'join:'||NEW.profile_id,'fire',clock_timestamp(),NEW.profile_id FROM public.gm_r58_rules ru
 WHERE ru.campaign_id=NEW.campaign_id AND ru.active AND ru.archived_at IS NULL AND ru.trigger_kind='participant_joined'
 ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO NOTHING;
 RETURN NULL;
END $f$;

CREATE FUNCTION public.gm_r58_on_points() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_delta bigint; v_after bigint; v_mission uuid; lv jsonb; ru record; v_at bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r58_rules WHERE campaign_id=NEW.campaign_id AND active AND archived_at IS NULL AND trigger_kind IN ('task_completed','level_reached')) THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='score_ledger' THEN
  v_delta:=NEW.amount;
  SELECT mission_id INTO v_mission FROM public.submissions WHERE id=NEW.submission_id;
  INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at,subject_profile)
  SELECT x.id,NEW.campaign_id,'task:'||NEW.profile_id,'fire',clock_timestamp(),NEW.profile_id FROM public.gm_r58_rules x
  WHERE x.campaign_id=NEW.campaign_id AND x.active AND x.archived_at IS NULL AND x.trigger_kind='task_completed'
    AND (x.trigger_params->>'mission_id' IS NULL OR (x.trigger_params->>'mission_id')::uuid=v_mission)
  ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO NOTHING;
 ELSE
  v_delta:=NEW.delta;
  -- Box and automation payouts are derived points: they never reach a level for an automation (review P2-R1-02).
  IF EXISTS(SELECT 1 FROM public.gm_r56_derived_requests d WHERE d.run_id=NEW.run_id AND d.request_id=NEW.request_id) THEN RETURN NULL; END IF;
 END IF;
 IF v_delta<=0 OR NOT EXISTS(SELECT 1 FROM public.gm_r58_rules WHERE campaign_id=NEW.campaign_id AND active AND archived_at IS NULL AND trigger_kind='level_reached') THEN RETURN NULL; END IF;
 SELECT levels INTO lv FROM public.campaigns WHERE id=NEW.campaign_id;
 -- The shared level definition: R56 trigger points against the R46 ladder (gm_r56_level_at), the same one boxes use.
 v_after:=public.gm_r56_trigger_points(NEW.run_id,NEW.profile_id);
 FOR ru IN SELECT id,(trigger_params->>'level')::int AS lvl FROM public.gm_r58_rules WHERE campaign_id=NEW.campaign_id AND active AND archived_at IS NULL AND trigger_kind='level_reached' LOOP
  v_at:=public.gm_r56_level_at(lv,ru.lvl);
  IF v_at IS NOT NULL AND v_after>=v_at AND v_after-v_delta<v_at THEN
   INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at,subject_profile)
   VALUES(ru.id,NEW.campaign_id,'level:'||NEW.profile_id,'fire',clock_timestamp(),NEW.profile_id) ON CONFLICT ON CONSTRAINT gm_r58_queue_once DO NOTHING;
  END IF;
 END LOOP;
 RETURN NULL;
END $f$;

CREATE FUNCTION public.gm_r58_on_run() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE x record;
BEGIN
 FOR x IN SELECT id FROM public.gm_r58_rules WHERE campaign_id=NEW.campaign_id AND active AND archived_at IS NULL AND trigger_kind IN ('campaign_start','campaign_end','specific_day') LOOP
  PERFORM public.gm_r58_schedule(x.id);
 END LOOP;
 RETURN NULL;
END $f$;

CREATE TRIGGER gm_r58_join_after_insert AFTER INSERT ON public.participations FOR EACH ROW EXECUTE FUNCTION public.gm_r58_on_join();
CREATE TRIGGER gm_r58_points_after_insert AFTER INSERT ON public.score_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_r58_on_points();
CREATE TRIGGER gm_r58_adjust_after_insert AFTER INSERT ON public.gm_score_adjustments FOR EACH ROW EXECUTE FUNCTION public.gm_r58_on_points();
CREATE TRIGGER gm_r58_run_after_change AFTER INSERT OR UPDATE OF starts_at,ends_at,status ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r58_on_run();

-- ============================================================ privileges: service role only (the Edge passes the verified user id)
DO $acl$ DECLARE f regprocedure; BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r58\_%' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f);
 END LOOP;
 -- Internal pieces are not API: only the definer functions above call them.
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN
   ('gm_r58_act','gm_r58_watch','gm_r58_process','gm_r58_schedule','gm_r58_on_join','gm_r58_on_points','gm_r58_on_run','gm_r58_transfer_blocker') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM service_role',f);
 END LOOP;
END $acl$;

DO $verify$ BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'gm\_r58\_%')<30
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r58\_%'
     AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE')))
  OR EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname LIKE 'gm\_r58\_%' AND c.relkind='r'
     AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT') OR has_table_privilege('authenticated',c.oid,'SELECT')))
  OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='gm_r58_queue_once')
  OR (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'gm\_r58\_%')<>4
  -- No external sending anywhere in R58 (no pg_net / http).
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r58\_%' AND p.prosrc ~* '(net\.http_|http_post|http_get|pg_net|dblink)') THEN
  RAISE EXCEPTION 'R58 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
