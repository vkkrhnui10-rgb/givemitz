-- R67 candidate: CITY CAMPAIGNS (מבצע עירוני). NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (worker "city", phase 2). Needs R58 (org view), R63 (schools), S42/S46 (staff, suspensions). Redefines NO
-- existing function: only new gm_r67_* tables, functions and AFTER triggers, so the drift guard checks presence/absence of objects.
--
-- What it is: a city organiser owns an umbrella "city campaign" (gm_r67_cities). Member UNITS are ordinary GiveMitz campaigns of
-- OTHER owners (a school, a youth-movement branch). Each unit keeps its own campaign, staff, data and privacy.
--  * Modes: schools (competition between schools), movements (between youth movements / branches), open (open competition between
--    all units of any kind), city_goal (whole-city shared effort toward one goal, no ranking at all).
--  * Joining = two steps, audited, revocable: (1) the city creates an invite (a one-time secret made in the organiser's browser;
--    only its sha-256 is stored); (2) the OWNER of a campaign opens it signed in, picks their campaign and gives explicit consent
--    to a versioned consent text. A one-use invite activates the unit at consent; a multi-use code needs the city's approval too.
--    The unit owner can leave at any time (aggregation stops at once: its counters and pending deltas are deleted); the city can
--    remove a unit. Every step writes audit_events (the city's organisation, and the unit's organisation + campaign).
--  * Isolation: the city sees ONLY per-unit aggregates (participants, approved reports, points, impact in the city's unit, declared
--    population). No function here returns a name, alias, group, report text or profile id of a unit; the organiser gets no staff
--    role and no other read path into the unit (tested).
--  * Fair comparison: the organiser picks the metric (approved reports by default: every unit sets its own task points, so raw
--    points are not comparable) and a normalisation: none | per_participant (only units with >= min_participants are ranked) |
--    per_capita (per person of the population the unit owner declared at consent). Both are published with the board.
--  * Counting window: points, approved reports and impact count only inside [starts_at, ends_at) of the city, across every run of
--    the unit campaign; participants = participations of the unit's CURRENT run (same definition as gm_r58_run_totals).
--
-- Scale and cost (50-200 units, tens of thousands of participants), no platform scans, no realtime:
--  * Writers append one row to gm_r67_deltas (insert-only, no hot row, no lock) ONLY for campaigns that are active members: one
--    index probe on gm_r67_members (partial unique index) per canonical event, nothing else for every other campaign.
--  * gm_r67_fold(city) folds the deltas of the city's members into gm_r67_counters (one row per unit) under row locks taken in a
--    fixed order. A unit flagged needs_reconcile (joined, new run, archived profile, impact unit changed) or not reconciled for
--    30 minutes is recounted from its own run-scoped indexes in ONE statement that also deletes the deltas it covers (same
--    snapshot: exact, no double count), at most 5 units per fold: the counters heal themselves.
--  * One city snapshot JSON is published through the existing scheduled snapshot-publisher (CDN bucket, throttled: at most every
--    90 seconds when something changed, a 15-minute heartbeat while running, nothing for an idle ended city). No per-viewer reads.
--  * A small public badge object per unit campaign (city name + public slug) is queued and published by the same job.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r58_org_goals') IS NULL OR to_regclass('public.gm_r63_marks') IS NULL OR to_regclass('public.audit_events') IS NULL
  OR to_regclass('public.gm_score_adjustments') IS NULL OR to_regclass('public.impact_ledger') IS NULL
  OR to_regprocedure('public.gm_s42_owner(uuid,uuid)') IS NULL OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL
  OR to_regprocedure('public.gm_r58_run_totals(uuid,uuid,uuid)') IS NULL THEN
  RAISE EXCEPTION 'R67_VERSION_DRIFT: R58/R63/S42/S46 not applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r67_cities') IS NOT NULL OR to_regclass('public.gm_r67_members') IS NOT NULL OR to_regclass('public.gm_r67_deltas') IS NOT NULL
  OR to_regprocedure('public.gm_r67_city_admin(uuid,text,jsonb)') IS NOT NULL THEN
  RAISE EXCEPTION 'R67_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

-- ============================================================ tables (private: RLS on, no grant to API roles; SECURITY DEFINER only)
CREATE TABLE public.gm_r67_cities(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL,
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 slug text NOT NULL UNIQUE CHECK(slug ~ '^city-[a-z0-9]{10}$'),
 name text NOT NULL CHECK(char_length(name) BETWEEN 3 AND 80),
 city_name text NOT NULL CHECK(char_length(city_name) BETWEEN 2 AND 40),
 mode text NOT NULL CHECK(mode IN ('schools','movements','open','city_goal')),
 metric text NOT NULL DEFAULT 'approved' CHECK(metric IN ('approved','points','impact')),
 impact_unit text CHECK(impact_unit IS NULL OR char_length(impact_unit) BETWEEN 1 AND 40),
 normalization text NOT NULL DEFAULT 'per_participant' CHECK(normalization IN ('none','per_participant','per_capita')),
 min_participants integer NOT NULL DEFAULT 5 CHECK(min_participants BETWEEN 1 AND 500),
 goal_amount numeric CHECK(goal_amount IS NULL OR (goal_amount>0 AND goal_amount<=1e12)),
 description text NOT NULL DEFAULT '' CHECK(char_length(description)<=400),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','LIVE','ENDED')),
 version integer NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 1000000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(ends_at>starts_at AND ends_at<=starts_at+interval '366 days'),
 CHECK((metric='impact')=(impact_unit IS NOT NULL)),
 CHECK(mode<>'city_goal' OR goal_amount IS NOT NULL));
CREATE INDEX gm_r67_cities_owner_idx ON public.gm_r67_cities(owner_id,created_at DESC);

