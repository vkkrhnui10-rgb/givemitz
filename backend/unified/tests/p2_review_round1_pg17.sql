-- Phase 2 independent review, round 1 (2026-12-11). DISPOSABLE PG ONLY, after all migrations + candidates through R62. Rolled back.
-- Each block REPRODUCES a finding of backend/unified/evidence/unified/p2_review_round1.md and records it in `bugs` while it still
-- reproduces. The file fails (P2_REVIEW_BUGS_REPRODUCED) while any finding still reproduces; it prints P2_REVIEW_R1_CLEAN once all
-- are fixed. Round 3 (ws-fixes, evidence p2_fixes_round3.md) adjusted it where the reviewer's fixture encoded behaviour that
-- changed on purpose, and added the checks for -07, -10, -12, -13 and -14:
--  * -01: the glue round made R58 grant_box name ONE box of the campaign (validated, 22023 without box_id). The reviewer's rule had no
--    box_id, so saving it now fails before the finding can be observed; the rule here names a manual box ("Join").
--  * -07/-14 need the commit-time totals trigger to run inside this one transaction: SET CONSTRAINTS ... IMMEDIATE below.
\set ON_ERROR_STOP on
BEGIN;
SET CONSTRAINTS public.gm_r56_totals_ledger, public.gm_r56_totals_adjust IMMEDIATE;
CREATE TEMP TABLE rv(k text PRIMARY KEY, v uuid);
CREATE TEMP TABLE bugs(id text PRIMARY KEY, detail text);
GRANT ALL ON rv, bugs TO service_role;
-- the same count gm_r56_scope_sum makes (that one is internal): trigger points of a run, or of one group in it
CREATE FUNCTION pg_temp.ssum(p_run uuid, p_group uuid) RETURNS bigint LANGUAGE sql AS $$
 SELECT coalesce((SELECT sum(l.amount) FROM public.score_ledger l WHERE l.run_id=p_run AND (p_group IS NULL OR l.group_id=p_group)),0)
  +coalesce((SELECT sum(a.delta) FROM public.gm_score_adjustments a WHERE a.run_id=p_run AND (p_group IS NULL OR a.group_id=p_group)
   AND NOT EXISTS(SELECT 1 FROM public.gm_r56_derived_requests d WHERE d.run_id=a.run_id AND d.request_id=a.request_id)),0) $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c9900000-0000-4000-8000-000000000001','p2rev-owner@example.invalid',now()),
 ('c9900000-0000-4000-8000-000000000002','p2rev-heir@example.invalid',now()),
 ('c9900000-0000-4000-8000-000000000003','p2rev-staff@example.invalid',now());
DO $fx$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; c uuid; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"P2 review QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"},{"kind":"custom","title":"SecretBonus","points":5,"repeat":"unlimited"}]}');
 INSERT INTO rv VALUES ('c',c);
END $fx$;
SET LOCAL ROLE service_role;

DO $qa$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; c uuid:=(SELECT v FROM rv WHERE k='c'); r uuid; ga uuid; gb uuid; m10 uuid; msec uuid; p uuid; q uuid; s uuid;
 j jsonb; b_lvl uuid; b_pts uuid; b_unlock uuid; b_join uuid; b_bad uuid; b_ok uuid; n int; tp text:=repeat('a',64); tq text:=repeat('b',64);
 dup uuid; t text;
