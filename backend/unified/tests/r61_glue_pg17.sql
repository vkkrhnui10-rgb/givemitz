-- R61 (glue) on a DISPOSABLE database after all migrations and candidates through R61. BEGIN ... ROLLBACK.
-- 1. An automation "grant box" (R58) gives EXACTLY one box through R56's canonical grant path (gm_r56_box_grant → grant_core:
--    request id = the occurrence, points through gm_adjust_score with request_id = grant id), never twice (second tick, re-process,
--    replay), refuses a box of another campaign, skips an unavailable box, and is skipped (BOX_MODULE_ABSENT) without R56.
-- 2. Analytics extension: box counters equal direct counts, run-scoped and group-scoped (guide), visible through gm_r58_analytics.
\set ON_ERROR_STOP 1
BEGIN;
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c6100000-0000-4000-8000-000000000001','r61owner@example.invalid',now()),
 ('c6100000-0000-4000-8000-000000000002','r61other@example.invalid',now()),
 ('c6100000-0000-4000-8000-000000000004','r61guide@example.invalid',now());
CREATE TEMP TABLE t61(k text PRIMARY KEY, v uuid);
GRANT ALL ON t61 TO service_role;
CREATE FUNCTION pg_temp.v(k text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM t61 WHERE t61.k=$1 $$;

DO $$ DECLARE o uuid:='c6100000-0000-4000-8000-000000000001'; o2 uuid:='c6100000-0000-4000-8000-000000000002'; c uuid; c2 uuid; r uuid; ms uuid[]; g uuid[]; p uuid; k int; j jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R61 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א","color":"spark"},{"name":"ב","color":"sky"}],"tasks":[{"kind":"custom","title":"T1","points":5,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
 SELECT array_agg(id ORDER BY title) INTO ms FROM public.missions WHERE campaign_id=c;
 SELECT array_agg(id ORDER BY name) INTO g FROM public.campaign_groups WHERE campaign_id=c;
 INSERT INTO t61 VALUES ('c',c),('r',r),('m1',ms[1]),('gA',g[1]),('gB',g[2]);
 PERFORM public.gm_set_campaign_levels(o,c,'[{"name":"מתחיל","icon":"🌱","at":0},{"name":"עולה","icon":"⭐","at":10},{"name":"אלוף","icon":"🏆","at":30}]'::jsonb);
 FOR k IN 1..4 LOOP
  p:=(public.gm_enroll_idempotent(c,r,'משתתף '||k,g[1+((k+1)%2)],md5('rq61'||k)||md5('rq61b'||k),repeat(chr(96+k),64),md5('rc61'||k)||md5('rc61b'||k))->>'profile_id')::uuid;
  INSERT INTO t61 VALUES ('p'||k,p);
 END LOOP;
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,'c6100000-0000-4000-8000-000000000004','guide',g[1],ARRAY['read','review']);
 -- a second campaign of another owner with its own box (must never be accepted by c's rule)
 c2:=public.gm_create_campaign_s39(o2,'{"name":"R61 other","org_kind":"youth","competition":"group","groups":[{"name":"x","color":"spark"},{"name":"y","color":"sky"}],"duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"X","points":1,"repeat":"unlimited"}]}');
 j:=public.gm_r56_box_save(o2,c2,NULL,NULL,'{"design":"gift","title":"זרה","teaser":"","rewards":[{"kind":"greeting","text":"היי"}],"trigger":{"kind":"manual"},"prize_stock":null,"max_grants":null,"active":true}');
 INSERT INTO t61 VALUES ('box_other',(j->'box'->>'id')::uuid);
END $$;

SET ROLE service_role;
-- ---------------------------------------------------------------- 1. automation grants exactly one box, canonical path
DO $$ DECLARE o uuid:='c6100000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); p uuid:=pg_temp.v('p1'); j jsonb; b uuid; rule uuid;
 s uuid; res jsonb; q public.gm_r58_queue%ROWTYPE; gr public.gm_r56_box_grants%ROWTYPE; adj0 bigint; n int;
BEGIN
 j:=public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"treasure","title":"קופסת דרגה","teaser":"מחכה לך","rewards":[{"kind":"points","amount":7},{"kind":"prize","name":"כדור"},{"kind":"greeting","text":"כל הכבוד {שם}"}],"trigger":{"kind":"manual"},"prize_stock":5,"max_grants":null,"active":true}');
 b:=(j->'box'->>'id')::uuid; INSERT INTO t61 VALUES ('box',b);
 -- validation: a box is required, and it must be a box of THIS campaign
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"level_reached","trigger_params":{"level":1},"action":"grant_box"}'); RAISE EXCEPTION 'no box accepted'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','x','trigger','level_reached','trigger_params',jsonb_build_object('level',1),'action','grant_box','action_params',jsonb_build_object('box_id',pg_temp.v('box_other')))); RAISE EXCEPTION 'foreign box accepted'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"level_reached","trigger_params":{"level":1},"action":"grant_box","action_params":{"box_id":"nope"}}'); RAISE EXCEPTION 'bad box id accepted'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','x','trigger','campaign_start','action','grant_box','action_params',jsonb_build_object('box_id',b))); RAISE EXCEPTION 'campaign-wide box'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 j:=public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','קופסה בדרגה','trigger','level_reached','trigger_params',jsonb_build_object('level',1),'action','grant_box','action_params',jsonb_build_object('box_id',b)));
 rule:=(j->'rule'->>'id')::uuid; IF rule IS NULL THEN rule:=(j->>'id')::uuid; END IF; INSERT INTO t61 VALUES ('rule',rule);
 IF j::text NOT LIKE '%'||b::text||'%' THEN RAISE EXCEPTION 'rule keeps the box %',j; END IF;
 IF (public.gm_r58_automations(o,c)->'capabilities'->>'grant_box')<>'true' THEN RAISE EXCEPTION 'capability grant_box'; END IF;
 -- p1 reaches level 1 (10 points): one queue item, one tick, one grant
 FOR n IN 1..2 LOOP s:=public.gm_submit(c,r,pg_temp.v('m1'),p,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
 SELECT * INTO q FROM public.gm_r58_queue WHERE rule_id=rule AND occurrence_key='level:'||p;
 IF NOT FOUND THEN RAISE EXCEPTION 'level occurrence not queued'; END IF;
 SELECT count(*) INTO adj0 FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p;
 res:=public.gm_r58_tick(50);
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE queue_id=q.id)<>'done/BOX_GRANTED' THEN RAISE EXCEPTION 'run %',(SELECT row_to_json(x) FROM public.gm_r58_runs x WHERE queue_id=q.id); END IF;
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE run_id=r AND profile_id=p)<>1 THEN RAISE EXCEPTION 'exactly one box'; END IF;
 SELECT * INTO gr FROM public.gm_r56_box_grants WHERE run_id=r AND profile_id=p;
 -- canonical path: R56 grant (request id = this occurrence), owner as the granting actor, content resolved, prize reserved,
 -- points through the S34 correction path with request_id = the grant id, audit row box.granted
 IF gr.box_id<>b OR gr.request_id<>md5('gm_r58:'||q.id::text)::uuid OR gr.source<>'manual' OR gr.granted_by<>o OR gr.state<>'SEALED' OR gr.points<>7 OR gr.prize_state<>'PENDING' THEN RAISE EXCEPTION 'grant row %',row_to_json(gr); END IF;
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p)<>adj0+1
  OR (SELECT delta FROM public.gm_score_adjustments WHERE request_id=gr.id AND profile_id=p)<>7 THEN RAISE EXCEPTION 'points not through gm_adjust_score'; END IF;
 IF (SELECT prize_reserved FROM public.gm_r56_boxes WHERE id=b)<>1 OR (SELECT granted_count FROM public.gm_r56_boxes WHERE id=b)<>1 THEN RAISE EXCEPTION 'stock/count'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='box.granted' AND subject_id=gr.id)<>1 THEN RAISE EXCEPTION 'grant audit'; END IF;
 -- never twice: a second tick, the same request again (as R58 would send it), a duplicate occurrence
 res:=public.gm_r58_tick(50);
 res:=public.gm_r56_box_grant(o,c,b,p,md5('gm_r58:'||q.id::text)::uuid);
 IF (res->>'replayed')<>'true' OR (res->>'grant_id')::uuid<>gr.id THEN RAISE EXCEPTION 'replay %',res; END IF;
 BEGIN INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at) VALUES(rule,c,'level:'||p,'fire',now()); RAISE EXCEPTION 'duplicate occurrence'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE run_id=r AND profile_id=p)<>1 OR (SELECT granted_count FROM public.gm_r56_boxes WHERE id=b)<>1 THEN RAISE EXCEPTION 'granted twice'; END IF;
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p)<>adj0+1 THEN RAISE EXCEPTION 'points twice'; END IF;
 -- the automation's box does not chain into another automation box (no level change from a box: own points exclude box grants)
 IF (SELECT count(*) FROM public.gm_r58_queue WHERE rule_id=rule)<>1 THEN RAISE EXCEPTION 'chained occurrence'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT public.gm_r58_process(id,'tick') FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule') AND occurrence_key='level:'||pg_temp.v('p1'))<>'noop' THEN RAISE EXCEPTION 'reprocess not a no-op'; END IF;
