-- R63 candidate: schools and remote learning (למידה מרחוק לבתי ספר). NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (worker "schools"). Needs S34 (gm_adjust_score), S42/S45 (staff), R3/R59 (private proof), R54 (flash windows).
-- Trust based. NO Zoom or any other external integration: a lesson/assignment is an ordinary task.
--  * Reporting modes per task (gm_r63_task_modes, chosen by the owner or a manager with 'participants'):
--     self    : students report themselves (the existing gm_submit path; optional daily time window; optional photo proof R3/R59)
--     teacher : ONLY a teacher marks attendance/completion (a self report is refused with P2103 by gm_r63_submit_gate)
--     both    : either. A teacher mark approves a PENDING self report of the same day instead of creating a second one.
--  * Teacher marking = an ordinary submission created on the student's behalf (client_request_id derived from task+student+day,
--    so a retry or a second teacher is a no-op) and approved by the canonical gm_approve as the teacher (her S42 'review' scope,
--    her class only). score_ledger is written ONLY by gm_approve. Each mark is recorded (who, when) in gm_r63_marks.
--    Undo (short window, default 15 min) and re-mark are compensating rows through gm_adjust_score (no ledger row is ever changed).
--  * Teacher role = an S42 staff member with role 'guide' (her class = group_id) and the 'review' permission, plus a teacher
--    permission set in gm_r63_teachers (can_mark, can_bonus). Invited with the existing team invite; a pending invite may be
--    flagged as a teacher invite (gm_r63_teacher_invites) and the flags apply when it is accepted. Audited.
--  * Bonus ("לצ'פר"): ONLY through gm_adjust_score. gm_adjust_score is patched (one anchor, md5-guarded) to accept, besides the
--    owner, an actor that gm_r63_bonus/gm_r63_mark delegated inside the same transaction (transaction-local setting + scope
--    re-check). Per-student and per-teacher daily caps, reason without personal details, idempotent per request id, audited.
--  * Roster import: minimal fields only (class, name, optional hashed student number). Classes become campaign groups,
--    students become participant profiles (no e-mail, no phone, no ID number: there is no column for them). Re-import with the
--    same stable key updates instead of duplicating. Profiles are enrolled in the active run, and in every new run (trigger).
--  * Claim: a personal card = a recovery key (the existing recover-profile flow binds the device; the secret is created in the
--    organiser's browser, only its hash is stored), or a class code (hash stored) + choosing an unclaimed name.
--  * Removing a student: name and everything identifying is erased (alias, claim secrets, credentials, report texts, proofs
--    queued for deletion, roster key); anonymous point rows stay because the ledger is immutable (class totals stay correct).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_score_adjustments') IS NULL OR to_regclass('public.gm_campaign_staff') IS NULL OR to_regclass('public.gm_staff_invites') IS NULL
  OR to_regclass('public.gm_private_proofs') IS NULL OR to_regclass('public.gm_profile_recovery') IS NULL
  OR to_regprocedure('public.gm_approve(uuid,uuid)') IS NULL OR to_regprocedure('public.gm_s42_scope(uuid,uuid,text)') IS NULL
  OR to_regprocedure('public.gm_s45_manage_allowed(uuid,uuid,text)') IS NULL OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL
  OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='missions' AND column_name='available_until') THEN
  RAISE EXCEPTION 'R63_VERSION_DRIFT: S34/S42/S45/S46/R3/R54 not applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r63_marks') IS NOT NULL OR to_regclass('public.gm_r63_roster') IS NOT NULL OR to_regclass('public.gm_r63_teachers') IS NOT NULL THEN
  RAISE EXCEPTION 'R63_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)'::regprocedure))<>'e1e36955a3c65d1aa5c976bbe5243f99' THEN
  RAISE EXCEPTION 'R63_VERSION_DRIFT: gm_adjust_score changed' USING errcode='55000'; END IF;
END $guard$;

-- ---------- tables (private: RLS on, no grant to anon/authenticated/service_role; only SECURITY DEFINER functions read them) ----------
CREATE TABLE public.gm_r63_settings(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 bonus_student_daily integer NOT NULL DEFAULT 10 CHECK(bonus_student_daily BETWEEN 1 AND 200),
 bonus_teacher_daily integer NOT NULL DEFAULT 100 CHECK(bonus_teacher_daily BETWEEN 1 AND 5000),
 undo_minutes integer NOT NULL DEFAULT 15 CHECK(undo_minutes BETWEEN 1 AND 120),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());

CREATE TABLE public.gm_r63_teachers(
 campaign_id uuid NOT NULL,
 user_id uuid NOT NULL,
 can_mark boolean NOT NULL DEFAULT true,
 can_bonus boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(campaign_id,user_id),
 FOREIGN KEY(campaign_id,user_id) REFERENCES public.gm_campaign_staff(campaign_id,user_id) ON DELETE CASCADE,
 CHECK(can_mark OR can_bonus));

CREATE TABLE public.gm_r63_teacher_invites(
 invite_id uuid PRIMARY KEY REFERENCES public.gm_staff_invites(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 can_mark boolean NOT NULL DEFAULT true,
 can_bonus boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL,
 CHECK(can_mark OR can_bonus));

CREATE TABLE public.gm_r63_task_modes(
 mission_id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('self','teacher','both')),
 window_start time,
 window_end time,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(mission_id,campaign_id) REFERENCES public.missions(id,campaign_id) ON DELETE CASCADE,
 CHECK((window_start IS NULL)=(window_end IS NULL) AND (window_start IS NULL OR window_end>window_start)));
CREATE INDEX gm_r63_task_modes_campaign ON public.gm_r63_task_modes(campaign_id);

CREATE TABLE public.gm_r63_marks(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 run_id uuid NOT NULL,
 mission_id uuid NOT NULL,
 profile_id uuid NOT NULL,
 group_id uuid,
 day date NOT NULL,
 submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE RESTRICT,
 source text NOT NULL CHECK(source IN ('teacher','self_approved','self_existing')),
 awarded boolean NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 1000),
 marked_by uuid NOT NULL,
 marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 undone_at timestamptz,
 undone_by uuid,
 UNIQUE(mission_id,profile_id,day),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE RESTRICT,
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE RESTRICT);
CREATE INDEX gm_r63_marks_day ON public.gm_r63_marks(campaign_id,day,group_id);
CREATE INDEX gm_r63_marks_profile ON public.gm_r63_marks(profile_id,day);

CREATE TABLE public.gm_r63_bonuses(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 run_id uuid NOT NULL,
 request_id uuid NOT NULL,
 profile_id uuid NOT NULL,
 group_id uuid,
 actor_id uuid NOT NULL,
 day date NOT NULL,
 points integer NOT NULL CHECK(points BETWEEN 1 AND 200),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 1 AND 120),
 correction_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(run_id,request_id),
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE RESTRICT);
CREATE INDEX gm_r63_bonuses_student_day ON public.gm_r63_bonuses(campaign_id,day,profile_id);
CREATE INDEX gm_r63_bonuses_actor_day ON public.gm_r63_bonuses(campaign_id,day,actor_id);

-- Roster: the stable import key is a hash (class+name, or a student number hashed in the organiser's browser, then again here).
CREATE TABLE public.gm_r63_roster(
 profile_id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 ext_key_hash text NOT NULL CHECK(ext_key_hash ~ '^[0-9a-f]{64}$'),
 key_kind text NOT NULL CHECK(key_kind IN ('class_name','student_number')),
 imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 card_issued_at timestamptz,
 UNIQUE(campaign_id,ext_key_hash),
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE CASCADE);
CREATE INDEX gm_r63_roster_campaign ON public.gm_r63_roster(campaign_id);

CREATE TABLE public.gm_r63_imports(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 payload_hash text NOT NULL,
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(campaign_id,request_id));

CREATE TABLE public.gm_r63_class_codes(
 group_id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 code_hash text NOT NULL UNIQUE CHECK(code_hash ~ '^[0-9a-f]{64}$'),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(group_id,campaign_id) REFERENCES public.campaign_groups(id,campaign_id) ON DELETE CASCADE);

CREATE TABLE public.gm_r63_claims(
 request_hash text PRIMARY KEY CHECK(request_hash ~ '^[0-9a-f]{64}$'),
 campaign_id uuid NOT NULL,
 profile_id uuid NOT NULL,
 credential_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id) ON DELETE CASCADE);

DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['gm_r63_settings','gm_r63_teachers','gm_r63_teacher_invites','gm_r63_task_modes','gm_r63_marks','gm_r63_bonuses','gm_r63_roster','gm_r63_imports','gm_r63_class_codes','gm_r63_claims'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
END $rls$;

-- ---------- helpers ----------
CREATE FUNCTION public.gm_r63_uuid(p text) RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid FROM (SELECT md5(p) h) x $f$;

CREATE FUNCTION public.gm_r63_cfg(p_campaign uuid) RETURNS public.gm_r63_settings LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce((SELECT s FROM public.gm_r63_settings s WHERE s.campaign_id=p_campaign),
  ROW(p_campaign,10,100,15,clock_timestamp())::public.gm_r63_settings) $f$;

-- Plain short text (a name, a class, a reason): no markup, no control characters, no long digit runs (ID/phone), no e-mail.
CREATE FUNCTION public.gm_r63_clean(p text, p_max integer) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $f$
DECLARE v text;
BEGIN
 v:=regexp_replace(btrim(coalesce(p,'')),'\s+',' ','g');
 IF char_length(v)<1 OR char_length(v)>p_max OR v ~ '[<>]' OR v ~ '[[:cntrl:]]' OR v ~ '[0-9]{5,}' OR v ~ '@' THEN RETURN NULL; END IF;
 RETURN v;
END $f$;

CREATE FUNCTION public.gm_r63_local_day(p_campaign uuid) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT (clock_timestamp() AT TIME ZONE c.timezone)::date FROM public.campaigns c WHERE c.id=p_campaign $f$;

CREATE FUNCTION public.gm_r63_active_run(p_campaign uuid) RETURNS public.campaign_runs LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT r FROM public.campaign_runs r JOIN public.campaigns c ON c.id=r.campaign_id
 WHERE r.campaign_id=p_campaign AND r.status='ACTIVE' AND clock_timestamp()>=r.starts_at AND clock_timestamp()<r.ends_at
  AND ((r.mode='FREE' AND c.status='FREE_ACTIVE') OR (r.mode='LIVE' AND c.status='LIVE'))
 ORDER BY r.created_at DESC LIMIT 1 $f$;

-- Who may do what. need: read | mark | bonus | manage | cards.
--  owner: everything, all classes. manager/guide with S45 'participants': manage (+mark, all classes via 'review').
--  teacher (gm_r63_teachers + active guide with 'review' + class): mark/bonus/cards/read in her class only.
CREATE FUNCTION public.gm_r63_scope(p_actor uuid, p_campaign uuid, p_need text) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE s public.gm_campaign_staff%ROWTYPE; t public.gm_r63_teachers%ROWTYPE; manage boolean;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR NOT public.gm_s46_actor_allowed(p_actor) OR p_need NOT IN ('read','mark','bonus','manage','cards') THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF public.gm_s42_owner(p_actor,p_campaign) THEN
  RETURN jsonb_build_object('role','owner','group_id',NULL,'can_mark',true,'can_bonus',true,'manage',true); END IF;
 SELECT * INTO s FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND user_id=p_actor AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 manage:=s.group_id IS NULL AND 'participants'=ANY(s.permissions);
 SELECT * INTO t FROM public.gm_r63_teachers WHERE campaign_id=p_campaign AND user_id=p_actor;
 IF FOUND AND (s.role<>'guide' OR s.group_id IS NULL OR NOT 'review'=ANY(s.permissions)) THEN t:=NULL; END IF;
 IF p_need='manage' AND NOT manage THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_need='mark' AND NOT (coalesce(t.can_mark,false) OR (manage AND 'review'=ANY(s.permissions))) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_need='bonus' AND NOT coalesce(t.can_bonus,false) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_need IN ('read','cards') AND NOT (manage OR t.user_id IS NOT NULL) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('role',CASE WHEN t.user_id IS NOT NULL THEN 'teacher' ELSE s.role END,
  'group_id',CASE WHEN manage THEN NULL ELSE s.group_id END,
  'can_mark',coalesce(t.can_mark,false) OR (manage AND 'review'=ANY(s.permissions)),'can_bonus',coalesce(t.can_bonus,false),'manage',manage);
END $f$;

CREATE FUNCTION public.gm_r63_in_scope(p_scope jsonb, p_group uuid) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT p_scope->>'group_id' IS NULL OR (p_group IS NOT NULL AND p_group=(p_scope->>'group_id')::uuid) $f$;

-- gm_adjust_score accepts a non-owner ONLY when gm_r63_adjust (below) delegated exactly this actor/campaign/profile inside the
-- current transaction AND the actor's R63 scope still covers the student. Nothing else sets this setting.
CREATE FUNCTION public.gm_r63_adjust_delegated(p_actor uuid, p_campaign uuid, p_profile uuid) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE sc jsonb; g uuid; need text;
BEGIN
 need:=split_part(coalesce(current_setting('givemitz.r63_delegate',true),''),'|',2);
 IF need NOT IN ('mark','bonus') OR split_part(current_setting('givemitz.r63_delegate',true),'|',1)<>p_actor::text||':'||p_campaign::text||':'||p_profile::text THEN RETURN false; END IF;
 sc:=public.gm_r63_scope(p_actor,p_campaign,need);
 SELECT group_id INTO g FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL;
 RETURN FOUND AND public.gm_r63_in_scope(sc,g);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $f$;

CREATE FUNCTION public.gm_r63_adjust(p_actor uuid, p_campaign uuid, p_run uuid, p_profile uuid, p_request uuid, p_delta bigint, p_reason text, p_need text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE r jsonb;
BEGIN
 PERFORM set_config('givemitz.r63_delegate',p_actor::text||':'||p_campaign::text||':'||p_profile::text||'|'||p_need,true);
 r:=public.gm_adjust_score(p_actor,p_campaign,p_run,p_profile,p_request,p_delta,p_reason);
 PERFORM set_config('givemitz.r63_delegate','',true);
 RETURN r;
END $f$;

-- ---------- submission gate: teacher-only tasks and daily windows (self reports only; a teacher mark passes) ----------
CREATE FUNCTION public.gm_r63_submit_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE t public.gm_r63_task_modes%ROWTYPE; lt time;
BEGIN
 SELECT * INTO t FROM public.gm_r63_task_modes WHERE mission_id=NEW.mission_id;
 IF NOT FOUND OR coalesce(current_setting('givemitz.r63_mark',true),'')='on' THEN RETURN NEW; END IF;
 IF t.mode='teacher' THEN RAISE EXCEPTION 'Mission locked: teacher marks this task' USING errcode='P2103'; END IF;
 IF t.window_start IS NOT NULL THEN
  SELECT (clock_timestamp() AT TIME ZONE c.timezone)::time INTO lt FROM public.campaigns c WHERE c.id=NEW.campaign_id;
  IF lt<t.window_start OR lt>=t.window_end THEN RAISE EXCEPTION 'Mission closed: outside the reporting window' USING errcode='P2103'; END IF;
 END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER gm_r63_submit_gate BEFORE INSERT ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.gm_r63_submit_gate();

-- ---------- new runs: roster students are enrolled automatically (up to the run's participant limit) ----------
CREATE FUNCTION public.gm_r63_on_run() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE room integer;
BEGIN
 IF NEW.status<>'ACTIVE' OR NOT EXISTS(SELECT 1 FROM public.gm_r63_roster WHERE campaign_id=NEW.campaign_id) THEN RETURN NEW; END IF;
 room:=NEW.participant_limit-(SELECT count(*) FROM public.participations WHERE run_id=NEW.id);
 IF room<=0 THEN RETURN NEW; END IF;
 INSERT INTO public.participations(run_id,profile_id,campaign_id)
 SELECT NEW.id,ro.profile_id,NEW.campaign_id FROM public.gm_r63_roster ro JOIN public.participant_profiles p ON p.id=ro.profile_id AND p.archived_at IS NULL
 WHERE ro.campaign_id=NEW.campaign_id AND NOT EXISTS(SELECT 1 FROM public.participations x WHERE x.run_id=NEW.id AND x.profile_id=ro.profile_id)
 ORDER BY ro.imported_at,ro.profile_id LIMIT room ON CONFLICT DO NOTHING;
 RETURN NEW;
END $f$;
CREATE TRIGGER gm_r63_run_enroll AFTER INSERT OR UPDATE OF status ON public.campaign_runs FOR EACH ROW EXECUTE FUNCTION public.gm_r63_on_run();

-- ---------- a pending teacher invite: when accepted, the teacher flags apply (still an ordinary S42 guide) ----------
CREATE FUNCTION public.gm_r63_on_invite_consumed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE ti public.gm_r63_teacher_invites%ROWTYPE; s public.gm_campaign_staff%ROWTYPE; org uuid;
BEGIN
 IF OLD.consumed_at IS NOT NULL OR NEW.consumed_at IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO ti FROM public.gm_r63_teacher_invites WHERE invite_id=NEW.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 SELECT st.* INTO s FROM public.gm_campaign_staff st JOIN auth.users u ON u.id=st.user_id
  WHERE st.campaign_id=NEW.campaign_id AND st.active AND lower(u.email)=NEW.email AND st.role='guide' AND st.group_id IS NOT DISTINCT FROM NEW.group_id AND 'review'=ANY(st.permissions)
  ORDER BY st.created_at DESC LIMIT 1;
 IF FOUND THEN
  INSERT INTO public.gm_r63_teachers(campaign_id,user_id,can_mark,can_bonus,created_by) VALUES(NEW.campaign_id,s.user_id,ti.can_mark,ti.can_bonus,ti.created_by)
  ON CONFLICT(campaign_id,user_id) DO UPDATE SET can_mark=excluded.can_mark,can_bonus=excluded.can_bonus;
  SELECT organization_id INTO org FROM public.campaigns WHERE id=NEW.campaign_id;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(org,NEW.campaign_id,s.user_id,'school.teacher.accepted',s.user_id,jsonb_build_object('group_id',s.group_id,'can_mark',ti.can_mark,'can_bonus',ti.can_bonus));
 END IF;
 DELETE FROM public.gm_r63_teacher_invites WHERE invite_id=NEW.id;
 RETURN NEW;
END $f$;
CREATE TRIGGER gm_r63_invite_consumed AFTER UPDATE OF consumed_at ON public.gm_staff_invites FOR EACH ROW EXECUTE FUNCTION public.gm_r63_on_invite_consumed();

-- ---------- one teacher mark (inside gm_r63_teacher 'mark'). Returns MARKED | ALREADY | SELF_REPORTED ----------
CREATE FUNCTION public.gm_r63_mark_core(p_actor uuid, c public.campaigns, r public.campaign_runs, p_scope jsonb, p_mission uuid, p_profile uuid, p_day date) RETURNS text
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE m public.missions%ROWTYPE; t public.gm_r63_task_modes%ROWTYPE; g uuid; mk public.gm_r63_marks%ROWTYPE; sid uuid; src text; st text;
 v_start timestamptz; v_end timestamptz; amt bigint; req uuid;
BEGIN
 SELECT * INTO t FROM public.gm_r63_task_modes WHERE mission_id=p_mission AND campaign_id=c.id;
 IF NOT FOUND OR t.mode NOT IN ('teacher','both') THEN RAISE EXCEPTION 'Not a teacher-marked task' USING errcode='P2103'; END IF;
 SELECT * INTO m FROM public.missions WHERE id=p_mission AND campaign_id=c.id AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Mission unavailable' USING errcode='23514'; END IF;
 SELECT group_id INTO g FROM public.participant_profiles WHERE id=p_profile AND campaign_id=c.id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT public.gm_r63_in_scope(p_scope,g) THEN RAISE EXCEPTION 'Student unavailable' USING errcode='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.participations WHERE run_id=r.id AND profile_id=p_profile) THEN
  INSERT INTO public.participations(run_id,profile_id,campaign_id) VALUES(r.id,p_profile,c.id) ON CONFLICT DO NOTHING; END IF;
 SELECT * INTO mk FROM public.gm_r63_marks WHERE mission_id=p_mission AND profile_id=p_profile AND day=p_day FOR UPDATE;
 IF FOUND THEN
  IF mk.undone_at IS NULL THEN RETURN 'ALREADY'; END IF;
  -- re-mark after an undo: the compensating correction is reversed (same canonical correction path)
  IF mk.awarded THEN
   SELECT amount INTO amt FROM public.score_ledger WHERE submission_id=mk.submission_id;
   IF coalesce(amt,0)>0 THEN
    PERFORM public.gm_r63_adjust(p_actor,c.id,mk.run_id,p_profile,public.gm_r63_uuid('gm:r63:remark:'||mk.id||':'||(mk.version+1)),amt,'סימון חוזר של המורה','mark');
   END IF;
  END IF;
  UPDATE public.gm_r63_marks SET undone_at=NULL,undone_by=NULL,version=version+1,marked_by=p_actor,marked_at=clock_timestamp() WHERE id=mk.id;
  RETURN 'MARKED';
 END IF;
 v_start:=p_day::timestamp AT TIME ZONE c.timezone; v_end:=(p_day+1)::timestamp AT TIME ZONE c.timezone;
 -- a self report of today: approve it (pending) or keep it (already approved): never a second report
 SELECT id,status INTO sid,st FROM public.submissions WHERE run_id=r.id AND profile_id=p_profile AND mission_id=p_mission AND status<>'REJECTED'
  AND created_at>=v_start AND created_at<v_end ORDER BY (status='PENDING') DESC,created_at LIMIT 1 FOR UPDATE;
 IF FOUND THEN
  IF st='PENDING' THEN PERFORM public.gm_approve(p_actor,sid); src:='self_approved';
  ELSE src:='self_existing'; END IF;
 ELSE
  req:=public.gm_r63_uuid('gm:r63:mark:'||p_mission||':'||p_profile||':'||p_day);
  PERFORM set_config('givemitz.r63_mark','on',true);
  INSERT INTO public.submissions(campaign_id,run_id,mission_id,profile_id,client_request_id,answers,quantity,rules_snapshot)
  VALUES(c.id,r.id,p_mission,p_profile,req,CASE WHEN m.field_schema @> '[{"id":"quantity"}]'::jsonb THEN jsonb_build_object('quantity',least(m.step_size,5000)) ELSE '{}'::jsonb END,least(m.step_size,5000),
   jsonb_build_object('version',m.version,'impact_unit',m.impact_unit,'step_size',m.step_size,'points_per_step',m.points_per_step,
    'entries_per_step',m.entries_per_step,'verify_mode',m.verify_mode,'field_schema',m.field_schema,'marked_by_teacher',true))
  ON CONFLICT(run_id,profile_id,client_request_id) DO NOTHING RETURNING id INTO sid;
  PERFORM set_config('givemitz.r63_mark','',true);
  IF sid IS NULL THEN SELECT id INTO sid FROM public.submissions WHERE run_id=r.id AND profile_id=p_profile AND client_request_id=req; END IF;
  PERFORM public.gm_approve(p_actor,sid);
  src:='teacher';
 END IF;
 INSERT INTO public.gm_r63_marks(campaign_id,run_id,mission_id,profile_id,group_id,day,submission_id,source,awarded,marked_by)
 VALUES(c.id,r.id,p_mission,p_profile,g,p_day,sid,src,src<>'self_existing',p_actor);
 RETURN CASE WHEN src='self_existing' THEN 'SELF_REPORTED' ELSE 'MARKED' END;
END $f$;

-- ---------- teacher screen: roster, mark, unmark, bonus ----------
CREATE FUNCTION public.gm_r63_teacher(p_actor uuid, p_campaign uuid, p_action text, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE sc jsonb; c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; cfg public.gm_r63_settings; d date; it jsonb; res jsonb:='[]'::jsonb;
 st text; n_ok integer:=0; mk public.gm_r63_marks%ROWTYPE; amt bigint; g uuid; pts integer; why text; req uuid; b public.gm_r63_bonuses%ROWTYPE;
 used_student bigint; used_teacher bigint; corr jsonb; grp uuid; mission uuid;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>40000 THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 sc:=public.gm_r63_scope(p_actor,p_campaign,CASE p_action WHEN 'mark' THEN 'mark' WHEN 'unmark' THEN 'mark' WHEN 'bonus' THEN 'bonus' ELSE 'read' END);
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 cfg:=public.gm_r63_cfg(p_campaign);
 d:=public.gm_r63_local_day(p_campaign);

 IF p_action='roster' THEN
  grp:=CASE WHEN p_args ? 'group_id' AND p_args->>'group_id' IS NOT NULL THEN (p_args->>'group_id')::uuid ELSE NULL END;
  IF grp IS NOT NULL AND NOT public.gm_r63_in_scope(sc,grp) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
  grp:=coalesce(grp,(sc->>'group_id')::uuid);
  r:=public.gm_r63_active_run(p_campaign);
  RETURN jsonb_build_object('day',d,'run_id',r.id,'scope',sc,'settings',jsonb_build_object('bonus_student_daily',cfg.bonus_student_daily,'bonus_teacher_daily',cfg.bonus_teacher_daily,'undo_minutes',cfg.undo_minutes),
   'classes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',cg.id,'name',cg.name) ORDER BY cg.name),'[]') FROM public.campaign_groups cg WHERE cg.campaign_id=p_campaign AND public.gm_r63_in_scope(sc,cg.id)),
   'group_id',grp,
   'tasks',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'mode',t.mode,'points',m.points_per_step,'window_start',to_char(t.window_start,'HH24:MI'),'window_end',to_char(t.window_end,'HH24:MI'),
      'open',(m.scheduled_from IS NULL OR m.scheduled_from<=clock_timestamp()) AND (m.available_until IS NULL OR m.available_until>clock_timestamp())) ORDER BY m.created_at,m.id),'[]')
     FROM public.gm_r63_task_modes t JOIN public.missions m ON m.id=t.mission_id WHERE t.campaign_id=p_campaign AND t.mode IN ('teacher','both') AND m.is_active),
   'students',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'alias',p.alias,'group_id',p.group_id,
      'claimed',EXISTS(SELECT 1 FROM public.profile_credentials pc WHERE pc.profile_id=p.id AND pc.revoked_at IS NULL AND pc.expires_at>clock_timestamp()),
      'card_issued',ro.card_issued_at IS NOT NULL,
      'marks',(SELECT coalesce(jsonb_agg(jsonb_build_object('mission_id',x.mission_id,'marked_at',x.marked_at,'source',x.source,'undo_until',x.marked_at+make_interval(mins=>cfg.undo_minutes))),'[]') FROM public.gm_r63_marks x WHERE x.profile_id=p.id AND x.day=d AND x.undone_at IS NULL),
      'bonus_today',(SELECT coalesce(sum(bo.points),0) FROM public.gm_r63_bonuses bo WHERE bo.campaign_id=p_campaign AND bo.day=d AND bo.profile_id=p.id)) ORDER BY p.alias,p.id),'[]')
     FROM (SELECT * FROM public.participant_profiles WHERE campaign_id=p_campaign AND archived_at IS NULL AND (grp IS NULL OR group_id=grp) AND public.gm_r63_in_scope(sc,group_id) ORDER BY alias,id LIMIT 400) p
     LEFT JOIN public.gm_r63_roster ro ON ro.profile_id=p.id),
   'my_bonus_today',(SELECT coalesce(sum(points),0) FROM public.gm_r63_bonuses WHERE campaign_id=p_campaign AND day=d AND actor_id=p_actor));
 END IF;

 IF p_action='mark' THEN
  IF jsonb_typeof(p_args->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p_args->'items') NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Invalid marks' USING errcode='22023'; END IF;
  r:=public.gm_r63_active_run(p_campaign);
  IF r.id IS NULL THEN RAISE EXCEPTION 'Campaign run not active' USING errcode='23514'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(p_args->'items') LOOP
   BEGIN
    st:=public.gm_r63_mark_core(p_actor,c,r,sc,(it->>'mission_id')::uuid,(it->>'profile_id')::uuid,d);
    IF st IN ('MARKED') THEN n_ok:=n_ok+1; END IF;
   EXCEPTION WHEN OTHERS THEN
    st:=CASE SQLSTATE WHEN '42501' THEN 'FORBIDDEN' WHEN 'P2101' THEN 'DONE' WHEN 'P2102' THEN 'DAILY_LIMIT' WHEN 'P2103' THEN 'LOCKED' WHEN '22P02' THEN 'INVALID' WHEN '22023' THEN 'INVALID' ELSE 'REFUSED' END;
   END;
   res:=res||jsonb_build_array(jsonb_build_object('mission_id',it->>'mission_id','profile_id',it->>'profile_id','state',st));
  END LOOP;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,p_campaign,p_actor,'school.marked',NULL,jsonb_build_object('day',d,'items',jsonb_array_length(p_args->'items'),'marked',n_ok));
  RETURN jsonb_build_object('day',d,'results',res);
 END IF;

 IF p_action='unmark' THEN
  BEGIN mission:=(p_args->>'mission_id')::uuid; g:=(p_args->>'profile_id')::uuid; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid unmark' USING errcode='22023'; END;
  SELECT * INTO mk FROM public.gm_r63_marks WHERE campaign_id=p_campaign AND mission_id=mission AND profile_id=g AND day=d FOR UPDATE;
  IF NOT FOUND OR NOT public.gm_r63_in_scope(sc,mk.group_id) THEN RAISE EXCEPTION 'Mark unavailable' USING errcode='42501'; END IF;
  IF mk.undone_at IS NOT NULL THEN RETURN jsonb_build_object('state','ALREADY_UNDONE'); END IF;
  IF mk.marked_at+make_interval(mins=>cfg.undo_minutes)<clock_timestamp() THEN RAISE EXCEPTION 'Undo window closed' USING errcode='23514'; END IF;
  IF mk.awarded THEN
   SELECT amount INTO amt FROM public.score_ledger WHERE submission_id=mk.submission_id;
   IF coalesce(amt,0)>0 THEN
    PERFORM public.gm_r63_adjust(p_actor,p_campaign,mk.run_id,mk.profile_id,public.gm_r63_uuid('gm:r63:undo:'||mk.id||':'||mk.version),-amt,'ביטול סימון של המורה','mark');
   END IF;
  END IF;
  UPDATE public.gm_r63_marks SET undone_at=clock_timestamp(),undone_by=p_actor,version=version+1 WHERE id=mk.id;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,p_campaign,p_actor,'school.unmarked',mk.id,jsonb_build_object('day',d,'mission_id',mk.mission_id));
  RETURN jsonb_build_object('state','UNDONE');
 END IF;

 IF p_action='bonus' THEN
  BEGIN g:=(p_args->>'profile_id')::uuid; req:=(p_args->>'request_id')::uuid; pts:=(p_args->>'points')::integer; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid bonus' USING errcode='22023'; END;
  why:=public.gm_r63_clean(p_args->>'reason',120);
  IF g IS NULL OR req IS NULL OR pts IS NULL OR pts<1 OR pts>cfg.bonus_student_daily OR why IS NULL OR char_length(why)<2 THEN RAISE EXCEPTION 'Invalid bonus' USING errcode='22023'; END IF;
  r:=public.gm_r63_active_run(p_campaign);
  IF r.id IS NULL THEN RAISE EXCEPTION 'Campaign run not active' USING errcode='23514'; END IF;
  SELECT * INTO b FROM public.gm_r63_bonuses WHERE run_id=r.id AND request_id=req;
  IF FOUND THEN
   IF b.profile_id<>g OR b.actor_id<>p_actor OR b.points<>pts OR b.reason<>why THEN RAISE EXCEPTION 'Bonus request already used' USING errcode='23505'; END IF;
   RETURN jsonb_build_object('bonus_id',b.id,'replayed',true,'points',b.points);
  END IF;
  -- caps are counted under per-teacher and per-student locks (no race can pass a cap)
  PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:r63:bonus-actor:'||p_campaign||':'||p_actor,63063));
  SELECT group_id INTO grp FROM public.participant_profiles WHERE id=g AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.gm_r63_in_scope(sc,grp) THEN RAISE EXCEPTION 'Student unavailable' USING errcode='42501'; END IF;
  SELECT coalesce(sum(points),0) INTO used_student FROM public.gm_r63_bonuses WHERE campaign_id=p_campaign AND day=d AND profile_id=g;
  SELECT coalesce(sum(points),0) INTO used_teacher FROM public.gm_r63_bonuses WHERE campaign_id=p_campaign AND day=d AND actor_id=p_actor;
  IF used_student+pts>cfg.bonus_student_daily THEN RAISE EXCEPTION 'GIVEMITZ_BONUS_STUDENT_CAP' USING errcode='23514'; END IF;
  IF used_teacher+pts>cfg.bonus_teacher_daily THEN RAISE EXCEPTION 'GIVEMITZ_BONUS_TEACHER_CAP' USING errcode='23514'; END IF;
  corr:=public.gm_r63_adjust(p_actor,p_campaign,r.id,g,req,pts,'צ''ופר מהמורה: '||why,'bonus');
  INSERT INTO public.gm_r63_bonuses(campaign_id,run_id,request_id,profile_id,group_id,actor_id,day,points,reason,correction_id)
   VALUES(p_campaign,r.id,req,g,grp,p_actor,d,pts,why,(corr->>'correction_id')::uuid) RETURNING * INTO b;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(c.organization_id,p_campaign,p_actor,'school.bonus',b.id,jsonb_build_object('profile_id',g,'points',pts,'day',d));
  RETURN jsonb_build_object('bonus_id',b.id,'replayed',false,'points',pts,'student_today',used_student+pts,'teacher_today',used_teacher+pts);
 END IF;
 RAISE EXCEPTION 'Invalid action' USING errcode='22023';