CREATE TABLE public.gm_r67_invites(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 city_id uuid NOT NULL REFERENCES public.gm_r67_cities(id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 label text NOT NULL CHECK(char_length(label) BETWEEN 1 AND 60),
 kind text NOT NULL CHECK(kind IN ('school','movement','other')),
 max_uses integer NOT NULL DEFAULT 1 CHECK(max_uses BETWEEN 1 AND 200),
 uses integer NOT NULL DEFAULT 0 CHECK(uses>=0),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(uses<=max_uses));
CREATE INDEX gm_r67_invites_city_idx ON public.gm_r67_invites(city_id,created_at DESC);

CREATE TABLE public.gm_r67_members(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 city_id uuid NOT NULL REFERENCES public.gm_r67_cities(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 invite_id uuid REFERENCES public.gm_r67_invites(id) ON DELETE SET NULL,
 kind text NOT NULL CHECK(kind IN ('school','movement','other')),
 display_name text NOT NULL CHECK(char_length(display_name) BETWEEN 2 AND 60),
 population integer CHECK(population IS NULL OR population BETWEEN 1 AND 200000),
 status text NOT NULL CHECK(status IN ('requested','active','declined','left','removed')),
 consent_version text NOT NULL CHECK(consent_version='city-consent-v1'),
 consented_by uuid NOT NULL,
 consented_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 activated_at timestamptz,
 run_id uuid,
 ended_at timestamptz,
 ended_by uuid,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
-- One open membership per campaign (requested or active). The probe of every canonical event reads this partial index.
CREATE UNIQUE INDEX gm_r67_members_campaign_open ON public.gm_r67_members(campaign_id) WHERE status IN ('requested','active');
CREATE INDEX gm_r67_members_city_idx ON public.gm_r67_members(city_id,status);

CREATE TABLE public.gm_r67_counters(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 city_id uuid NOT NULL REFERENCES public.gm_r67_cities(id) ON DELETE CASCADE,
 participants integer NOT NULL DEFAULT 0,
 points bigint NOT NULL DEFAULT 0,
 approved integer NOT NULL DEFAULT 0,
 impact numeric NOT NULL DEFAULT 0,
 needs_reconcile boolean NOT NULL DEFAULT true,
 reconciled_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX gm_r67_counters_city_idx ON public.gm_r67_counters(city_id);

-- Insert-only change log of member campaigns (no hot row on the approval path). Folded and deleted by gm_r67_fold.
CREATE TABLE public.gm_r67_deltas(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 campaign_id uuid NOT NULL,
 d_participants integer NOT NULL DEFAULT 0,
 d_points bigint NOT NULL DEFAULT 0,
 d_approved integer NOT NULL DEFAULT 0,
 d_impact numeric NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX gm_r67_deltas_campaign_idx ON public.gm_r67_deltas(campaign_id);

CREATE TABLE public.gm_r67_messages(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 city_id uuid NOT NULL REFERENCES public.gm_r67_cities(id) ON DELETE CASCADE,
 text text NOT NULL CHECK(char_length(text) BETWEEN 2 AND 200),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 removed_at timestamptz);
CREATE INDEX gm_r67_messages_city_idx ON public.gm_r67_messages(city_id,created_at DESC) WHERE removed_at IS NULL;

CREATE TABLE public.gm_r67_snapshot_jobs(
 city_id uuid PRIMARY KEY REFERENCES public.gm_r67_cities(id) ON DELETE CASCADE,
 next_due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 leased_until timestamptz,
 claim_token uuid,
 published_at timestamptz,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 failures integer NOT NULL DEFAULT 0 CHECK(failures BETWEEN 0 AND 100000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX gm_r67_snapshot_jobs_due_idx ON public.gm_r67_snapshot_jobs(next_due_at);

-- Public badge per unit campaign ("משתתפים במבצע העירוני ..."): put while active in a published city, removed when it leaves.
CREATE TABLE public.gm_r67_badges(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 city_id uuid NOT NULL REFERENCES public.gm_r67_cities(id) ON DELETE CASCADE,
 op text NOT NULL CHECK(op IN ('put','remove')),
 version integer NOT NULL DEFAULT 1 CHECK(version>=1),
 pending boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX gm_r67_badges_pending_idx ON public.gm_r67_badges(city_id) WHERE pending;

DO $acl$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['gm_r67_cities','gm_r67_invites','gm_r67_members','gm_r67_counters','gm_r67_deltas','gm_r67_messages','gm_r67_snapshot_jobs','gm_r67_badges'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
END $acl$;

-- ============================================================ helpers
-- Plain short text: no markup, no control characters, no long digit runs (ID / phone), no e-mail address.
CREATE FUNCTION public.gm_r67_plain(p text, p_min integer, p_max integer) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $f$
DECLARE v text:=regexp_replace(btrim(coalesce(p,'')),'\s+',' ','g');
BEGIN
 IF char_length(v) NOT BETWEEN p_min AND p_max OR v ~ '[<>@]' OR v ~ '[\x01-\x1f\x7f]' OR v ~ '\d{5,}' THEN
  RAISE EXCEPTION 'Invalid text' USING errcode='22023'; END IF;
 RETURN v;
END $f$;

CREATE FUNCTION public.gm_r67_audit(p_org uuid, p_campaign uuid, p_actor uuid, p_action text, p_subject uuid, p_meta jsonb DEFAULT '{}'::jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $f$
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(p_org,p_campaign,p_actor,p_action,p_subject,coalesce(p_meta,'{}'::jsonb))
$f$;

CREATE FUNCTION public.gm_r67_kind_allowed(p_mode text, p_kind text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
 SELECT CASE p_mode WHEN 'schools' THEN p_kind='school' WHEN 'movements' THEN p_kind='movement' ELSE p_kind IN ('school','movement','other') END
$f$;

-- Public phase of a city for the board: UPCOMING / RUNNING / ENDED (never a private detail).
CREATE FUNCTION public.gm_r67_phase(c public.gm_r67_cities) RETURNS text
LANGUAGE sql VOLATILE SET search_path TO '' AS $f$
 SELECT CASE WHEN c.status='ENDED' OR c.ends_at<=clock_timestamp() THEN 'ENDED' WHEN c.starts_at>clock_timestamp() THEN 'UPCOMING' ELSE 'RUNNING' END
$f$;

-- ============================================================ incremental aggregation
-- Recount ONE unit from its own run-scoped indexes and drop the deltas that this snapshot already covers (single statement, so
-- both see the same snapshot: a delta is deleted exactly when its base row is counted). Caller holds the counter row lock.
CREATE FUNCTION public.gm_r67_reconcile(p_campaign uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE m public.gm_r67_members%ROWTYPE; c public.gm_r67_cities%ROWTYPE;
BEGIN
 SELECT * INTO m FROM public.gm_r67_members WHERE campaign_id=p_campaign AND status='active';
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO c FROM public.gm_r67_cities WHERE id=m.city_id;
 WITH del AS (DELETE FROM public.gm_r67_deltas d WHERE d.campaign_id=p_campaign RETURNING 1),
  runs AS (SELECT r.id FROM public.campaign_runs r WHERE r.campaign_id=p_campaign),
  live AS (SELECT p.id FROM public.participant_profiles p WHERE p.campaign_id=p_campaign AND p.archived_at IS NULL),
  pts AS (SELECT coalesce(sum(x.v),0)::bigint v FROM (
    SELECT sl.amount v FROM runs JOIN public.score_ledger sl ON sl.run_id=runs.id AND sl.created_at>=c.starts_at AND sl.created_at<c.ends_at JOIN live ON live.id=sl.profile_id
    UNION ALL
    SELECT a.delta FROM runs JOIN public.gm_score_adjustments a ON a.run_id=runs.id AND a.created_at>=c.starts_at AND a.created_at<c.ends_at JOIN live ON live.id=a.profile_id) x),
  appr AS (SELECT count(*)::int v FROM runs JOIN public.submissions s ON s.run_id=runs.id AND s.status='APPROVED' AND s.decided_at>=c.starts_at AND s.decided_at<c.ends_at JOIN live ON live.id=s.profile_id),
  imp AS (SELECT coalesce(sum(il.amount),0) v FROM runs JOIN public.impact_ledger il ON il.run_id=runs.id AND il.unit=c.impact_unit AND il.created_at>=c.starts_at AND il.created_at<c.ends_at JOIN live ON live.id=il.profile_id),
  part AS (SELECT count(*)::int v FROM public.participations pa JOIN live ON live.id=pa.profile_id WHERE pa.run_id=m.run_id)
 UPDATE public.gm_r67_counters k SET participants=(SELECT v FROM part),points=(SELECT v FROM pts),approved=(SELECT v FROM appr),
  impact=CASE WHEN c.impact_unit IS NULL THEN 0 ELSE (SELECT v FROM imp) END,
  needs_reconcile=false,reconciled_at=clock_timestamp(),updated_at=clock_timestamp()
 WHERE k.campaign_id=p_campaign;
END $f$;

-- Fold the deltas of every active member of one city into its counters. Bounded recounts (5) heal any drift.
CREATE FUNCTION public.gm_r67_fold(p_city uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE x uuid; n integer:=0;
BEGIN
 -- counter rows of active members, locked in a fixed order (two folds of the same city never deadlock)
 PERFORM 1 FROM public.gm_r67_counters k WHERE k.city_id=p_city
  AND EXISTS(SELECT 1 FROM public.gm_r67_members m WHERE m.campaign_id=k.campaign_id AND m.city_id=p_city AND m.status='active')
  ORDER BY k.campaign_id FOR UPDATE OF k;
 FOR x IN SELECT k.campaign_id FROM public.gm_r67_counters k WHERE k.city_id=p_city
   AND (k.needs_reconcile OR k.reconciled_at IS NULL OR k.reconciled_at<clock_timestamp()-interval '30 minutes')
   AND EXISTS(SELECT 1 FROM public.gm_r67_members m WHERE m.campaign_id=k.campaign_id AND m.city_id=p_city AND m.status='active')
   ORDER BY k.needs_reconcile DESC,k.reconciled_at NULLS FIRST,k.campaign_id LIMIT 5 LOOP
  PERFORM public.gm_r67_reconcile(x); n:=n+1;
 END LOOP;
 WITH d AS (DELETE FROM public.gm_r67_deltas d USING public.gm_r67_members m
   WHERE m.city_id=p_city AND m.status='active' AND d.campaign_id=m.campaign_id
   RETURNING d.campaign_id,d.d_participants,d.d_points,d.d_approved,d.d_impact),
  s AS (SELECT campaign_id,sum(d_participants)::int dp,sum(d_points)::bigint dpt,sum(d_approved)::int da,sum(d_impact) di FROM d GROUP BY campaign_id)
 UPDATE public.gm_r67_counters k SET participants=k.participants+s.dp,points=k.points+s.dpt,approved=k.approved+s.da,impact=k.impact+s.di,updated_at=clock_timestamp()
 FROM s WHERE k.campaign_id=s.campaign_id;
 RETURN n;
END $f$;

-- ---------- canonical event triggers: one probe on the partial index; an INSERT into the delta log only for active members
CREATE FUNCTION public.gm_r67_on_points() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_amount bigint;
BEGIN
 -- (each branch is planned only when it runs: the two tables name the amount differently)
 IF TG_TABLE_NAME='score_ledger' THEN v_amount:=NEW.amount; ELSE v_amount:=NEW.delta; END IF;
 IF v_amount=0 OR NOT EXISTS(SELECT 1 FROM public.gm_r67_members m JOIN public.gm_r67_cities c ON c.id=m.city_id
   WHERE m.campaign_id=NEW.campaign_id AND m.status='active' AND NEW.created_at>=c.starts_at AND NEW.created_at<c.ends_at) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.participant_profiles p WHERE p.id=NEW.profile_id AND p.archived_at IS NOT NULL) THEN RETURN NULL; END IF;
 INSERT INTO public.gm_r67_deltas(campaign_id,d_points) VALUES(NEW.campaign_id,v_amount);
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r67_points_ledger AFTER INSERT ON public.score_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_r67_on_points();
CREATE TRIGGER gm_r67_points_adjust AFTER INSERT ON public.gm_score_adjustments FOR EACH ROW EXECUTE FUNCTION public.gm_r67_on_points();

CREATE FUNCTION public.gm_r67_on_join() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r67_members m WHERE m.campaign_id=NEW.campaign_id AND m.status='active' AND m.run_id=NEW.run_id) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.participant_profiles p WHERE p.id=NEW.profile_id AND p.archived_at IS NOT NULL) THEN RETURN NULL; END IF;
 INSERT INTO public.gm_r67_deltas(campaign_id,d_participants) VALUES(NEW.campaign_id,1);
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r67_join_after_insert AFTER INSERT ON public.participations FOR EACH ROW EXECUTE FUNCTION public.gm_r67_on_join();

-- Approved reports: +1 when a report becomes APPROVED (decided inside the window), -1 when an approved one stops being approved.
CREATE FUNCTION public.gm_r67_on_report() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE was boolean:=false; old_at timestamptz; now_ok boolean:=NEW.status='APPROVED';
BEGIN
 IF TG_OP='UPDATE' THEN was:=OLD.status='APPROVED'; old_at:=OLD.decided_at; END IF;
 IF was=now_ok THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r67_members m JOIN public.gm_r67_cities c ON c.id=m.city_id WHERE m.campaign_id=NEW.campaign_id AND m.status='active'
   AND ((now_ok AND NEW.decided_at>=c.starts_at AND NEW.decided_at<c.ends_at) OR (was AND old_at>=c.starts_at AND old_at<c.ends_at))) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.participant_profiles p WHERE p.id=NEW.profile_id AND p.archived_at IS NOT NULL) THEN RETURN NULL; END IF;
 INSERT INTO public.gm_r67_deltas(campaign_id,d_approved) VALUES(NEW.campaign_id,CASE WHEN now_ok THEN 1 ELSE -1 END);
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r67_report_after_insert AFTER INSERT ON public.submissions FOR EACH ROW WHEN (NEW.status='APPROVED') EXECUTE FUNCTION public.gm_r67_on_report();
CREATE TRIGGER gm_r67_report_after_update AFTER UPDATE OF status ON public.submissions FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.gm_r67_on_report();

CREATE FUNCTION public.gm_r67_on_impact() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r67_members m JOIN public.gm_r67_cities c ON c.id=m.city_id WHERE m.campaign_id=NEW.campaign_id AND m.status='active'
   AND c.impact_unit=NEW.unit AND NEW.created_at>=c.starts_at AND NEW.created_at<c.ends_at) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.participant_profiles p WHERE p.id=NEW.profile_id AND p.archived_at IS NOT NULL) THEN RETURN NULL; END IF;
 INSERT INTO public.gm_r67_deltas(campaign_id,d_impact) VALUES(NEW.campaign_id,NEW.amount);
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r67_impact_after_insert AFTER INSERT ON public.impact_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_r67_on_impact();

-- A removed (archived) participant leaves every count: the next fold recounts that unit.
CREATE FUNCTION public.gm_r67_on_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 UPDATE public.gm_r67_counters SET needs_reconcile=true WHERE campaign_id=NEW.campaign_id AND NOT needs_reconcile;
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r67_profile_archive AFTER UPDATE OF archived_at ON public.participant_profiles FOR EACH ROW
 WHEN (OLD.archived_at IS DISTINCT FROM NEW.archived_at) EXECUTE FUNCTION public.gm_r67_on_profile();

-- A new run of a member campaign becomes the unit's current run (its enrolment, made by earlier triggers, is recounted).
CREATE FUNCTION public.gm_r67_on_run() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 UPDATE public.gm_r67_members SET run_id=NEW.id,updated_at=clock_timestamp() WHERE campaign_id=NEW.campaign_id AND status='active';
 IF FOUND THEN UPDATE public.gm_r67_counters SET needs_reconcile=true WHERE campaign_id=NEW.campaign_id; END IF;
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r67_run_after_insert AFTER INSERT ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r67_on_run();

-- ============================================================ board (aggregates only; the same JSON for dashboard, CSV and CDN)
CREATE FUNCTION public.gm_r67_board(p_city uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.gm_r67_cities%ROWTYPE; units jsonb; tot jsonb;
BEGIN
 SELECT * INTO c FROM public.gm_r67_cities WHERE id=p_city;
 IF NOT FOUND THEN RETURN NULL; END IF;
 WITH u AS (
  SELECT m.id,m.display_name,m.kind,m.population,coalesce(k.participants,0) participants,coalesce(k.points,0) points,coalesce(k.approved,0) approved,
   coalesce(k.impact,0) impact,coalesce(k.needs_reconcile,true) pending
  FROM public.gm_r67_members m JOIN public.campaigns ca ON ca.id=m.campaign_id AND ca.status<>'CANCELLED'
  LEFT JOIN public.gm_r67_counters k ON k.campaign_id=m.campaign_id
  WHERE m.city_id=p_city AND m.status='active'),
 v AS (SELECT u.*,(CASE c.metric WHEN 'points' THEN u.points::numeric WHEN 'approved' THEN u.approved::numeric ELSE u.impact END) AS value FROM u),
 s AS (SELECT v.*,CASE c.normalization
    WHEN 'none' THEN v.value
    WHEN 'per_participant' THEN CASE WHEN v.participants>=c.min_participants THEN round(v.value/v.participants,2) END
    ELSE CASE WHEN v.population IS NOT NULL THEN round(v.value/v.population,2) END END AS score FROM v),
 r AS (SELECT s.*,CASE WHEN c.mode='city_goal' OR s.score IS NULL THEN NULL ELSE rank() OVER (PARTITION BY (s.score IS NULL) ORDER BY s.score DESC) END AS place FROM s)
 SELECT coalesce(jsonb_agg(jsonb_build_object('key',r.id,'name',r.display_name,'kind',r.kind,'participants',r.participants,'points',r.points,'approved',r.approved,
   'impact',r.impact,'value',r.value,'score',r.score,'rank',r.place,'population',r.population,'pending',r.pending)
   ORDER BY r.place NULLS LAST,r.value DESC,r.display_name),'[]'::jsonb),
  jsonb_build_object('units',count(*),'participants',coalesce(sum(r.participants),0),'points',coalesce(sum(r.points),0),'approved',coalesce(sum(r.approved),0),
   'impact',coalesce(sum(r.impact),0),'value',coalesce(sum(r.value),0))
 INTO units,tot FROM r;
 RETURN jsonb_build_object('units',units,'totals',tot,
  'goal',CASE WHEN c.goal_amount IS NULL THEN NULL ELSE jsonb_build_object('amount',c.goal_amount,'value',tot->'value',
    'milestones',(SELECT jsonb_agg(jsonb_build_object('pct',p,'reached',(tot->>'value')::numeric>=c.goal_amount*p/100.0)) FROM unnest(ARRAY[25,50,75,100]) p)) END);
END $f$;

CREATE FUNCTION public.gm_r67_city_json(c public.gm_r67_cities) RETURNS jsonb
LANGUAGE sql VOLATILE SET search_path TO '' AS $f$
 SELECT jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'city_name',c.city_name,'mode',c.mode,'metric',c.metric,'impact_unit',c.impact_unit,
  'normalization',c.normalization,'min_participants',c.min_participants,'goal_amount',c.goal_amount,'description',c.description,
  'starts_at',c.starts_at,'ends_at',c.ends_at,'status',c.status,'phase',public.gm_r67_phase(c),'version',c.version)
$f$;

CREATE FUNCTION public.gm_r67_touch(p_city uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $f$
 UPDATE public.gm_r67_snapshot_jobs SET changed_at=clock_timestamp(),next_due_at=least(next_due_at,clock_timestamp()+interval '10 seconds'),updated_at=clock_timestamp() WHERE city_id=p_city
$f$;

-- A unit becomes active: counter row (recounted at the next fold), current run, public badge when the city is published.
CREATE FUNCTION public.gm_r67_activate(p_member uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE m public.gm_r67_members%ROWTYPE; st text;
BEGIN
 UPDATE public.gm_r67_members SET status='active',activated_at=clock_timestamp(),updated_at=clock_timestamp(),
  run_id=(SELECT r.id FROM public.campaign_runs r WHERE r.campaign_id=gm_r67_members.campaign_id ORDER BY r.created_at DESC,r.id DESC LIMIT 1)
 WHERE id=p_member RETURNING * INTO m;
 DELETE FROM public.gm_r67_deltas WHERE campaign_id=m.campaign_id;
 INSERT INTO public.gm_r67_counters(campaign_id,city_id) VALUES(m.campaign_id,m.city_id)
  ON CONFLICT(campaign_id) DO UPDATE SET city_id=excluded.city_id,participants=0,points=0,approved=0,impact=0,needs_reconcile=true,reconciled_at=NULL,updated_at=clock_timestamp();
 SELECT status INTO st FROM public.gm_r67_cities WHERE id=m.city_id;
 IF st IN ('LIVE','ENDED') THEN
  INSERT INTO public.gm_r67_badges(campaign_id,city_id,op) VALUES(m.campaign_id,m.city_id,'put')
   ON CONFLICT(campaign_id) DO UPDATE SET city_id=excluded.city_id,op='put',version=gm_r67_badges.version+1,pending=true,updated_at=clock_timestamp();
 END IF;
 PERFORM public.gm_r67_touch(m.city_id);
END $f$;

-- Aggregation stops at once: counters and pending deltas are deleted; the public badge is withdrawn.
CREATE FUNCTION public.gm_r67_deactivate(p_member uuid, p_status text, p_actor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE m public.gm_r67_members%ROWTYPE;
BEGIN
 UPDATE public.gm_r67_members SET status=p_status,ended_at=clock_timestamp(),ended_by=p_actor,updated_at=clock_timestamp() WHERE id=p_member RETURNING * INTO m;
 DELETE FROM public.gm_r67_counters WHERE campaign_id=m.campaign_id;
 DELETE FROM public.gm_r67_deltas WHERE campaign_id=m.campaign_id;
 UPDATE public.gm_r67_badges SET op='remove',version=version+1,pending=true,updated_at=clock_timestamp() WHERE campaign_id=m.campaign_id;
 PERFORM public.gm_r67_touch(m.city_id);
END $f$;

-- ============================================================ city organiser
-- ops: capability | list | create | get | update | publish | end | invite | invite-revoke | member-approve | member-decline |
--      member-remove | message-add | message-remove | export
CREATE FUNCTION public.gm_r67_city_admin(p_actor uuid, p_op text, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.gm_r67_cities%ROWTYPE; i public.gm_r67_invites%ROWTYPE; m public.gm_r67_members%ROWTYPE; v_org uuid; v_id uuid; a jsonb:=coalesce(p_args,'{}'::jsonb);
 v_mode text; v_metric text; v_unit text; v_norm text; v_min int; v_goal numeric; v_start timestamptz; v_end timestamptz; v_name text; v_city text; v_desc text; n int; b jsonb;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF jsonb_typeof(a)<>'object' THEN RAISE EXCEPTION 'Invalid arguments' USING errcode='22023'; END IF;
 IF p_op='capability' THEN RETURN jsonb_build_object('capability','city_v1','consent_version','city-consent-v1','max_units',200); END IF;
 IF p_op='list' THEN
  RETURN jsonb_build_object('cities',coalesce((SELECT jsonb_agg(public.gm_r67_city_json(x)||jsonb_build_object(
    'units',(SELECT count(*) FROM public.gm_r67_members mm WHERE mm.city_id=x.id AND mm.status='active'),
    'requests',(SELECT count(*) FROM public.gm_r67_members mm WHERE mm.city_id=x.id AND mm.status='requested')) ORDER BY x.created_at DESC)
   FROM (SELECT * FROM public.gm_r67_cities WHERE owner_id=p_actor ORDER BY created_at DESC LIMIT 20) x),'[]'::jsonb));
 END IF;
 IF p_op IN ('create','update') THEN
  v_name:=public.gm_r67_plain(a->>'name',3,80); v_city:=public.gm_r67_plain(a->>'city_name',2,40);
  v_desc:=CASE WHEN coalesce(a->>'description','')='' THEN '' ELSE public.gm_r67_plain(a->>'description',2,400) END;
  v_mode:=a->>'mode'; v_metric:=coalesce(a->>'metric','approved'); v_norm:=coalesce(a->>'normalization','per_participant');
  v_unit:=CASE WHEN v_metric='impact' THEN public.gm_r67_plain(a->>'impact_unit',1,40) ELSE NULL END;
  IF v_mode NOT IN ('schools','movements','open','city_goal') OR v_metric NOT IN ('approved','points','impact') OR v_norm NOT IN ('none','per_participant','per_capita')
   OR jsonb_typeof(coalesce(a->'min_participants','5'::jsonb))<>'number' OR (a ? 'goal_amount' AND a->'goal_amount'<>'null'::jsonb AND jsonb_typeof(a->'goal_amount')<>'number')
   OR jsonb_typeof(a->'starts_at')<>'string' OR jsonb_typeof(a->'ends_at')<>'string' THEN
   RAISE EXCEPTION 'Invalid city' USING errcode='22023'; END IF;
  v_min:=(coalesce(a->>'min_participants','5'))::numeric::int; v_goal:=nullif(a->>'goal_amount','')::numeric;
  v_start:=(a->>'starts_at')::timestamptz; v_end:=(a->>'ends_at')::timestamptz;
  IF v_min NOT BETWEEN 1 AND 500 OR (v_goal IS NOT NULL AND (v_goal<=0 OR v_goal>1e12)) OR v_end<=v_start OR v_end>v_start+interval '366 days'
   OR (v_mode='city_goal' AND v_goal IS NULL) THEN RAISE EXCEPTION 'Invalid city' USING errcode='22023'; END IF;
  IF p_op='create' THEN
   IF (SELECT count(*) FROM public.gm_r67_cities WHERE owner_id=p_actor AND status<>'ENDED')>=5 THEN RAISE EXCEPTION 'City limit reached' USING errcode='23514'; END IF;
   IF v_start<clock_timestamp()-interval '30 days' THEN RAISE EXCEPTION 'Invalid city' USING errcode='22023'; END IF;
   SELECT id INTO v_org FROM public.organizations WHERE owner_id=p_actor FOR UPDATE;
   IF v_org IS NULL THEN INSERT INTO public.organizations(owner_id) VALUES(p_actor) RETURNING id INTO v_org; END IF;
   INSERT INTO public.gm_r67_cities(owner_id,organization_id,slug,name,city_name,mode,metric,impact_unit,normalization,min_participants,goal_amount,description,starts_at,ends_at)
    VALUES(p_actor,v_org,'city-'||substr(encode(extensions.gen_random_bytes(8),'hex'),1,10),v_name,v_city,v_mode,v_metric,v_unit,v_norm,v_min,v_goal,v_desc,v_start,v_end) RETURNING * INTO c;
   PERFORM public.gm_r67_audit(v_org,NULL,p_actor,'city.created',c.id,jsonb_build_object('mode',v_mode,'normalization',v_norm,'metric',v_metric));
   RETURN jsonb_build_object('city',public.gm_r67_city_json(c));
  END IF;
 END IF;
 -- every other op works on one city of this owner
 IF jsonb_typeof(a->'city_id')<>'string' THEN RAISE EXCEPTION 'Invalid city' USING errcode='22023'; END IF;
 SELECT * INTO c FROM public.gm_r67_cities WHERE id=(a->>'city_id')::uuid AND owner_id=p_actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_op='update' THEN
  IF (a->>'version')::int IS DISTINCT FROM c.version THEN RAISE EXCEPTION 'Version conflict' USING errcode='40001'; END IF;
  IF c.status='ENDED' THEN RAISE EXCEPTION 'City ended' USING errcode='23514'; END IF;
  -- the competition kind cannot change once units joined under it (their consent named it)
  IF v_mode<>c.mode AND EXISTS(SELECT 1 FROM public.gm_r67_members WHERE city_id=c.id AND status IN ('requested','active')) THEN RAISE EXCEPTION 'Mode locked' USING errcode='23514'; END IF;
  IF c.status='LIVE' AND v_start<>c.starts_at AND c.starts_at<=clock_timestamp() THEN RAISE EXCEPTION 'Start locked' USING errcode='23514'; END IF;
  UPDATE public.gm_r67_cities SET name=v_name,city_name=v_city,mode=v_mode,metric=v_metric,impact_unit=v_unit,normalization=v_norm,min_participants=v_min,
   goal_amount=v_goal,description=v_desc,starts_at=v_start,ends_at=v_end,version=version+1,updated_at=clock_timestamp() WHERE id=c.id RETURNING * INTO c;
  -- window or impact unit changed: every unit is recounted at the next folds
  UPDATE public.gm_r67_counters SET needs_reconcile=true WHERE city_id=c.id;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.updated',c.id,jsonb_build_object('version',c.version,'normalization',c.normalization,'metric',c.metric));
  PERFORM public.gm_r67_touch(c.id);
  RETURN jsonb_build_object('city',public.gm_r67_city_json(c));
 ELSIF p_op='get' OR p_op='export' THEN
  PERFORM public.gm_r67_fold(c.id);
  b:=public.gm_r67_board(c.id);
  IF p_op='export' THEN RETURN jsonb_build_object('city',public.gm_r67_city_json(c),'board',b,'generated_at',clock_timestamp()); END IF;
  RETURN jsonb_build_object('city',public.gm_r67_city_json(c),'board',b,
   'members',coalesce((SELECT jsonb_agg(jsonb_build_object('key',mm.id,'name',mm.display_name,'kind',mm.kind,'status',mm.status,'population',mm.population,
     'consented_at',mm.consented_at,'activated_at',mm.activated_at,'ended_at',mm.ended_at,'invite',ii.label) ORDER BY mm.consented_at DESC)
    FROM (SELECT * FROM public.gm_r67_members WHERE city_id=c.id ORDER BY consented_at DESC LIMIT 400) mm LEFT JOIN public.gm_r67_invites ii ON ii.id=mm.invite_id),'[]'::jsonb),
   'invites',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'label',x.label,'kind',x.kind,'max_uses',x.max_uses,'uses',x.uses,'expires_at',x.expires_at,
     'revoked',x.revoked_at IS NOT NULL,'open',x.revoked_at IS NULL AND x.expires_at>clock_timestamp() AND x.uses<x.max_uses) ORDER BY x.created_at DESC)
    FROM (SELECT * FROM public.gm_r67_invites WHERE city_id=c.id ORDER BY created_at DESC LIMIT 200) x),'[]'::jsonb),
   'messages',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'text',x.text,'created_at',x.created_at) ORDER BY x.created_at DESC)
    FROM public.gm_r67_messages x WHERE x.city_id=c.id AND x.removed_at IS NULL),'[]'::jsonb),
   'published_at',(SELECT published_at FROM public.gm_r67_snapshot_jobs WHERE city_id=c.id),'generated_at',clock_timestamp());
 ELSIF p_op='publish' THEN
  IF c.status<>'DRAFT' THEN RETURN jsonb_build_object('city',public.gm_r67_city_json(c),'replayed',true); END IF;
  UPDATE public.gm_r67_cities SET status='LIVE',version=version+1,updated_at=clock_timestamp() WHERE id=c.id RETURNING * INTO c;
  INSERT INTO public.gm_r67_snapshot_jobs(city_id) VALUES(c.id) ON CONFLICT(city_id) DO UPDATE SET next_due_at=clock_timestamp(),changed_at=clock_timestamp();
  INSERT INTO public.gm_r67_badges(campaign_id,city_id,op) SELECT campaign_id,c.id,'put' FROM public.gm_r67_members WHERE city_id=c.id AND status='active'
   ON CONFLICT(campaign_id) DO UPDATE SET city_id=excluded.city_id,op='put',version=gm_r67_badges.version+1,pending=true,updated_at=clock_timestamp();
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.published',c.id);
  RETURN jsonb_build_object('city',public.gm_r67_city_json(c),'replayed',false);
 ELSIF p_op='end' THEN
  IF c.status='ENDED' THEN RETURN jsonb_build_object('city',public.gm_r67_city_json(c),'replayed',true); END IF;
  PERFORM public.gm_r67_fold(c.id);
  UPDATE public.gm_r67_cities SET status='ENDED',ends_at=greatest(starts_at+interval '1 second',least(ends_at,clock_timestamp())),version=version+1,updated_at=clock_timestamp()
   WHERE id=c.id RETURNING * INTO c;
  UPDATE public.gm_r67_invites SET revoked_at=clock_timestamp() WHERE city_id=c.id AND revoked_at IS NULL;
  UPDATE public.gm_r67_members SET status='declined',ended_at=clock_timestamp(),ended_by=p_actor,updated_at=clock_timestamp() WHERE city_id=c.id AND status='requested';
  UPDATE public.gm_r67_counters SET needs_reconcile=true WHERE city_id=c.id;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.ended',c.id);
  PERFORM public.gm_r67_touch(c.id);
  RETURN jsonb_build_object('city',public.gm_r67_city_json(c),'replayed',false);
 ELSIF p_op='invite' THEN
  IF c.status='ENDED' THEN RAISE EXCEPTION 'City ended' USING errcode='23514'; END IF;
  IF jsonb_typeof(a->'token_hash')<>'string' OR a->>'token_hash' !~ '^[0-9a-f]{64}$' OR NOT public.gm_r67_kind_allowed(c.mode,coalesce(a->>'kind',''))
   OR jsonb_typeof(coalesce(a->'max_uses','1'::jsonb))<>'number' OR jsonb_typeof(coalesce(a->'days','14'::jsonb))<>'number' THEN RAISE EXCEPTION 'Invalid invite' USING errcode='22023'; END IF;
  n:=(coalesce(a->>'max_uses','1'))::numeric::int;
  IF n NOT BETWEEN 1 AND 200 OR (coalesce(a->>'days','14'))::numeric::int NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Invalid invite' USING errcode='22023'; END IF;
  IF (SELECT count(*) FROM public.gm_r67_invites WHERE city_id=c.id)>=400 THEN RAISE EXCEPTION 'Invite limit reached' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r67_invites(city_id,token_hash,label,kind,max_uses,expires_at,created_by)
   VALUES(c.id,a->>'token_hash',public.gm_r67_plain(a->>'label',1,60),a->>'kind',n,clock_timestamp()+make_interval(days=>(coalesce(a->>'days','14'))::numeric::int),p_actor) RETURNING * INTO i;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.invite.created',i.id,jsonb_build_object('kind',i.kind,'max_uses',i.max_uses));
  RETURN jsonb_build_object('invite',jsonb_build_object('id',i.id,'label',i.label,'kind',i.kind,'max_uses',i.max_uses,'uses',0,'expires_at',i.expires_at,'revoked',false,'open',true));
 ELSIF p_op='invite-revoke' THEN
  UPDATE public.gm_r67_invites SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE id=(a->>'invite_id')::uuid AND city_id=c.id RETURNING * INTO i;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.invite.revoked',i.id);
  RETURN jsonb_build_object('ok',true);
 ELSIF p_op IN ('member-approve','member-decline','member-remove') THEN
  SELECT * INTO m FROM public.gm_r67_members WHERE id=(a->>'member_id')::uuid AND city_id=c.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  IF p_op='member-approve' THEN
   IF m.status='active' THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
   IF m.status<>'requested' OR c.status='ENDED' THEN RAISE EXCEPTION 'Not pending' USING errcode='23514'; END IF;
   IF (SELECT count(*) FROM public.gm_r67_members WHERE city_id=c.id AND status='active')>=200 THEN RAISE EXCEPTION 'Unit limit reached' USING errcode='23514'; END IF;
   PERFORM public.gm_r67_activate(m.id);
  ELSIF p_op='member-decline' THEN
   IF m.status<>'requested' THEN RAISE EXCEPTION 'Not pending' USING errcode='23514'; END IF;
   UPDATE public.gm_r67_members SET status='declined',ended_at=clock_timestamp(),ended_by=p_actor,updated_at=clock_timestamp() WHERE id=m.id;
  ELSE
   IF m.status NOT IN ('active','requested') THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
   PERFORM public.gm_r67_deactivate(m.id,'removed',p_actor);
  END IF;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.member.'||replace(p_op,'member-',''),m.id);
  PERFORM public.gm_r67_audit(o.id,m.campaign_id,p_actor,'city.unit.'||replace(p_op,'member-','')||'d_by_city',c.id)
   FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=m.campaign_id;
  RETURN jsonb_build_object('ok',true,'replayed',false);
 ELSIF p_op='message-add' THEN
  IF (SELECT count(*) FROM public.gm_r67_messages WHERE city_id=c.id AND removed_at IS NULL)>=5 THEN RAISE EXCEPTION 'Message limit reached' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r67_messages(city_id,text,created_by) VALUES(c.id,public.gm_r67_plain(a->>'text',2,200),p_actor) RETURNING id INTO v_id;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.message.added',v_id);
  PERFORM public.gm_r67_touch(c.id);
  RETURN jsonb_build_object('id',v_id);
 ELSIF p_op='message-remove' THEN
  UPDATE public.gm_r67_messages SET removed_at=coalesce(removed_at,clock_timestamp()) WHERE id=(a->>'message_id')::uuid AND city_id=c.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.message.removed',(a->>'message_id')::uuid);
  PERFORM public.gm_r67_touch(c.id);
  RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'Unknown operation' USING errcode='22023';
END $f$;

-- ============================================================ unit owner (the campaign that joins)
-- ops: preview {token_hash} | join {token_hash,campaign_id,display_name,population,consent_version,consent:true} |
--      status {campaign_id} | leave {campaign_id}
CREATE FUNCTION public.gm_r67_unit(p_actor uuid, p_op text, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.gm_r67_cities%ROWTYPE; i public.gm_r67_invites%ROWTYPE; m public.gm_r67_members%ROWTYPE; ca public.campaigns%ROWTYPE; a jsonb:=coalesce(p_args,'{}'::jsonb);
 v_pop int; v_name text;
BEGIN
 IF p_actor IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF jsonb_typeof(a)<>'object' THEN RAISE EXCEPTION 'Invalid arguments' USING errcode='22023'; END IF;
 IF p_op IN ('preview','join') THEN
  IF jsonb_typeof(a->'token_hash')<>'string' OR a->>'token_hash' !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid invite' USING errcode='22023'; END IF;
  SELECT * INTO i FROM public.gm_r67_invites WHERE token_hash=a->>'token_hash' FOR UPDATE;
  -- one answer for unknown / revoked / expired / used up: nothing about the city leaks to a wrong token
  IF NOT FOUND OR i.revoked_at IS NOT NULL OR i.expires_at<=clock_timestamp() OR i.uses>=i.max_uses THEN RAISE EXCEPTION 'Invite unavailable' USING errcode='42501'; END IF;
  SELECT * INTO c FROM public.gm_r67_cities WHERE id=i.city_id;
  IF c.status='ENDED' THEN RAISE EXCEPTION 'Invite unavailable' USING errcode='42501'; END IF;
  IF p_op='preview' THEN
   RETURN jsonb_build_object('city',jsonb_build_object('name',c.name,'city_name',c.city_name,'mode',c.mode,'metric',c.metric,'impact_unit',c.impact_unit,
     'normalization',c.normalization,'min_participants',c.min_participants,'starts_at',c.starts_at,'ends_at',c.ends_at,'description',c.description),
    'invite',jsonb_build_object('kind',i.kind,'needs_approval',i.max_uses>1,'expires_at',i.expires_at),'consent_version','city-consent-v1',
    'campaigns',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'status',x.status,
       'in_city',EXISTS(SELECT 1 FROM public.gm_r67_members mm WHERE mm.campaign_id=x.id AND mm.status IN ('requested','active'))) ORDER BY x.created_at DESC)
     FROM (SELECT ca2.* FROM public.campaigns ca2 JOIN public.organizations o ON o.id=ca2.organization_id
       WHERE o.owner_id=p_actor AND ca2.status<>'CANCELLED' ORDER BY ca2.created_at DESC LIMIT 50) x),'[]'::jsonb));
  END IF;
  -- join: explicit consent to the versioned text, by the OWNER of the campaign
  IF a->'consent' IS DISTINCT FROM 'true'::jsonb OR a->>'consent_version' IS DISTINCT FROM 'city-consent-v1' OR jsonb_typeof(a->'campaign_id')<>'string' THEN
   RAISE EXCEPTION 'Consent required' USING errcode='22023'; END IF;
  SELECT * INTO ca FROM public.campaigns WHERE id=(a->>'campaign_id')::uuid FOR UPDATE;
  IF NOT FOUND OR NOT public.gm_s42_owner(p_actor,ca.id) OR ca.status='CANCELLED' THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  SELECT * INTO m FROM public.gm_r67_members WHERE campaign_id=ca.id AND status IN ('requested','active');
  IF FOUND THEN
   IF m.city_id=c.id THEN RETURN jsonb_build_object('status',m.status,'replayed',true); END IF;
   RAISE EXCEPTION 'Already in a city campaign' USING errcode='23505';
  END IF;
  v_name:=public.gm_r67_plain(coalesce(nullif(a->>'display_name',''),ca.name),2,60);
  IF a ? 'population' AND a->'population'<>'null'::jsonb THEN
   IF jsonb_typeof(a->'population')<>'number' THEN RAISE EXCEPTION 'Invalid population' USING errcode='22023'; END IF;
   v_pop:=(a->>'population')::numeric::int;
   IF v_pop NOT BETWEEN 1 AND 200000 THEN RAISE EXCEPTION 'Invalid population' USING errcode='22023'; END IF;
  END IF;
  IF c.normalization='per_capita' AND v_pop IS NULL THEN RAISE EXCEPTION 'Population required' USING errcode='22023'; END IF;
  IF i.max_uses=1 AND (SELECT count(*) FROM public.gm_r67_members WHERE city_id=c.id AND status='active')>=200 THEN RAISE EXCEPTION 'Unit limit reached' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r67_members(city_id,campaign_id,invite_id,kind,display_name,population,status,consent_version,consented_by)
   VALUES(c.id,ca.id,i.id,i.kind,v_name,v_pop,'requested','city-consent-v1',p_actor) RETURNING * INTO m;
  UPDATE public.gm_r67_invites SET uses=uses+1 WHERE id=i.id;
  IF i.max_uses=1 THEN PERFORM public.gm_r67_activate(m.id); SELECT * INTO m FROM public.gm_r67_members WHERE id=m.id; END IF;
  PERFORM public.gm_r67_audit(ca.organization_id,ca.id,p_actor,'city.unit.consented',c.id,jsonb_build_object('consent_version','city-consent-v1','status',m.status));
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.member.'||CASE WHEN m.status='active' THEN 'joined' ELSE 'requested' END,m.id);
  RETURN jsonb_build_object('status',m.status,'replayed',false);
 END IF;
 IF jsonb_typeof(a->'campaign_id')<>'string' THEN RAISE EXCEPTION 'Invalid campaign' USING errcode='22023'; END IF;
 IF NOT public.gm_s42_owner(p_actor,(a->>'campaign_id')::uuid) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_op='status' THEN
  SELECT * INTO m FROM public.gm_r67_members WHERE campaign_id=(a->>'campaign_id')::uuid AND status IN ('requested','active');
  IF NOT FOUND THEN RETURN jsonb_build_object('membership',NULL); END IF;
  SELECT * INTO c FROM public.gm_r67_cities WHERE id=m.city_id;
  RETURN jsonb_build_object('membership',jsonb_build_object('status',m.status,'kind',m.kind,'display_name',m.display_name,'population',m.population,
   'consented_at',m.consented_at,'city',jsonb_build_object('name',c.name,'city_name',c.city_name,'mode',c.mode,'slug',CASE WHEN c.status='DRAFT' THEN NULL ELSE c.slug END,
    'phase',public.gm_r67_phase(c),'metric',c.metric,'normalization',c.normalization)));
 ELSIF p_op='leave' THEN
  SELECT * INTO m FROM public.gm_r67_members WHERE campaign_id=(a->>'campaign_id')::uuid AND status IN ('requested','active') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
  SELECT * INTO c FROM public.gm_r67_cities WHERE id=m.city_id;
  PERFORM public.gm_r67_deactivate(m.id,'left',p_actor);
  PERFORM public.gm_r67_audit(ca2.organization_id,ca2.id,p_actor,'city.unit.left',c.id) FROM public.campaigns ca2 WHERE ca2.id=m.campaign_id;
  PERFORM public.gm_r67_audit(c.organization_id,NULL,p_actor,'city.member.left',m.id);
  RETURN jsonb_build_object('ok',true,'replayed',false);
 END IF;
 RAISE EXCEPTION 'Unknown operation' USING errcode='22023';