END $$;
-- an unavailable box (switched off) is a final skip, never a retry loop; then: without R56's grant function the stub path is kept
DO $$ DECLARE o uuid:='c6100000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); b uuid:=pg_temp.v('box'); s uuid; n int; j jsonb; bx jsonb;
BEGIN
 bx:=(SELECT jsonb_build_object('design',design,'title',title,'teaser',teaser,'rewards',rewards,'trigger',jsonb_build_object('kind','manual'),'prize_stock',prize_stock,'max_grants',max_grants,'active',false) FROM public.gm_r56_boxes WHERE id=b);
 j:=public.gm_r56_box_save(o,c,b,(SELECT version FROM public.gm_r56_boxes WHERE id=b),bx);
 FOR n IN 1..2 LOOP s:=public.gm_submit(c,r,pg_temp.v('m1'),pg_temp.v('p2'),repeat('b',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
 PERFORM public.gm_r58_tick(50);
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE occurrence_key='level:'||pg_temp.v('p2'))<>'skipped/BOX_UNAVAILABLE' THEN RAISE EXCEPTION 'inactive box run'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.v('p2')) THEN RAISE EXCEPTION 'inactive box given'; END IF;
 j:=public.gm_r56_box_save(o,c,b,(SELECT version FROM public.gm_r56_boxes WHERE id=b),bx||'{"active":true}');
 ALTER FUNCTION public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid) RENAME TO gm_r56_box_grant_r61_hidden;
 FOR n IN 1..2 LOOP s:=public.gm_submit(c,r,pg_temp.v('m1'),pg_temp.v('p3'),repeat('c',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
 PERFORM public.gm_r58_tick(50);
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE occurrence_key='level:'||pg_temp.v('p3'))<>'skipped/BOX_MODULE_ABSENT' THEN RAISE EXCEPTION 'absent module run'; END IF;
 IF (public.gm_r58_automations(o,c)->'capabilities'->>'grant_box')<>'false' THEN RAISE EXCEPTION 'capability without R56'; END IF;
 ALTER FUNCTION public.gm_r56_box_grant_r61_hidden(uuid,uuid,uuid,uuid,uuid) RENAME TO gm_r56_box_grant;
END $$;

-- ---------------------------------------------------------------- 2. analytics extension (owner and group guide)
SET ROLE service_role;
DO $$ DECLARE o uuid:='c6100000-0000-4000-8000-000000000001'; gd uuid:='c6100000-0000-4000-8000-000000000004'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r');
 b uuid:=pg_temp.v('box'); a jsonb; x jsonb; gid uuid; j jsonb; p4 uuid:=pg_temp.v('p4');
BEGIN
 -- a manual grant to p4 (group of p4) and p1 opens their box
 j:=public.gm_r56_box_grant(o,c,b,p4,gen_random_uuid());
 j:=public.gm_r56_open_box(c,r,pg_temp.v('p1'),repeat('a',64),(SELECT id FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.v('p1')),gen_random_uuid());
 j:=public.gm_r56_box_redeem(o,c,(SELECT id FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.v('p1')),'REDEEMED');
 a:=public.gm_r58_analytics(o,c,31); x:=a->'extensions'->'boxes';
 IF x IS NULL OR x->>'enabled'<>'true' THEN RAISE EXCEPTION 'boxes extension %',a->'extensions'; END IF;
 IF (x->>'granted')::int<>(SELECT count(*) FROM public.gm_r56_box_grants WHERE run_id=r) OR (x->>'granted')::int<>2
  OR (x->>'opened')::int<>1 OR (x->>'sealed')::int<>1 OR (x->>'participants')::int<>2
  OR (x->>'points')::int<>(SELECT sum(points) FROM public.gm_r56_box_grants WHERE run_id=r)
  OR (x->>'prizes_pending')::int<>1 OR (x->>'prizes_redeemed')::int<>1 OR (x->>'auto')::int<>0 OR (x->>'manual')::int<>2
  OR jsonb_array_length(x->'by_box')<>1 OR (x->'by_box'->0->>'granted')::int<>2 THEN RAISE EXCEPTION 'box counters %',x; END IF;
 IF x::text ~ '(כדור|כל הכבוד|משתתף)' THEN RAISE EXCEPTION 'extension leaks texts or names'; END IF;
 -- the guide of group א sees only their group's boxes
 SELECT group_id INTO gid FROM public.participant_profiles WHERE id=pg_temp.v('p1');
 a:=public.gm_r58_analytics(gd,c,31); x:=a->'extensions'->'boxes';
 IF (x->>'granted')::int<>(SELECT count(*) FROM public.gm_r56_box_grants gr JOIN public.participant_profiles pp ON pp.id=gr.profile_id WHERE gr.run_id=r AND pp.group_id=(a->'scope'->>'group_id')::uuid) THEN RAISE EXCEPTION 'guide scope %',x; END IF;
 -- not callable directly by the API roles
 BEGIN PERFORM public.gm_r61_box_stats(c,r,NULL); RAISE EXCEPTION 'stats callable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'R61_DB_QA_PASS';
ROLLBACK;