END $f$;

-- ---------- erase one student (name and everything identifying); anonymous immutable point rows stay ----------
CREATE FUNCTION public.gm_r63_erase(p_actor uuid, p_campaign uuid, p_profile uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; g uuid; n_proofs integer; v_old text;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT group_id,alias INTO g,v_old FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Student unavailable' USING errcode='42501'; END IF;
 UPDATE public.participant_profiles SET alias='תלמיד/ה שהוסר/ה',archived_at=coalesce(archived_at,clock_timestamp()) WHERE id=p_profile;
 UPDATE public.profile_credentials SET revoked_at=clock_timestamp() WHERE profile_id=p_profile AND revoked_at IS NULL;
 DELETE FROM public.gm_profile_recovery WHERE profile_id=p_profile;
 DELETE FROM public.gm_r63_roster WHERE profile_id=p_profile;
 DELETE FROM public.gm_r63_claims WHERE profile_id=p_profile;
 DELETE FROM public.gm_personal_goals WHERE profile_id=p_profile;
 UPDATE public.submissions SET answers='{}'::jsonb,decision_reason=CASE WHEN decision_reason IS NULL THEN NULL ELSE 'הוסר' || ' לבקשה' END WHERE profile_id=p_profile AND (answers<>'{}'::jsonb OR decision_reason IS NOT NULL);
 UPDATE public.gm_private_proofs SET state='DELETING' WHERE profile_id=p_profile AND state NOT IN ('DELETING','DELETED');
 GET DIAGNOSTICS n_proofs=ROW_COUNT;
 UPDATE public.gm_r63_bonuses SET reason='הוסר' WHERE profile_id=p_profile;
 UPDATE public.audit_events SET metadata=metadata-'reason' WHERE campaign_id=p_campaign AND action='score.corrected' AND metadata->>'profile_id'=p_profile::text AND metadata ? 'reason';
 -- review round 2 (P2-R2-01): the name was also COPIED at the time into a box greeting (R56 grant content) and into the
 -- R58 certificate drafts ('people'); both go too. Dynamic so R63 still applies on a database without R56/R58.
 IF to_regclass('public.gm_r56_box_grants') IS NOT NULL THEN
  EXECUTE $q$UPDATE public.gm_r56_box_grants SET content=(SELECT coalesce(jsonb_agg(CASE WHEN x.e->>'kind'='greeting' THEN jsonb_build_object('kind','greeting','text','ברכה אישית (הוסרה לבקשה)') ELSE x.e END ORDER BY x.o),'[]'::jsonb)
    FROM jsonb_array_elements(content) WITH ORDINALITY x(e,o)) WHERE campaign_id=$1 AND profile_id=$2 AND content @> '[{"kind":"greeting"}]'::jsonb$q$ USING p_campaign,p_profile;
 END IF;
 IF to_regclass('public.gm_r58_drafts') IS NOT NULL AND v_old IS NOT NULL THEN
  EXECUTE $q$UPDATE public.gm_r58_drafts SET data=jsonb_set(data,'{people}',(SELECT coalesce(jsonb_agg(CASE WHEN x.e->>'alias'=$2 THEN x.e||jsonb_build_object('alias','תלמיד/ה שהוסר/ה') ELSE x.e END ORDER BY x.o),'[]'::jsonb)
    FROM jsonb_array_elements(data->'people') WITH ORDINALITY x(e,o))) WHERE campaign_id=$1 AND kind='certificates' AND jsonb_typeof(data->'people')='array'
    AND data->'people' @> jsonb_build_array(jsonb_build_object('alias',$2))$q$ USING p_campaign,v_old;
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,p_campaign,p_actor,'school.student_removed',p_profile,jsonb_build_object('group_id',g,'proofs_queued_for_deletion',n_proofs));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=p_campaign;
 RETURN jsonb_build_object('profile_id',p_profile,'removed',true,'proofs_queued_for_deletion',n_proofs);
