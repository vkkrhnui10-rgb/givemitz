-- R56 surprise boxes. DISPOSABLE PG ONLY, after all base migrations and candidates through R56. Rolled back.
-- Covers: capabilities + legal locks, validation, owner/staff permissions (S42 group scope), automatic grant on approval (level,
-- points, reports, streak, special task, personal goal), chain prevention (box points never feed box eligibility), one grant per
-- box/participant/run, idempotent open (same request id, a second request id = still one opening), atomic prize stock (exhaustion,
-- cancel returns stock), codes pool (each code once), manual grant idempotency + audit, hidden bonus task (gate + snapshots),
-- snapshot/owner-list leak checks, and "a box can never block an approval".
-- The true two-session race (two request ids at the same instant) is in tests/r56_surprise_boxes_race.sh.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5600000-0000-4000-8000-000000000001','r56owner@example.invalid',now()),
 ('c5600000-0000-4000-8000-000000000002','r56stranger@example.invalid',now()),
 ('c5600000-0000-4000-8000-000000000003','r56guide@example.invalid',now()),
 ('c5600000-0000-4000-8000-000000000004','r56reader@example.invalid',now());
DO $fx$ DECLARE o uuid:='c5600000-0000-4000-8000-000000000001'; c uuid; ga uuid; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R56 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"},{"kind":"custom","title":"Forty","points":40,"repeat":"unlimited"},{"kind":"custom","title":"Secret","points":5,"repeat":"unlimited"},{"kind":"custom","title":"Special","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 -- staff fixtures (S42 table): a reviewing guide of group A, and a read-only member
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
  (c,'c5600000-0000-4000-8000-000000000003','guide',ga,ARRAY['read','review']),
  (c,'c5600000-0000-4000-8000-000000000004','viewer',NULL,ARRAY['read']);
 PERFORM set_config('r56.c',c::text,true);
END $fx$;
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5600000-0000-4000-8000-000000000001'; x uuid:='c5600000-0000-4000-8000-000000000002'; guide uuid:='c5600000-0000-4000-8000-000000000003'; reader uuid:='c5600000-0000-4000-8000-000000000004';
 c uuid:=current_setting('r56.c')::uuid; r uuid; ga uuid; gb uuid; m10 uuid; m40 uuid; msec uuid; msp uuid; pa uuid; pb uuid; pc uuid; s uuid; j jsonb; k jsonb; n int; v int;
 ta text:=repeat('a',64); tb text:=repeat('b',64); tc text:=repeat('c',64);
 b_lvl uuid; b_lvl2 uuid; b_pts uuid; b_prize uuid; b_code uuid; b_streak uuid; b_sp uuid; b_goal uuid; b_reports uuid; g1 uuid; g2 uuid; req1 uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); txt text;
