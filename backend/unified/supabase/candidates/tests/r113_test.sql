-- Behaviour test for R113 (no quiz, no question to the server). Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
\set o '00000000-0000-4000-8000-00000113a0a1'
\set o2 '00000000-0000-4000-8000-00000113a0a2'
CREATE FUNCTION pg_temp.ok(p_what text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'R113: %',p_what; END IF; END $f$;
CREATE FUNCTION pg_temp.refused(p_what text, p_sql text, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE m text; BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END;
 IF m IS DISTINCT FROM p_msg THEN RAISE EXCEPTION 'R113: % (got: %)',p_what,coalesce(m,'no refusal'); END IF; END $f$;
-- a draft with a goal, two groups and one task
CREATE FUNCTION pg_temp.camp(p_extra jsonb, p_o uuid DEFAULT '00000000-0000-4000-8000-00000113a0a1') RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_create_campaign_s39(p_o,jsonb_build_object('name','בדיקה 113','org_kind','community','competition','both','theme_key','branch','duration_hours',72,'start_mode','now',
  'goal',jsonb_build_object('label','מעשים טובים','target',10),'groups','[{"name":"אדומים"},{"name":"כחולים"}]'::jsonb,
  'tasks','[{"kind":"tehillim","title":"פרק תהילים","points":5,"repeat":"unlimited","approval":"MANUAL"},{"kind":"tehillim","title":"ספר תהילים שלם","points":150,"repeat":"unlimited","approval":"MANUAL"},{"kind":"good-deed","title":"תפילה לזכות חייל","points":10,"repeat":"unlimited","approval":"MANUAL"}]'::jsonb,'description','','name_privacy','full')||p_extra)
$f$;
CREATE FUNCTION pg_temp.send(p_c uuid, p_r uuid, p_m uuid, p_p uuid, p_h text) RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_submit(p_c,p_r,p_m,p_p,p_h,gen_random_uuid(),1,'{"quantity":1}') $f$;
-- the run ended p_ago ago (the fixture moves the clock, so the guards of the run table are off for a moment)
CREATE FUNCTION pg_temp.ended(p_r uuid, p_ago interval) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
 SET CONSTRAINTS ALL IMMEDIATE;
 ALTER TABLE public.campaign_runs DISABLE TRIGGER USER;
 UPDATE public.campaign_runs SET starts_at=now()-p_ago-interval '3 days',ends_at=now()-p_ago,scheduled_end_at=now()-p_ago WHERE id=p_r;
 ALTER TABLE public.campaign_runs ENABLE TRIGGER USER;
 UPDATE public.submissions SET created_at=now()-p_ago-interval '1 day' WHERE run_id=p_r;
END $f$;
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
\o /dev/null
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(:'o','owner113@test.example',now()),(:'o2','second113@test.example',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES(:'o',true),(:'o2',true);
SELECT pg_temp.camp('{}') AS c \gset
SELECT public.gm_activate_free(:'o',:'c')->>'run_id' AS r \gset
SELECT id AS g1 FROM public.campaign_groups WHERE campaign_id=:'c' AND name='אדומים' \gset
SELECT id AS g2 FROM public.campaign_groups WHERE campaign_id=:'c' AND name='כחולים' \gset
SELECT pg_temp.ok('no quiz: the public file says so',(public.gm_public_snapshot_payload_v2(:'c')->'campaign'->>'has_quiz')='false');
INSERT INTO public.gm_public_snapshot_jobs(campaign_id,next_due_at) VALUES(:'c',now()+interval '1 day') ON CONFLICT(campaign_id) DO UPDATE SET next_due_at=now()+interval '1 day';
INSERT INTO public.gm_r72_quizzes(campaign_id,title,settings,questions,created_by) SELECT :'c','חידון',z.settings,z.questions,:'o' FROM (SELECT '{}'::jsonb settings,'[{"id":"q1"}]'::jsonb questions) z;
SELECT pg_temp.ok('a quiz: the page may ask',(public.gm_public_snapshot_payload_v2(:'c')->'campaign'->>'has_quiz')='true');
SELECT pg_temp.ok('the first quiz makes the file due now',(SELECT next_due_at<=clock_timestamp() FROM public.gm_public_snapshot_jobs WHERE campaign_id=:'c'));
UPDATE public.gm_r72_quizzes SET archived_at=now() WHERE campaign_id=:'c';
SELECT pg_temp.ok('an archived quiz does not count',(public.gm_public_snapshot_payload_v2(:'c')->'campaign'->>'has_quiz')='false');
\o
SELECT 'R113 PASS';
ROLLBACK;