END $f$;

-- ---------- organiser: settings, teachers, task modes, import, cards, class codes, removal ----------
CREATE FUNCTION public.gm_r63_admin(p_actor uuid, p_campaign uuid, p_action text, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE sc jsonb; c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; cfg public.gm_r63_settings; it jsonb; m public.missions%ROWTYPE; s public.gm_campaign_staff%ROWTYPE;
 inv public.gm_staff_invites%ROWTYPE; prev public.gm_r63_imports%ROWTYPE; cls text; nm text; k text; kk text; h text; gid uuid; pid uuid; rro public.gm_r63_roster%ROWTYPE; pp public.participant_profiles%ROWTYPE;
 n_new integer:=0; n_upd integer:=0; n_same integer:=0; n_cls integer:=0; n_enrolled integer:=0; seen text[]:='{}'; res jsonb; ws time; we time; md text; n integer:=0; dry boolean;
 classes text[]:='{}'; room integer;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>400000 THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 sc:=public.gm_r63_scope(p_actor,p_campaign,CASE WHEN p_action IN ('state') THEN 'read' WHEN p_action IN ('cards','class-code') THEN 'cards' ELSE 'manage' END);
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 cfg:=public.gm_r63_cfg(p_campaign);

 IF p_action='state' THEN
  RETURN jsonb_build_object('capability','schools_v1','scope',sc,'strategy',c.strategy,'timezone',c.timezone,'org_kind',c.org_kind,
   'settings',jsonb_build_object('bonus_student_daily',cfg.bonus_student_daily,'bonus_teacher_daily',cfg.bonus_teacher_daily,'undo_minutes',cfg.undo_minutes),
   'participant_limit',(public.gm_r63_active_run(p_campaign)).participant_limit,
   'enrolled',(SELECT count(*) FROM public.participations WHERE run_id=(public.gm_r63_active_run(p_campaign)).id),
   'task_modes',(SELECT coalesce(jsonb_agg(jsonb_build_object('mission_id',t.mission_id,'mode',t.mode,'window_start',to_char(t.window_start,'HH24:MI'),'window_end',to_char(t.window_end,'HH24:MI'))),'[]') FROM public.gm_r63_task_modes t WHERE t.campaign_id=p_campaign),
   'teachers',CASE WHEN (sc->>'manage')::boolean THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',t.user_id,'group_id',st.group_id,'can_mark',t.can_mark,'can_bonus',t.can_bonus,'active',st.active)),'[]')
     FROM public.gm_r63_teachers t JOIN public.gm_campaign_staff st ON st.campaign_id=t.campaign_id AND st.user_id=t.user_id WHERE t.campaign_id=p_campaign) ELSE '[]'::jsonb END,
   'classes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',cg.id,'name',cg.name,
      'students',(SELECT count(*) FROM public.participant_profiles p WHERE p.group_id=cg.id AND p.archived_at IS NULL),
      'imported',(SELECT count(*) FROM public.gm_r63_roster ro JOIN public.participant_profiles p ON p.id=ro.profile_id WHERE p.group_id=cg.id AND p.archived_at IS NULL),
      'claimed',(SELECT count(*) FROM public.participant_profiles p WHERE p.group_id=cg.id AND p.archived_at IS NULL AND EXISTS(SELECT 1 FROM public.profile_credentials pc WHERE pc.profile_id=p.id AND pc.revoked_at IS NULL AND pc.expires_at>clock_timestamp())),
      'class_code',EXISTS(SELECT 1 FROM public.gm_r63_class_codes cc WHERE cc.group_id=cg.id)) ORDER BY cg.name),'[]')
     FROM public.campaign_groups cg WHERE cg.campaign_id=p_campaign AND public.gm_r63_in_scope(sc,cg.id)));
 END IF;

 IF p_action='settings' THEN
  INSERT INTO public.gm_r63_settings(campaign_id,bonus_student_daily,bonus_teacher_daily,undo_minutes)
  VALUES(p_campaign,(p_args->>'bonus_student_daily')::integer,(p_args->>'bonus_teacher_daily')::integer,(p_args->>'undo_minutes')::integer)
  ON CONFLICT(campaign_id) DO UPDATE SET bonus_student_daily=excluded.bonus_student_daily,bonus_teacher_daily=excluded.bonus_teacher_daily,undo_minutes=excluded.undo_minutes,updated_at=clock_timestamp();
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.settings',p_args);
  RETURN jsonb_build_object('ok',true);
 END IF;

 IF p_action IN ('teacher-set','teacher-remove','teacher-invite') AND NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='teacher-set' THEN
  SELECT * INTO s FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND user_id=(p_args->>'user_id')::uuid AND active FOR UPDATE;
  IF NOT FOUND OR s.role<>'guide' OR s.group_id IS NULL OR NOT 'review'=ANY(s.permissions) THEN RAISE EXCEPTION 'GIVEMITZ_TEACHER_NEEDS_CLASS_REVIEW' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r63_teachers(campaign_id,user_id,can_mark,can_bonus,created_by) VALUES(p_campaign,s.user_id,coalesce((p_args->>'can_mark')::boolean,true),coalesce((p_args->>'can_bonus')::boolean,true),p_actor)
  ON CONFLICT(campaign_id,user_id) DO UPDATE SET can_mark=excluded.can_mark,can_bonus=excluded.can_bonus;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.teacher.set',s.user_id,jsonb_build_object('group_id',s.group_id,'can_mark',(p_args->>'can_mark'),'can_bonus',(p_args->>'can_bonus')));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action='teacher-remove' THEN
  DELETE FROM public.gm_r63_teachers WHERE campaign_id=p_campaign AND user_id=(p_args->>'user_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Teacher unavailable' USING errcode='42501'; END IF;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(c.organization_id,p_campaign,p_actor,'school.teacher.removed',(p_args->>'user_id')::uuid);
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action='teacher-invite' THEN
  SELECT * INTO inv FROM public.gm_staff_invites WHERE campaign_id=p_campaign AND token_hash=p_args->>'token_hash' AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>now();
  IF NOT FOUND OR inv.role<>'guide' OR inv.group_id IS NULL OR NOT 'review'=ANY(inv.permissions) THEN RAISE EXCEPTION 'GIVEMITZ_TEACHER_NEEDS_CLASS_REVIEW' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r63_teacher_invites(invite_id,campaign_id,can_mark,can_bonus,created_by) VALUES(inv.id,p_campaign,coalesce((p_args->>'can_mark')::boolean,true),coalesce((p_args->>'can_bonus')::boolean,true),p_actor)
  ON CONFLICT(invite_id) DO UPDATE SET can_mark=excluded.can_mark,can_bonus=excluded.can_bonus;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.teacher.invited',inv.id,jsonb_build_object('group_id',inv.group_id));
  RETURN jsonb_build_object('ok',true,'invite_id',inv.id);
 END IF;

 IF p_action='task-mode' THEN
  SELECT * INTO m FROM public.missions WHERE id=(p_args->>'mission_id')::uuid AND campaign_id=p_campaign;
  IF NOT FOUND THEN RAISE EXCEPTION 'Mission unavailable' USING errcode='42501'; END IF;
  md:=p_args->>'mode';
  IF md NOT IN ('self','teacher','both') THEN RAISE EXCEPTION 'Invalid mode' USING errcode='22023'; END IF;
  BEGIN ws:=nullif(p_args->>'window_start','')::time; we:=nullif(p_args->>'window_end','')::time; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid window' USING errcode='22023'; END;
  IF (ws IS NULL)<>(we IS NULL) OR (ws IS NOT NULL AND we<=ws) OR (md='teacher' AND ws IS NOT NULL) THEN RAISE EXCEPTION 'Invalid window' USING errcode='22023'; END IF;
  IF md IN ('teacher','both') AND m.proof_mode='REQUIRED' THEN RAISE EXCEPTION 'GIVEMITZ_PROOF_NEEDS_SELF' USING errcode='23514'; END IF;
  IF md='self' AND ws IS NULL THEN DELETE FROM public.gm_r63_task_modes WHERE mission_id=m.id;
  ELSE INSERT INTO public.gm_r63_task_modes(mission_id,campaign_id,mode,window_start,window_end) VALUES(m.id,p_campaign,md,ws,we)
   ON CONFLICT(mission_id) DO UPDATE SET mode=excluded.mode,window_start=excluded.window_start,window_end=excluded.window_end,updated_at=clock_timestamp(); END IF;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.task_mode',m.id,jsonb_build_object('mode',md,'window_start',ws,'window_end',we));
  RETURN jsonb_build_object('ok',true,'mode',md);
 END IF;

 IF p_action='import' THEN
  dry:=coalesce((p_args->>'dry_run')::boolean,false);
  IF jsonb_typeof(p_args->'rows') IS DISTINCT FROM 'array' OR jsonb_array_length(p_args->'rows') NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Invalid roster' USING errcode='22023'; END IF;
  IF c.strategy='together' THEN RAISE EXCEPTION 'GIVEMITZ_CLASSES_OFF' USING errcode='23514'; END IF;
  IF NOT dry THEN
   SELECT * INTO prev FROM public.gm_r63_imports WHERE campaign_id=p_campaign AND request_id=(p_args->>'request_id')::uuid;
   IF FOUND THEN
    IF prev.payload_hash<>md5((p_args->'rows')::text) THEN RAISE EXCEPTION 'Import request already used' USING errcode='23505'; END IF;
    RETURN prev.result||'{"replayed":true}'::jsonb;
   END IF;
   IF (p_args->>'request_id') IS NULL THEN RAISE EXCEPTION 'Invalid roster' USING errcode='22023'; END IF;
  END IF;
  r:=public.gm_r63_active_run(p_campaign);
  -- validate every row first (minimal fields only; any other key is refused, never stored)
  FOR it IN SELECT value FROM jsonb_array_elements(p_args->'rows') LOOP
   IF jsonb_typeof(it)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(it) k2 WHERE k2 NOT IN ('class','name','key')) THEN RAISE EXCEPTION 'GIVEMITZ_ROSTER_FIELDS' USING errcode='22023'; END IF;
   cls:=public.gm_r63_clean(it->>'class',80); nm:=public.gm_r63_clean(it->>'name',50);
   IF cls IS NULL OR nm IS NULL OR (it ? 'key' AND it->>'key' IS NOT NULL AND it->>'key' !~ '^[0-9a-f]{64}$') THEN RAISE EXCEPTION 'GIVEMITZ_ROSTER_ROW' USING errcode='22023'; END IF;
   h:=CASE WHEN it->>'key' IS NOT NULL THEN encode(extensions.digest(convert_to('gm:r63:sn:'||p_campaign||':'||(it->>'key'),'UTF8'),'sha256'),'hex')
          ELSE encode(extensions.digest(convert_to('gm:r63:cn:'||p_campaign||':'||lower(cls)||':'||lower(nm),'UTF8'),'sha256'),'hex') END;
   IF h=ANY(seen) THEN RAISE EXCEPTION 'GIVEMITZ_ROSTER_DUPLICATE' USING errcode='22023'; END IF;
   seen:=seen||h;
   IF NOT cls=ANY(classes) THEN classes:=classes||cls; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.campaign_groups WHERE campaign_id=p_campaign)+(SELECT count(*) FROM unnest(classes) x WHERE NOT EXISTS(SELECT 1 FROM public.campaign_groups g2 WHERE g2.campaign_id=p_campaign AND g2.name=x))>100 THEN
   RAISE EXCEPTION 'GIVEMITZ_TOO_MANY_CLASSES' USING errcode='23514'; END IF;
  n_cls:=(SELECT count(*) FROM unnest(classes) x WHERE NOT EXISTS(SELECT 1 FROM public.campaign_groups g2 WHERE g2.campaign_id=p_campaign AND g2.name=x));
  n_new:=(SELECT count(*) FROM unnest(seen) x WHERE NOT EXISTS(SELECT 1 FROM public.gm_r63_roster ro2 WHERE ro2.campaign_id=p_campaign AND ro2.ext_key_hash=x));
  IF r.id IS NOT NULL THEN
   room:=r.participant_limit-(SELECT count(*) FROM public.participations WHERE run_id=r.id);
   IF n_new>room THEN RAISE EXCEPTION 'GIVEMITZ_ROSTER_CAPACITY' USING errcode='23514', DETAIL=format('{"room":%s,"new":%s}',room,n_new); END IF;
  END IF;
  IF dry THEN
   RETURN jsonb_build_object('dry_run',true,'rows',jsonb_array_length(p_args->'rows'),'new',n_new,'existing',jsonb_array_length(p_args->'rows')-n_new,'classes_new',n_cls,
    'room',CASE WHEN r.id IS NULL THEN NULL ELSE r.participant_limit-(SELECT count(*) FROM public.participations WHERE run_id=r.id) END,'run_active',r.id IS NOT NULL);
  END IF;
  n_new:=0;
  FOR it IN SELECT value FROM jsonb_array_elements(p_args->'rows') LOOP
   cls:=public.gm_r63_clean(it->>'class',80); nm:=public.gm_r63_clean(it->>'name',50);
   kk:=CASE WHEN it->>'key' IS NOT NULL THEN 'student_number' ELSE 'class_name' END;
   h:=CASE WHEN it->>'key' IS NOT NULL THEN encode(extensions.digest(convert_to('gm:r63:sn:'||p_campaign||':'||(it->>'key'),'UTF8'),'sha256'),'hex')
          ELSE encode(extensions.digest(convert_to('gm:r63:cn:'||p_campaign||':'||lower(cls)||':'||lower(nm),'UTF8'),'sha256'),'hex') END;
   SELECT id INTO gid FROM public.campaign_groups WHERE campaign_id=p_campaign AND name=cls;
   IF NOT FOUND THEN
    INSERT INTO public.campaign_groups(campaign_id,name,color) VALUES(p_campaign,cls,(ARRAY['spark','sky','coral','sun'])[1+((SELECT count(*) FROM public.campaign_groups WHERE campaign_id=p_campaign)%4)::int]) RETURNING id INTO gid;
   END IF;
   SELECT * INTO rro FROM public.gm_r63_roster WHERE campaign_id=p_campaign AND ext_key_hash=h FOR UPDATE;
   IF FOUND THEN
    SELECT * INTO pp FROM public.participant_profiles WHERE id=rro.profile_id FOR UPDATE;
    IF pp.alias IS DISTINCT FROM nm OR pp.group_id IS DISTINCT FROM gid THEN
     UPDATE public.participant_profiles SET alias=nm,group_id=gid,archived_at=NULL WHERE id=pp.id; UPDATE public.gm_r63_roster SET updated_at=clock_timestamp() WHERE profile_id=pp.id; n_upd:=n_upd+1;
    ELSE n_same:=n_same+1; END IF;
    pid:=pp.id;
   ELSE
    INSERT INTO public.participant_profiles(campaign_id,group_id,alias) VALUES(p_campaign,gid,nm) RETURNING id INTO pid;
    INSERT INTO public.gm_r63_roster(profile_id,campaign_id,ext_key_hash,key_kind) VALUES(pid,p_campaign,h,kk);
    n_new:=n_new+1;
   END IF;
   IF r.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.participations WHERE run_id=r.id AND profile_id=pid) THEN
    INSERT INTO public.participations(run_id,profile_id,campaign_id) VALUES(r.id,pid,p_campaign); n_enrolled:=n_enrolled+1; END IF;
  END LOOP;
  res:=jsonb_build_object('rows',jsonb_array_length(p_args->'rows'),'new',n_new,'updated',n_upd,'unchanged',n_same,'classes_new',n_cls,'enrolled',n_enrolled,'run_active',r.id IS NOT NULL,'replayed',false);
  INSERT INTO public.gm_r63_imports(campaign_id,request_id,actor_id,payload_hash,result) VALUES(p_campaign,(p_args->>'request_id')::uuid,p_actor,md5((p_args->'rows')::text),res);
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.roster.imported',res-'replayed');
  UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=p_campaign;
  RETURN res;
 END IF;

 IF p_action='cards' THEN
  IF jsonb_typeof(p_args->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p_args->'items') NOT BETWEEN 1 AND 400 THEN RAISE EXCEPTION 'Invalid cards' USING errcode='22023'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(p_args->'items') LOOP
   IF (it->>'hash') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid cards' USING errcode='22023'; END IF;
   SELECT * INTO pp FROM public.participant_profiles WHERE id=(it->>'profile_id')::uuid AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
   IF NOT FOUND OR NOT public.gm_r63_in_scope(sc,pp.group_id) THEN RAISE EXCEPTION 'Student unavailable' USING errcode='42501'; END IF;
   INSERT INTO public.gm_profile_recovery(profile_id,recovery_hash) VALUES(pp.id,it->>'hash')
   ON CONFLICT(profile_id) DO UPDATE SET recovery_hash=excluded.recovery_hash,previous_hash=NULL,replay_credential_hash=NULL,replay_until=NULL,rotated_at=clock_timestamp();
   UPDATE public.gm_r63_roster SET card_issued_at=clock_timestamp() WHERE profile_id=pp.id;
   n:=n+1;
  END LOOP;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.cards.issued',jsonb_build_object('count',n,'group_id',sc->>'group_id'));
  RETURN jsonb_build_object('issued',n);
 END IF;

 IF p_action='class-code' THEN
  gid:=(p_args->>'group_id')::uuid;
  IF NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE id=gid AND campaign_id=p_campaign) OR NOT public.gm_r63_in_scope(sc,gid) THEN RAISE EXCEPTION 'Class unavailable' USING errcode='42501'; END IF;
  IF p_args->>'code_hash' IS NULL THEN DELETE FROM public.gm_r63_class_codes WHERE group_id=gid;
  ELSE
   IF (p_args->>'code_hash') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid code' USING errcode='22023'; END IF;
   INSERT INTO public.gm_r63_class_codes(group_id,campaign_id,code_hash,created_by) VALUES(gid,p_campaign,p_args->>'code_hash',p_actor)
   ON CONFLICT(group_id) DO UPDATE SET code_hash=excluded.code_hash,created_by=excluded.created_by,created_at=clock_timestamp();
  END IF;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,p_campaign,p_actor,'school.class_code',gid,jsonb_build_object('active',p_args->>'code_hash' IS NOT NULL));
  RETURN jsonb_build_object('ok',true,'active',p_args->>'code_hash' IS NOT NULL);
 END IF;

 IF p_action='remove-student' THEN
  RETURN public.gm_r63_erase(p_actor,p_campaign,(p_args->>'profile_id')::uuid);
 END IF;
 RAISE EXCEPTION 'Invalid action' USING errcode='22023';
