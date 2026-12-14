-- R72 candidate: GiveMitz Live (live quizzes). NOT APPLIED. Test on a disposable Postgres (with Supabase's realtime schema) first.
-- 2026-12-14, Claude. Depends on core tables only (campaigns, organizations, campaign_runs, participant_profiles, participations,
-- profile_credentials, audit_events, gm_score_adjustments, gm_campaign_staff). Does not change any existing object.
--
-- Shape:
--  * gm_r72_quizzes: the owner's templates (draft questions, settings). Editing never touches a run.
--  * gm_r72_runs: one row per start. Questions are FROZEN into the run. The game state lives here with a version that only
--    grows. The edge function computes the next state (same rules as src/features/quiz/engine.ts) and commits it with
--    compare-and-swap on the version: a double tap or a second host gets VERSION, never a double move.
--  * gm_r72_players / gm_r72_answers: one row per participant per run, one answer per participant per question
--    (PRIMARY KEY). Time and points are decided HERE from now(), never from the device.
--  * Points reach the campaign once, as gm_score_adjustments rows (the existing ledger), keyed by run+profile
--    (gm_r72_awards PRIMARY KEY + a request id derived from run+profile), when the host completes the run. Practice runs never.
--  * The public view is computed at commit time and stored, so hundreds of reads cost one row each; every commit pushes it
--    once on a PRIVATE realtime topic 'quiz:<run id>' (realtime.send). Without Realtime the clients poll the same row.
-- Every function is for service_role (campaign-api) only. RLS is on and closed on every table.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.campaigns') IS NULL OR to_regclass('public.participations') IS NULL OR to_regclass('public.gm_score_adjustments') IS NULL
  OR to_regclass('public.gm_campaign_staff') IS NULL OR to_regclass('public.audit_events') IS NULL THEN
  RAISE EXCEPTION 'R72_VERSION_DRIFT: core tables missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r72_runs') IS NOT NULL THEN RAISE EXCEPTION 'R72_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r72_quizzes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 80),
 description text NOT NULL DEFAULT '' CHECK(char_length(description)<=300),
 cover_emoji text NOT NULL DEFAULT '🎯' CHECK(char_length(cover_emoji) BETWEEN 1 AND 8),
 scheduled_at timestamptz,
 settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object' AND octet_length(settings::text)<4000),
 questions jsonb NOT NULL CHECK(jsonb_typeof(questions)='array' AND jsonb_array_length(questions) BETWEEN 1 AND 60 AND octet_length(questions::text)<120000),
 version integer NOT NULL DEFAULT 1,
 archived_at timestamptz,
 created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gm_r72_quizzes_campaign ON public.gm_r72_quizzes(campaign_id) WHERE archived_at IS NULL;

CREATE TABLE public.gm_r72_runs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quiz_id uuid NOT NULL REFERENCES public.gm_r72_quizzes(id) ON DELETE RESTRICT,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 code text NOT NULL CHECK(code ~ '^[1-8][0-9]{5}$'),
 practice boolean NOT NULL DEFAULT false,
 title text NOT NULL,
 settings jsonb NOT NULL,
 questions jsonb NOT NULL,
 state text NOT NULL DEFAULT 'LOBBY' CHECK(state IN ('LOBBY','STARTING','QUESTION_INTRO','QUESTION_OPEN','QUESTION_LOCKED','LEADERBOARD','ANSWER_REVEAL','PAUSED','PODIUM','COMPLETED','CANCELLED')),
 version bigint NOT NULL DEFAULT 1,
 q integer NOT NULL DEFAULT 0,
 opened_at timestamptz, ends_at timestamptz,
 paused_from text, paused_remaining_ms integer,
 locked boolean NOT NULL DEFAULT false,
 state_at timestamptz NOT NULL DEFAULT now(),
 host jsonb NOT NULL DEFAULT '{}'::jsonb,
 media jsonb NOT NULL DEFAULT '{"mode":"none","live":false,"micOn":false}'::jsonb,
 public_view jsonb,
 last_request uuid,
 awarded_at timestamptz,
 created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- a game code is unique among runs that are still open; guessing is rate-limited at the edge and a code only shows public data
CREATE UNIQUE INDEX gm_r72_runs_open_code ON public.gm_r72_runs(code) WHERE state NOT IN ('COMPLETED','CANCELLED');
CREATE INDEX gm_r72_runs_campaign ON public.gm_r72_runs(campaign_id, created_at DESC);
CREATE INDEX gm_r72_runs_quiz ON public.gm_r72_runs(quiz_id);

CREATE TABLE public.gm_r72_players(
 run_id uuid NOT NULL REFERENCES public.gm_r72_runs(id) ON DELETE CASCADE,
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 campaign_run_id uuid NOT NULL REFERENCES public.campaign_runs(id) ON DELETE RESTRICT,
 name text NOT NULL, avatar text NOT NULL CHECK(avatar ~ '^[a-z]{3,8}\.[0-7]\.[0-7]$'),
 team_id uuid,
 removed boolean NOT NULL DEFAULT false,
 joined_at timestamptz NOT NULL DEFAULT now(),
 -- running totals (voided questions excluded), kept by gm_r72_answer / gm_r72_commit, so a rank is one index range count
 score bigint NOT NULL DEFAULT 0, correct integer NOT NULL DEFAULT 0, answered integer NOT NULL DEFAULT 0, time_ms bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(run_id, profile_id)
);
CREATE INDEX gm_r72_players_joined ON public.gm_r72_players(run_id, joined_at DESC) WHERE NOT removed;
CREATE INDEX gm_r72_players_order ON public.gm_r72_players(run_id, score DESC, correct DESC, time_ms) WHERE NOT removed;

