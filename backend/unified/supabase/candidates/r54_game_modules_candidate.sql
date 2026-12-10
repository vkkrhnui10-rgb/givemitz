-- R54 candidate: missing game modules through the EXISTING scoring engine. NOT APPLIED. Disposable PG first.
-- 2026-12-10, Claude (worker 1). Needs R53 (and so R52, R51, R33, R30/R31, R39, R48). Never edits applied migration history.
-- One engine: submissions -> gm_approve -> score_ledger (immutable). No new score/points table. Multipliers never stack (max x2).
--  * Daily challenge (אתגר יומי): campaigns.daily_challenge_enabled (owner switch gm_r54_set_daily_challenge). The campaign's active
--    special tasks rotate one per campaign-local day; a report SENT that day for that task is worth x2 when approved
--    (BEFORE INSERT trigger on score_ledger next to R33's, audited in gm_r33_bonus_base). No schedule table, no cron.
--  * Flash task (משימת בזק): missions.available_until (+ existing scheduled_from) via gm_r54_flash_window; reports after the
--    window are refused in gm_enforce_mission_schedule (P2103). Points are the task's own.
--  * Quiz (חידון): private answer key gm_r54_quiz_keys (gm_r54_quiz read/save/clear, owner only). One attempt per participant;
--    graded in the report path (gm_submit -> BEFORE trigger marks quiz+MANUAL so R39 never approves it -> AFTER trigger
--    gm_r54_quiz_grade approves through gm_approve or rejects). gm_r54_quiz_answer = gm_submit + the graded result.
--    The key is never in the snapshot, the mission catalog, field_schema, or any participant read.
--  * Reward shop (R30/R31): exposed. Snapshot campaign.reward_shop (switch only), owner record reward_shop_enabled; a switch
--    change republishes once. Orders never touch score_ledger, so spending never lowers ranking.
--  * Raffles and wheel stay locked (P2302 / no module). Owner record capabilities say so.
--  * Snapshot v2 missions: available_until, quiz (boolean). campaign: daily_challenge, reward_shop.
--  * Owner record: daily_challenge_enabled, reward_shop_enabled, capabilities{...}. Mission catalog: available_until, quiz.
-- Cost: every new read is campaign- or profile-scoped (indexed); nothing scans the whole platform.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r30_shops') IS NULL OR to_regclass('public.gm_r33_bonus_windows') IS NULL OR to_regclass('public.gm_personal_goals') IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_r39_auto_approve') THEN
  RAISE EXCEPTION 'R54_VERSION_DRIFT: R30/R33/R39/R48 not applied' USING errcode='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='gm_r53_studio_history_document_check') THEN
  RAISE EXCEPTION 'R54_VERSION_DRIFT: R53 not applied' USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='missions' AND column_name='available_until')
  OR to_regclass('public.gm_r54_quiz_keys') IS NOT NULL THEN RAISE EXCEPTION 'R54_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'e26ec0aaae9bba76fe41e87852779151'
  OR md5(pg_get_functiondef('public.gm_admin_campaign_record(uuid,uuid)'::regprocedure))<>'8c7067ed878b033c1101be23b01e2c22'
  OR md5(pg_get_functiondef('public.gm_admin_mission_catalog(uuid,uuid)'::regprocedure))<>'66a67a5b616777a76fe33e03691fd68f'
  OR md5(pg_get_functiondef('public.gm_enforce_mission_schedule()'::regprocedure))<>'b8c4112da3f06343d20f5ca845b8f71a'
  OR md5(pg_get_functiondef('public.gm_r33_apply_bonus()'::regprocedure))<>'8220cbb4d04eadf7c3f897193cc5bc5f'
  OR md5(pg_get_functiondef('public.gm_approve(uuid,uuid)'::regprocedure))<>'a20ca0455d99e7ae37fa1d4bdfdb6901'
  OR md5(pg_get_functiondef('public.gm_reject_submission(uuid,uuid,text)'::regprocedure))<>'b9678531c571ceae77a785e051c38662'
  OR md5(pg_get_functiondef('public.gm_set_campaign_modules(uuid,uuid,jsonb)'::regprocedure))<>'978e090d4de51b2bcf47a38879147449' THEN
  RAISE EXCEPTION 'R54_VERSION_DRIFT: snapshot v2, owner record, mission catalog, schedule, R33 bonus, approve/reject or modules changed' USING errcode='55000'; END IF;