END $f$;

-- ============================================================ public snapshot (service role only, scheduled publisher)
-- Throttle: a city is due when its job is due AND (never published, changed (settings/members/messages), new deltas of its
-- members, a unit to recount, a heartbeat every 15 minutes while running, or the end not yet published). Ended cities stop
-- 7 days after their end. One claim scans only the jobs table and, per candidate city, the deltas index of its members.
CREATE FUNCTION public.gm_r67_claim_city_snapshots(p_limit integer DEFAULT 10)
RETURNS TABLE(city_id uuid, claim_token uuid, slug text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
#variable_conflict use_column
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid batch size' USING errcode='22023'; END IF;
 RETURN QUERY
 WITH picked AS (
  SELECT j.city_id FROM public.gm_r67_snapshot_jobs j JOIN public.gm_r67_cities c ON c.id=j.city_id
  WHERE c.status IN ('LIVE','ENDED') AND c.ends_at>=clock_timestamp()-interval '7 days'
   AND j.next_due_at<=clock_timestamp() AND (j.leased_until IS NULL OR j.leased_until<clock_timestamp())
   AND (j.published_at IS NULL OR j.changed_at>j.published_at
    OR (public.gm_r67_phase(c)='RUNNING' AND j.published_at<clock_timestamp()-interval '15 minutes')
    OR (j.published_at<c.ends_at AND c.ends_at<=clock_timestamp())
    OR EXISTS(SELECT 1 FROM public.gm_r67_members m JOIN public.gm_r67_deltas d ON d.campaign_id=m.campaign_id WHERE m.city_id=c.id AND m.status='active')
    OR EXISTS(SELECT 1 FROM public.gm_r67_counters k WHERE k.city_id=c.id AND k.needs_reconcile)
    OR EXISTS(SELECT 1 FROM public.gm_r67_badges b WHERE b.city_id=c.id AND b.pending))
  ORDER BY j.next_due_at,j.city_id LIMIT p_limit FOR UPDATE OF j SKIP LOCKED),
 claimed AS (UPDATE public.gm_r67_snapshot_jobs j SET claim_token=gen_random_uuid(),leased_until=clock_timestamp()+interval '120 seconds',updated_at=clock_timestamp()
  FROM picked p WHERE j.city_id=p.city_id RETURNING j.city_id,j.claim_token)
 SELECT q.city_id,q.claim_token,c.slug FROM claimed q JOIN public.gm_r67_cities c ON c.id=q.city_id;
END $f$;

-- The public city JSON: aggregates per unit, no participant, no campaign id (a unit is keyed by its membership id), plus at most
-- 20 pending badge operations for the publisher. Folds first (the only write).
CREATE FUNCTION public.gm_r67_city_snapshot_payload(p_city uuid, p_claim uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.gm_r67_cities%ROWTYPE; b jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r67_snapshot_jobs WHERE city_id=p_city AND claim_token=p_claim AND leased_until>clock_timestamp()) THEN
  RAISE EXCEPTION 'Lease lost' USING errcode='55000'; END IF;
 SELECT * INTO c FROM public.gm_r67_cities WHERE id=p_city AND status IN ('LIVE','ENDED');
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM public.gm_r67_fold(c.id);
 b:=public.gm_r67_board(c.id);
 RETURN jsonb_build_object('version',1,'slug',c.slug,'generated_at',clock_timestamp(),
  'city',jsonb_build_object('name',c.name,'city_name',c.city_name,'mode',c.mode,'metric',c.metric,'impact_unit',c.impact_unit,'normalization',c.normalization,
   'min_participants',c.min_participants,'description',c.description,'starts_at',c.starts_at,'ends_at',c.ends_at,'phase',public.gm_r67_phase(c)),
  'totals',b->'totals','goal',b->'goal',
  'units',(SELECT coalesce(jsonb_agg(jsonb_build_object('key',u->'key','name',u->'name','kind',u->'kind','participants',u->'participants','value',u->'value',
     'score',u->'score','rank',u->'rank','population',CASE WHEN c.normalization='per_capita' THEN u->'population' ELSE 'null'::jsonb END)),'[]'::jsonb) FROM jsonb_array_elements(b->'units') u),
  'messages',coalesce((SELECT jsonb_agg(jsonb_build_object('text',x.text,'at',x.created_at) ORDER BY x.created_at DESC)
    FROM (SELECT * FROM public.gm_r67_messages WHERE city_id=c.id AND removed_at IS NULL ORDER BY created_at DESC LIMIT 5) x),'[]'::jsonb),
  'badges',coalesce((SELECT jsonb_agg(jsonb_build_object('campaign_id',x.campaign_id,'op',x.op,'version',x.version))
    FROM (SELECT * FROM public.gm_r67_badges WHERE city_id=c.id AND pending ORDER BY updated_at LIMIT 20) x),'[]'::jsonb));
END $f$;

CREATE FUNCTION public.gm_r67_complete_city_snapshot(p_city uuid, p_claim uuid, p_success boolean, p_generated_at timestamptz, p_badges jsonb DEFAULT '[]'::jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE n integer;
BEGIN
 IF p_city IS NULL OR p_claim IS NULL OR p_success IS NULL OR jsonb_typeof(coalesce(p_badges,'[]'::jsonb))<>'array'
  OR (p_success AND (p_generated_at IS NULL OR p_generated_at>clock_timestamp()+interval '5 seconds' OR p_generated_at<clock_timestamp()-interval '5 minutes')) THEN
  RAISE EXCEPTION 'Invalid acknowledgment' USING errcode='22023'; END IF;
 UPDATE public.gm_r67_snapshot_jobs j SET published_at=CASE WHEN p_success THEN p_generated_at ELSE j.published_at END,
  next_due_at=CASE WHEN p_success THEN clock_timestamp()+interval '90 seconds' ELSE clock_timestamp()+make_interval(secs=>least(300,10*power(2,least(j.failures,5)))::integer) END,
  failures=CASE WHEN p_success THEN 0 ELSE least(100000,j.failures+1) END,leased_until=NULL,claim_token=NULL,updated_at=clock_timestamp()
 WHERE j.city_id=p_city AND j.claim_token=p_claim AND j.leased_until>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN false; END IF;
 -- a badge operation is done only for the exact version that was published (a newer change stays pending)
 UPDATE public.gm_r67_badges b SET pending=false,updated_at=clock_timestamp()
 FROM jsonb_array_elements(coalesce(p_badges,'[]'::jsonb)) x
 WHERE b.city_id=p_city AND b.campaign_id=(x->>'campaign_id')::uuid AND b.version=(x->>'version')::int AND b.pending;
 DELETE FROM public.gm_r67_badges WHERE city_id=p_city AND op='remove' AND NOT pending;
 RETURN true;
END $f$;

-- ============================================================ privileges
DO $priv$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['gm_r67_plain(text,integer,integer)','gm_r67_audit(uuid,uuid,uuid,text,uuid,jsonb)','gm_r67_kind_allowed(text,text)',
  'gm_r67_phase(public.gm_r67_cities)','gm_r67_reconcile(uuid)','gm_r67_fold(uuid)','gm_r67_on_points()','gm_r67_on_join()','gm_r67_on_report()',
  'gm_r67_on_impact()','gm_r67_on_profile()','gm_r67_on_run()','gm_r67_board(uuid)','gm_r67_city_json(public.gm_r67_cities)','gm_r67_touch(uuid)',
  'gm_r67_activate(uuid)','gm_r67_deactivate(uuid,text,uuid)','gm_r67_city_admin(uuid,text,jsonb)','gm_r67_unit(uuid,text,jsonb)',
  'gm_r67_claim_city_snapshots(integer)','gm_r67_city_snapshot_payload(uuid,uuid)','gm_r67_complete_city_snapshot(uuid,uuid,boolean,timestamptz,jsonb)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC,anon,authenticated,service_role',f);
 END LOOP;
 -- campaign-api (service role, verified user id) and the scheduled snapshot-publisher (service role) only
 FOREACH f IN ARRAY ARRAY['gm_r67_city_admin(uuid,text,jsonb)','gm_r67_unit(uuid,text,jsonb)','gm_r67_claim_city_snapshots(integer)',
  'gm_r67_city_snapshot_payload(uuid,uuid)','gm_r67_complete_city_snapshot(uuid,uuid,boolean,timestamptz,jsonb)'] LOOP
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role',f);
 END LOOP;
END $priv$;

-- ============================================================ verify
DO $verify$ BEGIN
 IF to_regprocedure('public.gm_r67_city_admin(uuid,text,jsonb)') IS NULL OR to_regprocedure('public.gm_r67_unit(uuid,text,jsonb)') IS NULL
  OR to_regprocedure('public.gm_r67_city_snapshot_payload(uuid,uuid)') IS NULL
  OR (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'gm_r67_%' AND NOT tgisinternal)<>8
  OR has_function_privilege('authenticated','public.gm_r67_city_admin(uuid,text,jsonb)','EXECUTE')
  OR has_function_privilege('anon','public.gm_r67_unit(uuid,text,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r67_city_snapshot_payload(uuid,uuid)','EXECUTE')
  OR has_table_privilege('authenticated','public.gm_r67_counters','SELECT') OR has_table_privilege('anon','public.gm_r67_members','SELECT')
  OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name LIKE 'gm_r67_%' AND column_name IN ('alias','email','phone','profile_id')) THEN
  RAISE EXCEPTION 'R67_VERIFY_FAILED' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