BEGIN
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 SELECT id INTO m10 FROM public.missions WHERE campaign_id=c AND title='Ten'; SELECT id INTO msec FROM public.missions WHERE campaign_id=c AND title='SecretBonus';
 PERFORM public.gm_set_campaign_levels(o,c,'[{"name":"א","icon":"⭐","at":0},{"name":"ב","icon":"⭐","at":50},{"name":"ג","icon":"⭐","at":150}]');
 -- boxes: level 1 (50 own points) gives 100 points; a 120-own-points box; a manual box that unlocks the hidden bonus task; a manual join box
 b_lvl:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"L1","rewards":[{"kind":"points","amount":100}],"trigger":{"kind":"level","value":1}}')->'box'->>'id')::uuid;
 b_pts:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gold","title":"P120","rewards":[{"kind":"text","text":"second box"}],"trigger":{"kind":"points","value":120}}')->'box'->>'id')::uuid;
 b_unlock:=(public.gm_r56_box_save(o,c,NULL,NULL,('{"design":"festive","title":"Unlock","rewards":[{"kind":"unlock_mission","mission_id":"'||msec||'"}],"trigger":{"kind":"manual"}}')::jsonb)->'box'->>'id')::uuid;
 b_join:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"parcel","title":"Join","rewards":[{"kind":"greeting","text":"ברוכים הבאים {שם}"}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE mission_id=msec) THEN RAISE EXCEPTION 'fixture: bonus task not hidden'; END IF;
 -- automations: level 2 reached -> +500 bonus; and a "grant box" rule on join (names the Join box: see the header, -01)
 PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"דרגה 2","trigger":"level_reached","trigger_params":{"level":2},"action":"grant_bonus","action_params":{"points":500}}');
 PERFORM public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','קופסה למצטרפים','trigger','participant_joined','action','grant_box','action_params',jsonb_build_object('box_id',b_join)));
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,r,'Rev Alpha',ga,tp,repeat('d',64));
 q:=public.gm_enroll_with_recovery(c,r,'Rev Beta',ga,tq,repeat('e',64));

 -- P2-R1-01: R58 "grant box" goes through gm_r56_box_grant (glue round): capability true, the join rule grants the Join box.
 j:=public.gm_r58_automations(o,c);
 PERFORM public.gm_r58_tick(50);
 SELECT status||'/'||code INTO t FROM public.gm_r58_runs WHERE campaign_id=c AND action_kind='grant_box' AND occurrence_key='join:'||p;
 RAISE NOTICE 'P2-R1-01 capabilities.grant_box=% ; run for join:% = % ; Join box granted to Alpha=%',
  j->'capabilities'->>'grant_box', left(p::text,8), t, EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_join);
 IF t IS DISTINCT FROM 'done/BOX_GRANTED' OR (j->'capabilities'->>'grant_box') IS DISTINCT FROM 'true' OR NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_join) THEN
  INSERT INTO bugs VALUES ('P2-R1-01','R58 grant_box did not grant the R56 box'); END IF;

 -- P2-R1-02: box -> points -> level automation -> bonus -> second box (R56 promises "a box can never cause another box").
 FOR n IN 1..5 LOOP s:=public.gm_submit(c,r,m10,p,tp,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP; -- own 50: level-1 box (+100 => 150 by score)
 PERFORM public.gm_r58_tick(50);                                                                                                       -- automation must NOT pay +500 (box points are derived)
 s:=public.gm_submit(c,r,m10,p,tp,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);                              -- own 60
 PERFORM public.gm_r58_tick(50);
 RAISE NOTICE 'P2-R1-02 own approved points=60, gm_r56_trigger_points=% , effective score=% ; grants: level box=% , 120-points box=% ; adjustments=%',
  public.gm_r56_trigger_points(r,p), (SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=p),
  (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_lvl),(SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_pts),
  (SELECT jsonb_agg(jsonb_build_object('delta',delta,'reason',reason)) FROM public.gm_score_adjustments WHERE profile_id=p);
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=p AND box_id=b_pts) THEN
  INSERT INTO bugs VALUES ('P2-R1-02','box points fed a level automation bonus that granted a second box at 60 own points'); END IF;
 IF EXISTS(SELECT 1 FROM public.gm_score_adjustments WHERE profile_id=p AND reason LIKE 'אוטומציה:%') THEN
  INSERT INTO bugs VALUES ('P2-R1-02b','box points reached an automation level (one level definition: trigger points)'); END IF;
 -- the reverse chain: an automation bonus never counts for a box. Beta reaches level 2 by OWN points (150) -> +500 automation bonus
 -- -> the 120-points box must come only from own points (it does at 120), and the bonus is registered as derived.
 FOR n IN 1..15 LOOP s:=public.gm_submit(c,r,m10,q,tq,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP; -- own 150
 PERFORM public.gm_r58_tick(50);
 RAISE NOTICE 'P2-R1-02 reverse: Beta own=150 trigger points=% ; automation bonus paid=% (derived=%)', public.gm_r56_trigger_points(r,q),
  EXISTS(SELECT 1 FROM public.gm_score_adjustments WHERE profile_id=q AND reason LIKE 'אוטומציה:%'),
  EXISTS(SELECT 1 FROM public.gm_score_adjustments a JOIN public.gm_r56_derived_requests d ON d.run_id=a.run_id AND d.request_id=a.request_id AND d.source='automation' WHERE a.profile_id=q);
 IF public.gm_r56_trigger_points(r,q)<>150 OR NOT EXISTS(SELECT 1 FROM public.gm_score_adjustments a JOIN public.gm_r56_derived_requests d ON d.run_id=a.run_id AND d.request_id=a.request_id AND d.source='automation' WHERE a.profile_id=q) THEN
  INSERT INTO bugs VALUES ('P2-R1-02c','automation bonus counted as trigger points (or not paid for own points)'); END IF;

 -- P2-R1-03: a SEALED (unopened) unlock box must not open the hidden bonus task for reporting.
 j:=public.gm_r56_box_grant(o,c,b_unlock,q,gen_random_uuid());
 BEGIN s:=public.gm_submit(c,r,msec,q,tq,gen_random_uuid(),1,'{"quantity":1}');
  RAISE NOTICE 'P2-R1-03 report on hidden task accepted while the box is SEALED (state=%), my_boxes.missions=%',
   (SELECT state FROM public.gm_r56_box_grants WHERE id=(j->>'grant_id')::uuid), jsonb_array_length(public.gm_r56_my_boxes(c,r,q,tq)->'missions');
  INSERT INTO bugs VALUES ('P2-R1-03','hidden task reportable before the box is opened');
 EXCEPTION WHEN check_violation THEN RAISE NOTICE 'P2-R1-03 sealed box: report refused (23514)'; END;
 PERFORM public.gm_r56_open_box(c,r,q,tq,(j->>'grant_id')::uuid,gen_random_uuid());
 BEGIN s:=public.gm_submit(c,r,msec,q,tq,gen_random_uuid(),1,'{"quantity":1}'); RAISE NOTICE 'P2-R1-03 opened box: report accepted';
 EXCEPTION WHEN check_violation THEN INSERT INTO bugs VALUES ('P2-R1-03b','hidden task refused after opening'); END;

 -- P2-R1-04: duplication keeps the hidden bonus task hidden, copies real boxes, automation rules (paused) and task rules, and the
 --           preview counts them. A template never carries the hidden task.
 PERFORM public.gm_r59_save_mission_rules(o,c,m10,0,'{"steps":2}');
 j:=public.gm_r57_duplicate_preview(o,c);
 RAISE NOTICE 'P2-R1-04 preview tasks=% boxes=% automations=% mission_rules=% (source has % boxes, % automation rules)', j->'components'->'tasks', j->'components'->'boxes', j->'components'->'automations',
  j->'components'->'mission_rules', (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=c),(SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=c AND archived_at IS NULL);
 IF (j->'components'->'boxes'->>'count')::int<>4 OR (j->'components'->'automations'->>'count')::int<>2 OR (j->'components'->'mission_rules'->>'count')::int<>1
  OR (j->'components'->'tasks'->>'count')::int<>1 OR (j->'components'->'tasks'->>'hidden')::int<>1 THEN
  INSERT INTO bugs VALUES ('P2-R1-04a','duplicate preview counts are not honest'); END IF;
 j:=public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"components":{"automations":true,"boxes":true}}');
 dup:=(j->>'campaign_id')::uuid;
 RAISE NOTICE 'P2-R1-04 duplicate: SecretBonus copied active=% hidden in copy=% ; boxes in copy=% ; rules in copy=% (all paused=%) ; task rules=% ; skipped=%',
  EXISTS(SELECT 1 FROM public.missions WHERE campaign_id=dup AND title='SecretBonus' AND is_active),
  EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h JOIN public.missions m ON m.id=h.mission_id WHERE h.campaign_id=dup AND m.title='SecretBonus'),
  (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=dup),(SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=dup),
  (SELECT bool_and(NOT active) FROM public.gm_r58_rules WHERE campaign_id=dup),(SELECT count(*) FROM public.gm_r59_mission_rules WHERE campaign_id=dup), j->'skipped';
 IF EXISTS(SELECT 1 FROM public.missions WHERE campaign_id=dup AND title='SecretBonus' AND is_active) AND NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions WHERE campaign_id=dup) THEN
  INSERT INTO bugs VALUES ('P2-R1-04','hidden bonus task duplicated as a visible task'); END IF;
 IF (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=dup)<>4 OR (SELECT count(*) FROM public.gm_r58_rules WHERE campaign_id=dup)<>2
  OR EXISTS(SELECT 1 FROM public.gm_r58_rules WHERE campaign_id=dup AND active) OR (SELECT count(*) FROM public.gm_r59_mission_rules WHERE campaign_id=dup)<>1
  OR EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE campaign_id=dup) OR EXISTS(SELECT 1 FROM public.gm_r58_queue WHERE campaign_id=dup AND status='due')
  -- the copied unlock box points at the COPIED hidden task, the copied grant_box rule at the COPIED Join box
  OR NOT EXISTS(SELECT 1 FROM public.gm_r56_boxes b JOIN public.gm_r56_hidden_missions h ON b.rewards @> jsonb_build_array(jsonb_build_object('kind','unlock_mission','mission_id',h.mission_id::text)) WHERE b.campaign_id=dup AND h.campaign_id=dup)
  OR NOT EXISTS(SELECT 1 FROM public.gm_r58_rules ru JOIN public.gm_r56_boxes b ON b.id=(ru.action_params->>'box_id')::uuid AND b.campaign_id=dup WHERE ru.campaign_id=dup AND ru.action_kind='grant_box') THEN
  INSERT INTO bugs VALUES ('P2-R1-04b','boxes, automation rules or task rules not copied as definitions'); END IF;
 j:=public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"components":{"boxes":false}}');
 IF EXISTS(SELECT 1 FROM public.missions WHERE campaign_id=(j->>'campaign_id')::uuid AND title='SecretBonus')
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'skipped') x WHERE x->>'reason'='hidden_bonus_task_needs_boxes') THEN
  INSERT INTO bugs VALUES ('P2-R1-04c','hidden task copied without its boxes'); END IF;
 PERFORM public.gm_r59_save_mission_rules(o,c,m10,1,'{}');  -- back to a plain task for the next blocks
 j:=public.gm_r57_template_from_campaign(o,c,gen_random_uuid(),'P2 review template');
 RAISE NOTICE 'P2-R1-04 template from campaign contains SecretBonus=%', (SELECT blueprint::text LIKE '%SecretBonus%' FROM public.gm_r57_campaign_templates WHERE id=(j->>'id')::uuid);
 IF (SELECT blueprint::text LIKE '%SecretBonus%' FROM public.gm_r57_campaign_templates WHERE id=(j->>'id')::uuid) THEN INSERT INTO bugs VALUES ('P2-R1-04d','template carries the hidden task'); END IF;

 -- P2-R1-10 (glue round, R61): analytics carry the box counters.
 j:=public.gm_r58_analytics(o,c,31);
 RAISE NOTICE 'P2-R1-10 analytics extensions.boxes.granted=%', j->'extensions'->'boxes'->'granted';
 IF coalesce((j->'extensions'->'boxes'->>'granted')::int,0)<3 THEN INSERT INTO bugs VALUES ('P2-R1-10','analytics without box counters'); END IF;

 -- P2-R1-14: one failing box never drops another box of the same approval. "Bad" is made unpayable behind the API's back (6000 points
 -- break the grant's CHECK); "Ok" has the same trigger and must still be granted.
 b_bad:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"trophy","title":"Bad","rewards":[{"kind":"points","amount":10}],"trigger":{"kind":"approved_reports","value":8}}')->'box'->>'id')::uuid;
 b_ok:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"trophy","title":"Ok","rewards":[{"kind":"badge","name":"שמונה","icon":"8"}],"trigger":{"kind":"approved_reports","value":8}}')->'box'->>'id')::uuid;
 INSERT INTO rv VALUES ('b_bad',b_bad),('b_ok',b_ok),('r',r),('p',p),('q',q),('ga',ga),('gb',gb),('m10',m10);
