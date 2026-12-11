-- R56 candidate: surprise boxes (קופסאות הפתעה) inside levels/gamification. NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (worker A "boxes"). Needs R46 (levels), R48 (personal goal), R54 (capabilities), R55. Never edits applied migrations.
--  * gm_r56_boxes: owner-defined boxes per campaign: design (8 original designs), title, teaser, rewards (several combined),
--    eligibility trigger (level / points / N approved reports / special task / N tasks / personal goal / group goal / streak /
--    campaign points / manual only), physical-prize stock (atomic), total grant limit, codes pool (each code handed out once).
--  * Default and ONLY mode: guaranteed predefined rewards with a surprise reveal. pick_mode is CHECKed to 'all': random choice
--    from a list stays behind a locked legal gate (cannot be enabled by any client). Raffle tickets and group-only points are
--    refused with P2302 (raffles stay locked; group-only points would need a group-level row in the one scoring engine).
--    Boxes are never sold: no price, no paid open, no extra opens, nothing bought.
--  * Eligibility is evaluated ONLY here, in an AFTER INSERT trigger on score_ledger (one row per approval, written by gm_approve:
--    manual review, R39 auto-approval and R54 quiz grading all land there). No redefinition of gm_approve. The trigger exits at once
--    when the campaign has no active automatic box (partial index), and every read is run/profile/group scoped (indexed).
--  * One scoring engine: box points are written ONLY through the existing gm_adjust_score (S34, gm_score_adjustments, part of
--    gm_effective_score_ledger), as the campaign owner, request_id = grant id, at GRANT time (persisted, survives disconnect).
--    Chain prevention: adjustments never fire this trigger, and every eligibility metric excludes rows whose request_id is a
--    box grant id (depth 0: a box can never cause another box).
--  * Opening is atomic and idempotent per request id; a second device or a refresh only re-reads. Content is resolved and stored
--    at grant time; the participant can never change it. Before opening, no content leaves the server.
--  * Bonus-task unlock: gm_r56_hidden_missions hides an active task from the public projections (snapshot v1, v2, story) and a
--    BEFORE INSERT gate on submissions refuses it unless this participant unlocked it through a box. Same report path (gm_submit).
--  * Owner/staff: owner manages; staff with the S42 'review' permission may grant and mark prizes inside their group scope.
--    Owner record capabilities gain surprise_boxes:true and the locked flags (random/raffle tickets/group points: false).
--  * Snapshots never carry box rewards, codes, prizes or grants (verify block + test).
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name='daily_challenge_enabled')
  OR to_regclass('public.gm_personal_goals') IS NULL OR to_regclass('public.gm_score_adjustments') IS NULL OR to_regclass('public.gm_campaign_staff') IS NULL THEN
  RAISE EXCEPTION 'R56_VERSION_DRIFT: R48/R54/S34/S42 not applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r56_boxes') IS NOT NULL OR to_regclass('public.gm_r56_box_grants') IS NOT NULL OR to_regclass('public.gm_r56_hidden_missions') IS NOT NULL THEN
  RAISE EXCEPTION 'R56_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'72c1c15beb66b8d7d1850ed5c4e2381b'
  OR md5(pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure))<>'b0c92398dde1eaa3fe06a0be2eec0bbc'
  OR md5(pg_get_functiondef('public.gm_public_campaign_story(uuid)'::regprocedure))<>'47c7d66f368be7200c5c5da8cd62aa7d'
  OR md5(pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure))<>'7f4ccdbe75c7690bfcb78b0bdae8a7e7'
  OR md5(pg_get_functiondef('public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)'::regprocedure))<>'e1e36955a3c65d1aa5c976bbe5243f99'
  OR md5(pg_get_functiondef('public.gm_s42_review_allowed(uuid,uuid,uuid)'::regprocedure))<>'9a55b207ba1e31d6eab46dd806d8b7cb' THEN
  RAISE EXCEPTION 'R56_VERSION_DRIFT: snapshot v1/v2, story, owner record, score adjustment or staff review scope changed' USING errcode='55000'; END IF;
END $guard$;

-- ---------- tables (private: RLS on, no grant to anon/authenticated) ----------
CREATE TABLE public.gm_r56_boxes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 version integer NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 2147483646),
 design text NOT NULL CHECK(design IN ('gift','treasure','gold','parcel','trophy','hanukkah','festive','brand')),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 40),
 teaser text NOT NULL DEFAULT '' CHECK(char_length(teaser)<=120),
 rewards jsonb NOT NULL,
 trigger_kind text NOT NULL CHECK(trigger_kind IN ('manual','level','points','approved_reports','special_mission','missions_completed','personal_goal','group_goal','streak','campaign_points')),
 trigger_value bigint,
 trigger_mission uuid,
 -- Legal gate (locked): guaranteed predefined rewards only. Random choice cannot be enabled from any client.
 pick_mode text NOT NULL DEFAULT 'all' CHECK(pick_mode='all'),
 prize_stock integer CHECK(prize_stock BETWEEN 0 AND 100000),
 prize_reserved integer NOT NULL DEFAULT 0 CHECK(prize_reserved>=0),
 max_grants integer CHECK(max_grants BETWEEN 1 AND 100000),
 granted_count integer NOT NULL DEFAULT 0 CHECK(granted_count>=0),
 active boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(id,campaign_id),
 FOREIGN KEY(trigger_mission,campaign_id) REFERENCES public.missions(id,campaign_id) ON DELETE RESTRICT,
 CHECK(prize_stock IS NULL OR prize_reserved<=prize_stock),
 CHECK(max_grants IS NULL OR granted_count<=max_grants),
 CHECK((trigger_kind='special_mission')=(trigger_mission IS NOT NULL))
);
ALTER TABLE public.gm_r56_boxes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r56_boxes FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.gm_r56_boxes TO service_role;
CREATE INDEX gm_r56_boxes_campaign_idx ON public.gm_r56_boxes(campaign_id,created_at,id);
-- The approval hook's first (and usually only) read: is there an active automatic box in this campaign?
CREATE INDEX gm_r56_boxes_auto_idx ON public.gm_r56_boxes(campaign_id) WHERE active AND trigger_kind<>'manual';

CREATE TABLE public.gm_r56_box_codes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 box_id uuid NOT NULL,
 campaign_id uuid NOT NULL,
 code text NOT NULL CHECK(char_length(code) BETWEEN 1 AND 64 AND code=btrim(code) AND code !~ '[<>[:cntrl:][:space:]]'),
 grant_id uuid UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(box_id,code),
 FOREIGN KEY(box_id,campaign_id) REFERENCES public.gm_r56_boxes(id,campaign_id) ON DELETE RESTRICT
);
ALTER TABLE public.gm_r56_box_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r56_box_codes FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.gm_r56_box_codes TO service_role;
CREATE INDEX gm_r56_box_codes_free_idx ON public.gm_r56_box_codes(box_id,created_at,id) WHERE grant_id IS NULL;