CREATE TABLE public.gm_r72_answers(
 run_id uuid NOT NULL REFERENCES public.gm_r72_runs(id) ON DELETE CASCADE,
 q integer NOT NULL CHECK(q BETWEEN 0 AND 59),
 profile_id uuid NOT NULL,
 choice text[] NOT NULL CHECK(cardinality(choice) BETWEEN 1 AND 6),
 at_ms integer NOT NULL CHECK(at_ms >= 0),
 correct boolean NOT NULL,
 points integer NOT NULL CHECK(points BETWEEN 0 AND 3000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(run_id, q, profile_id),
 FOREIGN KEY(run_id, profile_id) REFERENCES public.gm_r72_players(run_id, profile_id) ON DELETE CASCADE
);
CREATE INDEX gm_r72_answers_profile ON public.gm_r72_answers(run_id, profile_id);

CREATE TABLE public.gm_r72_awards(
 run_id uuid NOT NULL REFERENCES public.gm_r72_runs(id) ON DELETE RESTRICT,
 profile_id uuid NOT NULL,
 adjustment_id uuid NOT NULL,
 points integer NOT NULL CHECK(points BETWEEN 1 AND 5000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(run_id, profile_id)
);
-- host media: the SFU session of the host's published tracks (server-only; never sent to players as is)
CREATE TABLE public.gm_r72_media(
 run_id uuid PRIMARY KEY REFERENCES public.gm_r72_runs(id) ON DELETE CASCADE,
 host_session text NOT NULL CHECK(char_length(host_session) BETWEEN 8 AND 200),
 tracks jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gm_r72_quizzes ENABLE ROW LEVEL SECURITY; ALTER TABLE public.gm_r72_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r72_players ENABLE ROW LEVEL SECURITY; ALTER TABLE public.gm_r72_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r72_awards ENABLE ROW LEVEL SECURITY; ALTER TABLE public.gm_r72_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r72_quizzes, public.gm_r72_runs, public.gm_r72_players, public.gm_r72_answers, public.gm_r72_awards, public.gm_r72_media FROM PUBLIC, anon, authenticated;
-- awards are a ledger: never edited or removed
CREATE TRIGGER gm_r72_awards_immutable BEFORE UPDATE OR DELETE ON public.gm_r72_awards FOR EACH ROW EXECUTE FUNCTION public.reject_ledger_mutation();

-- ---------------------------------------------------------------- access
-- Owner, or (for hosting only) an active campaign manager on the staff list: "מנהל משנה מורשה".
CREATE FUNCTION public.gm_r72_access(p_user uuid, p_campaign uuid, p_host boolean) RETURNS public.campaigns
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_user IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user;
 IF FOUND THEN RETURN c; END IF;
 IF p_host THEN
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.gm_campaign_staff s ON s.campaign_id=ca.id
   WHERE ca.id=p_campaign AND s.user_id=p_user AND s.active AND s.role='manager';
  IF FOUND THEN RETURN c; END IF;
 END IF;
 RAISE EXCEPTION 'Forbidden' USING errcode='42501';
END $f$;

-- The participant: a live credential of this campaign's profile, in the campaign run it joined.
CREATE FUNCTION public.gm_r72_participant(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS public.participant_profiles
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE pp public.participant_profiles%ROWTYPE;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT p.* INTO pp FROM public.profile_credentials pc
  JOIN public.participant_profiles p ON p.id=pc.profile_id AND p.archived_at IS NULL AND p.campaign_id=p_campaign
  JOIN public.participations pa ON pa.run_id=p_run AND pa.profile_id=p.id
  JOIN public.campaign_runs r ON r.id=p_run AND r.campaign_id=p_campaign
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now() LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 RETURN pp;
END $f$;

-- ---------------------------------------------------------------- quizzes (owner)
CREATE FUNCTION public.gm_r72_quiz_json(z public.gm_r72_quizzes) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('id',z.id,'campaign_id',z.campaign_id,'title',z.title,'description',z.description,'cover_emoji',z.cover_emoji,
  'scheduled_at',z.scheduled_at,'settings',z.settings,'questions',z.questions,'version',z.version,'updated_at',z.updated_at) $f$;

CREATE FUNCTION public.gm_r72_quiz_list(p_user uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 RETURN jsonb_build_object(
  'quizzes',coalesce((SELECT jsonb_agg(public.gm_r72_quiz_json(z) ORDER BY z.updated_at DESC) FROM public.gm_r72_quizzes z WHERE z.campaign_id=c.id AND z.archived_at IS NULL),'[]'::jsonb),
  'runs',coalesce((SELECT jsonb_agg(jsonb_build_object('run_id',r.id,'quiz_id',r.quiz_id,'title',r.title,'code',r.code,'state',r.state,'practice',r.practice,'created_at',r.created_at,
     'players',(SELECT count(*) FROM public.gm_r72_players p WHERE p.run_id=r.id AND NOT p.removed)) ORDER BY r.created_at DESC)
   FROM (SELECT * FROM public.gm_r72_runs WHERE campaign_id=c.id ORDER BY created_at DESC LIMIT 60) r),'[]'::jsonb));
END $f$;

CREATE FUNCTION public.gm_r72_quiz_get(p_user uuid, p_campaign uuid, p_quiz uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; z public.gm_r72_quizzes%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 SELECT * INTO z FROM public.gm_r72_quizzes WHERE id=p_quiz AND campaign_id=c.id AND archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 RETURN public.gm_r72_quiz_json(z);
END $f$;

-- p_quiz was fully validated by the edge (same rules as engine.quizProblems for shape; content problems may remain in a draft).
CREATE FUNCTION public.gm_r72_quiz_save(p_user uuid, p_campaign uuid, p_quiz jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; z public.gm_r72_quizzes%ROWTYPE; v_id uuid; v_ver integer;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,false);
 v_id:=nullif(p_quiz->>'id','')::uuid; v_ver:=(p_quiz->>'version')::integer;
 IF v_id IS NULL THEN
  IF (SELECT count(*) FROM public.gm_r72_quizzes WHERE campaign_id=c.id AND archived_at IS NULL)>=100 THEN RAISE EXCEPTION 'Quota' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r72_quizzes(campaign_id,title,description,cover_emoji,scheduled_at,settings,questions,created_by)
   VALUES(c.id,p_quiz->>'title',coalesce(p_quiz->>'description',''),coalesce(nullif(p_quiz->>'cover_emoji',''),'🎯'),(p_quiz->>'scheduled_at')::timestamptz,p_quiz->'settings',p_quiz->'questions',p_user)
   RETURNING * INTO z;
 ELSE
  UPDATE public.gm_r72_quizzes SET title=p_quiz->>'title',description=coalesce(p_quiz->>'description',''),cover_emoji=coalesce(nullif(p_quiz->>'cover_emoji',''),'🎯'),
   scheduled_at=(p_quiz->>'scheduled_at')::timestamptz,settings=p_quiz->'settings',questions=p_quiz->'questions',version=version+1,updated_at=now()
   WHERE id=v_id AND campaign_id=c.id AND archived_at IS NULL AND version=v_ver RETURNING * INTO z;
  IF NOT FOUND THEN
   IF EXISTS(SELECT 1 FROM public.gm_r72_quizzes WHERE id=v_id AND campaign_id=c.id AND archived_at IS NULL) THEN RAISE EXCEPTION 'Version' USING errcode='40001'; END IF;
   RAISE EXCEPTION 'Not found' USING errcode='P0002';
  END IF;
 END IF;
 RETURN public.gm_r72_quiz_json(z);
END $f$;

CREATE FUNCTION public.gm_r72_quiz_archive(p_user uuid, p_campaign uuid, p_quiz uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,false);
 UPDATE public.gm_r72_quizzes SET archived_at=now() WHERE id=p_quiz AND campaign_id=c.id AND archived_at IS NULL;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_user,'quiz.archived',p_quiz,'{}'::jsonb);
END $f$;

-- ---------------------------------------------------------------- runs
CREATE FUNCTION public.gm_r72_run_start(p_user uuid, p_campaign uuid, p_quiz uuid, p_quiz_version integer, p_practice boolean, p_questions jsonb, p_settings jsonb, p_host jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; z public.gm_r72_quizzes%ROWTYPE; v_code text; v_id uuid; i integer:=0;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 IF c.status NOT IN ('FREE_ACTIVE','LIVE','TRIAL') THEN RAISE EXCEPTION 'Campaign not active' USING errcode='23514'; END IF;
 SELECT * INTO z FROM public.gm_r72_quizzes WHERE id=p_quiz AND campaign_id=c.id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 IF z.version<>p_quiz_version THEN RAISE EXCEPTION 'Version' USING errcode='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r72_runs WHERE quiz_id=z.id AND state NOT IN ('COMPLETED','CANCELLED')) THEN RAISE EXCEPTION 'Already running' USING errcode='23505'; END IF;
 -- load isolation: at most 3 open runs per campaign at once
 IF (SELECT count(*) FROM public.gm_r72_runs WHERE campaign_id=c.id AND state NOT IN ('COMPLETED','CANCELLED'))>=3 THEN RAISE EXCEPTION 'Quota' USING errcode='23514'; END IF;
 IF jsonb_typeof(p_questions)<>'array' OR jsonb_array_length(p_questions)<>jsonb_array_length(z.questions) THEN RAISE EXCEPTION 'Invalid quiz' USING errcode='22023'; END IF;
 LOOP
  i:=i+1;
  v_code:=(1+floor(random()*8))::int::text||lpad(floor(random()*100000)::int::text,5,'0');
  BEGIN
   INSERT INTO public.gm_r72_runs(quiz_id,campaign_id,code,practice,title,settings,questions,host,created_by)
    VALUES(z.id,c.id,v_code,p_practice,z.title,p_settings,p_questions,p_host,p_user) RETURNING id INTO v_id;
   EXIT;
  EXCEPTION WHEN unique_violation THEN IF i>20 THEN RAISE; END IF;
  END;
 END LOOP;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_user,'quiz.run_started',v_id,jsonb_build_object('quiz',z.id,'practice',p_practice));
 RETURN jsonb_build_object('run_id',v_id,'code',v_code);
END $f$;

-- Aggregates (voided questions and removed players excluded). Now: the running totals. p_before: only questions < p_before
-- (for "climbed N places"), summed from the answers (once per board, by the host's commit).
CREATE FUNCTION public.gm_r72_standings(p_run uuid, p_before integer DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH r AS (SELECT questions FROM public.gm_r72_runs WHERE id=p_run),
 voided AS (SELECT (e.ord-1)::int AS q FROM r, jsonb_array_elements(r.questions) WITH ORDINALITY e(v,ord) WHERE (e.v->>'voided')::boolean IS TRUE),
 a AS (SELECT profile_id, sum(points)::bigint AS score, count(*) FILTER (WHERE correct) AS correct, count(*) AS answered, sum(at_ms)::bigint AS time_ms
  FROM public.gm_r72_answers WHERE p_before IS NOT NULL AND run_id=p_run AND q<p_before AND q NOT IN (SELECT q FROM voided) GROUP BY profile_id),
 t AS (SELECT p.profile_id, p.name, p.avatar, p.team_id,
   CASE WHEN p_before IS NULL THEN p.score ELSE coalesce(a.score,0) END AS score, CASE WHEN p_before IS NULL THEN p.correct ELSE coalesce(a.correct,0) END AS correct,
   CASE WHEN p_before IS NULL THEN p.answered ELSE coalesce(a.answered,0) END AS answered, CASE WHEN p_before IS NULL THEN p.time_ms ELSE coalesce(a.time_ms,0) END AS time_ms
  FROM public.gm_r72_players p LEFT JOIN a ON a.profile_id=p.profile_id WHERE p.run_id=p_run AND NOT p.removed)
 SELECT coalesce(jsonb_agg(jsonb_build_object('playerId',profile_id,'name',name,'avatar',avatar,'teamId',team_id,'score',score,'correct',correct,'answered',answered,'timeMs',time_ms)
   ORDER BY score DESC, correct DESC, time_ms, name),'[]'::jsonb) FROM t $f$;

CREATE FUNCTION public.gm_r72_distribution(p_run uuid, p_q integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH live AS (SELECT profile_id FROM public.gm_r72_players WHERE run_id=p_run AND NOT removed),
 ans AS (SELECT a.* FROM public.gm_r72_answers a JOIN live USING(profile_id) WHERE a.run_id=p_run AND a.q=p_q)
 SELECT jsonb_build_object(
  'counts',coalesce((SELECT jsonb_object_agg(c, n) FROM (SELECT unnest(choice) c, count(*) n FROM ans GROUP BY 1) x),'{}'::jsonb),
  'answered',(SELECT count(*) FROM ans),'correct',(SELECT count(*) FROM ans WHERE correct),'wrong',(SELECT count(*) FROM ans WHERE NOT correct),
  'eligible',(SELECT count(*) FROM live),'noAnswer',(SELECT count(*) FROM live)-(SELECT count(*) FROM ans)) $f$;

-- Everything the edge needs to compute the next state, or the host view.
CREATE FUNCTION public.gm_r72_host_load(p_user uuid, p_campaign uuid, p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.gm_r72_runs%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=c.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 RETURN jsonb_build_object('run',to_jsonb(r)-'public_view'-'created_by','now',(extract(epoch FROM clock_timestamp())*1000)::bigint,
  'players',coalesce((SELECT jsonb_agg(jsonb_build_object('id',profile_id,'name',name,'avatar',avatar,'teamId',team_id,'removed',removed) ORDER BY joined_at)
     FROM (SELECT * FROM public.gm_r72_players WHERE run_id=r.id ORDER BY joined_at LIMIT 2000) p),'[]'::jsonb),
  'answered_now',(SELECT count(*) FROM public.gm_r72_answers WHERE run_id=r.id AND q=r.q),
  'standings',public.gm_r72_standings(r.id));
END $f$;

-- Compare-and-swap commit of the next state (computed by the edge with the engine rules) + its side effects:
-- 'kick' (a player), 'void' (zero the question's points), 'awards' (once per player, completing the run).
CREATE FUNCTION public.gm_r72_commit(p_user uuid, p_campaign uuid, p_run uuid, p_expected bigint, p_request uuid, p_core jsonb, p_effect jsonb, p_public jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.gm_r72_runs%ROWTYPE; v_new bigint; e jsonb; v_adj uuid;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=c.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 IF r.last_request=p_request THEN RETURN r.version; END IF;              -- the same tap again: already done
 IF r.version<>p_expected THEN RAISE EXCEPTION 'Version' USING errcode='40001'; END IF;
 IF r.state IN ('COMPLETED','CANCELLED') THEN RAISE EXCEPTION 'Ended' USING errcode='23514'; END IF;
 IF p_core->>'state' NOT IN ('LOBBY','STARTING','QUESTION_INTRO','QUESTION_OPEN','QUESTION_LOCKED','LEADERBOARD','ANSWER_REVEAL','PAUSED','PODIUM','COMPLETED','CANCELLED')
  OR (p_core->>'q')::int NOT BETWEEN 0 AND jsonb_array_length(r.questions)-1 THEN RAISE EXCEPTION 'Invalid state' USING errcode='22023'; END IF;
 v_new:=r.version+1;
 UPDATE public.gm_r72_runs SET state=p_core->>'state', q=(p_core->>'q')::int,
  opened_at=CASE WHEN p_core->>'opened_at' IS NULL THEN NULL ELSE to_timestamp((p_core->>'opened_at')::bigint/1000.0) END,
  ends_at=CASE WHEN p_core->>'ends_at' IS NULL THEN NULL ELSE to_timestamp((p_core->>'ends_at')::bigint/1000.0) END,
  paused_from=p_core->>'paused_from', paused_remaining_ms=(p_core->>'paused_remaining_ms')::int, locked=coalesce((p_core->>'locked')::boolean,false),
  state_at=CASE WHEN p_core->>'state' IS DISTINCT FROM r.state THEN clock_timestamp() ELSE r.state_at END,
  questions=CASE WHEN p_effect ? 'void' THEN jsonb_set(r.questions, ARRAY[r.q::text,'voided'], 'true'::jsonb) ELSE r.questions END,
  media=coalesce(p_core->'media', r.media), version=v_new, last_request=p_request, public_view=p_public,
  awarded_at=CASE WHEN p_core->>'state'='COMPLETED' THEN clock_timestamp() ELSE r.awarded_at END
  WHERE id=r.id;
 IF p_effect ? 'kick' THEN
  UPDATE public.gm_r72_players SET removed=true WHERE run_id=r.id AND profile_id=(p_effect->>'kick')::uuid;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_user,'quiz.player_removed',r.id,jsonb_build_object('profile',p_effect->>'kick'));
 END IF;
 IF p_effect ? 'void' THEN
  -- the voided question leaves the totals entirely (points, correct, answered, time), like engine.standings
  UPDATE public.gm_r72_players p SET score=p.score-a.points, correct=p.correct-a.correct::int, answered=p.answered-1, time_ms=p.time_ms-a.at_ms
   FROM public.gm_r72_answers a WHERE a.run_id=r.id AND a.q=r.q AND p.run_id=r.id AND p.profile_id=a.profile_id AND NOT coalesce((r.questions->r.q->>'voided')::boolean,false);
  UPDATE public.gm_r72_answers SET points=0 WHERE run_id=r.id AND q=r.q;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_user,'quiz.question_voided',r.id,jsonb_build_object('q',r.q));
 END IF;
 IF p_core->>'state' IN ('COMPLETED','CANCELLED') THEN
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_user,'quiz.run_'||lower(p_core->>'state'),r.id,jsonb_build_object('practice',r.practice));
 END IF;
 -- campaign points: only when completing a non-practice run; one ledger row per player, never twice (PK + request id)
 IF p_core->>'state'='COMPLETED' AND NOT r.practice AND jsonb_typeof(p_effect->'awards')='array' THEN
  FOR e IN SELECT * FROM jsonb_array_elements(p_effect->'awards') LOOP
   CONTINUE WHEN (e->>'points')::int NOT BETWEEN 1 AND 5000;
   CONTINUE WHEN EXISTS(SELECT 1 FROM public.gm_r72_awards WHERE run_id=r.id AND profile_id=(e->>'profile_id')::uuid);
   INSERT INTO public.gm_score_adjustments(campaign_id,run_id,profile_id,request_id,actor_id,delta,reason)
    SELECT c.id, p.campaign_run_id, p.profile_id, md5('r72:'||r.id::text||':'||p.profile_id::text)::uuid, p_user, (e->>'points')::int, left('חידון חי: '||r.title,300)
    FROM public.gm_r72_players p WHERE p.run_id=r.id AND p.profile_id=(e->>'profile_id')::uuid AND NOT p.removed
    ON CONFLICT (run_id,request_id) DO NOTHING
    RETURNING id INTO v_adj;
   IF v_adj IS NOT NULL THEN INSERT INTO public.gm_r72_awards(run_id,profile_id,adjustment_id,points) VALUES(r.id,(e->>'profile_id')::uuid,v_adj,(e->>'points')::int); END IF;
   v_adj:=NULL;
  END LOOP;
 END IF;
 -- one push per change, on the run's private topic (clients ignore anything older than what they have)
 BEGIN
  PERFORM realtime.send(p_public, 'state', 'quiz:'||r.id::text, true);
 EXCEPTION WHEN undefined_function OR invalid_schema_name OR others THEN NULL; -- Realtime off: clients poll
 END;
 RETURN v_new;
END $f$;

-- ---------------------------------------------------------------- participants
CREATE FUNCTION public.gm_r72_me(p_run uuid, p_profile uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH m AS (SELECT * FROM public.gm_r72_players WHERE run_id=p_run AND profile_id=p_profile)
 SELECT jsonb_build_object(
  'player',(SELECT jsonb_build_object('name',name,'avatar',avatar,'removed',removed) FROM m),
  'standing',(SELECT jsonb_build_object('playerId',profile_id,'name',name,'avatar',avatar,'teamId',team_id,'score',score,'correct',correct,'answered',answered,'timeMs',time_ms) FROM m WHERE NOT removed),
  -- rank = 1 + players strictly ahead (same order as the engine: score, correct, time); one index range count
  'rank',(SELECT 1+count(*) FROM public.gm_r72_players p, m WHERE p.run_id=p_run AND NOT p.removed AND NOT m.removed
     AND (p.score>m.score OR (p.score=m.score AND (p.correct>m.correct OR (p.correct=m.correct AND p.time_ms<m.time_ms))))),
  'answers',coalesce((SELECT jsonb_agg(jsonb_build_object('q',a.q,'choice',a.choice,'correct',a.correct,'points',a.points) ORDER BY a.q) FROM public.gm_r72_answers a WHERE a.run_id=p_run AND a.profile_id=p_profile),'[]'::jsonb),
  'award',(SELECT points FROM public.gm_r72_awards WHERE run_id=p_run AND profile_id=p_profile)) $f$;

-- What a player reads: the stored public view, the live head count (and lobby sample), and the player's own numbers.
CREATE FUNCTION public.gm_r72_state_of(r public.gm_r72_runs, p_profile uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('public',r.public_view,'me',public.gm_r72_me(r.id,p_profile),'now',(extract(epoch FROM clock_timestamp())*1000)::bigint,
  'players',(SELECT count(*) FROM public.gm_r72_players WHERE run_id=r.id AND NOT removed),
  'lobby',CASE WHEN r.state='LOBBY' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'avatar',avatar)),'[]'::jsonb) FROM (SELECT name,avatar FROM public.gm_r72_players WHERE run_id=r.id AND NOT removed ORDER BY joined_at DESC LIMIT 24) x) END) $f$;

CREATE FUNCTION public.gm_r72_join(p_campaign uuid, p_campaign_run uuid, p_profile uuid, p_cred text, p_run uuid, p_avatar text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE pp public.participant_profiles%ROWTYPE; r public.gm_r72_runs%ROWTYPE; pl public.gm_r72_players%ROWTYPE; v_eff text;
BEGIN
 pp:=public.gm_r72_participant(p_campaign,p_campaign_run,p_profile,p_cred);
 IF p_avatar !~ '^[a-z]{3,8}\.[0-7]\.[0-7]$' THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 v_eff:=CASE WHEN r.state='QUESTION_OPEN' AND clock_timestamp()>=r.ends_at THEN 'QUESTION_LOCKED' ELSE r.state END;
 SELECT * INTO pl FROM public.gm_r72_players WHERE run_id=r.id AND profile_id=pp.id;
 IF FOUND THEN
  IF pl.removed THEN RAISE EXCEPTION 'Removed' USING errcode='42501'; END IF;
  UPDATE public.gm_r72_players SET avatar=p_avatar WHERE run_id=r.id AND profile_id=pp.id;
 ELSE
  IF v_eff IN ('PODIUM','COMPLETED','CANCELLED') THEN RAISE EXCEPTION 'Ended' USING errcode='23514'; END IF;
  IF r.locked THEN RAISE EXCEPTION 'Locked' USING errcode='23514'; END IF;
  IF v_eff<>'LOBBY' AND NOT coalesce((r.settings->>'lateJoin')::boolean,true) THEN RAISE EXCEPTION 'Late' USING errcode='23514'; END IF;
  IF (SELECT count(*) FROM public.gm_r72_players WHERE run_id=r.id)>=2000 THEN RAISE EXCEPTION 'Quota' USING errcode='23514'; END IF;
  INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar,team_id) VALUES(r.id,pp.id,p_campaign_run,pp.alias,p_avatar,pp.group_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN public.gm_r72_state_of(r, pp.id);
END $f$;

-- One answer, judged now by the server clock. A repeat of an answered question returns accepted (the first one counts).
CREATE FUNCTION public.gm_r72_answer(p_campaign uuid, p_campaign_run uuid, p_profile uuid, p_cred text, p_run uuid, p_q integer, p_choice text[]) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE pp public.participant_profiles%ROWTYPE; r public.gm_r72_runs%ROWTYPE; qq jsonb; v_ok boolean; v_ms integer; v_streak integer:=0; v_pts integer; v_mult integer; v_lim integer; v_t integer; i integer; v_c boolean; v_in integer;
BEGIN
 pp:=public.gm_r72_participant(p_campaign,p_campaign_run,p_profile,p_cred);
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=p_campaign FOR SHARE;  -- a host close/commit waits for this, or this waits for it
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r72_answers WHERE run_id=r.id AND q=p_q AND profile_id=pp.id) THEN RETURN jsonb_build_object('accepted',true,'repeated',true); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r72_players WHERE run_id=r.id AND profile_id=pp.id AND NOT removed) THEN RAISE EXCEPTION 'Not player' USING errcode='42501'; END IF;
 IF r.state<>'QUESTION_OPEN' OR r.q<>p_q OR r.opened_at IS NULL OR clock_timestamp()>=r.ends_at THEN RAISE EXCEPTION 'Closed' USING errcode='23514'; END IF;
 qq:=r.questions->r.q;
 p_choice:=ARRAY(SELECT DISTINCT unnest(p_choice));
 IF cardinality(p_choice)=0 OR EXISTS(SELECT 1 FROM unnest(p_choice) c WHERE c NOT IN (SELECT o->>'id' FROM jsonb_array_elements(qq->'options') o))
  OR (qq->>'kind'<>'multi' AND cardinality(p_choice)<>1) THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 v_ok:=(SELECT array_agg(x ORDER BY x) FROM unnest(p_choice) x)=(SELECT array_agg(x ORDER BY x) FROM jsonb_array_elements_text(qq->'correct') x);
 v_ms:=greatest((extract(epoch FROM clock_timestamp()-r.opened_at)*1000)::int,0);
 -- streak: correct answers in a row right before this question (voided questions skipped), same as engine.streakBefore
 FOR i IN REVERSE r.q-1..0 LOOP
  CONTINUE WHEN coalesce((r.questions->i->>'voided')::boolean,false);
  v_c:=(SELECT correct FROM public.gm_r72_answers WHERE run_id=r.id AND q=i AND profile_id=pp.id);
  EXIT WHEN v_c IS NOT TRUE;
  v_streak:=v_streak+1;
 END LOOP;
 -- engine.pointsFor
 IF NOT v_ok OR qq->>'points'='none' THEN v_pts:=0;
 ELSE
  v_mult:=CASE WHEN qq->>'points'='double' THEN 2 ELSE 1 END;
  v_lim:=(qq->>'timeSec')::int*1000;
  v_t:=least(greatest(v_ms-400,0),v_lim);
  v_pts:=CASE WHEN r.settings->>'scoring'='speed' THEN round(1000*(1-(v_t::numeric/v_lim)/2))::int ELSE 1000 END*v_mult
   +CASE WHEN coalesce((r.settings->>'streakBonus')::boolean,true) THEN least(v_streak*100,500) ELSE 0 END;
 END IF;
 INSERT INTO public.gm_r72_answers(run_id,q,profile_id,choice,at_ms,correct,points) VALUES(r.id,r.q,pp.id,p_choice,v_ms,v_ok,v_pts) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_in=ROW_COUNT;
 IF v_in=1 THEN UPDATE public.gm_r72_players SET score=score+v_pts, correct=correct+v_ok::int, answered=answered+1, time_ms=time_ms+v_ms WHERE run_id=r.id AND profile_id=pp.id; END IF;
 RETURN jsonb_build_object('accepted',true,'repeated',v_in=0);
END $f$;

CREATE FUNCTION public.gm_r72_state(p_campaign uuid, p_campaign_run uuid, p_profile uuid, p_cred text, p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE pp public.participant_profiles%ROWTYPE; r public.gm_r72_runs%ROWTYPE;
BEGIN
 pp:=public.gm_r72_participant(p_campaign,p_campaign_run,p_profile,p_cred);
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=p_campaign;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 RETURN public.gm_r72_state_of(r, pp.id);
END $f$;

-- ---------------------------------------------------------------- public (by code: projector, link lookup) and campaign teasers
CREATE FUNCTION public.gm_r72_public(p_code text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE r public.gm_r72_runs%ROWTYPE; c public.campaigns%ROWTYPE;
BEGIN
 IF p_code !~ '^[1-8][0-9]{5}$' THEN RETURN NULL; END IF;
 SELECT * INTO r FROM public.gm_r72_runs WHERE code=p_code AND state NOT IN ('COMPLETED','CANCELLED') ORDER BY created_at DESC LIMIT 1;
 IF NOT FOUND THEN
  -- a finished run stays viewable by its code for 2 hours (the podium on the projector)
  SELECT * INTO r FROM public.gm_r72_runs WHERE code=p_code AND state_at>now()-interval '2 hours' ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
 END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=r.campaign_id;
 RETURN jsonb_build_object('run_id',r.id,'campaign_id',c.id,'slug',c.slug,'title',r.title,'state',r.state,'public',r.public_view,'now',(extract(epoch FROM clock_timestamp())*1000)::bigint,
  'players',(SELECT count(*) FROM public.gm_r72_players WHERE run_id=r.id AND NOT removed),
  'lobby',CASE WHEN r.state='LOBBY' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'avatar',avatar)),'[]'::jsonb) FROM (SELECT name,avatar FROM public.gm_r72_players WHERE run_id=r.id AND NOT removed ORDER BY joined_at DESC LIMIT 24) x) END);
END $f$;

CREATE FUNCTION public.gm_r72_teasers(p_campaign uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) FROM (
  SELECT jsonb_build_object('quiz_id',z.id,'title',z.title,'cover_emoji',z.cover_emoji,'scheduled_at',z.scheduled_at,
   'live',(SELECT jsonb_build_object('code',r.code,'state',r.state,'players',(SELECT count(*) FROM public.gm_r72_players p WHERE p.run_id=r.id AND NOT p.removed))
     FROM public.gm_r72_runs r WHERE r.quiz_id=z.id AND NOT r.practice AND r.state NOT IN ('COMPLETED','CANCELLED') ORDER BY r.created_at DESC LIMIT 1)) x
  FROM public.gm_r72_quizzes z WHERE z.campaign_id=p_campaign AND z.archived_at IS NULL
   AND (z.scheduled_at>now()-interval '1 hour' OR EXISTS(SELECT 1 FROM public.gm_r72_runs r WHERE r.quiz_id=z.id AND NOT r.practice AND r.state NOT IN ('COMPLETED','CANCELLED')))
  ORDER BY z.scheduled_at NULLS LAST LIMIT 5) y $f$;

-- ---------------------------------------------------------------- report and media
CREATE FUNCTION public.gm_r72_report(p_user uuid, p_campaign uuid, p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.gm_r72_runs%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=c.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 RETURN jsonb_build_object('run',to_jsonb(r)-'public_view'-'created_by','standings',public.gm_r72_standings(r.id),
  'dist',(SELECT coalesce(jsonb_agg(public.gm_r72_distribution(r.id,(g-1)) ORDER BY g),'[]'::jsonb) FROM generate_series(1,jsonb_array_length(r.questions)) g),
  'awards',coalesce((SELECT jsonb_object_agg(profile_id,points) FROM public.gm_r72_awards WHERE run_id=r.id),'{}'::jsonb));
END $f$;

CREATE FUNCTION public.gm_r72_media_set(p_user uuid, p_campaign uuid, p_run uuid, p_session text, p_tracks jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,true);
 IF NOT EXISTS(SELECT 1 FROM public.gm_r72_runs WHERE id=p_run AND campaign_id=c.id AND state NOT IN ('COMPLETED','CANCELLED')) THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 IF p_session IS NULL THEN DELETE FROM public.gm_r72_media WHERE run_id=p_run; RETURN; END IF;
 INSERT INTO public.gm_r72_media(run_id,host_session,tracks) VALUES(p_run,p_session,p_tracks)
  ON CONFLICT(run_id) DO UPDATE SET host_session=EXCLUDED.host_session,tracks=EXCLUDED.tracks,updated_at=now();
END $f$;
CREATE FUNCTION public.gm_r72_media_get(p_campaign uuid, p_campaign_run uuid, p_profile uuid, p_cred text, p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE pp public.participant_profiles%ROWTYPE; m public.gm_r72_media%ROWTYPE;
BEGIN
 pp:=public.gm_r72_participant(p_campaign,p_campaign_run,p_profile,p_cred);
 IF NOT EXISTS(SELECT 1 FROM public.gm_r72_players WHERE run_id=p_run AND profile_id=pp.id AND NOT removed) THEN RAISE EXCEPTION 'Not player' USING errcode='42501'; END IF;
 SELECT * INTO m FROM public.gm_r72_media WHERE run_id=p_run;
 RETURN CASE WHEN FOUND THEN jsonb_build_object('host_session',m.host_session,'tracks',m.tracks) END;
END $f$;

-- Realtime: the private topic 'quiz:<run id>' is readable only with a short token minted by campaign-api for that run
-- (claim quiz_run). Nobody can send on it from a browser (no INSERT policy); only realtime.send above writes.
DO $rt$ BEGIN
 IF to_regclass('realtime.messages') IS NOT NULL THEN
  EXECUTE $p$CREATE POLICY gm_r72_quiz_listen ON realtime.messages FOR SELECT TO authenticated
   USING (realtime.messages.extension='broadcast' AND realtime.topic() = 'quiz:' || coalesce(auth.jwt()->>'quiz_run',''))$p$;
 END IF;
END $rt$;

DO $grants$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['gm_r72_access(uuid,uuid,boolean)','gm_r72_participant(uuid,uuid,uuid,text)','gm_r72_quiz_json(public.gm_r72_quizzes)','gm_r72_quiz_list(uuid,uuid)',
  'gm_r72_quiz_get(uuid,uuid,uuid)','gm_r72_quiz_save(uuid,uuid,jsonb)','gm_r72_quiz_archive(uuid,uuid,uuid)','gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)',
  'gm_r72_standings(uuid,integer)','gm_r72_distribution(uuid,integer)','gm_r72_host_load(uuid,uuid,uuid)','gm_r72_commit(uuid,uuid,uuid,bigint,uuid,jsonb,jsonb,jsonb)',
  'gm_r72_me(uuid,uuid)','gm_r72_state_of(public.gm_r72_runs,uuid)','gm_r72_join(uuid,uuid,uuid,text,uuid,text)','gm_r72_answer(uuid,uuid,uuid,text,uuid,integer,text[])','gm_r72_state(uuid,uuid,uuid,text,uuid)',
  'gm_r72_public(text)','gm_r72_teasers(uuid)','gm_r72_report(uuid,uuid,uuid)','gm_r72_media_set(uuid,uuid,uuid,text,jsonb)','gm_r72_media_get(uuid,uuid,uuid,text,uuid)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
 END LOOP;
END $grants$;
COMMIT;