END $qa$;

RESET ROLE;
UPDATE public.gm_r56_boxes SET rewards='[{"kind":"points","amount":6000}]' WHERE id=(SELECT v FROM rv WHERE k='b_bad');
SET LOCAL ROLE service_role;

DO $qa2$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; c uuid:=(SELECT v FROM rv WHERE k='c'); r uuid:=(SELECT v FROM rv WHERE k='r'); p uuid:=(SELECT v FROM rv WHERE k='p');
 ga uuid:=(SELECT v FROM rv WHERE k='ga'); gb uuid:=(SELECT v FROM rv WHERE k='gb'); m10 uuid:=(SELECT v FROM rv WHERE k='m10');
 b_bad uuid:=(SELECT v FROM rv WHERE k='b_bad'); b_ok uuid:=(SELECT v FROM rv WHERE k='b_ok'); s uuid; n int; j jsonb; b_goal uuid; b_group uuid; z uuid; tz text:=repeat('c',64);
 c2 uuid; heir uuid:='c9900000-0000-4000-8000-000000000002'; tot record;
BEGIN
 -- P2-R1-14 (continued): Alpha's 8th approved report qualifies for both boxes
 FOR n IN 1..2 LOOP s:=public.gm_submit(c,r,m10,p,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
 RAISE NOTICE 'P2-R1-14 failing box granted=% ; other box of the same approval granted=% ; failure audited with box id=%',
  EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_bad AND profile_id=p), EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_ok AND profile_id=p),
  EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=c AND action='box.grant_failed' AND metadata->>'box_id'=b_bad::text);
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_ok AND profile_id=p) OR EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_bad AND profile_id=p) THEN
  INSERT INTO bugs VALUES ('P2-R1-14','one failing box dropped the other boxes of the approval'); END IF;

 -- P2-R1-07: campaign-wide and group goals from running totals (no re-sum per approval), reached once, fanned out to everyone.
 b_goal:=(public.gm_r56_box_save(o,c,NULL,NULL,jsonb_build_object('design','festive','title','Goal','rewards','[{"kind":"text","text":"כולנו יחד"}]'::jsonb,
   'trigger',jsonb_build_object('kind','campaign_points','value',pg_temp.ssum(r,NULL)+30)))->'box'->>'id')::uuid;
 b_group:=(public.gm_r56_box_save(o,c,NULL,NULL,jsonb_build_object('design','gold','title','GroupB','rewards','[{"kind":"text","text":"קבוצה"}]'::jsonb,
   'trigger',jsonb_build_object('kind','group_goal','value',100)))->'box'->>'id')::uuid;
 z:=public.gm_enroll_with_recovery(c,r,'Rev Gamma',gb,tz,repeat('f',64));
 FOR n IN 1..3 LOOP s:=public.gm_submit(c,r,m10,z,tz,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP; -- +30 run, +30 group B
 SELECT * INTO tot FROM public.gm_r56_run_totals WHERE run_id=r;
 RAISE NOTICE 'P2-R1-07 totals run=% (ledger %) groups=% ; reached=% ; Alpha has Goal before fan-out=%', tot.total, pg_temp.ssum(r,NULL), tot.groups,
  (SELECT jsonb_agg(jsonb_build_object('box',left(box_id::text,8),'scope',CASE WHEN scope_id=r THEN 'run' ELSE 'group' END,'at',total_at_reach)) FROM public.gm_r56_goal_reached WHERE run_id=r),
  EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_goal AND profile_id=p);
 IF tot.total IS DISTINCT FROM pg_temp.ssum(r,NULL) OR (tot.groups->>gb::text)::bigint IS DISTINCT FROM pg_temp.ssum(r,gb)
  OR (tot.groups->>ga::text)::bigint IS DISTINCT FROM pg_temp.ssum(r,ga) THEN INSERT INTO bugs VALUES ('P2-R1-07a','running totals differ from the ledger'); END IF;
 j:=public.gm_r58_tick(50);
 RAISE NOTICE 'P2-R1-07 tick box_goals=% ; Goal granted to %/3 participants ; group goal 100 to % (group A 230 points: Alpha+Beta; group B 30: nobody)', j->'box_goals',
  (SELECT count(*) FROM public.gm_r56_box_grants WHERE box_id=b_goal), (SELECT count(*) FROM public.gm_r56_box_grants WHERE box_id=b_group);
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE box_id=b_goal)<>3 OR (SELECT count(*) FROM public.gm_r56_box_grants WHERE box_id=b_group)<>2 OR EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_group AND profile_id=z)
  OR EXISTS(SELECT 1 FROM public.gm_r56_goal_reached WHERE run_id=r AND done_at IS NULL) THEN INSERT INTO bugs VALUES ('P2-R1-07b','goal box not fanned out to everyone once'); END IF;
 j:=public.gm_r58_tick(50);  -- idempotent
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE box_id=b_goal)<>3 THEN INSERT INTO bugs VALUES ('P2-R1-07c','fan-out not idempotent'); END IF;
 -- a participant who joins after the fan-out gets the reached goal box at their first approval (one primary-key probe)
 z:=public.gm_enroll_with_recovery(c,r,'Rev Delta',ga,repeat('7',64),repeat('8',64));
 s:=public.gm_submit(c,r,m10,z,repeat('7',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_goal AND profile_id=z) OR NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE box_id=b_group AND profile_id=z) THEN
  INSERT INTO bugs VALUES ('P2-R1-07e','late joiner did not get the reached goal boxes'); END IF;
 -- the approval path never sums the run for a goal box any more
 IF pg_get_functiondef('public.gm_r56_evaluate(uuid,uuid,uuid,uuid)'::regprocedure) ~ 'score_ledger l WHERE l\.run_id=p_run\)' THEN
  INSERT INTO bugs VALUES ('P2-R1-07d','approval path still sums the whole run'); END IF;

 -- P2-R1-13: per-user daily quota for the AI draft endpoint (2 per day here)
 IF NOT (public.gm_r57_ai_draft_take(o,2)->>'allowed')::boolean OR NOT (public.gm_r57_ai_draft_take(o,2)->>'allowed')::boolean OR (public.gm_r57_ai_draft_take(o,2)->>'allowed')::boolean
  OR NOT (public.gm_r57_ai_draft_take(heir,2)->>'allowed')::boolean THEN INSERT INTO bugs VALUES ('P2-R1-13','AI draft without a per-user quota'); END IF;

 -- P2-R1-12 fixture: a second (non-free) campaign of the same owner
 c2:=public.gm_create_campaign_s39(o,'{"name":"P2 review paid","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"S1","points":1,"repeat":"unlimited"}]}');
 INSERT INTO rv VALUES ('c2',c2);