END $f$;

-- ---------- public (service role only, behind Turnstile + rate limits at the Edge): class code → unclaimed names; claim ----------
CREATE FUNCTION public.gm_r63_class_roster(p_campaign uuid, p_code_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE cc public.gm_r63_class_codes%ROWTYPE;
BEGIN
 SELECT * INTO cc FROM public.gm_r63_class_codes WHERE code_hash=p_code_hash AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid class code' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('group_id',cc.group_id,'group_name',(SELECT name FROM public.campaign_groups WHERE id=cc.group_id),
  'students',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'alias',p.alias) ORDER BY p.alias,p.id),'[]') FROM (SELECT * FROM public.participant_profiles p
   WHERE p.campaign_id=p_campaign AND p.group_id=cc.group_id AND p.archived_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.profile_credentials pc WHERE pc.profile_id=p.id AND pc.revoked_at IS NULL AND pc.expires_at>clock_timestamp())
   ORDER BY p.alias,p.id LIMIT 400) p));
END $f$;

CREATE FUNCTION public.gm_r63_class_claim(p_campaign uuid, p_code_hash text, p_profile uuid, p_request_hash text, p_credential_hash text, p_recovery_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE cc public.gm_r63_class_codes%ROWTYPE; p public.participant_profiles%ROWTYPE; r public.campaign_runs%ROWTYPE; cl public.gm_r63_claims%ROWTYPE; org uuid;
BEGIN
 IF p_request_hash !~ '^[0-9a-f]{64}$' OR p_credential_hash !~ '^[0-9a-f]{64}$' OR p_recovery_hash !~ '^[0-9a-f]{64}$' OR p_credential_hash=p_recovery_hash THEN
  RAISE EXCEPTION 'Invalid claim' USING errcode='22023'; END IF;
 SELECT * INTO cc FROM public.gm_r63_class_codes WHERE code_hash=p_code_hash AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid class code' USING errcode='42501'; END IF;
 SELECT * INTO p FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND group_id=cc.group_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Student unavailable' USING errcode='42501'; END IF;
 SELECT r2.* INTO r FROM public.campaign_runs r2 JOIN public.participations pa ON pa.run_id=r2.id AND pa.profile_id=p.id WHERE r2.campaign_id=p_campaign ORDER BY r2.created_at DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'GIVEMITZ_CLAIM_NOT_STARTED' USING errcode='23514'; END IF;
 SELECT * INTO cl FROM public.gm_r63_claims WHERE request_hash=p_request_hash;
 IF FOUND THEN
  IF cl.profile_id<>p.id OR cl.credential_hash<>p_credential_hash THEN RAISE EXCEPTION 'Claim request already used' USING errcode='23505'; END IF;
  RETURN jsonb_build_object('profile_id',p.id,'run_id',r.id,'alias',p.alias,'group_id',p.group_id,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.profile_credentials pc WHERE pc.profile_id=p.id AND pc.revoked_at IS NULL AND pc.expires_at>clock_timestamp()) THEN
  RAISE EXCEPTION 'GIVEMITZ_ALREADY_CLAIMED' USING errcode='23505'; END IF;
 INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) VALUES(p.id,p_credential_hash,greatest(r.ends_at,clock_timestamp())+interval '60 days');
 INSERT INTO public.gm_profile_recovery(profile_id,recovery_hash) VALUES(p.id,p_recovery_hash)
 ON CONFLICT(profile_id) DO UPDATE SET recovery_hash=excluded.recovery_hash,previous_hash=NULL,replay_credential_hash=NULL,replay_until=NULL,rotated_at=clock_timestamp();
 INSERT INTO public.gm_r63_claims(request_hash,campaign_id,profile_id,credential_hash) VALUES(p_request_hash,p_campaign,p.id,p_credential_hash);
 SELECT organization_id INTO org FROM public.campaigns WHERE id=p_campaign;
 INSERT INTO public.audit_events(organization_id,campaign_id,action,subject_id,metadata) VALUES(org,p_campaign,'school.claimed',p.id,jsonb_build_object('via','class_code','group_id',p.group_id));
 RETURN jsonb_build_object('profile_id',p.id,'run_id',r.id,'alias',p.alias,'group_id',p.group_id,'replayed',false);