END $guard$;

ALTER TABLE public.campaigns ADD COLUMN daily_challenge_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.missions ADD COLUMN available_until timestamptz;
ALTER TABLE public.missions ADD CONSTRAINT gm_r54_missions_flash_window CHECK (available_until IS NULL OR scheduled_from IS NULL OR available_until>scheduled_from);

-- Quiz answer keys. Private: RLS on, no grant to anon/authenticated, never read by a public or participant projection.
CREATE TABLE public.gm_r54_quiz_keys(
 mission_id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 correct text NOT NULL CHECK(char_length(correct) BETWEEN 1 AND 80),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(mission_id,campaign_id) REFERENCES public.missions(id,campaign_id) ON DELETE CASCADE
);
ALTER TABLE public.gm_r54_quiz_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r54_quiz_keys FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_r54_quiz_keys TO service_role;
CREATE INDEX gm_r54_quiz_keys_campaign_idx ON public.gm_r54_quiz_keys(campaign_id);
-- Daily challenge rotation reads a campaign's special tasks on every approval of that campaign (only when switched on).
CREATE INDEX gm_r54_missions_special_idx ON public.missions(campaign_id,created_at,id) WHERE is_special AND is_active;

-- Today's challenge task: active special tasks of the campaign rotate one per campaign-local day (stable day index).
CREATE FUNCTION public.gm_r54_challenge_mission(p_campaign uuid, p_day date) RETURNS uuid
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH sp AS (SELECT m.id, row_number() OVER (ORDER BY m.created_at,m.id)-1 AS rn, count(*) OVER () AS n
             FROM public.missions m WHERE m.campaign_id=p_campaign AND m.is_special AND m.is_active)
 SELECT sp.id FROM sp WHERE sp.rn=mod(p_day-DATE '2000-01-01', sp.n::integer)
