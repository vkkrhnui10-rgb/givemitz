-- Phase 2 independent review, round 1 (2026-12-11). DISPOSABLE PG ONLY, after all migrations + candidates through R60. Rolled back.
-- Each block REPRODUCES a finding of backend/unified/evidence/unified/p2_review_round1.md and prints "REPRODUCED P2-R1-xx".
-- The file fails (P2_REVIEW_BUGS_REPRODUCED) while any finding still reproduces; it prints P2_REVIEW_R1_CLEAN once all are fixed.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE rv(k text PRIMARY KEY, v uuid);
CREATE TEMP TABLE bugs(id text PRIMARY KEY, detail text);
GRANT ALL ON rv, bugs TO service_role;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c9900000-0000-4000-8000-000000000001','p2rev-owner@example.invalid',now());
DO $fx$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; c uuid; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"P2 review QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"},{"kind":"custom","title":"SecretBonus","points":5,"repeat":"unlimited"}]}');
 INSERT INTO rv VALUES ('c',c);
END $fx$;
SET LOCAL ROLE service_role;

DO $qa$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; c uuid:=(SELECT v FROM rv WHERE k='c'); r uuid; ga uuid; m10 uuid; msec uuid; p uuid; q uuid; s uuid;
 j jsonb; b_lvl uuid; b_pts uuid; b_unlock uuid; n int; tp text:=repeat('a',64); tq text:=repeat('b',64); dup uuid; t text;