END $qa2$;

RESET ROLE;
INSERT INTO public.payment_orders(campaign_id,plan_code,amount_agorot,state,provider_reference,verified_at)
 VALUES((SELECT v FROM rv WHERE k='c2'),'regular',24900,'VERIFIED','p2rev-ref-1',now());
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,permissions) VALUES((SELECT v FROM rv WHERE k='c2'),'c9900000-0000-4000-8000-000000000003','viewer',ARRAY['read']);
SET LOCAL ROLE service_role;

-- P2-R1-12: transfer refused while a purchase is paid but not activated; staff paused until the new owner confirms;
--           the previous owner keeps read access to the receipts they paid.
DO $qa3$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; c2 uuid:=(SELECT v FROM rv WHERE k='c2'); j jsonb; ok boolean:=false; tk text:=repeat('9',64);
BEGIN
 j:=public.gm_r58_transfer(o,'status',jsonb_build_object('campaign_id',c2));
 BEGIN PERFORM public.gm_r58_transfer(o,'start',jsonb_build_object('campaign_id',c2,'email','p2rev-heir@example.invalid','token_hash',tk,'confirm_name','P2 review paid'));
 EXCEPTION WHEN check_violation THEN ok:=true; END;
 RAISE NOTICE 'P2-R1-12 status.blocked=% ; start refused while paid-not-activated=%', j->>'blocked', ok;
 IF NOT ok OR j->>'blocked' IS DISTINCT FROM 'PAID_NOT_ACTIVATED' THEN INSERT INTO bugs VALUES ('P2-R1-12a','transfer with a paid, not activated purchase'); END IF;