CREATE TABLE public.gm_r56_box_grants(
 id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 run_id uuid NOT NULL,
 profile_id uuid NOT NULL,
 box_id uuid NOT NULL,
 box_version integer NOT NULL,
 source text NOT NULL CHECK(source IN ('auto','manual')),
 request_id uuid NOT NULL,
 granted_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
 design text NOT NULL,
 title text NOT NULL,
 teaser text NOT NULL,
 -- Resolved at grant time and never changed: what the participant gets. Private (codes, texts, prize).
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='array'),
 points integer NOT NULL DEFAULT 0 CHECK(points BETWEEN 0 AND 5000),
 state text NOT NULL DEFAULT 'SEALED' CHECK(state IN ('SEALED','OPENED')),
 open_request_id uuid,
 opened_at timestamptz,
 prize_name text,
 prize_state text CHECK(prize_state IN ('PENDING','REDEEMED','CANCELLED')),
 prize_decided_at timestamptz,
 prize_decided_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(run_id,request_id),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY(box_id,campaign_id) REFERENCES public.gm_r56_boxes(id,campaign_id) ON DELETE RESTRICT,
 CHECK((state='OPENED')=(opened_at IS NOT NULL AND open_request_id IS NOT NULL)),
 CHECK((prize_name IS NULL)=(prize_state IS NULL))
);
ALTER TABLE public.gm_r56_box_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r56_box_grants FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.gm_r56_box_grants TO service_role;
-- One automatic grant per box per participant per run (refresh, two approvals at once, two devices: one grant).
CREATE UNIQUE INDEX gm_r56_grants_auto_once ON public.gm_r56_box_grants(box_id,run_id,profile_id) WHERE source='auto';
CREATE INDEX gm_r56_grants_profile_idx ON public.gm_r56_box_grants(run_id,profile_id,created_at DESC);
CREATE INDEX gm_r56_grants_campaign_idx ON public.gm_r56_box_grants(campaign_id,created_at DESC,id DESC);
CREATE INDEX gm_r56_grants_pending_idx ON public.gm_r56_box_grants(campaign_id,created_at DESC) WHERE prize_state='PENDING';
ALTER TABLE public.gm_r56_box_codes ADD FOREIGN KEY(grant_id) REFERENCES public.gm_r56_box_grants(id) ON DELETE RESTRICT;
CREATE TRIGGER immutable_gm_r56_box_grants_delete BEFORE DELETE ON public.gm_r56_box_grants FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();

CREATE TABLE public.gm_r56_hidden_missions(
 mission_id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(mission_id,campaign_id) REFERENCES public.missions(id,campaign_id) ON DELETE CASCADE
);
ALTER TABLE public.gm_r56_hidden_missions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r56_hidden_missions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,DELETE ON public.gm_r56_hidden_missions TO service_role;
CREATE INDEX gm_r56_hidden_missions_campaign_idx ON public.gm_r56_hidden_missions(campaign_id);

