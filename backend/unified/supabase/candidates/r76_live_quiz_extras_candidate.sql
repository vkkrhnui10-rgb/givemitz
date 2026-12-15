-- R76 candidate: live quiz additions. NOT APPLIED. Disposable PG first, then staging only after Hillel's "כן". Needs R72 exactly.
-- 2026-12-15, Claude.
--  1. Space reveals the answers one at a time while the host reads (run.shown) and the host's sound effects (run.fx):
--     two columns, saved by gm_r72_commit (replaced below, identical except for those two lines; the guard pins the R72 body).
--     The shared engine (live-quiz-engine.gen.mjs) already computes both; live-quiz.mjs sends them in p_core.
--  2. Emoji reactions to the big screen: NOT stored in any table. Players broadcast on a separate private topic
--     'quizrx:<run id>' that only the host and the screen listen to (so 300 phones never receive each other's smileys).
--     The token minted by campaign-api carries quiz_run and quiz_role ('player' | 'host' | 'screen').
--     Realtime checks these policies when a client joins the topic. The emoji set is enforced by the screen (it shows only
--     the six fixed emoji, and the name comes from the run's player list, never from the message).
--     Free tier: Realtime allows about 100 messages a second per project. Past that, extra reactions are dropped, not queued,
--     so a big crowd simply sees fewer smileys. Phones send at most one every 1.2 s.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r72_runs') IS NULL THEN RAISE EXCEPTION 'R76_VERSION_DRIFT: R72 missing' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r72_commit(uuid,uuid,uuid,bigint,uuid,jsonb,jsonb,jsonb)'::regprocedure) IS DISTINCT FROM 'da829df7df4826f3c2d41cbbc1c8724c' THEN
  RAISE EXCEPTION 'R76_VERSION_DRIFT: gm_r72_commit is not the R72 version' USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='gm_r72_runs' AND column_name='shown') THEN
  RAISE EXCEPTION 'R76_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

ALTER TABLE public.gm_r72_runs
 ADD COLUMN shown smallint NOT NULL DEFAULT 0 CHECK(shown BETWEEN 0 AND 10),
 ADD COLUMN fx jsonb CHECK(fx IS NULL OR (jsonb_typeof(fx)='object' AND fx->>'k' IN ('drum','clap','win','wow') AND jsonb_typeof(fx->'at')='number'));

CREATE OR REPLACE FUNCTION public.gm_r72_commit(p_user uuid, p_campaign uuid, p_run uuid, p_expected bigint, p_request uuid, p_core jsonb, p_effect jsonb, p_public jsonb) RETURNS bigint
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
  -- R76: answers revealed one at a time while the host reads, and the last sound effect (both part of the engine state)
  shown=CASE WHEN p_core ? 'shown' THEN least(greatest(coalesce((p_core->>'shown')::int,0),0),10) ELSE r.shown END,
  fx=CASE WHEN p_core ? 'fx' THEN p_core->'fx' ELSE r.fx END,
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

-- reactions topic: players may send, host and screen may listen (both checked when joining the topic)
DO $rt$ BEGIN
 IF to_regclass('realtime.messages') IS NOT NULL THEN
  EXECUTE $p$CREATE POLICY gm_r76_reactions_send ON realtime.messages FOR INSERT TO authenticated
   WITH CHECK (realtime.messages.extension='broadcast' AND realtime.topic() = 'quizrx:' || coalesce(auth.jwt()->>'quiz_run','')
    AND coalesce(auth.jwt()->>'quiz_role','')='player')$p$;
  EXECUTE $p$CREATE POLICY gm_r76_reactions_listen ON realtime.messages FOR SELECT TO authenticated
   USING (realtime.messages.extension='broadcast' AND realtime.topic() = 'quizrx:' || coalesce(auth.jwt()->>'quiz_run','')
    AND coalesce(auth.jwt()->>'quiz_role','') IN ('host','screen'))$p$;
 END IF;
END $rt$;
COMMIT;