$f$;
REVOKE ALL ON FUNCTION public.gm_r54_challenge_mission(uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r54_challenge_mission(uuid,date) TO service_role;

-- Owner switch for the daily challenge (same shape as R48's personal-goal switch).
CREATE FUNCTION public.gm_r54_set_daily_challenge(p_owner uuid, p_campaign uuid, p_on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_on IS NULL THEN RAISE EXCEPTION 'INVALID_ARGUMENT' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id
  WHERE ca.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 IF c.daily_challenge_enabled=p_on THEN RETURN jsonb_build_object('campaign_id',c.id,'daily_challenge_enabled',p_on,'changed',false); END IF;
 UPDATE public.campaigns SET daily_challenge_enabled=p_on, updated_at=clock_timestamp() WHERE id=c.id;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'campaign.daily_challenge.updated',c.id,jsonb_build_object('on',p_on));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
 RETURN jsonb_build_object('campaign_id',c.id,'daily_challenge_enabled',p_on,'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_set_daily_challenge(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r54_set_daily_challenge(uuid,uuid,boolean) TO service_role;

-- Daily challenge multiplier, inside the ONE scoring engine: a BEFORE INSERT trigger on score_ledger, next to R33's.
-- A report SENT on a campaign-local day for that day's challenge task is worth x2 when approved. Never stacks with R33/R49
-- (a row R33 already doubled is left alone). Audited in the same gm_r33_bonus_base column. Ledger rows stay immutable.
CREATE FUNCTION public.gm_r54_apply_daily_challenge() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE on_ boolean; tz text; sent timestamptz; mission uuid;
BEGIN
 IF NEW.gm_r33_bonus_base IS NOT NULL OR NEW.submission_id IS NULL THEN RETURN NEW; END IF;
 SELECT c.daily_challenge_enabled,c.timezone INTO on_,tz FROM public.campaigns c WHERE c.id=NEW.campaign_id;
 IF NOT coalesce(on_,false) THEN RETURN NEW; END IF;
 SELECT s.created_at,s.mission_id INTO sent,mission FROM public.submissions s JOIN public.campaign_runs r ON r.id=s.run_id AND r.campaign_id=s.campaign_id
  WHERE s.id=NEW.submission_id AND s.run_id=NEW.run_id AND s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.status='APPROVED'
   AND s.created_at>=r.starts_at AND s.created_at<r.ends_at;
 IF sent IS NOT NULL AND mission=public.gm_r54_challenge_mission(NEW.campaign_id,(sent AT TIME ZONE tz)::date) THEN
  NEW.gm_r33_bonus_base:=NEW.amount;
  NEW.amount:=least(NEW.amount*2,100000000::bigint);
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_apply_daily_challenge() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r54_daily_challenge_before_insert BEFORE INSERT ON public.score_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_r54_apply_daily_challenge();

-- Flash task window (owner). Start = scheduled_from, end = available_until. Points are the task's own.
CREATE FUNCTION public.gm_r54_flash_window(p_owner uuid, p_campaign uuid, p_mission uuid, p_version integer, p_starts timestamptz, p_ends timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; m public.missions%ROWTYPE; v_now timestamptz:=clock_timestamp(); v_from timestamptz; v_until timestamptz;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_mission IS NULL OR p_version IS NULL OR (p_ends IS NULL AND p_starts IS NOT NULL) THEN
  RAISE EXCEPTION 'Invalid flash window' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_s42_owner(p_owner,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 SELECT * INTO m FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF m.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
 IF p_ends IS NULL THEN v_from:=m.scheduled_from; v_until:=NULL;
 ELSE
  v_from:=p_starts; v_until:=p_ends;
  IF p_ends<=v_now OR p_ends<=coalesce(p_starts,v_now) OR p_ends-coalesce(p_starts,v_now)>interval '7 days' OR p_starts>v_now+interval '60 days' THEN
   RAISE EXCEPTION 'Invalid flash window' USING errcode='22023'; END IF;
 END IF;
 IF m.scheduled_from IS NOT DISTINCT FROM v_from AND m.available_until IS NOT DISTINCT FROM v_until THEN
  RETURN jsonb_build_object('mission_id',m.id,'version',m.version,'scheduled_from',m.scheduled_from,'available_until',m.available_until,'changed',false); END IF;
 UPDATE public.missions SET scheduled_from=v_from,available_until=v_until,version=version+1 WHERE id=m.id RETURNING * INTO m;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'mission.flash_window.updated',m.id,jsonb_build_object('starts_at',v_from,'ends_at',v_until));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
 RETURN jsonb_build_object('mission_id',m.id,'version',m.version,'scheduled_from',m.scheduled_from,'available_until',m.available_until,'changed',true);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_flash_window(uuid,uuid,uuid,integer,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r54_flash_window(uuid,uuid,uuid,integer,timestamptz,timestamptz) TO service_role;

-- Quiz configuration (owner). The correct answer is stored only in gm_r54_quiz_keys.
CREATE FUNCTION public.gm_r54_quiz(p_owner uuid, p_campaign uuid, p_action text, p_mission uuid, p_version integer, p_options jsonb, p_correct text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; m public.missions%ROWTYPE; k public.gm_r54_quiz_keys%ROWTYPE; locked boolean; schema_ jsonb; opt jsonb; n integer;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('read','save','clear') OR p_owner IS NULL OR p_campaign IS NULL OR p_mission IS NULL THEN
  RAISE EXCEPTION 'Invalid quiz request' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_s42_owner(p_owner,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='read' THEN SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 ELSE SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='read' THEN SELECT * INTO m FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign;
 ELSE SELECT * INTO m FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign FOR UPDATE; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO k FROM public.gm_r54_quiz_keys WHERE mission_id=m.id;
 locked:=EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=p_campaign AND s.mission_id=m.id);
 IF p_action<>'read' THEN
  IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
  IF p_version IS NULL OR m.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
  IF locked THEN RAISE EXCEPTION 'Quiz locked after answers' USING errcode='23514'; END IF;
 END IF;
 IF p_action='save' THEN
  IF m.proof_mode<>'NONE' THEN RAISE EXCEPTION 'Quiz needs no proof' USING errcode='23514'; END IF;
  IF jsonb_typeof(p_options) IS DISTINCT FROM 'array' OR jsonb_array_length(p_options) NOT BETWEEN 2 AND 6 OR p_correct IS NULL THEN
   RAISE EXCEPTION 'Invalid quiz' USING errcode='22023'; END IF;
  FOR opt IN SELECT value FROM jsonb_array_elements(p_options) LOOP
   IF jsonb_typeof(opt)<>'string' OR char_length(opt#>>'{}') NOT BETWEEN 1 AND 80 OR (opt#>>'{}')<>btrim(opt#>>'{}') OR (opt#>>'{}') ~ '[[:cntrl:]<>]' THEN
    RAISE EXCEPTION 'Invalid quiz' USING errcode='22023'; END IF;
  END LOOP;
  SELECT count(DISTINCT value) INTO n FROM jsonb_array_elements(p_options);
  IF n<>jsonb_array_length(p_options) OR NOT (p_options @> jsonb_build_array(p_correct)) THEN RAISE EXCEPTION 'Invalid quiz' USING errcode='22023'; END IF;
  schema_:=jsonb_build_array(jsonb_build_object('id','answer','type','choice','required',true,'options',p_options));
  IF k.mission_id IS NOT NULL AND k.correct=p_correct AND m.field_schema=schema_ AND m.repeat_mode='ONCE' AND m.verify_mode='MANUAL' AND m.task_kind='quiz' AND m.step_size=1 THEN
   RETURN jsonb_build_object('mission_id',m.id,'configured',true,'options',p_options,'correct',k.correct,'version',m.version,'locked',locked,'changed',false); END IF;
  UPDATE public.missions SET field_schema=schema_,repeat_mode='ONCE',daily_limit=NULL,verify_mode='MANUAL',task_kind='quiz',step_size=1,version=version+1
   WHERE id=m.id RETURNING * INTO m;
  INSERT INTO public.gm_r54_quiz_keys(mission_id,campaign_id,correct) VALUES(m.id,p_campaign,p_correct)
   ON CONFLICT(mission_id) DO UPDATE SET correct=excluded.correct,updated_at=clock_timestamp() RETURNING * INTO k;
 ELSIF p_action='clear' THEN
  IF k.mission_id IS NULL THEN
   RETURN jsonb_build_object('mission_id',m.id,'configured',false,'options',NULL,'correct',NULL,'version',m.version,'locked',locked,'changed',false); END IF;
  DELETE FROM public.gm_r54_quiz_keys WHERE mission_id=m.id;
  UPDATE public.missions SET field_schema='[{"id":"quantity","type":"number","required":true}]'::jsonb,version=version+1 WHERE id=m.id RETURNING * INTO m;
  k:=NULL;
 END IF;
 IF p_action<>'read' THEN
  -- The audit row never stores the answer.
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,c.id,p_owner,'mission.quiz.'||p_action,m.id,jsonb_build_object('version',m.version));
  UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
 END IF;
 RETURN jsonb_build_object('mission_id',m.id,'configured',k.mission_id IS NOT NULL,
  'options',CASE WHEN k.mission_id IS NOT NULL THEN (SELECT f->'options' FROM jsonb_array_elements(m.field_schema) f WHERE f->>'id'='answer' LIMIT 1) END,
  'correct',k.correct,'version',m.version,'locked',locked,'changed',p_action<>'read');
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_quiz(uuid,uuid,text,uuid,integer,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r54_quiz(uuid,uuid,text,uuid,integer,jsonb,text) TO service_role;

-- Quiz grading inside the one report path: after gm_submit inserts the report (the BEFORE trigger already marked it
-- quiz + MANUAL so R39 never auto-approves it), the answer is compared with the private key. Correct: gm_approve
-- (normal points, same ledger). Wrong: rejected with a fixed reason (0 points). Runs as the campaign owner, like R39.
CREATE FUNCTION public.gm_r54_quiz_grade() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE v_owner uuid; v_correct text;
BEGIN
 SELECT k.correct INTO v_correct FROM public.gm_r54_quiz_keys k WHERE k.mission_id=NEW.mission_id AND k.campaign_id=NEW.campaign_id;
 SELECT o.owner_id INTO v_owner FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=NEW.campaign_id;
 IF v_correct IS NULL OR v_owner IS NULL THEN RAISE EXCEPTION 'Quiz unavailable' USING errcode='23514'; END IF;
 IF NEW.answers->>'answer' IS NOT DISTINCT FROM v_correct THEN PERFORM public.gm_approve(v_owner,NEW.id);
 ELSE PERFORM public.gm_reject_submission(v_owner,NEW.id,'תשובה שגויה'); END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_quiz_grade() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r54_quiz_grade AFTER INSERT ON public.submissions FOR EACH ROW
 WHEN (NEW.status='PENDING' AND (NEW.rules_snapshot->>'quiz')='true') EXECUTE FUNCTION public.gm_r54_quiz_grade();

-- Participant quiz answer: the SAME report path (gm_submit), quantity 1, answers {answer}. Idempotent per request id.
CREATE FUNCTION public.gm_r54_quiz_answer(p_campaign uuid, p_run uuid, p_mission uuid, p_profile uuid, p_credential_hash text, p_request uuid, p_answer text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE v_existed boolean; v_id uuid; s public.submissions%ROWTYPE; pts bigint;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_mission IS NULL OR p_profile IS NULL OR p_request IS NULL OR p_answer IS NULL
  OR char_length(p_answer) NOT BETWEEN 1 AND 80 OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid report data' USING errcode='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys k WHERE k.mission_id=p_mission AND k.campaign_id=p_campaign) THEN
  RAISE EXCEPTION 'Mission unavailable' USING errcode='23514'; END IF;
 v_existed:=EXISTS(SELECT 1 FROM public.submissions WHERE run_id=p_run AND profile_id=p_profile AND client_request_id=p_request);
 v_id:=public.gm_submit(p_campaign,p_run,p_mission,p_profile,p_credential_hash,p_request,1,jsonb_build_object('answer',p_answer));
 SELECT * INTO s FROM public.submissions WHERE id=v_id;
 IF s.status NOT IN ('APPROVED','REJECTED') OR (s.rules_snapshot->>'quiz') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Quiz unavailable' USING errcode='23514'; END IF;
 SELECT amount INTO pts FROM public.score_ledger WHERE submission_id=v_id;
 RETURN jsonb_build_object('submission_id',v_id,'correct',s.status='APPROVED','status',s.status,'points',coalesce(pts,0),'replayed',v_existed);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_quiz_answer(uuid,uuid,uuid,uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r54_quiz_answer(uuid,uuid,uuid,uuid,text,uuid,text) TO service_role;

-- The reward shop switch is now public (campaign.reward_shop): republish the snapshot once when it really changes.
CREATE FUNCTION public.gm_r54_shop_republish() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $f$
BEGIN
 IF TG_OP='INSERT' OR NEW.enabled IS DISTINCT FROM OLD.enabled THEN
  UPDATE public.gm_public_snapshot_jobs SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=NEW.campaign_id;
 END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r54_shop_republish() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r54_shop_republish AFTER INSERT OR UPDATE ON public.gm_r30_shops FOR EACH ROW EXECUTE FUNCTION public.gm_r54_shop_republish();

CREATE OR REPLACE FUNCTION public.gm_enforce_mission_schedule()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE m public.missions%ROWTYPE; v_zone text; v_now timestamptz; v_today date; v_start timestamptz; v_end timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:submit-budget:'||NEW.run_id::text||':'||NEW.profile_id::text,34571));
 -- Additional campaign/profile fence preserves recurrence through run transitions.
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:recurrence:'||NEW.campaign_id::text||':'||NEW.profile_id::text||':'||NEW.mission_id::text,38038));
 SELECT * INTO m FROM public.missions WHERE id=NEW.mission_id AND campaign_id=NEW.campaign_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Mission unavailable' USING errcode='42501'; END IF;
 SELECT timezone INTO v_zone FROM public.campaigns WHERE id=NEW.campaign_id;
 v_now:=clock_timestamp();
 NEW.created_at:=v_now;
 IF m.scheduled_from IS NOT NULL AND v_now<m.scheduled_from THEN RAISE EXCEPTION 'Mission not started' USING errcode='P2103'; END IF;
 -- R54 flash task: closed after its window.
 IF m.available_until IS NOT NULL AND v_now>=m.available_until THEN RAISE EXCEPTION 'Mission closed' USING errcode='P2103'; END IF;
 -- R54 quiz: exactly one attempt per participant (a wrong answer uses it too), graded by gm_r54_quiz_grade, never by R39.
 IF EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys k WHERE k.mission_id=m.id) THEN
  IF EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.mission_id=NEW.mission_id)
  THEN RAISE EXCEPTION 'Mission already submitted' USING errcode='P2101'; END IF;
  NEW.rules_snapshot:=NEW.rules_snapshot||'{"verify_mode":"MANUAL","quiz":true}'::jsonb;
  RETURN NEW;
 END IF;
 IF m.repeat_mode='UNLIMITED' THEN RETURN NEW; END IF;
 IF m.repeat_mode='ONCE' THEN
  IF EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.mission_id=NEW.mission_id AND s.status<>'REJECTED')
  THEN RAISE EXCEPTION 'Mission already submitted' USING errcode='P2101'; END IF;
 ELSIF m.repeat_mode='DAILY' THEN
  v_today:=(v_now AT TIME ZONE v_zone)::date;
  v_start:=v_today::timestamp AT TIME ZONE v_zone;
  v_end:=(v_today+1)::timestamp AT TIME ZONE v_zone;
  IF (SELECT count(*) FROM public.submissions s WHERE s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.mission_id=NEW.mission_id AND s.status<>'REJECTED' AND s.created_at>=v_start AND s.created_at<v_end)>=coalesce(m.daily_limit,1)
  THEN RAISE EXCEPTION 'Mission daily limit reached' USING errcode='P2102'; END IF;
 ELSE RAISE EXCEPTION 'Invalid repeat mode' USING errcode='22023';
 END IF;
 RETURN NEW;
END $function$;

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
  SELECT coalesce(jsonb_agg(jsonb_build_object('mission',f.title,'points',f.amount,'group_id',f.group_id,'minute',f.event_minute)||CASE WHEN privacy='hidden' THEN '{}'::jsonb ELSE jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(f.alias,1)||'.' ELSE f.alias END) END ORDER BY f.created_at DESC,f.id DESC),'[]') INTO v_feed FROM (
   SELECT l.id,l.created_at,date_trunc('minute',l.created_at) AS event_minute,l.amount,l.group_id,m.title,p.alias FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=c.id JOIN public.participant_profiles p ON p.id=l.profile_id AND p.campaign_id=c.id AND p.archived_at IS NULL WHERE l.campaign_id=c.id AND l.run_id=r.id AND l.created_at<=v_now-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 12
  ) f;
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
 RETURN jsonb_build_object('daily_challenge_enabled',c.daily_challenge_enabled,'reward_shop_enabled',coalesce((SELECT s.enabled FROM public.gm_r30_shops s WHERE s.campaign_id=c.id),false),
  'capabilities',jsonb_build_object('daily_challenge',true,'flash_tasks',true,'quiz',true,'reward_shop',true,'studio_history_v1',true,'raffles',false,'wheel',false))||jsonb_build_object('search_indexable',c.search_indexable,'levels',coalesce(c.levels,'[]'::jsonb),'personal_goal_enabled',c.personal_goal_enabled,'paid_credit',(SELECT jsonb_build_object('order_id',po.id,'plan_code',po.plan_code,'activate_by',po.verified_at+interval '30 days') FROM public.payment_orders po WHERE po.campaign_id=c.id AND po.state='VERIFIED' AND po.verified_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions pr WHERE pr.order_id=po.id) ORDER BY po.verified_at,po.id LIMIT 1))||jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'status',c.status,'org_kind',c.org_kind,'plan_code',c.plan_code,'goal_unit',c.goal_unit,'goal_amount',c.goal_amount,'strategy',c.strategy,'competition',c.competition_mode,'theme_key',c.theme_key,'description',c.description,'cover_url',c.cover_url,'logo_url',c.logo_url,'name_privacy',c.name_privacy,'config_revision',c.config_revision,'version',c.config_revision,'revision',c.config_revision,'created_at',c.created_at,'duration_days',c.duration_days,'duration_hours',c.duration_days*24,'start_mode',c.start_mode,'requested_start_date',c.requested_start_date,'groups',g,'entitlement',e)||e;
END $function$;

CREATE OR REPLACE FUNCTION public.gm_admin_mission_catalog(p_owner uuid, p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_status text; v_rows jsonb;
BEGIN
 SELECT c.status INTO v_status FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'title',m.title,'activity_key',m.activity_key,
  'impact_unit',m.impact_unit,'step_size',m.step_size,
  'points_per_step',m.points_per_step,'entries_per_step',m.entries_per_step,
  'verify_mode',m.verify_mode,'is_active',m.is_active,'version',m.version,
  'proof_mode',m.proof_mode,'field_schema',m.field_schema,'description',m.description,'task_kind',m.task_kind,
  'repeat_mode',m.repeat_mode,'daily_limit',m.daily_limit,
  'scheduled_from',m.scheduled_from,'is_special',m.is_special,'available_until',m.available_until,'quiz',EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys k WHERE k.mission_id=m.id),
  'created_at',m.created_at
 ) ORDER BY m.created_at,m.id),'[]'::jsonb) INTO v_rows
 FROM public.missions m WHERE m.campaign_id=p_campaign;
 RETURN jsonb_build_object('campaign_id',p_campaign,'campaign_status',v_status,
    'editable',v_status IN ('DRAFT','FREE_ACTIVE','LIVE'),'missions',v_rows);
