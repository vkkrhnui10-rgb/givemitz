-- Behaviour test for R112 (the goal counts what it says). Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
\set o '00000000-0000-4000-8000-00000112a0a1'
\set o2 '00000000-0000-4000-8000-00000112a0a2'
CREATE FUNCTION pg_temp.ok(p_what text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'R112: %',p_what; END IF; END $f$;
CREATE FUNCTION pg_temp.refused(p_what text, p_sql text, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE m text; BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END;
 IF m IS DISTINCT FROM p_msg THEN RAISE EXCEPTION 'R112: % (got: %)',p_what,coalesce(m,'no refusal'); END IF; END $f$;
-- a draft with a goal, two groups and one task
CREATE FUNCTION pg_temp.camp(p_extra jsonb, p_o uuid DEFAULT '00000000-0000-4000-8000-00000112a0a1') RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_create_campaign_s39(p_o,jsonb_build_object('name','בדיקה 112','org_kind','community','competition','both','theme_key','branch','duration_hours',72,'start_mode','now',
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
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(:'o','owner112@test.example',now()),(:'o2','second112@test.example',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES(:'o',true),(:'o2',true);
SELECT pg_temp.camp('{}') AS c \gset
SELECT public.gm_activate_free(:'o',:'c')->>'run_id' AS r \gset
SELECT id AS g1 FROM public.campaign_groups WHERE campaign_id=:'c' AND name='אדומים' \gset
SELECT id AS g2 FROM public.campaign_groups WHERE campaign_id=:'c' AND name='כחולים' \gset
SELECT id AS m1 FROM public.missions WHERE campaign_id=:'c' AND title='פרק תהילים' \gset
SELECT id AS m2 FROM public.missions WHERE campaign_id=:'c' AND title='ספר תהילים שלם' \gset
SELECT id AS m3 FROM public.missions WHERE campaign_id=:'c' AND title='תפילה לזכות חייל' \gset
SELECT public.gm_enroll_with_recovery(:'c',:'r','נועה כהן',:'g1',repeat('a',64),repeat('b',64)) AS p1 \gset
SELECT public.gm_enroll_with_recovery(:'c',:'r','יואב לוי',:'g2',repeat('c',64),repeat('d',64)) AS p2 \gset
SELECT public.gm_approve(:'o',pg_temp.send(:'c',:'r',:'m1',:'p1',repeat('a',64)));
SELECT public.gm_approve(:'o',pg_temp.send(:'c',:'r',:'m2',:'p1',repeat('a',64)));
SELECT public.gm_approve(:'o',pg_temp.send(:'c',:'r',:'m3',:'p2',repeat('c',64)));
SELECT pg_temp.ok('a free label still counts reports',public.gm_r106_measure(:'c',:'r','מעשים טובים',NULL)=3);
SELECT pg_temp.ok('chapters: a book is 150, a prayer is not a chapter',public.gm_r106_measure(:'c',:'r','פרקי תהילים',NULL)=151);
SELECT pg_temp.ok('chapters of one group',public.gm_r106_measure(:'c',:'r','פרקי תהילים',:'g2')=0 AND public.gm_r106_measure(:'c',:'r','פרקי תהילים',:'g1')=151);
SELECT pg_temp.ok('a mixed label counts reports',public.gm_r106_measure(:'c',:'r','פרקי תהילים ומעשים טובים',NULL)=3);
SELECT pg_temp.ok('points are points',public.gm_r106_measure(:'c',:'r','נקודות לשבטים',NULL)=165 AND public.gm_r106_measure(:'c',:'r','נקודות',:'g2')=10);
UPDATE public.campaigns SET goal_unit='נקודות לשבטים' WHERE id=:'c';
SELECT pg_temp.ok('the public page shows the points',(public.gm_public_snapshot_payload(:'c')->'totals'->>'goal_impact')::numeric=165);
SELECT pg_temp.ok('chapters by title',public.gm_r112_chapters('שלושה פרקי תהילים')=3 AND public.gm_r112_chapters('5 פרקים')=5 AND public.gm_r112_chapters('פרק תהילים לרפואה')=1);
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES(:'c',:'o2','viewer',NULL,ARRAY['read']);
SELECT pg_temp.ok('the owner sees who it is',public.gm_s42_team(:'o','list',:'c','{}')->'staff'->0->>'email'='second112@test.example');
INSERT INTO public.gm_staff_invites(campaign_id,email,token_hash,role,permissions) VALUES(:'c','x@test.example',repeat('e',64),'viewer',ARRAY['read']);
SELECT pg_temp.ok('an invite is open for a week',(SELECT expires_at>now()+interval '6 days' FROM public.gm_staff_invites WHERE token_hash=repeat('e',64)));
\o
SELECT 'R112 PASS';
ROLLBACK;