END $f$;

-- ---------- attendance and submissions per class (organiser: all classes; teacher: hers) ----------
CREATE FUNCTION public.gm_r63_stats(p_actor uuid, p_campaign uuid, p_days integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE sc jsonb; d date; tz text;
BEGIN
 IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Invalid days' USING errcode='22023'; END IF;
 sc:=public.gm_r63_scope(p_actor,p_campaign,'read');
 d:=public.gm_r63_local_day(p_campaign);
 SELECT timezone INTO tz FROM public.campaigns WHERE id=p_campaign;
 RETURN jsonb_build_object('day',d,'days',p_days,'classes',(
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',cg.id,'name',cg.name,'students',x.students,'claimed',x.claimed,'series',x.series) ORDER BY cg.name),'[]')
  FROM public.campaign_groups cg
  CROSS JOIN LATERAL (SELECT
    (SELECT count(*) FROM public.participant_profiles p WHERE p.group_id=cg.id AND p.archived_at IS NULL) students,
    (SELECT count(*) FROM public.participant_profiles p WHERE p.group_id=cg.id AND p.archived_at IS NULL AND EXISTS(SELECT 1 FROM public.profile_credentials pc WHERE pc.profile_id=p.id AND pc.revoked_at IS NULL AND pc.expires_at>clock_timestamp())) claimed,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('day',dd,
       'present',(SELECT count(DISTINCT mk.profile_id) FROM public.gm_r63_marks mk WHERE mk.campaign_id=p_campaign AND mk.group_id=cg.id AND mk.day=dd AND mk.undone_at IS NULL),
       'marks',(SELECT count(*) FROM public.gm_r63_marks mk WHERE mk.campaign_id=p_campaign AND mk.group_id=cg.id AND mk.day=dd AND mk.undone_at IS NULL),
       'self_reports',(SELECT count(*) FROM public.submissions s JOIN public.gm_r63_task_modes t ON t.mission_id=s.mission_id JOIN public.participant_profiles p ON p.id=s.profile_id
          WHERE s.campaign_id=p_campaign AND p.group_id=cg.id AND s.status<>'REJECTED' AND NOT coalesce((s.rules_snapshot->>'marked_by_teacher')::boolean,false)
          AND s.created_at>=dd::timestamp AT TIME ZONE tz AND s.created_at<(dd+1)::timestamp AT TIME ZONE tz)) ORDER BY dd),'[]')
     FROM generate_series(d-(p_days-1),d,interval '1 day') g(dts) CROSS JOIN LATERAL (SELECT g.dts::date dd) q) series) x
  WHERE cg.campaign_id=p_campaign AND public.gm_r63_in_scope(sc,cg.id)));
