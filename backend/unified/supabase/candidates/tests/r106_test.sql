-- Behaviour test for R106 (the numbers a campaign shows are the true ones). Run after the full chain. Prints PASS.
-- Every numbered part is a finding of the business review; each one fails without R106.
\set ON_ERROR_STOP 1
BEGIN;
\set o '00000000-0000-4000-8000-00000106a0a1'
\set o2 '00000000-0000-4000-8000-00000106a0a2'
CREATE FUNCTION pg_temp.ok(p_what text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'R106: %',p_what; END IF; END $f$;
CREATE FUNCTION pg_temp.refused(p_what text, p_sql text, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE m text; BEGIN
 BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END;
 IF m IS DISTINCT FROM p_msg THEN RAISE EXCEPTION 'R106: % (got: %)',p_what,coalesce(m,'no refusal'); END IF; END $f$;
-- a draft with a goal, two groups and one task
CREATE FUNCTION pg_temp.camp(p_extra jsonb, p_o uuid DEFAULT '00000000-0000-4000-8000-00000106a0a1') RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_create_campaign_s39(p_o,jsonb_build_object('name','בדיקה 106','org_kind','community','competition','both','theme_key','branch','duration_hours',72,'start_mode','now',
  'goal',jsonb_build_object('label','מעשים טובים','target',10),'groups','[{"name":"אדומים"},{"name":"כחולים"}]'::jsonb,
  'tasks','[{"kind":"good-deed","title":"מעשה טוב","points":10,"repeat":"unlimited","approval":"MANUAL","special":true}]'::jsonb,'description','','name_privacy','full')||p_extra)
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
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(:'o','owner106@test.example',now()),(:'o2','second106@test.example',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES(:'o',true),(:'o2',true);
SELECT pg_temp.camp('{}') AS c \gset
SELECT public.gm_activate_free(:'o',:'c')->>'run_id' AS r \gset
SELECT id AS g1 FROM public.campaign_groups WHERE campaign_id=:'c' AND name='אדומים' \gset
SELECT id AS g2 FROM public.campaign_groups WHERE campaign_id=:'c' AND name='כחולים' \gset
SELECT id AS m FROM public.missions WHERE campaign_id=:'c' \gset
SELECT public.gm_enroll_with_recovery(:'c',:'r','נועה כהן',:'g1',repeat('a',64),repeat('b',64)) AS p1 \gset
SELECT public.gm_enroll_with_recovery(:'c',:'r','יואב לוי',:'g1',repeat('c',64),repeat('d',64)) AS p2 \gset
SELECT pg_temp.send(:'c',:'r',:'m',:'p1',repeat('a',64)) AS s1 \gset
SELECT pg_temp.send(:'c',:'r',:'m',:'p2',repeat('c',64)) AS s2 \gset
INSERT INTO public.gm_campaign_modules(campaign_id,overrides,updated_by) VALUES(:'c','{"individual_leaderboard":true}',:'o');
SAVEPOINT base;

-- 2: the label is free text -> approved reports are counted, and every reader shows the same number
SELECT public.gm_approve(:'o',:'s1');
SELECT pg_temp.ok('2: the goal counts approved reports only',public.gm_r106_goal_progress(:'c',:'r',NULL)=1);
SELECT pg_temp.ok('2: the public page',(public.gm_public_snapshot_payload(:'c')->'totals'->>'goal_impact')::numeric=1);
SELECT pg_temp.ok('2: the studio',(public.gm_s43_studio(:'o',:'c')->>'goal_progress')::numeric=1);
SELECT pg_temp.ok('2: automations and analytics',(public.gm_r58_facts(:'c',:'r')->>'goal_percent')::int=10 AND (public.gm_r58_analytics(:'o',:'c',31)->'goal'->>'progress')::numeric=1);
SELECT public.gm_approve(:'o',:'s2');
SELECT pg_temp.ok('2: one group',public.gm_r106_goal_progress(:'c',:'r',:'g1')=2 AND public.gm_r106_goal_progress(:'c',:'r',:'g2')=0);
-- a label that a task really measures in is summed
UPDATE public.campaigns SET goal_unit=(SELECT impact_unit FROM public.missions WHERE id=:'m') WHERE id=:'c';
SELECT pg_temp.ok('2: a real unit is summed',public.gm_r106_goal_progress(:'c',:'r',NULL)=(SELECT sum(amount) FROM public.impact_ledger WHERE run_id=:'r'));
SELECT pg_temp.ok('2: no label, no progress',public.gm_r106_measure(:'c',:'r','  ',NULL)=0 AND public.gm_r106_measure(:'c',NULL,'x',NULL)=0);
ROLLBACK TO base;

-- 3: the device lives as long as the run
SELECT pg_temp.ok('3: before',(SELECT max(expires_at) FROM public.profile_credentials WHERE profile_id=:'p1')<=(SELECT ends_at+interval '24 hours' FROM public.campaign_runs WHERE id=:'r'));
UPDATE public.profile_credentials SET revoked_at=now() WHERE profile_id=:'p2';
UPDATE public.campaign_runs SET ends_at=ends_at+interval '20 days' WHERE id=:'r';
SELECT pg_temp.ok('3: an extended run keeps the devices',(SELECT expires_at FROM public.profile_credentials WHERE profile_id=:'p1')=(SELECT ends_at+interval '24 hours' FROM public.campaign_runs WHERE id=:'r'));
SELECT pg_temp.ok('3: a revoked device stays closed',(SELECT expires_at<now()+interval '10 days' AND revoked_at IS NOT NULL FROM public.profile_credentials WHERE profile_id=:'p2'));
ROLLBACK TO base;

-- 7: the challenge of the day is decided when the report is sent
UPDATE public.campaigns SET daily_challenge_enabled=true WHERE id=:'c';
SELECT pg_temp.send(:'c',:'r',:'m',:'p1',repeat('a',64)) AS s3 \gset
INSERT INTO public.missions(campaign_id,activity_key,title,impact_unit,step_size,points_per_step,entries_per_step,field_schema,is_special,created_at)
 SELECT :'c','custom','נוספת '||i,'יחידות',1,10,0,'[{"id":"quantity","type":"number"}]',true,now()+i*interval '1 second' FROM generate_series(1,9) i;
UPDATE public.missions SET is_active=false WHERE id=:'m';
SELECT pg_temp.ok('7: the challenge moved to another task',public.gm_r54_challenge_mission(:'c',(now() AT TIME ZONE 'Asia/Jerusalem')::date) IS DISTINCT FROM :'m');
SELECT public.gm_approve(:'o',:'s3'),public.gm_approve(:'o',:'s1');
SELECT pg_temp.ok('7: a report sent during its challenge keeps the double points',(SELECT amount FROM public.score_ledger WHERE submission_id=:'s3')=2*(SELECT amount FROM public.score_ledger WHERE submission_id=:'s1'));
ROLLBACK TO base;

-- 10: an approval long after the end publishes the page again
SELECT pg_temp.ended(:'r','4 days');
UPDATE public.gm_public_snapshot_jobs SET published_at=now()-interval '95 hours',next_due_at=now()-interval '3 days',leased_until=NULL WHERE campaign_id=:'c';
SELECT pg_temp.ok('10: nobody asked yet',NOT EXISTS(SELECT 1 FROM public.gm_claim_public_snapshots(50) x WHERE x.campaign_id=:'c'));
SELECT public.gm_approve(:'o',:'s1');
SELECT pg_temp.ok('10: the page is published again',(SELECT count(*) FROM public.gm_claim_public_snapshots(50) x WHERE x.campaign_id=:'c')=1);
ROLLBACK TO base;

-- 11: a shared-goal box: everybody up to three days after the end, nobody later
INSERT INTO public.gm_r56_boxes(campaign_id,design,title,rewards,trigger_kind,trigger_value,created_by) VALUES(:'c','gift','ביחד','[{"kind":"text","text":"כל הכבוד"}]','campaign_points',15,:'o');
SELECT public.gm_r56_totals_prepare(:'c');
SAVEPOINT box;
SELECT pg_temp.ended(:'r','1 hour');
SELECT public.gm_approve(:'o',:'s1'); SELECT public.gm_approve(:'o',:'s2');
SELECT public.gm_r56_goal_fanout(200,NULL);
SELECT pg_temp.ok('11: everybody got the box',(SELECT count(DISTINCT profile_id) FROM public.gm_r56_box_grants WHERE run_id=:'r')=2);
ROLLBACK TO box;
SELECT pg_temp.ended(:'r','4 days');
SELECT public.gm_approve(:'o',:'s1'); SELECT public.gm_approve(:'o',:'s2');
SELECT public.gm_r56_goal_fanout(200,NULL);
SELECT pg_temp.ok('11: nobody got the box',NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE run_id=:'r'));
ROLLBACK TO base;

-- 12 and 5: points stay in the group that earned them; the person keeps all of them; a removed person has no name and no tickets
SELECT public.gm_approve(:'o',:'s1'); SELECT public.gm_approve(:'o',:'s2');
SELECT public.gm_admin_assign_group(:'o',:'c',:'p1',:'g2');
CREATE FUNCTION pg_temp.pts(p_list jsonb, p_id uuid) RETURNS numeric LANGUAGE sql AS $f$ SELECT (x->>'points')::numeric FROM jsonb_array_elements(p_list) x WHERE x->>'id'=p_id::text $f$;
SELECT public.gm_public_snapshot_payload_v2(:'c') AS pub \gset
SELECT pg_temp.ok('12: the public groups',(SELECT array_agg((x->>'points')::numeric ORDER BY x->>'name') FROM jsonb_array_elements(:'pub'::jsonb->'groups') x)=ARRAY[20,0]::numeric[]);
SELECT pg_temp.ok('12: a person who moved keeps the points',(SELECT count(*) FROM jsonb_array_elements(:'pub'::jsonb->'people') x WHERE (x->>'points')::numeric=10)=2);
SELECT public.gm_r58_analytics(:'o',:'c',31) AS an \gset
SELECT pg_temp.ok('12: analytics show the same groups',(SELECT array_agg((x->>'points')::numeric ORDER BY x->>'name') FROM jsonb_array_elements(:'an'::jsonb->'groups') x)=ARRAY[20,0]::numeric[]);
SELECT public.gm_r63_erase(:'o',:'c',:'p1');
SELECT public.gm_public_snapshot_payload_v2(:'c') AS pub \gset
SELECT pg_temp.ok('12: a removal does not take points from the group',(SELECT array_agg((x->>'points')::numeric ORDER BY x->>'name') FROM jsonb_array_elements(:'pub'::jsonb->'groups') x)=ARRAY[20,0]::numeric[]);
SELECT pg_temp.ok('12: the removed name is nowhere',:'pub' NOT LIKE '%נועה כהן%' AND jsonb_array_length(:'pub'::jsonb->'people')=1);
SELECT public.gm_r58_analytics(:'o',:'c',31) AS an \gset
SELECT pg_temp.ok('12: analytics after a removal',(SELECT sum((x->>'points')::numeric) FROM jsonb_array_elements(:'an'::jsonb->'groups') x)=20 AND :'an' NOT LIKE '%נועה כהן%');
SELECT pg_temp.ok('12: the goal keeps the deed',public.gm_r106_goal_progress(:'c',:'r',NULL)=2);
SELECT pg_temp.ok('5: tickets only for people who are in the campaign',NOT EXISTS(SELECT 1 FROM public.gm_r37_raffle_entries(:'c',:'r',NULL,'{}') e WHERE e.profile_id=:'p1'));
ROLLBACK TO base;
-- 5 with a real raffle: before the removal there are tickets, after it there are none
SELECT pg_temp.camp('{}',:'o2') AS c5 \gset
SELECT E'תקנון הגרלה ארוך מספיק כדי לעבור את המינימום של ארבעים תווים.\nFINAL: פרס ראשון | פרס שני\nFINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS' AS terms \gset
INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES(:'c5',:'terms',:'o2');
SELECT public.gm_r36_approve_final(:'o2',:'c5','["פרס ראשון","פרס שני"]',:'terms');
UPDATE public.missions SET entries_per_step=1 WHERE campaign_id=:'c5';
SELECT public.gm_activate_free(:'o2',:'c5')->>'run_id' AS r5 \gset
SELECT id AS m5 FROM public.missions WHERE campaign_id=:'c5' \gset
SELECT id AS g5 FROM public.campaign_groups WHERE campaign_id=:'c5' LIMIT 1 \gset
SELECT public.gm_enroll_with_recovery(:'c5',:'r5','דן',:'g5',repeat('e',64),repeat('f',64)) AS p5 \gset
SELECT pg_temp.send(:'c5',:'r5',:'m5',:'p5',repeat('e',64)) AS s5 \gset
SELECT public.gm_approve(:'o2',:'s5');
SELECT pg_temp.ok('5: tickets before',EXISTS(SELECT 1 FROM public.gm_r37_raffle_entries(:'c5',:'r5',NULL,'{}')));
SELECT public.gm_r63_erase(:'o2',:'c5',:'p5');
SELECT pg_temp.ok('5: no tickets after',NOT EXISTS(SELECT 1 FROM public.gm_r37_raffle_entries(:'c5',:'r5',NULL,'{}')));
ROLLBACK TO base;

-- 13: Tehillim chapters that nobody reads go back to the pool
SELECT public.gm_r73_save(:'o',:'c','{"enabled":true,"mode":"both"}');
SELECT public.gm_r73_claim(:'c',:'r',:'p1',repeat('a',64));
SAVEPOINT teh;
UPDATE public.gm_r73_chapters SET held_at=now()-interval '2 hours' WHERE campaign_id=:'c' AND status='claimed';
SELECT public.gm_r73_book(:'c',:'r',:'p2',repeat('c',64),ARRAY(SELECT generate_series(1,150)));
SELECT pg_temp.ok('13: a whole book is available',NOT EXISTS(SELECT 1 FROM public.gm_r73_chapters WHERE campaign_id=:'c' AND status='claimed'));
ROLLBACK TO teh;
SELECT pg_temp.ok('13: a chapter is held',EXISTS(SELECT 1 FROM public.gm_r73_chapters WHERE campaign_id=:'c' AND status='claimed'));
SELECT public.gm_r73_save(:'o',:'c','{"enabled":true,"mode":"book"}');
SELECT pg_temp.ok('13: "book only" frees it',NOT EXISTS(SELECT 1 FROM public.gm_r73_chapters WHERE campaign_id=:'c' AND status='claimed'));
ROLLBACK TO base;

-- 14: automations after a renewal
SELECT public.gm_r58_rule_save(:'o',:'c','save','{"name":"שינוי בדירוג","trigger":"ranking_change","action":"prepare_whatsapp","trigger_params":{},"action_params":{}}');
SELECT public.gm_r58_rule_save(:'o',:'c','save','{"name":"סיום","trigger":"campaign_end","action":"prepare_whatsapp","trigger_params":{},"action_params":{}}');
SELECT id AS q FROM public.gm_r58_queue WHERE campaign_id=:'c' AND kind='watch' \gset
SELECT count(*) AS ends FROM public.gm_r58_queue WHERE campaign_id=:'c' AND occurrence_key LIKE 'end:%' \gset
SELECT pg_temp.ended(:'r','1 hour');
SELECT public.gm_r58_process(:'q','tick');
SELECT pg_temp.ok('14: the end closes the watch',(SELECT status='done' AND last_code='CAMPAIGN_OVER' FROM public.gm_r58_queue WHERE id=:'q'));
UPDATE public.campaign_runs SET ends_at=now()+interval '10 days' WHERE id=:'r';
SELECT pg_temp.ok('14: the renewal opens it',(SELECT status='due' FROM public.gm_r58_queue WHERE id=:'q'));
SELECT pg_temp.ok('14: the new end has its own reminder',EXISTS(SELECT 1 FROM public.gm_r58_queue WHERE campaign_id=:'c' AND status='due'
 AND occurrence_key='end:'||:'r'||':'||(SELECT floor(extract(epoch FROM ends_at))::bigint FROM public.campaign_runs WHERE id=:'r')));
ROLLBACK TO base;

-- 15: a quiz does not start after the end; one that started before may finish and pay
INSERT INTO public.gm_r72_quizzes(campaign_id,title,questions,settings,created_by) VALUES(:'c','חידון','[{"id":"q1"}]','{}',:'o') RETURNING id AS z,version AS zv \gset
SAVEPOINT quiz;
SELECT pg_temp.ended(:'r','1 minute');
SELECT pg_temp.refused('15: a start after the end',format('SELECT public.gm_r72_run_start(%L,%L,%L,%s,false,''[{"id":"q1"}]'',''{}'',''{}'')',:'o',:'c',:'z',:zv),'Campaign not active');
ROLLBACK TO quiz;
SELECT public.gm_r72_run_start(:'o',:'c',:'z',:zv,false,'[{"id":"q1"}]','{}','{}');
SELECT id AS qr FROM public.gm_r72_runs WHERE campaign_id=:'c' \gset
SELECT public.gm_r72_join(:'c',:'r',:'p1',repeat('a',64),:'qr','lion.1.1');
SELECT pg_temp.ended(:'r','1 minute');
SELECT public.gm_r72_commit(:'o',:'c',:'qr',(SELECT version FROM public.gm_r72_runs WHERE id=:'qr'),gen_random_uuid(),'{"state":"COMPLETED","q":0}',jsonb_build_object('awards',jsonb_build_array(jsonb_build_object('profile_id',:'p1','points',50))),'{}');
SELECT pg_temp.ok('15: a quiz that started in time pays',(SELECT sum(delta) FROM public.gm_score_adjustments WHERE profile_id=:'p1')=50);
ROLLBACK TO base;

-- 16: daily raffle dates belong to the run, also without a final raffle
SELECT pg_temp.camp('{}',:'o2') AS c6 \gset
INSERT INTO public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by) VALUES(:'c6','פרס יומי',repeat('a',64),:'o2');
INSERT INTO public.gm_r29_daily_plans(campaign_id,schedule,approved_by) VALUES(:'c6',jsonb_build_object(((now()-interval '5 days') AT TIME ZONE 'Asia/Jerusalem')::date::text,'פרס'),:'o2');
SELECT pg_temp.refused('16: a run without its raffle day',format('SELECT public.gm_activate_free(%L,%L)',:'o2',:'c6'),'Approved daily dates outside run');
ROLLBACK TO base;

-- modules: a youth campaign may switch on everything that its structure allows
SELECT pg_temp.camp('{"org_kind":"youth"}') AS y \gset
SELECT pg_temp.ok('modules: off by default in a youth campaign',public.gm_default_campaign_modules(:'y')@>'{"streaks":false,"goal_progress":false}');
SELECT pg_temp.ok('modules: the owner switches them on',public.gm_set_campaign_modules(:'o',:'y','{"streaks":true,"goal_progress":true,"group_leaderboard":true,"personal_levels":true,"leader_change_alert":true,"team_challenges":true}')->'effective'
 @>'{"streaks":true,"goal_progress":true,"group_leaderboard":true,"personal_levels":true,"leader_change_alert":true,"team_challenges":true}');
SELECT pg_temp.ok('modules: and off again',public.gm_set_campaign_modules(:'o',:'y','{"streaks":false,"goal_progress":false}')->'effective'@>'{"streaks":false,"goal_progress":false}');
SELECT public.gm_set_campaign_modules(:'o',:'y','{"streaks":true,"goal_progress":true}');
UPDATE public.campaigns SET goal_amount=NULL,goal_unit=NULL,duration_days=1 WHERE id=:'y';
SELECT pg_temp.ok('modules: a saved switch without its structure stays hidden',public.gm_effective_campaign_modules(:'y')@>'{"streaks":false,"goal_progress":false}');
SELECT pg_temp.refused('modules: no goal',format('SELECT public.gm_set_campaign_modules(%L,%L,''{"goal_progress":true}'')',:'o',:'y'),'Module incompatible with campaign');
SELECT pg_temp.refused('modules: one day only',format('SELECT public.gm_set_campaign_modules(%L,%L,''{"streaks":true}'')',:'o',:'y'),'Module incompatible with campaign');
SELECT pg_temp.camp('{"org_kind":"youth","competition":"none","groups":[]}') AS y2 \gset
SELECT pg_temp.refused('modules: no groups',format('SELECT public.gm_set_campaign_modules(%L,%L,''{"group_leaderboard":true}'')',:'o',:'y2'),'Module incompatible with campaign');
SELECT pg_temp.refused('modules: a stranger',format('SELECT public.gm_set_campaign_modules(gen_random_uuid(),%L,''{"streaks":true}'')',:'y'),'Campaign not found or unauthorized');
ROLLBACK TO base;
\o
DO $t$
DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['gm_r106_measure(uuid,uuid,text,uuid)','gm_r106_goal_progress(uuid,uuid,uuid)','gm_r106_modules_fit(uuid)'] LOOP
  IF has_function_privilege('anon','public.'||f,'EXECUTE') OR has_function_privilege('authenticated','public.'||f,'EXECUTE') OR NOT has_function_privilege('service_role','public.'||f,'EXECUTE') THEN RAISE EXCEPTION 'R106: ACL of %',f; END IF;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['gm_r106_freeze_challenge()','gm_r106_tehillim_mode()','gm_r106_extend_credentials()','gm_approve(uuid,uuid)','gm_set_campaign_modules(uuid,uuid,jsonb)','gm_effective_campaign_modules(uuid)'] LOOP
  IF has_function_privilege('anon','public.'||f,'EXECUTE') OR has_function_privilege('authenticated','public.'||f,'EXECUTE') THEN RAISE EXCEPTION 'R106: ACL of %',f; END IF;
 END LOOP;
 RAISE NOTICE 'R106 PASS';
END $t$;
ROLLBACK;