END $qa3$;

RESET ROLE;
UPDATE public.payment_orders SET state='REFUNDED' WHERE campaign_id=(SELECT v FROM rv WHERE k='c2');  -- settled (refunded): the transfer may go
SET LOCAL ROLE service_role;

DO $qa4$ DECLARE o uuid:='c9900000-0000-4000-8000-000000000001'; heir uuid:='c9900000-0000-4000-8000-000000000002'; staff uuid:='c9900000-0000-4000-8000-000000000003';
 c2 uuid:=(SELECT v FROM rv WHERE k='c2'); j jsonb; tk text:=repeat('9',64);
BEGIN
 PERFORM public.gm_r58_transfer(o,'start',jsonb_build_object('campaign_id',c2,'email','p2rev-heir@example.invalid','token_hash',tk,'confirm_name','P2 review paid'));
 j:=public.gm_r58_transfer(heir,'accept',jsonb_build_object('token_hash',tk));
 RAISE NOTICE 'P2-R1-12 accepted=% staff_paused=% ; staff active=% ; previous owner receipts=%', j->>'accepted', j->>'staff_paused',
  (SELECT active FROM public.gm_campaign_staff WHERE campaign_id=c2 AND user_id=staff), jsonb_array_length(public.gm_r58_transfer(o,'past-receipts','{}')->'receipts');
 IF (SELECT active FROM public.gm_campaign_staff WHERE campaign_id=c2 AND user_id=staff)
  OR jsonb_array_length(public.gm_r58_transfer(heir,'status',jsonb_build_object('campaign_id',c2))->'paused_staff')<>1 THEN
  INSERT INTO bugs VALUES ('P2-R1-12b','staff moved silently with the campaign'); END IF;
 IF jsonb_array_length(public.gm_r58_transfer(o,'past-receipts','{}')->'receipts')<>1 OR jsonb_array_length(public.gm_r58_transfer(heir,'past-receipts','{}')->'receipts')<>0 THEN
  INSERT INTO bugs VALUES ('P2-R1-12c','previous owner lost their receipts (or someone else sees them)'); END IF;
 BEGIN PERFORM public.gm_r58_transfer(o,'staff-confirm',jsonb_build_object('campaign_id',c2,'user_id',staff)); INSERT INTO bugs VALUES ('P2-R1-12d','old owner confirmed staff');
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.gm_r58_transfer(heir,'staff-confirm',jsonb_build_object('campaign_id',c2,'user_id',staff));
 IF NOT (SELECT active FROM public.gm_campaign_staff WHERE campaign_id=c2 AND user_id=staff)
  OR jsonb_array_length(public.gm_r58_transfer(heir,'status',jsonb_build_object('campaign_id',c2))->'paused_staff')<>0 THEN INSERT INTO bugs VALUES ('P2-R1-12e','staff confirm'); END IF;
END $qa4$;

RESET ROLE;
DO $end$ DECLARE n int:=(SELECT count(*) FROM bugs); x record; BEGIN
 FOR x IN SELECT * FROM bugs ORDER BY id LOOP RAISE NOTICE 'REPRODUCED %: %',x.id,x.detail; END LOOP;
 IF n>0 THEN RAISE EXCEPTION 'P2_REVIEW_BUGS_REPRODUCED %',n; END IF;
 RAISE NOTICE 'P2_REVIEW_R1_CLEAN';
END $end$;
SELECT 'P2_REVIEW_R1_CLEAN_PASS';
ROLLBACK;