END $f$;

-- ---------- gm_adjust_score: one exact, asserted insertion (owner OR an R63 delegation in this transaction) ----------
DO $patch$ DECLARE d text; old_ text:='WHERE c.id=p_campaign AND o.owner_id=p_owner;'; new_ text:='WHERE c.id=p_campaign AND (o.owner_id=p_owner OR public.gm_r63_adjust_delegated(p_owner,p_campaign,p_profile));'; BEGIN
 d:=pg_get_functiondef('public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)'::regprocedure);
 IF (length(d)-length(replace(d,old_,'')))/length(old_)<>1 THEN RAISE EXCEPTION 'R63_VERSION_DRIFT: gm_adjust_score anchor missing' USING errcode='55000'; END IF;
 EXECUTE replace(d,old_,new_);
END $patch$;

DO $acl$ DECLARE f regprocedure; BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r63\_%' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f);
 END LOOP;
 -- only the five entry points are callable by the Edge (service role)
 GRANT EXECUTE ON FUNCTION public.gm_r63_admin(uuid,uuid,text,jsonb),public.gm_r63_teacher(uuid,uuid,text,jsonb),public.gm_r63_stats(uuid,uuid,integer),
  public.gm_r63_class_roster(uuid,text),public.gm_r63_class_claim(uuid,text,uuid,text,text,text) TO service_role;