CREATE TABLE public.gm_r56_mission_unlocks(
 run_id uuid NOT NULL,
 profile_id uuid NOT NULL,
 mission_id uuid NOT NULL,
 grant_id uuid NOT NULL REFERENCES public.gm_r56_box_grants(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(run_id,profile_id,mission_id)
);
ALTER TABLE public.gm_r56_mission_unlocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r56_mission_unlocks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.gm_r56_mission_unlocks TO service_role;

-- ---------- helpers ----------
-- Effective rank thresholds (NULL levels = the app's default ladder 0/50/150/300/600, same as src/domain/app.ts DEFAULT_LEVELS).
CREATE FUNCTION public.gm_r56_level_at(p_levels jsonb, p_index integer) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT (coalesce(p_levels,'[{"at":0},{"at":50},{"at":150},{"at":300},{"at":600}]'::jsonb)->p_index->>'at')::bigint
$f$;
REVOKE ALL ON FUNCTION public.gm_r56_level_at(jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_level_at(jsonb,integer) TO service_role;

CREATE FUNCTION public.gm_r56_safe_text(p text, p_min integer, p_max integer, p_multiline boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT p IS NOT NULL AND char_length(p) BETWEEN p_min AND p_max AND p=btrim(p)
  AND p !~ (CASE WHEN p_multiline THEN '[<>]|[\x01-\x09\x0b-\x1f\x7f]' ELSE '[<>[:cntrl:]]' END)
$f$;
REVOKE ALL ON FUNCTION public.gm_r56_safe_text(text,integer,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_safe_text(text,integer,integer,boolean) TO service_role;

-- Own points for box eligibility: approved ledger + owner corrections, WITHOUT any box-origin adjustment (chain prevention).
CREATE FUNCTION public.gm_r56_own_points(p_run uuid, p_profile uuid) RETURNS bigint
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce((SELECT sum(l.amount) FROM public.score_ledger l WHERE l.run_id=p_run AND l.profile_id=p_profile),0)
  +coalesce((SELECT sum(a.delta) FROM public.gm_score_adjustments a WHERE a.run_id=p_run AND a.profile_id=p_profile
   AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.id=a.request_id)),0)
$f$;
REVOKE ALL ON FUNCTION public.gm_r56_own_points(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_own_points(uuid,uuid) TO service_role;

-- Activity streak (campaign-local days with an approved report): current run of days ending at the latest day, and the best run.
CREATE FUNCTION public.gm_r56_streak(p_run uuid, p_profile uuid, p_zone text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH d AS (SELECT DISTINCT (s.created_at AT TIME ZONE p_zone)::date AS day FROM public.score_ledger l
             JOIN public.submissions s ON s.id=l.submission_id WHERE l.run_id=p_run AND l.profile_id=p_profile),
 g AS (SELECT day, day-(row_number() OVER (ORDER BY day))::integer AS grp FROM d),
 runs AS (SELECT count(*) AS n, max(day) AS last_day FROM g GROUP BY grp)
 SELECT jsonb_build_object('best',coalesce((SELECT max(n) FROM runs),0),
  'current',coalesce((SELECT n FROM runs WHERE last_day=(SELECT max(day) FROM d)),0),
  'last_day',(SELECT max(day) FROM d))
$f$;
REVOKE ALL ON FUNCTION public.gm_r56_streak(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_streak(uuid,uuid,text) TO service_role;

-- Validates a box input. Raises 22023 (invalid) or P2302 (legally/engine-locked reward). Returns the normalized rewards.
CREATE FUNCTION public.gm_r56_validate(p_campaign uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE r jsonb; k text; out_ jsonb:='[]'; seen text[]:='{}'; t jsonb; tk text; n bigint; lo bigint;
BEGIN
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>6000 THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 IF p_input ? 'pick_mode' AND p_input->>'pick_mode' IS DISTINCT FROM 'all' THEN RAISE EXCEPTION 'Random rewards are locked' USING errcode='P2302'; END IF;
 IF NOT coalesce(p_input->>'design' IN ('gift','treasure','gold','parcel','trophy','hanukkah','festive','brand'),false)
  OR NOT public.gm_r56_safe_text(p_input->>'title',1,40,false)
  OR NOT (coalesce(p_input->>'teaser','')='' OR public.gm_r56_safe_text(p_input->>'teaser',1,120,false))
  OR jsonb_typeof(p_input->'rewards') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'rewards') NOT BETWEEN 1 AND 8
  OR jsonb_typeof(p_input->'trigger') IS DISTINCT FROM 'object'
  OR (p_input ? 'active' AND jsonb_typeof(p_input->'active')<>'boolean')
  OR (p_input->'prize_stock' IS NOT NULL AND p_input->'prize_stock'<>'null'::jsonb AND (jsonb_typeof(p_input->'prize_stock')<>'number' OR (p_input->>'prize_stock') !~ '^[0-9]{1,6}$' OR (p_input->>'prize_stock')::integer>100000))
  OR (p_input->'max_grants' IS NOT NULL AND p_input->'max_grants'<>'null'::jsonb AND (jsonb_typeof(p_input->'max_grants')<>'number' OR (p_input->>'max_grants') !~ '^[0-9]{1,6}$' OR (p_input->>'max_grants')::integer NOT BETWEEN 1 AND 100000)) THEN
  RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(p_input->'rewards') LOOP
  IF jsonb_typeof(r)<>'object' THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  k:=r->>'kind';
  IF k IN ('raffle_ticket','raffle_tickets','raffle','wheel') THEN RAISE EXCEPTION 'Raffles are locked' USING errcode='P2302'; END IF;
  IF k='group_points' THEN RAISE EXCEPTION 'Group-only points are locked' USING errcode='P2302'; END IF;
  IF k IS NULL OR k=ANY(seen) THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  seen:=seen||k;
  IF k='points' AND jsonb_typeof(r->'amount')='number' AND (r->>'amount') ~ '^[0-9]{1,4}$' AND (r->>'amount')::integer BETWEEN 1 AND 5000 THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'amount',(r->>'amount')::integer));
  ELSIF k='prize' AND public.gm_r56_safe_text(r->>'name',1,60,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'name',r->>'name'));
  ELSIF k='code' AND public.gm_r56_safe_text(r->>'label',1,40,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'label',r->>'label'));
  ELSIF k IN ('text','greeting') AND public.gm_r56_safe_text(r->>'text',1,300,true) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'text',r->>'text'));
  ELSIF k='badge' AND public.gm_r56_safe_text(r->>'name',1,24,false) AND public.gm_r56_safe_text(r->>'icon',1,8,false) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'name',r->>'name','icon',r->>'icon'));
  ELSIF k='content' AND public.gm_r56_safe_text(r->>'title',1,60,false) AND public.gm_r56_safe_text(r->>'body',1,600,true) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'title',r->>'title','body',r->>'body'));
  ELSIF k='unlock_mission' AND (r->>'mission_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND EXISTS(SELECT 1 FROM public.missions m WHERE m.id=(r->>'mission_id')::uuid AND m.campaign_id=p_campaign AND m.is_active) THEN
   out_:=out_||jsonb_build_array(jsonb_build_object('kind',k,'mission_id',lower(r->>'mission_id')));
  ELSE RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 END LOOP;
 t:=p_input->'trigger'; tk:=t->>'kind';
 IF tk IS NULL OR tk NOT IN ('manual','level','points','approved_reports','special_mission','missions_completed','personal_goal','group_goal','streak','campaign_points') THEN
  RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 IF tk IN ('level','points','approved_reports','missions_completed','group_goal','streak','campaign_points') THEN
  IF jsonb_typeof(t->'value')<>'number' OR (t->>'value') !~ '^[0-9]{1,11}$' THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
  n:=CASE tk WHEN 'level' THEN 7 WHEN 'approved_reports' THEN 100000 WHEN 'missions_completed' THEN 1000 WHEN 'streak' THEN 60 ELSE 1000000000 END;
  lo:=CASE tk WHEN 'streak' THEN 2 ELSE 1 END;
  IF (t->>'value')::bigint<lo OR (t->>'value')::bigint>n THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 END IF;
 IF tk='special_mission' AND NOT ((t->>'mission_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND EXISTS(SELECT 1 FROM public.missions m WHERE m.id=(t->>'mission_id')::uuid AND m.campaign_id=p_campaign)) THEN
  RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 IF NOT ('prize'=ANY(seen)) AND p_input->'prize_stock' IS NOT NULL AND p_input->'prize_stock'<>'null'::jsonb THEN RAISE EXCEPTION 'Invalid box' USING errcode='22023'; END IF;
 RETURN out_;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_validate(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_validate(uuid,jsonb) TO service_role;

CREATE FUNCTION public.gm_r56_box_json(b public.gm_r56_boxes, p_full boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('id',b.id,'version',b.version,'design',b.design,'title',b.title,'teaser',b.teaser,
  'rewards',CASE WHEN p_full THEN b.rewards ELSE (SELECT coalesce(jsonb_agg(jsonb_build_object('kind',x->>'kind')),'[]') FROM jsonb_array_elements(b.rewards) x) END,
  'trigger',jsonb_strip_nulls(jsonb_build_object('kind',b.trigger_kind,'value',b.trigger_value,'mission_id',b.trigger_mission)),
  'prize_stock',b.prize_stock,'prize_reserved',b.prize_reserved,'max_grants',b.max_grants,'granted_count',b.granted_count,
  'opened_count',(SELECT count(*) FROM public.gm_r56_box_grants g WHERE g.box_id=b.id AND g.state='OPENED'),
  'codes_total',(SELECT count(*) FROM public.gm_r56_box_codes k WHERE k.box_id=b.id),
  'codes_left',(SELECT count(*) FROM public.gm_r56_box_codes k WHERE k.box_id=b.id AND k.grant_id IS NULL),
  'active',b.active,'created_at',b.created_at,'updated_at',b.updated_at)
$f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_json(public.gm_r56_boxes,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_json(public.gm_r56_boxes,boolean) TO service_role;

-- ---------- grant core (the ONE place a box is granted) ----------
-- Lock order everywhere: participant profile row, then box row (no deadlock with the approval path, which locks the profile first).
-- p_source 'auto': returns NULL when the box cannot be given now (already granted, limit, no stock, no code left).
-- p_source 'manual': the same cases raise P2601 (a clear refusal for the person who pressed the button).
CREATE FUNCTION public.gm_r56_grant_core(p_box uuid, p_run uuid, p_profile uuid, p_source text, p_actor uuid, p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE b public.gm_r56_boxes%ROWTYPE; c public.campaigns%ROWTYPE; v_owner uuid; v_alias text; v_id uuid:=gen_random_uuid(); v_code public.gm_r56_box_codes%ROWTYPE;
 r jsonb; content_ jsonb:='[]'; v_points integer:=0; v_prize text; v_mission uuid; v_title text;
BEGIN
 IF p_source NOT IN ('auto','manual') THEN RAISE EXCEPTION 'Invalid grant' USING errcode='22023'; END IF;
 SELECT pp.alias INTO v_alias FROM public.participant_profiles pp JOIN public.participations pa ON pa.profile_id=pp.id AND pa.run_id=p_run
  WHERE pp.id=p_profile AND pp.archived_at IS NULL FOR UPDATE OF pp;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile not in this run' USING errcode='42501'; END IF;
 SELECT * INTO b FROM public.gm_r56_boxes WHERE id=p_box FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Box unavailable' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=b.campaign_id;
 IF NOT EXISTS(SELECT 1 FROM public.campaign_runs WHERE id=p_run AND campaign_id=b.campaign_id) THEN RAISE EXCEPTION 'Box unavailable' USING errcode='42501'; END IF;
 SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id=c.organization_id;
 IF p_source='auto' AND EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.box_id=b.id AND g.run_id=p_run AND g.profile_id=p_profile AND g.source='auto') THEN RETURN NULL; END IF;
 IF NOT b.active OR (b.max_grants IS NOT NULL AND b.granted_count>=b.max_grants)
  OR (b.prize_stock IS NOT NULL AND b.prize_reserved>=b.prize_stock AND b.rewards @> '[{"kind":"prize"}]') THEN
  IF p_source='auto' THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'Box not available now' USING errcode='P2601';
 END IF;
 IF b.rewards @> '[{"kind":"code"}]' THEN
  SELECT * INTO v_code FROM public.gm_r56_box_codes WHERE box_id=b.id AND grant_id IS NULL ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN IF p_source='auto' THEN RETURN NULL; END IF; RAISE EXCEPTION 'Box not available now' USING errcode='P2601'; END IF;
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(b.rewards) LOOP
  CASE r->>'kind'
   WHEN 'points' THEN v_points:=(r->>'amount')::integer; content_:=content_||jsonb_build_array(r);
   WHEN 'prize' THEN v_prize:=r->>'name'; content_:=content_||jsonb_build_array(r);
   WHEN 'code' THEN content_:=content_||jsonb_build_array(jsonb_build_object('kind','code','label',r->>'label','code',v_code.code));
   WHEN 'greeting' THEN content_:=content_||jsonb_build_array(jsonb_build_object('kind','greeting','text',replace(r->>'text','{שם}',v_alias)));
   WHEN 'unlock_mission' THEN
    v_mission:=(r->>'mission_id')::uuid;
    SELECT m.title INTO v_title FROM public.missions m WHERE m.id=v_mission AND m.campaign_id=b.campaign_id;
    content_:=content_||jsonb_build_array(jsonb_build_object('kind','unlock_mission','mission_id',v_mission,'title',coalesce(v_title,'')));
   ELSE content_:=content_||jsonb_build_array(r);
  END CASE;
 END LOOP;
 INSERT INTO public.gm_r56_box_grants(id,campaign_id,run_id,profile_id,box_id,box_version,source,request_id,granted_by,design,title,teaser,content,points,prize_name,prize_state)
  VALUES(v_id,b.campaign_id,p_run,p_profile,b.id,b.version,p_source,coalesce(p_request,v_id),CASE WHEN p_source='manual' THEN p_actor END,
   b.design,b.title,b.teaser,content_,v_points,v_prize,CASE WHEN v_prize IS NOT NULL THEN 'PENDING' END);
 IF v_code.id IS NOT NULL THEN UPDATE public.gm_r56_box_codes SET grant_id=v_id WHERE id=v_code.id; END IF;
 UPDATE public.gm_r56_boxes SET granted_count=granted_count+1, prize_reserved=prize_reserved+CASE WHEN v_prize IS NOT NULL THEN 1 ELSE 0 END WHERE id=b.id;
 IF v_mission IS NOT NULL THEN
  INSERT INTO public.gm_r56_mission_unlocks(run_id,profile_id,mission_id,grant_id) VALUES(p_run,p_profile,v_mission,v_id) ON CONFLICT DO NOTHING;
 END IF;
 -- Points: the existing S34 adjustment path (gm_score_adjustments, inside gm_effective_score_ledger), as the campaign owner,
 -- request_id = this grant id. That request id is what every eligibility metric excludes (no chain).
 IF v_points>0 THEN
  PERFORM public.gm_adjust_score(v_owner,b.campaign_id,p_run,p_profile,v_id,v_points::bigint,'תיבת הפתעה: '||b.title);
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,b.campaign_id,CASE WHEN p_source='manual' THEN p_actor END,'box.granted',v_id,
   jsonb_build_object('box_id',b.id,'run_id',p_run,'profile_id',p_profile,'source',p_source,'points',v_points,'prize',v_prize IS NOT NULL,'code',v_code.id IS NOT NULL));
 RETURN v_id;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- ---------- eligibility (server only) ----------
-- Every metric is computed at most once per call, only when a box needs it, and only over this participant/group/run.
CREATE FUNCTION public.gm_r56_evaluate(p_campaign uuid, p_run uuid, p_profile uuid, p_group uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE b public.gm_r56_boxes%ROWTYPE; c public.campaigns%ROWTYPE; own bigint; reports bigint; kinds bigint; streak_ jsonb; grp bigint; camp bigint; goal integer;
 ok boolean; granted integer:=0;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 FOR b IN SELECT bx.* FROM public.gm_r56_boxes bx WHERE bx.campaign_id=p_campaign AND bx.active AND bx.trigger_kind<>'manual'
   AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.box_id=bx.id AND g.run_id=p_run AND g.profile_id=p_profile AND g.source='auto')
   ORDER BY bx.id LOOP
  ok:=false;
  IF b.trigger_kind IN ('level','points','personal_goal') AND own IS NULL THEN own:=public.gm_r56_own_points(p_run,p_profile); END IF;
  CASE b.trigger_kind
   WHEN 'level' THEN ok:=public.gm_r56_level_at(c.levels,b.trigger_value::integer) IS NOT NULL AND own>=public.gm_r56_level_at(c.levels,b.trigger_value::integer);
   WHEN 'points' THEN ok:=own>=b.trigger_value;
   WHEN 'personal_goal' THEN
    IF goal IS NULL THEN SELECT target INTO goal FROM public.gm_personal_goals WHERE run_id=p_run AND profile_id=p_profile; goal:=coalesce(goal,0); END IF;
    ok:=goal>0 AND own>=goal;
   WHEN 'approved_reports' THEN
    IF reports IS NULL THEN SELECT count(*) INTO reports FROM public.score_ledger WHERE run_id=p_run AND profile_id=p_profile; END IF;
    ok:=reports>=b.trigger_value;
   WHEN 'missions_completed' THEN
    IF kinds IS NULL THEN SELECT count(DISTINCT s.mission_id) INTO kinds FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id
      WHERE l.run_id=p_run AND l.profile_id=p_profile; END IF;
    ok:=kinds>=b.trigger_value;
   WHEN 'special_mission' THEN
    ok:=EXISTS(SELECT 1 FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id
      WHERE l.run_id=p_run AND l.profile_id=p_profile AND s.mission_id=b.trigger_mission);
   WHEN 'streak' THEN
    IF streak_ IS NULL THEN streak_:=public.gm_r56_streak(p_run,p_profile,c.timezone); END IF;
    ok:=(streak_->>'best')::bigint>=b.trigger_value;
   WHEN 'group_goal' THEN
    IF p_group IS NOT NULL THEN
     IF grp IS NULL THEN
      grp:=coalesce((SELECT sum(l.amount) FROM public.score_ledger l WHERE l.run_id=p_run AND l.group_id=p_group),0)
       +coalesce((SELECT sum(a.delta) FROM public.gm_score_adjustments a WHERE a.run_id=p_run AND a.group_id=p_group
         AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.id=a.request_id)),0);
     END IF;
     ok:=grp>=b.trigger_value;
    END IF;
   WHEN 'campaign_points' THEN
    IF camp IS NULL THEN
     camp:=coalesce((SELECT sum(l.amount) FROM public.score_ledger l WHERE l.run_id=p_run),0)
      +coalesce((SELECT sum(a.delta) FROM public.gm_score_adjustments a WHERE a.run_id=p_run
        AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.id=a.request_id)),0);
    END IF;
    ok:=camp>=b.trigger_value;
   ELSE ok:=false;
  END CASE;
  IF ok THEN
   IF public.gm_r56_grant_core(b.id,p_run,p_profile,'auto',NULL,NULL) IS NOT NULL THEN granted:=granted+1; END IF;
  END IF;
 END LOOP;
 RETURN granted;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_evaluate(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- The approval hook. score_ledger rows come only from gm_approve (approve, auto-approve, quiz grade). Box points are
-- gm_score_adjustments rows, which never fire this trigger (depth 0). A box problem can never block an approval: anything but a
-- transient lock/serialization failure rolls back only the box work (subtransaction) and is recorded in audit_events.
CREATE FUNCTION public.gm_r56_after_score() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE st text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_boxes b WHERE b.campaign_id=NEW.campaign_id AND b.active AND b.trigger_kind<>'manual') THEN RETURN NULL; END IF;
 BEGIN
  PERFORM public.gm_r56_evaluate(NEW.campaign_id,NEW.run_id,NEW.profile_id,NEW.group_id);
 EXCEPTION
  WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN RAISE;
  WHEN OTHERS THEN
   GET STACKED DIAGNOSTICS st=RETURNED_SQLSTATE;
   INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
    SELECT c.organization_id,c.id,NULL,'box.evaluate_failed',NEW.profile_id,jsonb_build_object('sqlstate',st,'run_id',NEW.run_id) FROM public.campaigns c WHERE c.id=NEW.campaign_id;
 END;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_after_score() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER gm_r56_box_eval AFTER INSERT ON public.score_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_r56_after_score();

-- Bonus task gate: a hidden task accepts a report only from a participant who unlocked it through a box (same report path).
CREATE FUNCTION public.gm_r56_hidden_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=NEW.mission_id)
  AND NOT EXISTS(SELECT 1 FROM public.gm_r56_mission_unlocks u WHERE u.run_id=NEW.run_id AND u.profile_id=NEW.profile_id AND u.mission_id=NEW.mission_id) THEN
  RAISE EXCEPTION 'Mission unavailable' USING errcode='23514'; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_hidden_gate() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER gm_r56_hidden_gate BEFORE INSERT ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.gm_r56_hidden_gate();

-- ---------- owner / staff RPCs (service_role only, called by campaign-api) ----------
-- Who may act: 'manage' = owner only; 'grant' = owner or staff with the S42 'review' permission (group scoped).
CREATE FUNCTION public.gm_r56_actor_scope(p_actor uuid, p_campaign uuid, p_need text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE s jsonb;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF public.gm_s42_owner(p_actor,p_campaign) THEN RETURN '{"role":"owner","group_id":null}'::jsonb; END IF;
 IF p_need='manage' THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 s:=public.gm_s42_scope(p_actor,p_campaign,'review');
 RETURN s;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_actor_scope(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_actor_scope(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.gm_r56_box_list(p_actor uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE s jsonb; owner_ boolean; c public.campaigns%ROWTYPE; rows_ jsonb;
BEGIN
 s:=public.gm_r56_actor_scope(p_actor,p_campaign,'grant'); owner_:=s->>'role'='owner';
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT coalesce(jsonb_agg(public.gm_r56_box_json(b,owner_) ORDER BY b.created_at,b.id),'[]') INTO rows_ FROM public.gm_r56_boxes b WHERE b.campaign_id=p_campaign;
 RETURN jsonb_build_object('campaign_id',p_campaign,'role',s->>'role','group_id',s->'group_id','can_manage',owner_,
  'editable',c.status IN ('DRAFT','FREE_ACTIVE','LIVE'),'boxes',rows_,
  'hidden_missions',CASE WHEN owner_ THEN (SELECT coalesce(jsonb_agg(h.mission_id ORDER BY h.created_at),'[]') FROM public.gm_r56_hidden_missions h WHERE h.campaign_id=p_campaign) ELSE '[]'::jsonb END,
  'levels',(SELECT jsonb_agg(public.gm_r56_level_at(c.levels,i)) FROM generate_series(0,coalesce(jsonb_array_length(c.levels),5)-1) i),
  'locks',jsonb_build_object('random_rewards',false,'raffle_tickets',false,'group_points',false,'sale',false));
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_list(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_list(uuid,uuid) TO service_role;

-- Create (p_box NULL) or update (p_box + p_version) a box. A no-op write changes nothing (no audit, no version bump).
CREATE FUNCTION public.gm_r56_box_save(p_owner uuid, p_campaign uuid, p_box uuid, p_version integer, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; b public.gm_r56_boxes%ROWTYPE; rw jsonb; t jsonb; v_stock integer; v_max integer; v_active boolean; v_mission uuid; r jsonb; v_tm uuid; v_tv bigint;
BEGIN
 PERFORM public.gm_r56_actor_scope(p_owner,p_campaign,'manage');
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 rw:=public.gm_r56_validate(p_campaign,p_input);
 t:=p_input->'trigger';
 v_stock:=CASE WHEN p_input->'prize_stock' IS NULL OR p_input->'prize_stock'='null'::jsonb THEN NULL ELSE (p_input->>'prize_stock')::integer END;
 v_max:=CASE WHEN p_input->'max_grants' IS NULL OR p_input->'max_grants'='null'::jsonb THEN NULL ELSE (p_input->>'max_grants')::integer END;
 v_active:=coalesce((p_input->>'active')::boolean,true);
 v_tm:=CASE WHEN t->>'kind'='special_mission' THEN (t->>'mission_id')::uuid END;
 v_tv:=CASE WHEN t->>'kind' IN ('level','points','approved_reports','missions_completed','group_goal','streak','campaign_points') THEN (t->>'value')::bigint END;
 IF p_box IS NULL THEN
  IF (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=p_campaign)>=30 THEN RAISE EXCEPTION 'Too many boxes' USING errcode='22023'; END IF;
  INSERT INTO public.gm_r56_boxes(campaign_id,design,title,teaser,rewards,trigger_kind,trigger_value,trigger_mission,prize_stock,max_grants,active,created_by)
   VALUES(p_campaign,p_input->>'design',p_input->>'title',coalesce(p_input->>'teaser',''),rw,t->>'kind',v_tv,
    v_tm,v_stock,v_max,v_active,p_owner) RETURNING * INTO b;
 ELSE
  SELECT * INTO b FROM public.gm_r56_boxes WHERE id=p_box AND campaign_id=p_campaign FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  IF p_version IS NULL OR b.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
  IF (v_stock IS NOT NULL AND v_stock<b.prize_reserved) OR (v_max IS NOT NULL AND v_max<b.granted_count) THEN RAISE EXCEPTION 'Limit below what was already given' USING errcode='23514'; END IF;
  IF b.design=p_input->>'design' AND b.title=p_input->>'title' AND b.teaser=coalesce(p_input->>'teaser','') AND b.rewards=rw AND b.trigger_kind=t->>'kind'
   AND b.trigger_value IS NOT DISTINCT FROM v_tv AND b.trigger_mission IS NOT DISTINCT FROM v_tm
   AND b.prize_stock IS NOT DISTINCT FROM v_stock AND b.max_grants IS NOT DISTINCT FROM v_max AND b.active=v_active THEN
   RETURN jsonb_build_object('box',public.gm_r56_box_json(b,true),'changed',false); END IF;
  UPDATE public.gm_r56_boxes SET design=p_input->>'design',title=p_input->>'title',teaser=coalesce(p_input->>'teaser',''),rewards=rw,trigger_kind=t->>'kind',
   trigger_value=v_tv,trigger_mission=v_tm,
   prize_stock=v_stock,max_grants=v_max,active=v_active,version=version+1,updated_at=clock_timestamp() WHERE id=b.id RETURNING * INTO b;
 END IF;
 -- A box that unlocks a task hides that task from everyone else (owner intent; audited).
 FOR r IN SELECT value FROM jsonb_array_elements(rw) WHERE value->>'kind'='unlock_mission' LOOP
  v_mission:=(r->>'mission_id')::uuid;
  INSERT INTO public.gm_r56_hidden_missions(mission_id,campaign_id) VALUES(v_mission,p_campaign) ON CONFLICT DO NOTHING;
  IF FOUND THEN
   INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_owner,'box.mission_hidden',v_mission,jsonb_build_object('hidden',true));
   UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
  END IF;
 END LOOP;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'box.saved',b.id,jsonb_build_object('version',b.version,'design',b.design,'trigger',b.trigger_kind,'active',b.active,'rewards',(SELECT jsonb_agg(x->>'kind') FROM jsonb_array_elements(rw) x)));
 RETURN jsonb_build_object('box',public.gm_r56_box_json(b,true),'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_save(uuid,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_save(uuid,uuid,uuid,integer,jsonb) TO service_role;

-- Codes pool: owner adds codes (each handed out once). Duplicates inside a box are ignored. Codes are never read back.
CREATE FUNCTION public.gm_r56_box_codes_add(p_owner uuid, p_campaign uuid, p_box uuid, p_codes jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE b public.gm_r56_boxes%ROWTYPE; c public.campaigns%ROWTYPE; x jsonb; added integer:=0; total integer;
BEGIN
 PERFORM public.gm_r56_actor_scope(p_owner,p_campaign,'manage');
 IF jsonb_typeof(p_codes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_codes) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid codes' USING errcode='22023'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT * INTO b FROM public.gm_r56_boxes WHERE id=p_box AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT b.rewards @> '[{"kind":"code"}]' THEN RAISE EXCEPTION 'Box has no code reward' USING errcode='22023'; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(p_codes) LOOP
  IF jsonb_typeof(x)<>'string' OR char_length(x#>>'{}') NOT BETWEEN 1 AND 64 OR (x#>>'{}')<>btrim(x#>>'{}') OR (x#>>'{}') ~ '[<>[:cntrl:][:space:]]' THEN
   RAISE EXCEPTION 'Invalid codes' USING errcode='22023'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.gm_r56_box_codes WHERE box_id=b.id)+jsonb_array_length(p_codes)>2000 THEN RAISE EXCEPTION 'Too many codes' USING errcode='22023'; END IF;
 INSERT INTO public.gm_r56_box_codes(box_id,campaign_id,code) SELECT b.id,p_campaign,e.value#>>'{}' FROM jsonb_array_elements(p_codes) e ON CONFLICT(box_id,code) DO NOTHING;
 GET DIAGNOSTICS added=ROW_COUNT;
 SELECT count(*) INTO total FROM public.gm_r56_box_codes WHERE box_id=b.id;
 IF added>0 THEN
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_owner,'box.codes_added',b.id,jsonb_build_object('added',added,'total',total));
 END IF;
 RETURN jsonb_build_object('box_id',b.id,'added',added,'total',total,'left',(SELECT count(*) FROM public.gm_r56_box_codes WHERE box_id=b.id AND grant_id IS NULL));
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_codes_add(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_codes_add(uuid,uuid,uuid,jsonb) TO service_role;

-- Manual grant by the owner or a reviewing staff member (group scoped). Idempotent per request id.
-- SECURITY DEFINER only to reach the private grant core; every caller check is here, before it.
CREATE FUNCTION public.gm_r56_box_grant(p_actor uuid, p_campaign uuid, p_box uuid, p_profile uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE r public.campaign_runs%ROWTYPE; g public.gm_r56_box_grants%ROWTYPE; v_id uuid; c public.campaigns%ROWTYPE;
BEGIN
 IF p_request IS NULL OR p_box IS NULL OR p_profile IS NULL THEN RAISE EXCEPTION 'Invalid grant' USING errcode='22023'; END IF;
 PERFORM public.gm_r56_actor_scope(p_actor,p_campaign,'grant');
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign run not active' USING errcode='22023'; END IF;
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE run_id=r.id AND request_id=p_request;
 IF FOUND THEN
  IF g.box_id<>p_box OR g.profile_id<>p_profile OR g.source<>'manual' THEN RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505'; END IF;
  RETURN jsonb_build_object('grant_id',g.id,'replayed',true,'points',g.points,'state',g.state);
 END IF;
 -- Staff: the participant must be in their group scope (this also locks the profile row first: same lock order as approvals).
 IF NOT public.gm_s42_review_allowed(p_actor,p_campaign,p_profile) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF c.status NOT IN ('FREE_ACTIVE','LIVE') OR r.status<>'ACTIVE' THEN RAISE EXCEPTION 'Campaign run not active' USING errcode='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_boxes WHERE id=p_box AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 v_id:=public.gm_r56_grant_core(p_box,r.id,p_profile,'manual',p_actor,p_request);
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE id=v_id;
 RETURN jsonb_build_object('grant_id',g.id,'replayed',false,'points',g.points,'state',g.state);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid) TO service_role;

-- Granted/opened boxes (owner: all; staff: their group). p_filter 'pending' = physical prizes waiting to be handed over.
-- Never returns codes, texts or other box content.
CREATE FUNCTION public.gm_r56_box_grants(p_actor uuid, p_campaign uuid, p_filter text, p_before timestamptz, p_before_id uuid, p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE s jsonb; g uuid; rows_ jsonb; lim integer:=least(greatest(coalesce(p_limit,50),1),100);
BEGIN
 IF p_filter IS NULL OR p_filter NOT IN ('all','pending') OR (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 s:=public.gm_r56_actor_scope(p_actor,p_campaign,'grant'); g:=(s->>'group_id')::uuid;
 SELECT coalesce(jsonb_agg(x.j ORDER BY x.created_at DESC,x.id DESC),'[]') INTO rows_ FROM (
  SELECT gr.id,gr.created_at,jsonb_build_object('grant_id',gr.id,'box_id',gr.box_id,'title',gr.title,'design',gr.design,'profile_id',gr.profile_id,'alias',pp.alias,
   'group_id',pp.group_id,'source',gr.source,'state',gr.state,'granted_at',gr.created_at,'opened_at',gr.opened_at,'points',gr.points,
   'prize_name',gr.prize_name,'prize_state',gr.prize_state) AS j
  FROM public.gm_r56_box_grants gr JOIN public.participant_profiles pp ON pp.id=gr.profile_id AND pp.campaign_id=gr.campaign_id
  WHERE gr.campaign_id=p_campaign AND (g IS NULL OR pp.group_id=g) AND (p_filter='all' OR gr.prize_state='PENDING')
   AND (p_before IS NULL OR (gr.created_at,gr.id)<(p_before,p_before_id))
  ORDER BY gr.created_at DESC,gr.id DESC LIMIT lim) x;
 RETURN jsonb_build_object('campaign_id',p_campaign,'grants',rows_,
  'next',CASE WHEN jsonb_array_length(rows_)=lim THEN jsonb_build_object('before',rows_->(lim-1)->'granted_at','before_id',rows_->(lim-1)->'grant_id') END);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_grants(uuid,uuid,text,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_grants(uuid,uuid,text,timestamptz,uuid,integer) TO service_role;

-- Physical prize handed over (REDEEMED) or cancelled (stock returns). Idempotent: the same target state again changes nothing.
CREATE FUNCTION public.gm_r56_box_redeem(p_actor uuid, p_campaign uuid, p_grant uuid, p_state text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE g public.gm_r56_box_grants%ROWTYPE; c public.campaigns%ROWTYPE;
BEGIN
 IF p_grant IS NULL OR p_state IS NULL OR p_state NOT IN ('REDEEMED','CANCELLED') THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 PERFORM public.gm_r56_actor_scope(p_actor,p_campaign,'grant');
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE id=p_grant AND campaign_id=p_campaign;
 IF NOT FOUND OR g.prize_state IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF NOT public.gm_s42_review_allowed(p_actor,p_campaign,g.profile_id) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 PERFORM 1 FROM public.gm_r56_boxes WHERE id=g.box_id FOR UPDATE;
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE id=p_grant FOR UPDATE;
 IF g.prize_state=p_state THEN RETURN jsonb_build_object('grant_id',g.id,'prize_state',g.prize_state,'changed',false); END IF;
 IF g.prize_state<>'PENDING' THEN RAISE EXCEPTION 'Report already decided' USING errcode='23514'; END IF;
 UPDATE public.gm_r56_box_grants SET prize_state=p_state,prize_decided_at=clock_timestamp(),prize_decided_by=p_actor WHERE id=g.id;
 IF p_state='CANCELLED' THEN UPDATE public.gm_r56_boxes SET prize_reserved=prize_reserved-1 WHERE id=g.box_id AND prize_reserved>0; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_actor,CASE p_state WHEN 'REDEEMED' THEN 'box.prize_redeemed' ELSE 'box.prize_cancelled' END,g.id,jsonb_build_object('box_id',g.box_id,'profile_id',g.profile_id));
 RETURN jsonb_build_object('grant_id',g.id,'prize_state',p_state,'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_redeem(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_redeem(uuid,uuid,uuid,text) TO service_role;

-- Action history (owner): the box.* audit rows of this campaign, newest first. Metadata never holds a code or a text.
CREATE FUNCTION public.gm_r56_box_history(p_owner uuid, p_campaign uuid, p_before timestamptz, p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE rows_ jsonb; lim integer:=least(greatest(coalesce(p_limit,50),1),100);
BEGIN
 PERFORM public.gm_r56_actor_scope(p_owner,p_campaign,'manage');
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'action',a.action,'subject_id',a.subject_id,'actor',CASE WHEN a.actor_id IS NULL THEN 'system' WHEN a.actor_id=p_owner THEN 'owner' ELSE 'staff' END,
   'metadata',a.metadata,'at',a.created_at) ORDER BY a.created_at DESC,a.id DESC),'[]') INTO rows_
  FROM (SELECT * FROM public.audit_events WHERE campaign_id=p_campaign AND action LIKE 'box.%' AND (p_before IS NULL OR created_at<p_before)
        ORDER BY created_at DESC,id DESC LIMIT lim) a;
 RETURN jsonb_build_object('campaign_id',p_campaign,'events',rows_);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_box_history(uuid,uuid,timestamptz,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_box_history(uuid,uuid,timestamptz,integer) TO service_role;

-- Hide/show a task (bonus task for box unlocks). Showing again is refused while a box still unlocks it.
CREATE FUNCTION public.gm_r56_mission_hidden(p_owner uuid, p_campaign uuid, p_mission uuid, p_hidden boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; was boolean;
BEGIN
 IF p_mission IS NULL OR p_hidden IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 PERFORM public.gm_r56_actor_scope(p_owner,p_campaign,'manage');
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 was:=EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE mission_id=p_mission);
 IF was=p_hidden THEN RETURN jsonb_build_object('mission_id',p_mission,'hidden',p_hidden,'changed',false); END IF;
 IF p_hidden THEN INSERT INTO public.gm_r56_hidden_missions(mission_id,campaign_id) VALUES(p_mission,p_campaign);
 ELSE
  IF EXISTS(SELECT 1 FROM public.gm_r56_boxes b WHERE b.campaign_id=p_campaign AND b.active AND b.rewards @> jsonb_build_array(jsonb_build_object('kind','unlock_mission','mission_id',p_mission::text))) THEN
   RAISE EXCEPTION 'Task is unlocked by an active box' USING errcode='23514'; END IF;
  DELETE FROM public.gm_r56_hidden_missions WHERE mission_id=p_mission;
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_owner,'box.mission_hidden',p_mission,jsonb_build_object('hidden',p_hidden));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
 RETURN jsonb_build_object('mission_id',p_mission,'hidden',p_hidden,'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_mission_hidden(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_mission_hidden(uuid,uuid,uuid,boolean) TO service_role;

-- ---------- participant RPCs (credential checked like R48) ----------
CREATE FUNCTION public.gm_r56_participant(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS public.campaigns
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.profile_credentials pc
  JOIN public.participant_profiles pp ON pp.id=pc.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
  JOIN public.campaign_runs r ON r.campaign_id=pp.campaign_id AND r.id=p_run
  JOIN public.participations pa ON pa.run_id=r.id AND pa.profile_id=pp.id
  JOIN public.campaigns ca ON ca.id=pp.campaign_id
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now() LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 RETURN c;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_participant(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_participant(uuid,uuid,uuid,text) TO service_role;

-- The participant's boxes. A sealed box carries no content (no peeking); opened boxes carry their content.
CREATE FUNCTION public.gm_r56_my_boxes(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; boxes_ jsonb; own bigint; next_ jsonb; missions_ jsonb;
BEGIN
 c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT coalesce(jsonb_agg(jsonb_build_object('grant_id',g.id,'design',g.design,'title',g.title,'teaser',g.teaser,'state',g.state,'granted_at',g.created_at,
   'opened_at',g.opened_at,'content',CASE WHEN g.state='OPENED' THEN g.content END,'prize_state',CASE WHEN g.state='OPENED' THEN g.prize_state END) ORDER BY g.created_at DESC,g.id DESC),'[]')
  INTO boxes_ FROM (SELECT * FROM public.gm_r56_box_grants WHERE run_id=p_run AND profile_id=p_profile ORDER BY created_at DESC,id DESC LIMIT 100) g;
 own:=public.gm_r56_own_points(p_run,p_profile);
 SELECT coalesce(jsonb_agg(x.j ORDER BY x.at_),'[]') INTO next_ FROM (
  SELECT jsonb_build_object('design',b.design,'title',b.title,'teaser',b.teaser,'kind',b.trigger_kind,
    'at',CASE b.trigger_kind WHEN 'level' THEN public.gm_r56_level_at(c.levels,b.trigger_value::integer) ELSE b.trigger_value END,
    'level',CASE WHEN b.trigger_kind='level' THEN b.trigger_value END) AS j,
   CASE b.trigger_kind WHEN 'level' THEN public.gm_r56_level_at(c.levels,b.trigger_value::integer) ELSE b.trigger_value END AS at_
  FROM public.gm_r56_boxes b WHERE b.campaign_id=p_campaign AND b.active AND b.trigger_kind IN ('level','points')
   AND NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants g WHERE g.box_id=b.id AND g.run_id=p_run AND g.profile_id=p_profile AND g.source='auto')
   AND CASE b.trigger_kind WHEN 'level' THEN public.gm_r56_level_at(c.levels,b.trigger_value::integer) ELSE b.trigger_value END IS NOT NULL
  ORDER BY 2 LIMIT 3) x;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'description',m.description,'impact_unit',m.impact_unit,'points_per_step',m.points_per_step,
   'step_size',m.step_size,'field_schema',m.field_schema,'proof_mode',m.proof_mode,'repeat_mode',lower(m.repeat_mode),'daily_limit',m.daily_limit,'verify_mode',m.verify_mode) ORDER BY u.created_at),'[]')
  INTO missions_ FROM public.gm_r56_mission_unlocks u JOIN public.gm_r56_box_grants g ON g.id=u.grant_id AND g.state='OPENED'
  JOIN public.missions m ON m.id=u.mission_id AND m.is_active
  WHERE u.run_id=p_run AND u.profile_id=p_profile;
 RETURN jsonb_build_object('campaign_id',p_campaign,'run_id',p_run,'profile_id',p_profile,'boxes',boxes_,'own_points',own,'next',next_,'missions',missions_,
  'streak',public.gm_r56_streak(p_run,p_profile,c.timezone)-'last_day');
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_my_boxes(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_my_boxes(uuid,uuid,uuid,text) TO service_role;

-- Open a box: atomic and idempotent. The rewards were already given at grant time; opening only reveals them, so a second device,
-- a refresh or a retry with any request id gets the same content and can never grant anything twice.
CREATE FUNCTION public.gm_r56_open_box(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text, p_grant uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; g public.gm_r56_box_grants%ROWTYPE; replayed boolean:=true;
BEGIN
 IF p_grant IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO g FROM public.gm_r56_box_grants WHERE id=p_grant AND run_id=p_run AND profile_id=p_profile AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF g.state='SEALED' THEN
  UPDATE public.gm_r56_box_grants SET state='OPENED',open_request_id=p_request,opened_at=clock_timestamp() WHERE id=g.id RETURNING * INTO g;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,c.id,NULL,'box.opened',g.id,jsonb_build_object('box_id',g.box_id,'profile_id',g.profile_id));
  replayed:=false;
 END IF;
 RETURN jsonb_build_object('grant_id',g.id,'design',g.design,'title',g.title,'state',g.state,'opened_at',g.opened_at,'content',g.content,
  'prize_state',g.prize_state,'replayed',replayed,'same_request',g.open_request_id=p_request);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r56_open_box(uuid,uuid,uuid,text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r56_open_box(uuid,uuid,uuid,text,uuid,uuid) TO service_role;

-- ---------- redefinitions (guarded above by md5; each is the SAME function text with one exact, asserted insertion) ----------
DO $patch$ DECLARE d text; n text; f record; BEGIN
 FOR f IN SELECT * FROM (VALUES
  ('public.gm_public_snapshot_payload_v2(uuid)','FROM (SELECT * FROM public.missions WHERE campaign_id=c.id AND is_active ORDER BY created_at,id LIMIT 100) m',
   'FROM (SELECT * FROM public.missions WHERE campaign_id=c.id AND is_active AND NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions hm WHERE hm.mission_id=missions.id) ORDER BY created_at,id LIMIT 100) m'),
  ('public.gm_public_snapshot_payload(uuid)','from public.missions where campaign_id=c.id and is_active=true',
   'from public.missions where campaign_id=c.id and is_active=true and not exists(select 1 from public.gm_r56_hidden_missions hm where hm.mission_id=missions.id)'),
  ('public.gm_public_campaign_story(uuid)','AND EXISTS(SELECT 1 FROM public.missions m WHERE m.id=(x.value->>''mission_id'')::uuid',
   'AND EXISTS(SELECT 1 FROM public.missions m WHERE NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions hm WHERE hm.mission_id=m.id) AND m.id=(x.value->>''mission_id'')::uuid'),
  ('public.gm_admin_campaign_record(uuid,uuid)','''raffles'',false,''wheel'',false)',
   '''raffles'',false,''wheel'',false,''surprise_boxes'',true,''surprise_boxes_random'',false,''surprise_boxes_raffle_tickets'',false,''surprise_boxes_group_points'',false)')
 ) AS x(sig,old_,new_) LOOP
  d:=pg_get_functiondef(f.sig::regprocedure);
  IF (length(d)-length(replace(d,f.old_,'')))/length(f.old_)<>1 THEN RAISE EXCEPTION 'R56_VERSION_DRIFT: patch anchor missing in %',f.sig USING errcode='55000'; END IF;
  n:=replace(d,f.old_,f.new_);
  EXECUTE n;
 END LOOP;
END $patch$;

DO $verify$ DECLARE snap text:=pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure); v1 text:=pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure);
 story text:=pg_get_functiondef('public.gm_public_campaign_story(uuid)'::regprocedure); rec text:=pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure); BEGIN
 IF snap NOT LIKE '%gm_r56_hidden_missions%' OR v1 NOT LIKE '%gm_r56_hidden_missions%' OR story NOT LIKE '%gm_r56_hidden_missions%' OR rec NOT LIKE '%''surprise_boxes'',true%'
  OR snap ~ 'gm_r56_box' OR v1 ~ 'gm_r56_box' OR story ~ 'gm_r56_box' OR rec ~ 'gm_r56_box'
  OR has_table_privilege('anon','public.gm_r56_boxes','SELECT') OR has_table_privilege('authenticated','public.gm_r56_box_grants','SELECT')
  OR has_table_privilege('authenticated','public.gm_r56_box_codes','SELECT') OR has_table_privilege('anon','public.gm_r56_box_codes','SELECT')
  OR has_function_privilege('anon','public.gm_r56_open_box(uuid,uuid,uuid,text,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r56_my_boxes(uuid,uuid,uuid,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r56_box_save(uuid,uuid,uuid,integer,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r56_evaluate(uuid,uuid,uuid,uuid)','EXECUTE')
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_r56_box_eval' AND tgrelid='public.score_ledger'::regclass)
  OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.gm_score_adjustments'::regclass AND tgname LIKE 'gm_r56%')
  OR (SELECT pick_mode FROM (SELECT column_default AS pick_mode FROM information_schema.columns WHERE table_name='gm_r56_boxes' AND column_name='pick_mode') z)<>'''all''::text' THEN
  RAISE EXCEPTION 'R56 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
