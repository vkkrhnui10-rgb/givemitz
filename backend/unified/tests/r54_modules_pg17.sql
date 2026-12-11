-- R54 (daily challenge, flash task, quiz, reward-shop exposure; raffles/wheel stay locked).
-- DISPOSABLE PG ONLY, after all base migrations and candidates through R54. Rolled back. One fixture row is moved in time
-- directly (flash window already closed), inside this transaction only.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5400000-0000-4000-8000-000000000001','r54owner@example.invalid',now()),
 ('c5400000-0000-4000-8000-000000000002','r54stranger@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5400000-0000-4000-8000-000000000001'; x uuid:='c5400000-0000-4000-8000-000000000002';
 c uuid; r uuid; sa uuid; sb uuid; mn uuid; mq uuid; mf uuid; mp uuid; today_m uuid; other_m uuid; pa uuid; pb uuid; pc uuid; s uuid; j jsonb; snap jsonb; v int; n int; tz text;
 ta text:=repeat('a',64); tb text:=repeat('b',64); tc text:=repeat('c',64); item uuid:=gen_random_uuid(); pts_before jsonb; tot_before text;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R54 QA","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"Special A","points":10,"repeat":"unlimited"},{"kind":"custom","title":"Special B","points":10,"repeat":"unlimited"},{"kind":"custom","title":"Normal","points":3,"repeat":"unlimited"},{"kind":"quiz","title":"Quiz","points":7,"repeat":"once"},{"kind":"custom","title":"Flash","points":20,"repeat":"unlimited"},{"kind":"custom","title":"Proof","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO sa FROM public.missions WHERE campaign_id=c AND title='Special A'; SELECT id INTO sb FROM public.missions WHERE campaign_id=c AND title='Special B';
 SELECT id INTO mn FROM public.missions WHERE campaign_id=c AND title='Normal'; SELECT id INTO mq FROM public.missions WHERE campaign_id=c AND title='Quiz';
 SELECT id INTO mf FROM public.missions WHERE campaign_id=c AND title='Flash'; SELECT id INTO mp FROM public.missions WHERE campaign_id=c AND title='Proof';
 SELECT version INTO v FROM public.missions WHERE id=sa; PERFORM public.gm_save_mission_s39(o,c,sa,v,'{"is_special":true}');
 SELECT version INTO v FROM public.missions WHERE id=sb; PERFORM public.gm_save_mission_s39(o,c,sb,v,'{"is_special":true}');
 SELECT version INTO v FROM public.missions WHERE id=mp; PERFORM public.gm_save_mission_s39(o,c,mp,v,'{"proof_mode":"REQUIRED"}');

 -- capabilities; raffles and wheel stay locked
 j:=public.gm_admin_campaign_record(o,c);
 IF (j->'capabilities')-ARRAY['surprise_boxes','surprise_boxes_random','surprise_boxes_raffle_tickets','surprise_boxes_group_points']<>'{"daily_challenge":true,"flash_tasks":true,"quiz":true,"reward_shop":true,"studio_history_v1":true,"raffles":false,"wheel":false}'::jsonb
  OR j->>'daily_challenge_enabled'<>'false' OR j->>'reward_shop_enabled'<>'false' OR j->>'personal_goal_enabled'<>'true' OR NOT (j ? 'paid_credit') THEN RAISE EXCEPTION 'owner record: %',j; END IF;
 BEGIN PERFORM public.gm_set_campaign_modules(o,c,'{"random_raffle":true}'); RAISE EXCEPTION 'raffle unlocked' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2302' THEN NULL; END;
 BEGIN PERFORM public.gm_set_campaign_modules(o,c,'{"raffle_tickets":true}'); RAISE EXCEPTION 'tickets unlocked' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2302' THEN NULL; END;
 BEGIN PERFORM public.gm_set_campaign_modules(o,c,'{"daily_surprise_button":true}'); RAISE EXCEPTION 'surprise draw unlocked' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2302' THEN NULL; END;
 BEGIN PERFORM public.gm_set_campaign_modules(o,c,'{"wheel":true}'); RAISE EXCEPTION 'wheel module exists' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (public.gm_effective_campaign_modules(c)->>'random_raffle')::boolean OR (public.gm_effective_campaign_modules(c)->>'raffle_tickets')::boolean OR public.gm_effective_campaign_modules(c) ? 'wheel' THEN RAISE EXCEPTION 'raffle effective'; END IF;

 -- daily challenge switch: owner only, no-op writes nothing
 BEGIN PERFORM public.gm_r54_set_daily_challenge(x,c,true); RAISE EXCEPTION 'stranger switch' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.gm_r54_set_daily_challenge(o,c,true)->>'changed'<>'true' THEN RAISE EXCEPTION 'switch on'; END IF;
 SELECT count(*) INTO n FROM public.audit_events WHERE campaign_id=c AND action='campaign.daily_challenge.updated';
 IF public.gm_r54_set_daily_challenge(o,c,true)->>'changed'<>'false' OR (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='campaign.daily_challenge.updated')<>n THEN RAISE EXCEPTION 'no-op wrote'; END IF;

 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'R54 Alpha',NULL,ta,repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'R54 Beta',NULL,tb,repeat('e',64));
 pc:=public.gm_enroll_with_recovery(c,r,'R54 Gamma',NULL,tc,repeat('f',64));
 SELECT timezone INTO tz FROM public.campaigns WHERE id=c;
 today_m:=public.gm_r54_challenge_mission(c,(clock_timestamp() AT TIME ZONE tz)::date);
 IF today_m NOT IN (sa,sb) OR public.gm_r54_challenge_mission(c,(clock_timestamp() AT TIME ZONE tz)::date+1)=today_m THEN RAISE EXCEPTION 'rotation'; END IF;
 other_m:=CASE WHEN today_m=sa THEN sb ELSE sa END;

 -- today's challenge x2, the other special task x1, a normal task x1
 s:=public.gm_submit(c,r,today_m,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>20 OR (SELECT gm_r33_bonus_base FROM public.score_ledger WHERE submission_id=s)<>10 THEN RAISE EXCEPTION 'challenge not doubled'; END IF;
 s:=public.gm_submit(c,r,other_m,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>10 THEN RAISE EXCEPTION 'other special doubled'; END IF;
 s:=public.gm_submit(c,r,mn,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>3 THEN RAISE EXCEPTION 'normal doubled'; END IF;
 -- never stacks with the double hour (R49 on R33): x2, not x4
 PERFORM public.gm_r49_double_hour(o,c,'start');
 s:=public.gm_submit(c,r,today_m,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>20 THEN RAISE EXCEPTION 'multipliers stacked: %',(SELECT amount FROM public.score_ledger WHERE submission_id=s); END IF;
 s:=public.gm_submit(c,r,mn,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>6 THEN RAISE EXCEPTION 'double hour broken'; END IF;
 PERFORM public.gm_r49_double_hour(o,c,'stop');
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF snap->'campaign'->'daily_challenge'->>'multiplier'<>'2' OR jsonb_array_length(snap->'campaign'->'daily_challenge'->'days')<>3
  OR snap->'campaign'->'daily_challenge'->'days'->0->>'mission_id'<>today_m::text
  OR NOT ((snap->'campaign'->'daily_challenge'->'days'->0->>'starts_at')::timestamptz<=clock_timestamp() AND (snap->'campaign'->'daily_challenge'->'days'->0->>'ends_at')::timestamptz>clock_timestamp()) THEN
  RAISE EXCEPTION 'snapshot challenge: %',snap->'campaign'->'daily_challenge'; END IF;
 PERFORM public.gm_r54_set_daily_challenge(o,c,false);
 IF public.gm_public_snapshot_payload_v2(c)->'campaign'->'daily_challenge'<>'null'::jsonb THEN RAISE EXCEPTION 'challenge shown while off'; END IF;
 s:=public.gm_submit(c,r,today_m,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>10 THEN RAISE EXCEPTION 'doubled while off'; END IF;

 -- flash task window
 SELECT version INTO v FROM public.missions WHERE id=mf;
 BEGIN PERFORM public.gm_r54_flash_window(x,c,mf,v,NULL,clock_timestamp()+interval '30 minutes'); RAISE EXCEPTION 'stranger flash' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r54_flash_window(o,c,mf,v+1,NULL,clock_timestamp()+interval '30 minutes'); RAISE EXCEPTION 'stale flash' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r54_flash_window(o,c,mf,v,NULL,clock_timestamp()-interval '1 minute'); RAISE EXCEPTION 'past flash' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r54_flash_window(o,c,mf,v,NULL,clock_timestamp()+interval '8 days'); RAISE EXCEPTION 'long flash' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r54_flash_window(o,c,mf,v,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '30 minutes'); RAISE EXCEPTION 'reversed flash' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 j:=public.gm_r54_flash_window(o,c,mf,v,NULL,date_trunc('second',clock_timestamp())+interval '30 minutes');
 IF j->>'changed'<>'true' OR (j->>'version')::int<>v+1 OR j->'available_until'='null'::jsonb THEN RAISE EXCEPTION 'flash set: %',j; END IF;
 IF public.gm_r54_flash_window(o,c,mf,v+1,NULL,(j->>'available_until')::timestamptz)->>'changed'<>'false' THEN RAISE EXCEPTION 'flash no-op'; END IF;
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF (SELECT m->>'available_until' FROM jsonb_array_elements(snap->'missions') m WHERE m->>'id'=mf::text) IS NULL THEN RAISE EXCEPTION 'flash not public'; END IF;
 s:=public.gm_submit(c,r,mf,pb,tb,gen_random_uuid(),1,'{"quantity":1}');
 UPDATE public.missions SET scheduled_from=clock_timestamp()-interval '2 hours',available_until=clock_timestamp()-interval '1 hour' WHERE id=mf; -- fixture: window already over
 BEGIN PERFORM public.gm_submit(c,r,mf,pb,tb,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'closed flash accepted' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 PERFORM public.gm_approve(o,s); -- a report sent inside the window still scores after it closes
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>20 THEN RAISE EXCEPTION 'flash report lost'; END IF;
 j:=public.gm_r54_flash_window(o,c,mf,v+1,NULL,NULL);
 IF j->>'changed'<>'true' OR j->'available_until'<>'null'::jsonb THEN RAISE EXCEPTION 'flash clear'; END IF;

 -- quiz configuration
 SELECT version INTO v FROM public.missions WHERE id=mq;
 BEGIN PERFORM public.gm_r54_quiz(x,c,'save',mq,v,'["א","ב","ג"]','ב'); RAISE EXCEPTION 'stranger quiz' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'save',mq,v,'["א","א","ג"]','א'); RAISE EXCEPTION 'dup options' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'save',mq,v,'["א"]','א'); RAISE EXCEPTION 'one option' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'save',mq,v,'["א","ב"]','ד'); RAISE EXCEPTION 'answer outside options' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'save',mq,v,'["<b>","ב"]','ב'); RAISE EXCEPTION 'markup option' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'save',mp,(SELECT version FROM public.missions WHERE id=mp),'["א","ב"]','ב'); RAISE EXCEPTION 'quiz with proof' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF public.gm_r54_quiz(o,c,'read',mq,NULL,NULL,NULL)->>'configured'<>'false' THEN RAISE EXCEPTION 'quiz before save'; END IF;
 j:=public.gm_r54_quiz(o,c,'save',mq,v,'["א","ב","ג"]','ב');
 IF j->>'correct'<>'ב' OR j->>'configured'<>'true' OR (j->>'version')::int<>v+1 OR j->'options'<>'["א","ב","ג"]'::jsonb THEN RAISE EXCEPTION 'quiz save: %',j; END IF;
 IF public.gm_r54_quiz(o,c,'save',mq,v+1,'["א","ב","ג"]','ב')->>'changed'<>'false' THEN RAISE EXCEPTION 'quiz no-op'; END IF;
 -- the owner later switches the task to automatic approval: the grader still decides (R39 never approves a quiz)
 PERFORM public.gm_save_mission_s39(o,c,mq,v+1,'{"verify_mode":"AUTO_TRUSTED"}');
 -- nothing public or owner-catalog carries the key
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF (SELECT m->>'quiz' FROM jsonb_array_elements(snap->'missions') m WHERE m->>'id'=mq::text)<>'true' OR snap::text LIKE '%correct%'
  OR (SELECT m->>'quiz' FROM jsonb_array_elements(snap->'missions') m WHERE m->>'id'=mn::text)<>'false' THEN RAISE EXCEPTION 'snapshot quiz'; END IF;
 j:=public.gm_admin_mission_catalog(o,c);
 IF j::text LIKE '%correct%' OR (SELECT m->>'quiz' FROM jsonb_array_elements(j->'missions') m WHERE m->>'id'=mq::text)<>'true' OR NOT ((SELECT m FROM jsonb_array_elements(j->'missions') m WHERE m->>'id'=mf::text) ? 'available_until') THEN RAISE EXCEPTION 'catalog'; END IF;
 -- answers
 BEGIN PERFORM public.gm_r54_quiz_answer(c,r,mq,pa,tb,gen_random_uuid(),'ב'); RAISE EXCEPTION 'foreign credential answered' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz_answer(c,r,mn,pa,ta,gen_random_uuid(),'ב'); RAISE EXCEPTION 'non-quiz answered' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz_answer(c,r,mq,pa,ta,gen_random_uuid(),'ד'); RAISE EXCEPTION 'answer outside options' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 s:=gen_random_uuid();
 j:=public.gm_r54_quiz_answer(c,r,mq,pa,ta,s,'א');
 IF j->>'correct'<>'false' OR j->>'status'<>'REJECTED' OR j->>'points'<>'0' OR j->>'replayed'<>'false' OR j::text LIKE '%ב%' THEN RAISE EXCEPTION 'wrong answer: %',j; END IF;
 IF public.gm_r54_quiz_answer(c,r,mq,pa,ta,s,'א')->>'replayed'<>'true' THEN RAISE EXCEPTION 'retry not idempotent'; END IF;
 BEGIN PERFORM public.gm_r54_quiz_answer(c,r,mq,pa,ta,s,'ב'); RAISE EXCEPTION 'request id reused' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz_answer(c,r,mq,pa,ta,gen_random_uuid(),'ב'); RAISE EXCEPTION 'second attempt' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2101' THEN NULL; END;
 j:=public.gm_r54_quiz_answer(c,r,mq,pb,tb,gen_random_uuid(),'ב');
 IF j->>'correct'<>'true' OR j->>'status'<>'APPROVED' OR j->>'points'<>'7' THEN RAISE EXCEPTION 'right answer: %',j; END IF;
 -- the plain report path grades identically
 s:=public.gm_submit(c,r,mq,pc,tc,gen_random_uuid(),1,'{"answer":"ב"}');
 IF (SELECT status FROM public.submissions WHERE id=s)<>'APPROVED' OR (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>7 THEN RAISE EXCEPTION 'plain submit not graded'; END IF;
 IF EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=c AND action='submission.auto_approved' AND subject_id IN (SELECT id FROM public.submissions WHERE mission_id=mq)) THEN RAISE EXCEPTION 'R39 approved a quiz'; END IF;
 IF EXISTS(SELECT 1 FROM public.submissions WHERE mission_id=mq AND status='PENDING') THEN RAISE EXCEPTION 'quiz left in the review queue'; END IF;
 j:=public.gm_r54_quiz(o,c,'read',mq,NULL,NULL,NULL);
 IF j->>'locked'<>'true' THEN RAISE EXCEPTION 'quiz not locked'; END IF;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'save',mq,(j->>'version')::int,'["א","ב"]','א'); RAISE EXCEPTION 'answer changed after answers' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r54_quiz(o,c,'clear',mq,(j->>'version')::int,NULL,NULL); RAISE EXCEPTION 'quiz cleared after answers' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_table_privilege('anon','public.gm_r54_quiz_keys','SELECT') OR has_table_privilege('authenticated','public.gm_r54_quiz_keys','SELECT') THEN RAISE EXCEPTION 'quiz keys readable'; END IF;

 -- reward shop: public switch; spending never lowers ranking
 PERFORM public.gm_set_campaign_modules(o,c,'{"individual_leaderboard":true}');
 SELECT config_revision INTO v FROM public.campaigns WHERE id=c; PERFORM public.gm_update_campaign_s39(o,c,v,'{"name_privacy":"full"}');
 IF public.gm_public_snapshot_payload_v2(c)->'campaign'->>'reward_shop'<>'false' THEN RAISE EXCEPTION 'shop before switch'; END IF;
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp()+interval '1 day' WHERE campaign_id=c;
 PERFORM public.gm_r30_owner(o,c,'toggle','{"enabled":true,"version":0}');
 IF EXISTS(SELECT 1 FROM public.gm_public_snapshot_jobs WHERE campaign_id=c AND next_due_at<>'-infinity') THEN RAISE EXCEPTION 'shop switch did not republish'; END IF;
 PERFORM public.gm_r30_owner(o,c,'save-item',jsonb_build_object('id',item,'name','Prize','description','','points',15,'stock',5,'active',true,'version',0));
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF snap->'campaign'->>'reward_shop'<>'true' OR snap::text LIKE '%Prize%' OR public.gm_admin_campaign_record(o,c)->>'reward_shop_enabled'<>'true' THEN RAISE EXCEPTION 'shop exposure'; END IF;
 pts_before:=snap->'people'; tot_before:=snap->'totals'->>'points';
 j:=public.gm_r30_participant(c,r,pa,ta,'buy',item,1,gen_random_uuid());
 IF (j->'wallet'->>'spent')::int<>15 THEN RAISE EXCEPTION 'purchase: %',j; END IF;
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF snap->'people'<>pts_before OR snap->'totals'->>'points'<>tot_before OR (public.gm_participant_progress(r,pa,ta)->>'score')::int<>(SELECT sum(amount) FROM public.score_ledger WHERE profile_id=pa)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'people') p WHERE p->>'name'='R54 Alpha' AND (p->>'points')::int=(SELECT sum(amount) FROM public.score_ledger WHERE profile_id=pa)) THEN RAISE EXCEPTION 'shop lowered ranking'; END IF;
 -- snapshot never carries proof details, the quiz key, shop orders or wallets
 IF snap::text LIKE '%wallet%' OR snap::text LIKE '%correct%' OR snap::text LIKE '%proofs/%' OR (SELECT m->>'proof_mode' FROM jsonb_array_elements(snap->'missions') m WHERE m->>'id'=mp::text)<>'REQUIRED' THEN RAISE EXCEPTION 'snapshot leak'; END IF;
END $qa$;
RESET ROLE;
SELECT 'R54_DB_QA_PASS' AS result;
ROLLBACK;