END $acl$;

DO $verify$ DECLARE adj text:=pg_get_functiondef('public.gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text)'::regprocedure); BEGIN
 IF adj NOT LIKE '%gm_r63_adjust_delegated(p_owner,p_campaign,p_profile)%' OR adj LIKE '%AND o.owner_id=p_owner;%'
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_r63_submit_gate' AND tgrelid='public.submissions'::regclass)
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_r63_run_enroll' AND tgrelid='public.campaign_runs'::regclass)
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r63\_%'
     AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE')))
  OR has_function_privilege('service_role','public.gm_r63_adjust(uuid,uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r63_mark_core(uuid,campaigns,campaign_runs,jsonb,uuid,uuid,date)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r63_erase(uuid,uuid,uuid)','EXECUTE')
  OR EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname LIKE 'gm\_r63\_%' AND c.relkind='r'
     AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT') OR has_table_privilege('authenticated',c.oid,'SELECT') OR has_table_privilege('service_role',c.oid,'SELECT')))
  -- minimal data: no column that could hold an e-mail, a phone, an ID number, an address or a birth date
  OR EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name LIKE 'gm\_r63\_%'
     AND column_name ~ '(email|phone|mobile|address|birth|national|passport|tz_id|id_number|teudat)') THEN
  RAISE EXCEPTION 'R63 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