BEGIN
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 SELECT id INTO m10 FROM public.missions WHERE campaign_id=c AND title='Ten'; SELECT id INTO msec FROM public.missions WHERE campaign_id=c AND title='SecretBonus';
 PERFORM public.gm_set_campaign_levels(o,c,'[{"name":"א","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":50},{"name":"ג","icon":"⭐","at":150}]');
 -- boxes: level 1 (50 own points) gives 100 points; a 120-own-points box; a manual box that unlocks the hidden bonus task
 b_lvl:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"L1","rewards":[{"kind":"points","amount":100}],"trigger":{"kind":"level","value":1}}')->'box'->>'id')::uuid;
 b_pts:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gold","title":"P120","rewards":[{"kind":"text","text":"second box"}],"trigger":{"kind":"points","value":120}}')->'box'->>'id')::uuid;
 b_unlock:=(public.gm_r56_box_save(o,c,NULL,NULL,('{"design":"festive","title":"Unlock","rewards":[{"kind":"unlock_mission","mission_id":"'||msec||'"}],"trigger":{"kind":"manual"}}')::jsonb)->'box'->>'id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE mission_id=msec) THEN RAISE EXCEPTION 'fixture: bonus task not hidden'; END IF;
 -- automations: level 2 reached -> +500 bonus; and a "grant box" rule on join
 PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"דרגה 2","trigger":"level_reached","trigger_params":{"level":2},"action":"grant_bonus","action_params":{"points":500}}');
 PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"קופסה למצטרפים","trigger":"participant_joined","action":"grant_box"}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,r,'Rev Alpha',ga,tp,repeat('d',64));
 q:=public.gm_enroll_with_recovery(c,r,'Rev Beta',ga,tq,repeat('e',64));

 -- P2-R1-01: R58 "grant box" is wired to a function that does not exist (gm_box_grant(uuid,uuid,uuid,uuid,text));
 --           with R56 installed the capability is still false and every grant_box rule is skipped.
 j:=public.gm_r58_automations(o,c);
 PERFORM public.gm_r58_tick(50);
 SELECT status||'/'||code INTO t FROM public.gm_r58_runs WHERE campaign_id=c AND action_kind='grant_box' AND occurrence_key='join:'||p;
 RAISE NOTICE 'P2-R1-01 capabilities.grant_box=% ; run for join:% = % ; gm_r56_box_grant exists=% ; gm_box_grant exists=%',
  j->'capabilities'->>'grant_box', left(p::text,8), t, to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL, to_regprocedure('public.gm_box_grant(uuid,uuid,uuid,uuid,text)') IS NOT NULL;
 IF t='skipped/BOX_MODULE_ABSENT' AND to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL THEN
  INSERT INTO bugs VALUES ('P2-R1-01','R58 grant_box skipped BOX_MODULE_ABSENT although R56 boxes exist'); END IF;

 -- P2-R1-02: box -> points -> level automation -> bonus -> second box (R56 promises "a box can never cause another box").
 FOR n IN 1..5 LOOP s:=public.gm_submit(c,r,m10,p,tp,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP; -- own 50: level-1 box (+100 => 150 = level 2)
 PERFORM public.gm_r58_tick(50);                                                                                                       -- automation pays +500
 s:=public.gm_submit(c,r,m10,p,tp,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);                              -- own 60 (+500 bonus)
 RAISE NOTICE 'P2-R1-02 own approved points=60, gm_r56_own_points=% ; grants: level box=% , 120-points box=% ; adjustments=%',
  public.gm_r56_own_points(r,p),
  (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_lvl),(SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_pts),
  (SELECT jsonb_agg(jsonb_build_object('delta',delta,'reason',reason)) FROM public.gm_score_adjustments WHERE profile_id=p);
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_pts) THEN
  INSERT INTO bugs VALUES ('P2-R1-02','box points fed a level automation bonus that granted a second box at 60 own points'); END IF;

 -- P2-R1-03: a SEALED (unopened) unlock box already opens the hidden bonus task for reporting; the participant list shows it only after opening.
 j:=public.gm_r56_box_grant(o,c,b_unlock,q,gen_random_uuid());
 BEGIN s:=public.gm_submit(c,r,msec,q,tq,gen_random_uuid(),1,'{"quantity":1}');
  RAISE NOTICE 'P2-R1-03 report on hidden task accepted while the box is SEALED (state=%), my_boxes.missions=%',
   (SELECT state FROM public.gm_r56_box_grants WHERE id=(j->>'grant_id')::uuid), jsonb_array_length(public.gm_r56_my_boxes(c,r,q,tq)->'missions');
  INSERT INTO bugs VALUES ('P2-R1-03','hidden task reportable before the box is opened');
 EXCEPTION WHEN check_violation THEN RAISE NOTICE 'P2-R1-03 not reproduced'; END;

 -- P2-R1-04: duplication copies the hidden bonus task as an ordinary visible task; real boxes / automations / mission rules are not copied
 --           while the preview says "automations: none" and "boxes: none".
 j:=public.gm_r57_duplicate_preview(o,c);
 RAISE NOTICE 'P2-R1-04 preview components.boxes=% automations=% (source has % boxes, % automation rules)', j->'components'->'boxes', j->'components'->'automations',
  (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=c),(SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=c AND archived_at IS NULL);
 j:=public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"components":{"automations":true,"boxes":true}}');
 dup:=(j->>'campaign_id')::uuid;
 RAISE NOTICE 'P2-R1-04 duplicate: SecretBonus copied active=% hidden in copy=% ; boxes in copy=% ; rules in copy=% ; skipped=%',
  EXISTS(SELECT 1 FROM public.missions WHERE campaign_id=dup AND title='SecretBonus' AND is_active),
  EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE campaign_id=dup),
  (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=dup),(SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=dup), j->'skipped';
 IF EXISTS(SELECT 1 FROM public.missions WHERE campaign_id=dup AND title='SecretBonus' AND is_active) AND NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE campaign_id=dup) THEN
  INSERT INTO bugs VALUES ('P2-R1-04','hidden bonus task duplicated as a visible task'); END IF;
 j:=public.gm_r57_template_from_campaign(o,c,gen_random_uuid(),'P2 review template');
 RAISE NOTICE 'P2-R1-04 template from campaign contains SecretBonus=%', j::text LIKE '%SecretBonus%';
END $qa$;

RESET ROLE;
DO $end$ DECLARE n int:=(SELECT count(*) FROM bugs); x record; BEGIN
 FOR x IN SELECT * FROM bugs ORDER BY id LOOP RAISE NOTICE 'REPRODUCED %: %',x.id,x.detail; END LOOP;
 IF n>0 THEN RAISE EXCEPTION 'P2_REVIEW_BUGS_REPRODUCED %',n; END IF;
 RAISE NOTICE 'P2_REVIEW_R1_CLEAN';
END $end$;
ROLLBACK;