BEGIN
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 SELECT id INTO m10 FROM public.missions WHERE campaign_id=c AND title='Ten'; SELECT id INTO m40 FROM public.missions WHERE campaign_id=c AND title='Forty';
 SELECT id INTO msec FROM public.missions WHERE campaign_id=c AND title='Secret'; SELECT id INTO msp FROM public.missions WHERE campaign_id=c AND title='Special';

 -- 1. capabilities: surprise boxes on; random / raffle tickets / group-only points locked
 j:=public.gm_admin_campaign_record(o,c)->'capabilities';
 IF j->>'surprise_boxes'<>'true' OR j->>'surprise_boxes_random'<>'false' OR j->>'surprise_boxes_raffle_tickets'<>'false' OR j->>'surprise_boxes_group_points'<>'false'
  OR j->>'raffles'<>'false' OR j->>'wheel'<>'false' THEN RAISE EXCEPTION 'capabilities: %',j; END IF;

 -- 2. validation and legal locks
 BEGIN PERFORM public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"T","rewards":[{"kind":"raffle_ticket"}],"trigger":{"kind":"manual"}}'); RAISE EXCEPTION 'raffle ticket' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2302' THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"T","rewards":[{"kind":"group_points","amount":5}],"trigger":{"kind":"manual"}}'); RAISE EXCEPTION 'group points' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2302' THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"T","pick_mode":"random","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}'); RAISE EXCEPTION 'random' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2302' THEN NULL; END;
 FOR k IN SELECT value FROM jsonb_array_elements('[
   {"design":"box","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}},
   {"design":"gift","title":"<b>","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}},
   {"design":"gift","title":"T","rewards":[],"trigger":{"kind":"manual"}},
   {"design":"gift","title":"T","rewards":[{"kind":"points","amount":5001}],"trigger":{"kind":"manual"}},
   {"design":"gift","title":"T","rewards":[{"kind":"points","amount":5},{"kind":"points","amount":6}],"trigger":{"kind":"manual"}},
   {"design":"gift","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"level","value":9}},
   {"design":"gift","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"streak","value":1}},
   {"design":"gift","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"price","value":1}},
   {"design":"gift","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"},"prize_stock":3},
   {"design":"gift","title":"T","rewards":[{"kind":"unlock_mission","mission_id":"00000000-0000-4000-8000-000000000000"}],"trigger":{"kind":"manual"}}]'::jsonb) LOOP
  BEGIN PERFORM public.gm_r56_box_save(o,c,NULL,NULL,k); RAISE EXCEPTION 'accepted invalid box %',k USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 END LOOP;

 -- 3. permissions: stranger nothing; read-only staff nothing; reviewing staff lists (no reward details) but cannot manage
 BEGIN PERFORM public.gm_r56_box_list(x,c); RAISE EXCEPTION 'stranger list' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_list(reader,c); RAISE EXCEPTION 'reader list' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_save(guide,c,NULL,NULL,'{"design":"gift","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}'); RAISE EXCEPTION 'guide save' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- 4. boxes
 b_lvl:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"treasure","title":"דרגת ארד","teaser":"מחכה לך בדרגה הבאה","rewards":[{"kind":"points","amount":100},{"kind":"badge","name":"אלוף הארד","icon":"🥉"},{"kind":"greeting","text":"כל הכבוד {שם}!"},{"kind":"text","text":"SECRET-TEXT-R56"}],"trigger":{"kind":"level","value":1}}')->'box'->>'id')::uuid;
 b_lvl2:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gold","title":"דרגת כסף","rewards":[{"kind":"points","amount":10}],"trigger":{"kind":"level","value":2}}')->'box'->>'id')::uuid;
 b_pts:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"120 נקודות","rewards":[{"kind":"content","title":"סוד","body":"SECRET-BODY-R56"}],"trigger":{"kind":"points","value":120}}')->'box'->>'id')::uuid;
 b_prize:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"parcel","title":"פרס","rewards":[{"kind":"prize","name":"SECRET-PRIZE-R56"}],"trigger":{"kind":"manual"},"prize_stock":1}')->'box'->>'id')::uuid;
 b_code:=(public.gm_r56_box_save(o,c,NULL,NULL,('{"design":"festive","title":"קוד","rewards":[{"kind":"code","label":"שובר גלידה"},{"kind":"unlock_mission","mission_id":"'||msec||'"}],"trigger":{"kind":"manual"}}')::jsonb)->'box'->>'id')::uuid;
 b_reports:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"trophy","title":"3 דיווחים","rewards":[{"kind":"badge","name":"מתמיד","icon":"🏆"}],"trigger":{"kind":"approved_reports","value":3}}')->'box'->>'id')::uuid;
 b_sp:=(public.gm_r56_box_save(o,c,NULL,NULL,('{"design":"hanukkah","title":"משימה מיוחדת","rewards":[{"kind":"text","text":"יופי"}],"trigger":{"kind":"special_mission","mission_id":"'||msp||'"}}')::jsonb)->'box'->>'id')::uuid;
 b_streak:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"brand","title":"רצף","rewards":[{"kind":"text","text":"רצף"}],"trigger":{"kind":"streak","value":2}}')->'box'->>'id')::uuid;
 b_goal:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"יעד אישי","rewards":[{"kind":"text","text":"יעד"}],"trigger":{"kind":"personal_goal"}}')->'box'->>'id')::uuid;
 -- a no-op save changes nothing; a stale version conflicts
 j:=public.gm_r56_box_save(o,c,b_sp,1,('{"design":"hanukkah","title":"משימה מיוחדת","rewards":[{"kind":"text","text":"יופי"}],"trigger":{"kind":"special_mission","mission_id":"'||msp||'"}}')::jsonb);
 IF j->>'changed'<>'false' OR (j->'box'->>'version')::int<>1 THEN RAISE EXCEPTION 'no-op save: %',j; END IF;
 BEGIN PERFORM public.gm_r56_box_save(o,c,b_sp,7,'{"design":"gift","title":"x","rewards":[{"kind":"text","text":"x"}],"trigger":{"kind":"manual"}}'); RAISE EXCEPTION 'stale version' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 -- the unlocked task is now hidden; codes pool (each code once; duplicates ignored; codes are never read back)
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE mission_id=msec) THEN RAISE EXCEPTION 'unlock task not hidden'; END IF;
 j:=public.gm_r56_box_codes_add(o,c,b_code,'["CODE-AAA","CODE-BBB","CODE-AAA"]');
 IF (j->>'added')::int<>2 OR (j->>'left')::int<>2 THEN RAISE EXCEPTION 'codes: %',j; END IF;
 BEGIN PERFORM public.gm_r56_box_codes_add(o,c,b_code,'["bad code"]'); RAISE EXCEPTION 'code with space' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_codes_add(guide,c,b_code,'["X1"]'); RAISE EXCEPTION 'guide codes' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r56_box_list(o,c);
 IF j->>'can_manage'<>'true' OR jsonb_array_length(j->'boxes')<>9 OR j::text LIKE '%CODE-AAA%' OR j->'locks'->>'random_rewards'<>'false' THEN RAISE EXCEPTION 'owner list: %',j; END IF;
 j:=public.gm_r56_box_list(guide,c);
 IF j->>'can_manage'<>'false' OR j::text LIKE '%SECRET%' OR j::text LIKE '%CODE-%' OR jsonb_array_length(j->'hidden_missions')<>0 THEN RAISE EXCEPTION 'guide list: %',j; END IF;

 -- 5. run + participants
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'R56 Alpha',ga,ta,repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'R56 Beta',gb,tb,repeat('e',64));
 pc:=public.gm_enroll_with_recovery(c,r,'R56 Gamma',ga,tc,repeat('f',64));

 -- 6. automatic grant on approval: 40 points < 50 (level 1) -> nothing; +10 -> level box once
 s:=public.gm_submit(c,r,m40,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pa) THEN RAISE EXCEPTION 'granted below level'; END IF;
 s:=public.gm_submit(c,r,m10,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 SELECT id INTO g1 FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_lvl;
 IF g1 IS NULL OR (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pa)<>1 THEN RAISE EXCEPTION 'level grant missing'; END IF;
 -- box points through the one engine (S34 adjustment, request id = grant id), effective total 150
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE request_id=g1 AND delta=100 AND profile_id=pa)<>1
  OR (SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=pa)<>150 THEN RAISE EXCEPTION 'box points not in the effective ledger'; END IF;
 -- 7. chain prevention: effective 150 reaches level 2 (150) and the 120-point box, own points are 50: nothing more
 IF public.gm_r56_own_points(r,pa)<>50 THEN RAISE EXCEPTION 'own points include box points'; END IF;
 s:=public.gm_submit(c,r,m10,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);  -- own 60
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id IN (b_lvl2,b_pts)) THEN RAISE EXCEPTION 'box points chained into another box'; END IF;
 -- third approval: the 3-reports box; still one level box
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_reports) OR (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_lvl)<>1 THEN RAISE EXCEPTION 'reports box'; END IF;
 -- own points reach 120 (points box) and later 150 (level 2): each exactly once
 FOR n IN 1..6 LOOP s:=public.gm_submit(c,r,m10,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;  -- own 120
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_pts)<>1 OR EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_lvl2) THEN RAISE EXCEPTION 'points box'; END IF;
 FOR n IN 1..3 LOOP s:=public.gm_submit(c,r,m10,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;  -- own 150
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_lvl2)<>1 THEN RAISE EXCEPTION 'level 2 box'; END IF;
 -- special task box
 s:=public.gm_submit(c,r,msp,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pa AND box_id=b_sp)<>1 THEN RAISE EXCEPTION 'special task box'; END IF;
 -- streak: all of today is one day; move one approved report of Beta to yesterday (fixture only, this transaction) -> 2-day streak
 s:=public.gm_submit(c,r,m10,pb,tb,gen_random_uuid(),1,'{"quantity":1}');
 RESET ROLE; UPDATE public.submissions SET created_at=created_at-interval '1 day' WHERE id=s; SET LOCAL ROLE service_role;
 PERFORM public.gm_approve(o,s);
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pb AND box_id=b_streak) THEN RAISE EXCEPTION 'streak of 1 day'; END IF;
 s:=public.gm_submit(c,r,m10,pb,tb,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pb AND box_id=b_streak)<>1 THEN RAISE EXCEPTION 'streak box'; END IF;
 -- personal goal (R48): Gamma sets 50 (R105: at least the first level, and more than what was already earned) and reaches it with 5 reports
 PERFORM public.gm_set_personal_goal(r,pc,tc,50);
 FOR n IN 1..4 LOOP s:=public.gm_submit(c,r,m10,pc,tc,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pc AND box_id=b_goal) THEN RAISE EXCEPTION 'goal early'; END IF;
 s:=public.gm_submit(c,r,m10,pc,tc,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pc AND box_id=b_goal)<>1 THEN RAISE EXCEPTION 'goal box'; END IF;

 -- 8. participant view: credential checked; sealed boxes carry no content; next box shown
 BEGIN PERFORM public.gm_r56_my_boxes(c,r,pa,tb); RAISE EXCEPTION 'wrong credential' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r56_my_boxes(c,r,pa,ta);
 IF jsonb_array_length(j->'boxes')<>5 OR EXISTS(SELECT 1 FROM jsonb_array_elements(j->'boxes') b WHERE b->'content'<>'null'::jsonb) OR j::text LIKE '%SECRET%' OR (j->>'own_points')::int<>151 THEN RAISE EXCEPTION 'my boxes sealed: %',j; END IF;
 IF (j->'streak'->>'current')::int<>1 OR jsonb_array_length(j->'next')<>0 THEN RAISE EXCEPTION 'streak/next: %',j; END IF;
 IF jsonb_array_length(public.gm_r56_my_boxes(c,r,pc,tc)->'next')<>2 OR public.gm_r56_my_boxes(c,r,pc,tc)->'next'->0->>'at'<>'120' THEN RAISE EXCEPTION 'next boxes for Gamma'; END IF;

 -- 9. idempotent open: same request -> same; another request (second device) -> no second opening, same content
 j:=public.gm_r56_open_box(c,r,pa,ta,g1,req1);
 IF j->>'replayed'<>'false' OR j->>'state'<>'OPENED' OR j::text NOT LIKE '%כל הכבוד R56 Alpha!%' OR j::text NOT LIKE '%SECRET-TEXT-R56%' THEN RAISE EXCEPTION 'open: %',j; END IF;
 k:=public.gm_r56_open_box(c,r,pa,ta,g1,req1);
 IF k->>'replayed'<>'true' OR k->>'same_request'<>'true' OR k->'content'<>j->'content' THEN RAISE EXCEPTION 'replay: %',k; END IF;
 k:=public.gm_r56_open_box(c,r,pa,ta,g1,req2);
 IF k->>'replayed'<>'true' OR k->>'same_request'<>'false' OR k->'content'<>j->'content' THEN RAISE EXCEPTION 'second device: %',k; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE subject_id=g1 AND action='box.opened')<>1 OR (SELECT count(*) FROM public.gm_score_adjustments WHERE request_id=g1)<>1 THEN RAISE EXCEPTION 'opened twice'; END IF;
 BEGIN PERFORM public.gm_r56_open_box(c,r,pb,tb,g1,gen_random_uuid()); RAISE EXCEPTION 'opened someone else''s box' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r56_my_boxes(c,r,pa,ta);
 IF (SELECT count(*) FROM jsonb_array_elements(j->'boxes') b WHERE b->>'state'='OPENED' AND b->'content' IS NOT NULL AND b->'content'<>'null'::jsonb)<>1 THEN RAISE EXCEPTION 'opened content: %',j; END IF;

 -- 10. manual grant: idempotent per request id, audited with the actor; staff only inside their group
 j:=public.gm_r56_box_grant(o,c,b_prize,pa,req1);
 k:=public.gm_r56_box_grant(o,c,b_prize,pa,req1);
 IF j->>'replayed'<>'false' OR k->>'replayed'<>'true' OR j->>'grant_id'<>k->>'grant_id' THEN RAISE EXCEPTION 'manual idempotency: % %',j,k; END IF;
 BEGIN PERFORM public.gm_r56_box_grant(o,c,b_prize,pb,req1); RAISE EXCEPTION 'request reused' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM public.audit_events WHERE subject_id=(j->>'grant_id')::uuid AND action='box.granted' AND actor_id=o AND metadata->>'source'='manual') THEN RAISE EXCEPTION 'manual audit'; END IF;
 -- 11. stock: the single prize is reserved; another grant is refused (P2601); staff outside their group is refused
 BEGIN PERFORM public.gm_r56_box_grant(o,c,b_prize,pc,gen_random_uuid()); RAISE EXCEPTION 'stock exceeded' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2601' THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_grant(guide,c,b_lvl2,pb,gen_random_uuid()); RAISE EXCEPTION 'guide outside group' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r56_box_grant(reader,c,b_lvl2,pc,gen_random_uuid()); RAISE EXCEPTION 'reader grant' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 g2:=(public.gm_r56_box_grant(guide,c,b_lvl2,pc,gen_random_uuid())->>'grant_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.audit_events WHERE subject_id=g2 AND action='box.granted' AND actor_id=guide) THEN RAISE EXCEPTION 'guide audit'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.gm_r56_box_grants(guide,c,'all',NULL,NULL,100)->'grants') e WHERE (e->>'group_id')::uuid IS DISTINCT FROM ga) THEN RAISE EXCEPTION 'guide sees other groups'; END IF;
 -- pending prize: hand over (idempotent) or cancel (stock returns)
 j:=public.gm_r56_box_grants(o,c,'pending',NULL,NULL,50);
 IF jsonb_array_length(j->'grants')<>1 OR j::text LIKE '%SECRET-TEXT%' OR j::text LIKE '%CODE-%' THEN RAISE EXCEPTION 'pending: %',j; END IF;
 s:=(j->'grants'->0->>'grant_id')::uuid;
 j:=public.gm_r56_box_redeem(o,c,s,'CANCELLED');
 IF j->>'changed'<>'true' OR (SELECT prize_reserved FROM public.gm_r56_boxes WHERE id=b_prize)<>0 THEN RAISE EXCEPTION 'cancel stock: % %',j,(SELECT prize_reserved FROM public.gm_r56_boxes WHERE id=b_prize); END IF;
 IF public.gm_r56_box_redeem(o,c,s,'CANCELLED')->>'changed'<>'false' THEN RAISE EXCEPTION 'cancel twice'; END IF;
 BEGIN PERFORM public.gm_r56_box_redeem(o,c,s,'REDEEMED'); RAISE EXCEPTION 'redeem cancelled' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 s:=(public.gm_r56_box_grant(o,c,b_prize,pc,gen_random_uuid())->>'grant_id')::uuid;   -- stock back: allowed again
 IF public.gm_r56_box_redeem(o,c,s,'REDEEMED')->>'changed'<>'true' OR public.gm_r56_box_redeem(o,c,s,'REDEEMED')->>'changed'<>'false' THEN RAISE EXCEPTION 'redeem'; END IF;
 -- prize stock can no longer go below what was reserved
 SELECT version INTO v FROM public.gm_r56_boxes WHERE id=b_prize;
 BEGIN PERFORM public.gm_r56_box_save(o,c,b_prize,v,'{"design":"parcel","title":"פרס","rewards":[{"kind":"prize","name":"SECRET-PRIZE-R56"}],"trigger":{"kind":"manual"},"prize_stock":0}'); RAISE EXCEPTION 'stock below reserved' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- 12. codes: two codes, two grants with distinct codes, third refused
 g1:=(public.gm_r56_box_grant(o,c,b_code,pa,gen_random_uuid())->>'grant_id')::uuid;
 g2:=(public.gm_r56_box_grant(o,c,b_code,pc,gen_random_uuid())->>'grant_id')::uuid;
 BEGIN PERFORM public.gm_r56_box_grant(o,c,b_code,pb,gen_random_uuid()); RAISE EXCEPTION 'code pool exceeded' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2601' THEN NULL; END;
 IF (SELECT count(DISTINCT code) FROM public.gm_r56_box_codes WHERE grant_id IN (g1,g2))<>2 OR EXISTS(SELECT 1 FROM public.gm_r56_box_codes WHERE box_id=b_code AND grant_id IS NULL) THEN RAISE EXCEPTION 'codes each once'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action LIKE 'box.%' AND metadata::text LIKE '%CODE-%')<>0 THEN RAISE EXCEPTION 'code in audit'; END IF;

 -- 13. hidden bonus task: refused for Beta (not unlocked); for Alpha refused while the code box is SEALED (review P2-R1-03),
 --     accepted through gm_submit once the box is opened
 BEGIN PERFORM public.gm_submit(c,r,msec,pb,tb,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'hidden task accepted' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_submit(c,r,msec,pa,ta,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'hidden task accepted before opening' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF jsonb_array_length(public.gm_r56_my_boxes(c,r,pa,ta)->'missions')<>0 THEN RAISE EXCEPTION 'unlocked task listed before opening'; END IF;
 PERFORM public.gm_r56_open_box(c,r,pa,ta,g1,gen_random_uuid());
 s:=public.gm_submit(c,r,msec,pa,ta,gen_random_uuid(),1,'{"quantity":1}');
 IF s IS NULL THEN RAISE EXCEPTION 'unlocked task refused'; END IF;
 j:=public.gm_r56_my_boxes(c,r,pa,ta);
 IF j->'missions'->0->>'id'<>msec::text OR j::text NOT LIKE '%CODE-%' THEN RAISE EXCEPTION 'unlocked task after opening: %',j; END IF;
 BEGIN PERFORM public.gm_r56_mission_hidden(o,c,msec,false); RAISE EXCEPTION 'unhid a box task' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- 14. snapshots: no box data at all; hidden task absent from v1, v2 and the story
 txt:=coalesce(public.gm_public_snapshot_payload_v2(c)::text,'')||coalesce(public.gm_public_snapshot_payload(c)::text,'')||coalesce(public.gm_public_campaign_story(c)::text,'');
 IF length(txt)<100 OR txt LIKE '%SECRET%' OR txt LIKE '%CODE-%' OR txt LIKE '%'||msec::text||'%' OR txt LIKE '%Secret%' OR txt LIKE '%דרגת ארד%' THEN RAISE EXCEPTION 'snapshot leak'; END IF;
 IF txt NOT LIKE '%'||m10::text||'%' THEN RAISE EXCEPTION 'snapshot lost a public task'; END IF;

 -- 15. archived box: no new automatic grants
 SELECT version INTO v FROM public.gm_r56_boxes WHERE id=b_reports;
 PERFORM public.gm_r56_box_save(o,c,b_reports,v,'{"design":"trophy","title":"3 דיווחים","rewards":[{"kind":"badge","name":"מתמיד","icon":"🏆"}],"trigger":{"kind":"approved_reports","value":3},"active":false}');
 FOR n IN 1..3 LOOP s:=public.gm_submit(c,r,m10,pb,tb,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pb AND box_id=b_reports) THEN RAISE EXCEPTION 'inactive box granted'; END IF;

 -- 16. history (owner only), counts on the list
 IF jsonb_array_length(public.gm_r56_box_history(o,c,NULL,100)->'events')<10 THEN RAISE EXCEPTION 'history'; END IF;
 BEGIN PERFORM public.gm_r56_box_history(guide,c,NULL,10); RAISE EXCEPTION 'guide history' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=(SELECT b FROM jsonb_array_elements(public.gm_r56_box_list(o,c)->'boxes') b WHERE b->>'id'=b_code::text);
 IF (j->>'granted_count')::int<>2 OR (j->>'codes_left')::int<>0 OR (j->>'opened_count')::int<>1 THEN RAISE EXCEPTION 'list counts: %',j; END IF;
 RAISE NOTICE 'R56 main checks passed';
END $qa$;

-- 17. a box can never block an approval: the grant core fails (simulated, rolled back) -> the approval still lands, failure audited
RESET ROLE;
CREATE OR REPLACE FUNCTION public.gm_r56_grant_core(p_box uuid, p_run uuid, p_profile uuid, p_source text, p_actor uuid, p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$ BEGIN RAISE EXCEPTION 'simulated box failure' USING errcode='XX001'; END $f$;
SET LOCAL ROLE service_role;
DO $qa2$ DECLARE o uuid:='c5600000-0000-4000-8000-000000000001'; c uuid:=current_setting('r56.c')::uuid; r uuid; p uuid; m uuid; s uuid; BEGIN
 SELECT id INTO r FROM public.campaign_runs WHERE campaign_id=c ORDER BY created_at DESC LIMIT 1;
 SELECT id INTO p FROM public.participant_profiles WHERE campaign_id=c AND alias='R56 Beta';
 SELECT id INTO m FROM public.missions WHERE campaign_id=c AND title='Forty';
 s:=public.gm_submit(c,r,m,p,repeat('b',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);  -- own 90
 s:=public.gm_submit(c,r,m,p,repeat('b',64),gen_random_uuid(),1,'{"quantity":1}');  -- own 130: the 120-point box is due, its grant fails
 IF public.gm_approve(o,s) NOT IN ('APPROVED','ALREADY_APPROVED') THEN RAISE EXCEPTION 'approval refused'; END IF;
 IF (SELECT status FROM public.submissions WHERE id=s)<>'APPROVED' THEN RAISE EXCEPTION 'approval blocked by a box'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=c AND action='box.grant_failed' AND metadata->>'sqlstate'='XX001' AND metadata ? 'box_id') THEN RAISE EXCEPTION 'failure not audited'; END IF;
END $qa2$;
RESET ROLE;
SELECT 'R56_DB_QA_PASS';
ROLLBACK;