END $function$;

REVOKE ALL ON FUNCTION public.gm_enforce_mission_schedule() FROM PUBLIC,anon,authenticated;

DO $verify$ DECLARE snap text:=pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure); BEGIN
 IF snap NOT LIKE '%''daily_challenge''%' OR snap NOT LIKE '%''reward_shop''%' OR snap NOT LIKE '%''available_until''%' OR snap NOT LIKE '%''proof_mode'',m.proof_mode%'
  OR snap LIKE '%k.correct%' OR snap LIKE '%gm_r30_orders%' OR snap LIKE '%gm_r30_wallet%'
  OR pg_get_functiondef('public.gm_admin_mission_catalog(uuid,uuid)'::regprocedure) LIKE '%correct%'
  OR pg_get_functiondef('public.gm_enforce_mission_schedule()'::regprocedure) NOT LIKE '%Mission closed%'
  OR has_table_privilege('anon','public.gm_r54_quiz_keys','SELECT') OR has_table_privilege('authenticated','public.gm_r54_quiz_keys','SELECT')
  OR has_function_privilege('anon','public.gm_r54_quiz_answer(uuid,uuid,uuid,uuid,text,uuid,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r54_quiz(uuid,uuid,text,uuid,integer,jsonb,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r54_flash_window(uuid,uuid,uuid,integer,timestamptz,timestamptz)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r54_set_daily_challenge(uuid,uuid,boolean)','EXECUTE') THEN
  RAISE EXCEPTION 'R54 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
