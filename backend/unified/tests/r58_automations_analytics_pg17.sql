-- R58 (analytics, automations, organization, transfer) on a DISPOSABLE database after all migrations and candidates through R58.
-- Everything runs inside BEGIN ... ROLLBACK. Two-tick concurrency is a separate script (tools/r58/concurrent_ticks.sh): it needs
-- two sessions, which one transaction cannot have.
\set ON_ERROR_STOP 1
BEGIN;
-- Disposable-only setup: a free run normally holds 10 participants for 72 hours; back-date it 10 days and lift the cap.
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c5800000-0000-4000-8000-000000000001','r58owner@example.invalid',now()),
 ('c5800000-0000-4000-8000-000000000002','r58other@example.invalid',now()),
 ('c5800000-0000-4000-8000-000000000003','r58manager@example.invalid',now()),
 ('c5800000-0000-4000-8000-000000000004','r58guide@example.invalid',now()),
 ('c5800000-0000-4000-8000-000000000005','r58heir@example.invalid',now()),
 ('c5800000-0000-4000-8000-000000000006','r58op@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c5800000-0000-4000-8000-000000000006',true);
CREATE TEMP TABLE t58(k text PRIMARY KEY, v uuid);
GRANT ALL ON t58 TO service_role;
CREATE FUNCTION pg_temp.v(k text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM t58 WHERE t58.k=$1 $$;

-- ---------------------------------------------------------------- fixture: 1 campaign, 2 groups, 3 tasks, 12 participants
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; c uuid; r uuid; ms uuid[]; g uuid[]; p uuid; k int; tok text;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R58 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א","color":"spark"},{"name":"ב","color":"sky"}],"tasks":[{"kind":"custom","title":"T1","points":3,"repeat":"unlimited"},{"kind":"custom","title":"T2","points":5,"repeat":"unlimited"},{"kind":"custom","title":"T3 never","points":7,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 UPDATE public.campaign_runs SET participant_limit=1000,starts_at=now()-interval '10 days',ends_at=now()+interval '2 days' WHERE id=r;
 SELECT array_agg(id ORDER BY title) INTO ms FROM public.missions WHERE campaign_id=c;
 SELECT array_agg(id ORDER BY name) INTO g FROM public.campaign_groups WHERE campaign_id=c;
 INSERT INTO t58 VALUES ('c',c),('r',r),('m1',ms[1]),('m2',ms[2]),('m3',ms[3]),('gA',g[1]),('gB',g[2]);
 PERFORM public.gm_set_campaign_levels(o,c,'[{"name":"מתחיל","icon":"🌱","at":0},{"name":"עולה","icon":"⭐","at":10},{"name":"אלוף","icon":"🏆","at":30}]'::jsonb);
 UPDATE public.campaigns SET goal_unit=(SELECT impact_unit FROM public.missions WHERE id=ms[1]),goal_amount=20 WHERE id=c;
 FOR k IN 1..12 LOOP
  tok:=md5('t58'||k)||md5(k||'t58');
  p:=(public.gm_enroll_idempotent(c,r,'משתתף '||k,g[1+(k%2)],md5('rq58'||k)||md5('rq58b'||k),tok,md5('rc58'||k)||md5('rc58b'||k))->>'profile_id')::uuid;
  INSERT INTO t58 VALUES ('p'||k,p);
  -- participants 1..10 report (11 and 12 never do): k reports each on T1/T2
  IF k<=10 THEN
   PERFORM public.gm_submit(c,r,ms[1+(j%2)],p,tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb) FROM generate_series(1,1+(k%3)) j;
  END IF;
 END LOOP;
 -- Staff: a campaign-wide manager (missions) and a guide of group א (read only).
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
  (c,'c5800000-0000-4000-8000-000000000003','manager',NULL,ARRAY['read','review','missions']),
  (c,'c5800000-0000-4000-8000-000000000004','guide',g[1],ARRAY['read']);
END $$;
-- Spread report times over local days and hours (Asia/Jerusalem). Two reports sit on the local midnight boundary of day D=today-3:
-- 23:59:59 local (D) and 00:00:00 local (D+1). Winter: UTC+2, so 23:59:59 local is 21:59:59 UTC.
WITH x AS (SELECT s.id,row_number() OVER (ORDER BY s.created_at,s.id) n FROM public.submissions s WHERE s.run_id=pg_temp.v('r'))
UPDATE public.submissions s SET created_at=((((now() AT TIME ZONE 'Asia/Jerusalem')::date-(x.n%6)::int)::timestamp+make_interval(hours=>((x.n*5)%24)::int,mins=>7)) AT TIME ZONE 'Asia/Jerusalem')
FROM x WHERE x.id=s.id AND x.n>2;
WITH x AS (SELECT s.id,row_number() OVER (ORDER BY s.created_at,s.id) n FROM public.submissions s WHERE s.run_id=pg_temp.v('r') ORDER BY s.created_at,s.id LIMIT 2)
UPDATE public.submissions s SET created_at=CASE WHEN x.n=1 THEN (((now() AT TIME ZONE 'Asia/Jerusalem')::date-3)::timestamp+interval '23:59:59') AT TIME ZONE 'Asia/Jerusalem'
  ELSE (((now() AT TIME ZONE 'Asia/Jerusalem')::date-2)::timestamp) AT TIME ZONE 'Asia/Jerusalem' END FROM x WHERE x.id=s.id;
-- Decide: about 60% approved, 2 rejected, the rest pending.
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; s uuid[];
BEGIN
 SELECT array_agg(id ORDER BY created_at,id) INTO s FROM public.submissions WHERE run_id=pg_temp.v('r');
 PERFORM public.gm_approve_batch(o,s[1:12]);
 PERFORM public.gm_reject_submission(o,s[13],'QA reject'); PERFORM public.gm_reject_submission(o,s[14],'QA reject');
 PERFORM public.gm_adjust_score(o,pg_temp.v('c'),pg_temp.v('r'),pg_temp.v('p1'),gen_random_uuid(),4,'R58 QA bonus');
END $$;

-- ---------------------------------------------------------------- 1. analytics == direct counts (owner)
SET ROLE service_role;
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); a jsonb; t jsonb; d jsonb; x record; tz text:='Asia/Jerusalem';
 n bigint; dd date:=(now() AT TIME ZONE 'Asia/Jerusalem')::date-3;
BEGIN
 a:=public.gm_r58_analytics(o,c,31); t:=a->'totals';
 IF a->>'available'<>'true' OR a->'scope'->>'role'<>'owner' THEN RAISE EXCEPTION 'owner analytics: %',a; END IF;
 IF (t->>'participants')::int<>12 OR (t->>'participants')::int<>(SELECT count(*) FROM public.participations WHERE run_id=r) THEN RAISE EXCEPTION 'participants %',t; END IF;
 IF (t->>'reports')::int<>(SELECT count(*) FROM public.submissions WHERE run_id=r) OR (t->>'approved')::int<>12 OR (t->>'rejected')::int<>2
  OR (t->>'pending')::int<>(SELECT count(*) FROM public.submissions WHERE run_id=r AND status='PENDING') THEN RAISE EXCEPTION 'report counts %',t; END IF;
 IF (t->>'points')::bigint<>(SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=r) THEN RAISE EXCEPTION 'points %',t; END IF;
 IF (t->>'active_participants')::int<>(SELECT count(DISTINCT profile_id) FROM public.submissions WHERE run_id=r AND status<>'REJECTED') THEN RAISE EXCEPTION 'active %',t; END IF;
 -- by local day: every day equals a direct GROUP BY in Asia/Jerusalem
 FOR x IN SELECT (created_at AT TIME ZONE tz)::date d,count(*) n,count(*) FILTER (WHERE status='APPROVED') a FROM public.submissions WHERE run_id=r GROUP BY 1 LOOP
  SELECT e INTO d FROM jsonb_array_elements(a->'by_day') e WHERE e->>'date'=to_char(x.d,'YYYY-MM-DD');
  IF d IS NULL OR (d->>'reports')::int<>x.n OR (d->>'approved')::int<>x.a THEN RAISE EXCEPTION 'by_day % expected % got %',x.d,x.n,d; END IF;
 END LOOP;
 IF (SELECT sum((e->>'reports')::int) FROM jsonb_array_elements(a->'by_day') e)<>(t->>'reports')::int THEN RAISE EXCEPTION 'by_day total'; END IF;
 -- the midnight boundary: 23:59:59 local is day D, 00:00:00 local is day D+1 (never UTC days)
 IF NOT EXISTS(SELECT 1 FROM public.submissions WHERE run_id=r AND created_at=((dd::timestamp+interval '23:59:59') AT TIME ZONE tz))
  OR (SELECT (e->>'reports')::int FROM jsonb_array_elements(a->'by_day') e WHERE e->>'date'=to_char(dd,'YYYY-MM-DD'))
     <>(SELECT count(*) FROM public.submissions WHERE run_id=r AND created_at>=(dd::timestamp AT TIME ZONE tz) AND created_at<((dd+1)::timestamp AT TIME ZONE tz)) THEN RAISE EXCEPTION 'day boundary'; END IF;
 -- by hour: hour 23 and hour 0 hold the two boundary reports
 FOR x IN SELECT extract(hour FROM created_at AT TIME ZONE tz)::int h,count(*) n FROM public.submissions WHERE run_id=r GROUP BY 1 LOOP
  IF (SELECT (e->>'reports')::int FROM jsonb_array_elements(a->'by_hour') e WHERE (e->>'hour')::int=x.h)<>x.n THEN RAISE EXCEPTION 'by_hour %',x.h; END IF;
 END LOOP;
 IF jsonb_array_length(a->'by_hour')<>24 OR jsonb_array_length(a->'by_weekday')<>7 THEN RAISE EXCEPTION 'hour/weekday shape'; END IF;
 -- tasks: T3 is listed with zero reports
 IF (SELECT (e->>'reports')::int FROM jsonb_array_elements(a->'tasks') e WHERE e->>'id'=pg_temp.v('m3')::text)<>0
  OR (SELECT (e->>'reports')::int FROM jsonb_array_elements(a->'tasks') e WHERE e->>'id'=pg_temp.v('m1')::text)<>(SELECT count(*) FROM public.submissions WHERE run_id=r AND mission_id=pg_temp.v('m1')) THEN RAISE EXCEPTION 'tasks %',a->'tasks'; END IF;
 -- groups: points and members per group equal direct sums
 FOR x IN SELECT p.group_id,count(*) n FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id WHERE pa.run_id=r GROUP BY 1 LOOP
  IF (SELECT (e->>'participants')::int FROM jsonb_array_elements(a->'groups') e WHERE e->>'id'=x.group_id::text)<>x.n THEN RAISE EXCEPTION 'group members'; END IF;
 END LOOP;
 IF (SELECT sum((e->>'points')::bigint) FROM jsonb_array_elements(a->'groups') e)<>(t->>'points')::bigint THEN RAISE EXCEPTION 'group points'; END IF;
 -- retention: new + returning = active, each day; new over the window = participants whose first report is in it
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(a->'by_day') e WHERE (e->>'new')::int+(e->>'returning')::int<>(e->>'active')::int) THEN RAISE EXCEPTION 'retention sum'; END IF;
 IF (SELECT sum((e->>'new')::int) FROM jsonb_array_elements(a->'by_day') e)<>(t->>'active_participants')::int THEN RAISE EXCEPTION 'retention new'; END IF;
 -- goal progress = impact of the goal unit; ranking trend ends at today's group points
 IF (a->'goal'->>'progress')::numeric<>(SELECT sum(amount) FROM public.impact_ledger WHERE run_id=r AND unit=(SELECT goal_unit FROM public.campaigns WHERE id=c)) THEN RAISE EXCEPTION 'goal'; END IF;
 IF (SELECT sum((e->'points'->>-1)::bigint) FROM jsonb_array_elements(a->'ranking_trend'->'series') e)<>(t->>'points')::bigint THEN RAISE EXCEPTION 'trend end %',a->'ranking_trend'; END IF;
 -- extension point: {"boxes":null} until a module fills it (R61 fills it with the box counters of this run: none yet here)
 IF a->'shop'->>'orders'<>'0' OR (to_regprocedure('public.gm_r61_box_stats(uuid,uuid,uuid)') IS NULL AND a->'extensions'->'boxes'<>'null'::jsonb)
  OR (to_regprocedure('public.gm_r61_box_stats(uuid,uuid,uuid)') IS NOT NULL AND (a->'extensions'->'boxes'->>'granted')<>'0') THEN RAISE EXCEPTION 'shop/ext'; END IF;
 -- participants page: sorted by points, inactive filter, paging
 a:=public.gm_r58_participants(o,c,'{"sort":"points","limit":5}');
 IF jsonb_array_length(a->'rows')<>5 OR (a->>'total')::int<>12 OR (a->>'next_offset')::int<>5
  OR (a->'rows'->0->>'points')::bigint<>(SELECT max(s) FROM (SELECT sum(amount) s FROM public.gm_effective_score_ledger WHERE run_id=r GROUP BY profile_id) z) THEN RAISE EXCEPTION 'page: %',a; END IF;
 a:=public.gm_r58_participants(o,c,'{"filter":"inactive","limit":50}');
 IF (a->>'total')::int<>(SELECT count(*) FROM public.participations pa WHERE pa.run_id=r AND NOT EXISTS(SELECT 1 FROM public.submissions s WHERE s.run_id=r AND s.profile_id=pa.profile_id AND s.status<>'REJECTED')) OR (a->>'total')::int<2 THEN RAISE EXCEPTION 'inactive %',a; END IF;
 a:=public.gm_r58_participants(o,c,'{"offset":10,"limit":5}');
 IF jsonb_array_length(a->'rows')<>2 OR a->'next_offset'<>'null'::jsonb THEN RAISE EXCEPTION 'last page %',a; END IF;
 BEGIN PERFORM public.gm_r58_participants(o,c,'{"limit":5000}'); RAISE EXCEPTION 'page limit'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
END $$;

-- ---------------------------------------------------------------- 2. scope: a guide sees only their group; strangers nothing
DO $$ DECLARE gd uuid:='c5800000-0000-4000-8000-000000000004'; x uuid:='c5800000-0000-4000-8000-000000000002'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); a jsonb;
BEGIN
 a:=public.gm_r58_analytics(gd,c,31);
 IF a->'scope'->>'role'<>'guide' OR a->'scope'->>'group_id'<>pg_temp.v('gA')::text THEN RAISE EXCEPTION 'guide scope %',a->'scope'; END IF;
 IF (a->'totals'->>'participants')::int<>(SELECT count(*) FROM public.participant_profiles WHERE campaign_id=c AND group_id=pg_temp.v('gA'))
  OR (a->'totals'->>'reports')::int<>(SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id WHERE s.run_id=r AND p.group_id=pg_temp.v('gA'))
  OR jsonb_array_length(a->'groups')<>1 OR a->'groups'->0->>'id'<>pg_temp.v('gA')::text
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(a->'ranking_trend'->'series') e WHERE e->>'group_id'<>pg_temp.v('gA')::text)
  OR (a->'goal'->>'scope')<>'group' THEN RAISE EXCEPTION 'guide sees outside group %',a; END IF;
 -- R105: names and activity need 'review' or 'participants' (a guide with 'read' only is refused, like gm_s45_team_participants)
 BEGIN PERFORM public.gm_r58_participants(gd,c,'{}'); RAISE EXCEPTION 'read-only guide read participants'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.gm_campaign_staff SET permissions=ARRAY['read','review'] WHERE campaign_id=c AND user_id=gd;
 -- asking for the other group still returns only their own
 a:=public.gm_r58_participants(gd,c,jsonb_build_object('group_id',pg_temp.v('gB'),'limit',100));
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(a->'rows') e WHERE e->>'group_id'<>pg_temp.v('gA')::text) OR jsonb_array_length(a->'rows')<>6 THEN RAISE EXCEPTION 'guide page %',a; END IF;
 BEGIN PERFORM public.gm_r58_automations(gd,c); RAISE EXCEPTION 'guide read automations'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r58_analytics(x,c,31); RAISE EXCEPTION 'stranger read analytics'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r58_participants(x,c,'{}'); RAISE EXCEPTION 'stranger read participants'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (public.gm_r58_org_overview(gd)->'campaigns')<>'[]'::jsonb THEN RAISE EXCEPTION 'guide org view'; END IF;
END $$;

-- ---------------------------------------------------------------- 3. automations: validation and who may edit
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; mg uuid:='c5800000-0000-4000-8000-000000000003'; gd uuid:='c5800000-0000-4000-8000-000000000004'; c uuid:=pg_temp.v('c'); r jsonb;
BEGIN
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"campaign_start","action":"grant_bonus","action_params":{"points":5}}'); RAISE EXCEPTION 'bonus on campaign trigger'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"participant_joined","action":"show_banner","action_params":{"text":"hi"}}'); RAISE EXCEPTION 'banner per participant'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"specific_time","trigger_params":{"at":"2020-01-01T00:00:00Z"},"action":"double_hour"}'); RAISE EXCEPTION 'time in the past'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"campaign_start","action":"show_banner","action_params":{"text":"see https://x.example"}}'); RAISE EXCEPTION 'link in banner'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"campaign_start","action":"send_whatsapp"}'); RAISE EXCEPTION 'send action'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(mg,c,'save','{"name":"x","trigger":"participant_joined","action":"grant_bonus","action_params":{"points":5}}'); RAISE EXCEPTION 'manager bonus'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r58_rule_save(gd,c,'save','{"name":"x","trigger":"campaign_start","action":"show_banner","action_params":{"text":"hi"}}'); RAISE EXCEPTION 'guide rule'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 r:=public.gm_r58_rule_save(mg,c,'save','{"name":"מנהל: באנר","trigger":"special_event","action":"show_banner","action_params":{"text":"כבר {משתתפים} משתתפים!","hours":2}}');
 IF r->>'version'<>'1' OR r->>'action'<>'show_banner' THEN RAISE EXCEPTION 'manager banner %',r; END IF;
 INSERT INTO t58 VALUES ('rule_banner',(r->>'id')::uuid);
 BEGIN PERFORM public.gm_r58_rule_save(o,c,'save',jsonb_build_object('id',r->>'id','version',0,'name','y','trigger','special_event','action','show_banner','action_params',jsonb_build_object('text','y'))); RAISE EXCEPTION 'stale version'; EXCEPTION WHEN SQLSTATE 'GM409' THEN NULL; END;
END $$;

-- ---------------------------------------------------------------- 4. participant joined / task completed / level reached -> bonus, exactly once
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); j jsonb; tok text:=repeat('a',64); p uuid; s uuid; res jsonb; adj0 bigint; q int;
BEGIN
 j:=public.gm_r58_rule_save(o,c,'save','{"name":"ברוכים הבאים","trigger":"participant_joined","action":"grant_bonus","action_params":{"points":5}}'); INSERT INTO t58 VALUES ('rule_join',(j->>'id')::uuid);
 j:=public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','משימה ראשונה','trigger','task_completed','trigger_params',jsonb_build_object('mission_id',pg_temp.v('m2')),'action','grant_bonus','action_params',jsonb_build_object('points',2)));
 -- grant_box: with R56 present the rule must name a box of this campaign (a greeting-only box, so the bonus sums below stay exact)
 IF to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL THEN
  BEGIN PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"x","trigger":"level_reached","trigger_params":{"level":1},"action":"grant_box"}'); RAISE EXCEPTION 'box rule without a box'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  EXECUTE 'SELECT public.gm_r56_box_save($1,$2,NULL,NULL,$3)' INTO j USING o,c,'{"design":"gift","title":"קופסת דרגה","teaser":"","rewards":[{"kind":"greeting","text":"כל הכבוד {שם}"}],"trigger":{"kind":"manual"},"prize_stock":null,"max_grants":null,"active":true}'::jsonb;
  j:=public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','עלה דרגה','trigger','level_reached','trigger_params',jsonb_build_object('level',1),'action','grant_box','action_params',jsonb_build_object('box_id',j->'box'->>'id')));
 ELSE
  j:=public.gm_r58_rule_save(o,c,'save','{"name":"עלה דרגה","trigger":"level_reached","trigger_params":{"level":1},"action":"grant_box"}');
 END IF;
 -- the earlier participants do not fire retroactively
 IF EXISTS(SELECT 1 FROM public.gm_r58_queue WHERE campaign_id=c AND occurrence_key LIKE 'join:%') THEN RAISE EXCEPTION 'retroactive join'; END IF;
 p:=(public.gm_enroll_idempotent(c,r,'חדש',pg_temp.v('gB'),repeat('b',64),tok,repeat('c',64))->>'profile_id')::uuid;
 INSERT INTO t58 VALUES ('pnew',p);
 IF (SELECT count(*) FROM public.gm_r58_queue WHERE campaign_id=c AND occurrence_key='join:'||p AND status='due' AND subject_profile=p)<>1 THEN RAISE EXCEPTION 'join not queued'; END IF;
 s:=public.gm_submit(c,r,pg_temp.v('m2'),p,tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
 PERFORM public.gm_approve(o,s);                       -- 5 points from T2: no level yet (level 1 is at 10)
 IF (SELECT count(*) FROM public.gm_r58_queue WHERE campaign_id=c AND occurrence_key='task:'||p)<>1 THEN RAISE EXCEPTION 'task not queued'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r58_queue WHERE campaign_id=c AND occurrence_key='level:'||p) THEN RAISE EXCEPTION 'level too early'; END IF;
 s:=public.gm_submit(c,r,pg_temp.v('m2'),p,tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
 PERFORM public.gm_approve(o,s);                       -- 10 points: crosses level 1
 IF (SELECT count(*) FROM public.gm_r58_queue WHERE campaign_id=c AND occurrence_key IN ('task:'||p,'level:'||p))<>2 THEN RAISE EXCEPTION 'task once / level queued'; END IF;
 SELECT count(*) INTO adj0 FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p;
 res:=public.gm_r58_tick(50);
 IF (res->>'done')::int<2 OR (res->>'done')::int+(res->>'skipped')::int<3 THEN RAISE EXCEPTION 'tick %',res; END IF;
 -- the bonuses went through the canonical correction path (score_adjustments + audit), once each
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p)<>adj0+2
  OR (SELECT sum(delta) FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p)<>7
  OR (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='score.corrected' AND (metadata->>'profile_id')::uuid=p)<>2 THEN RAISE EXCEPTION 'bonus path'; END IF;
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE occurrence_key='level:'||p)<>(CASE WHEN to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NULL THEN 'skipped/BOX_MODULE_ABSENT' ELSE 'done/BOX_GRANTED' END) THEN RAISE EXCEPTION 'box grant'; END IF;
 -- exactly once: a second tick, a direct re-process and a duplicate key change nothing
 res:=public.gm_r58_tick(50);
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE run_id=r AND profile_id=p)<>adj0+2 THEN RAISE EXCEPTION 'second tick paid again'; END IF;
 IF (SELECT count(*) FROM public.gm_r58_runs WHERE campaign_id=c AND occurrence_key='join:'||p)<>1 THEN RAISE EXCEPTION 'run logged twice'; END IF;
 SELECT count(*) INTO q FROM public.audit_events WHERE campaign_id=c AND action='automation.run';
 IF q<3 THEN RAISE EXCEPTION 'automation runs not audited'; END IF;
 BEGIN INSERT INTO public.gm_r58_queue(rule_id,campaign_id,occurrence_key,kind,next_due_at) VALUES(pg_temp.v('rule_join'),c,'join:'||p,'fire',now()); RAISE EXCEPTION 'duplicate occurrence'; EXCEPTION WHEN unique_violation THEN NULL; END;
 -- the level rule also listens to manual bonuses (score adjustments)
 PERFORM public.gm_adjust_score(o,c,r,pg_temp.v('p11'),gen_random_uuid(),12,'R58 QA level');
 IF NOT EXISTS(SELECT 1 FROM public.gm_r58_queue WHERE occurrence_key='level:'||pg_temp.v('p11')) THEN RAISE EXCEPTION 'level via adjustment'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT public.gm_r58_process(id,'tick') FROM public.gm_r58_queue WHERE occurrence_key='join:'||pg_temp.v('pnew'))<>'noop' THEN RAISE EXCEPTION 'reprocess not a no-op'; END IF;
END $$;
SET ROLE service_role;

-- ---------------------------------------------------------------- 5. time rules, banner, drafts, double hour (no stacking), special event
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); j jsonb; res jsonb; anns jsonb; d jsonb; e1 timestamptz;
BEGIN
 j:=public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','שעת כפל בערב','trigger','specific_time','trigger_params',jsonb_build_object('at',now()+interval '2 hours'),'action','double_hour')); INSERT INTO t58 VALUES ('rule_dh',(j->>'id')::uuid);
 j:=public.gm_r58_rule_save(o,c,'save',jsonb_build_object('name','עוד שעת כפל','trigger','specific_time','trigger_params',jsonb_build_object('at',now()+interval '2 hours'),'action','double_hour')); INSERT INTO t58 VALUES ('rule_dh2',(j->>'id')::uuid);
 j:=public.gm_r58_rule_save(o,c,'save','{"name":"וואטסאפ","trigger":"specific_day","trigger_params":{"weekdays":[0,1,2,3,4,5,6],"time":"21:00"},"action":"prepare_whatsapp","action_params":{"template":"כבר {משתתפים} משתתפים ב{קמפיין}!\nהצטרפו: {קישור}"}}'); INSERT INTO t58 VALUES ('rule_wa',(j->>'id')::uuid);
 j:=public.gm_r58_rule_save(o,c,'save','{"name":"תעודות","trigger":"campaign_end","trigger_params":{"before_minutes":60},"action":"prepare_certificates","action_params":{"top":3}}'); INSERT INTO t58 VALUES ('rule_end',(j->>'id')::uuid);
 -- scheduled at the right instants: end-60min; the next 21:00 Jerusalem
 SELECT next_due_at INTO e1 FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_end') AND status='due';
 IF e1<>(SELECT ends_at FROM public.campaign_runs WHERE id=r)-interval '60 minutes' THEN RAISE EXCEPTION 'end schedule %',e1; END IF;
 IF (SELECT (next_due_at AT TIME ZONE 'Asia/Jerusalem')::time FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_wa') AND status='due')<>'21:00' THEN RAISE EXCEPTION 'weekly schedule'; END IF;
 -- extending the run moves the end item (inline trigger on campaign_runs)
 RESET ROLE; UPDATE public.campaign_runs SET ends_at=ends_at+interval '1 day' WHERE id=r; SET ROLE service_role;
 IF (SELECT next_due_at FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_end') AND status='due')<>e1+interval '1 day' THEN RAISE EXCEPTION 'end not moved'; END IF;
 -- nothing is due yet
 res:=public.gm_r58_tick(50);
 IF EXISTS(SELECT 1 FROM public.gm_r58_runs WHERE rule_id IN (pg_temp.v('rule_dh'),pg_temp.v('rule_wa'))) THEN RAISE EXCEPTION 'fired early'; END IF;
END $$;
-- time passes (disposable test: move the due times to now)
RESET ROLE;
UPDATE public.gm_r58_queue SET next_due_at=clock_timestamp()-interval '1 second' WHERE rule_id IN (pg_temp.v('rule_dh'),pg_temp.v('rule_dh2'),pg_temp.v('rule_wa')) AND status='due';
-- the daily challenge is on and T1 is the challenge task (only special task): a report inside the double hour must stay x2, not x4
UPDATE public.missions SET is_special=true WHERE id=pg_temp.v('m1');
UPDATE public.campaigns SET daily_challenge_enabled=true WHERE id=pg_temp.v('c');
SET ROLE service_role;
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); res jsonb; d public.gm_r58_drafts%ROWTYPE; s uuid; amt bigint; base bigint; tok text:=md5('t584')||md5('4t58');
BEGIN
 res:=public.gm_r58_tick(50);
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE rule_id=pg_temp.v('rule_dh'))<>'done/DOUBLE_HOUR_STARTED' THEN RAISE EXCEPTION 'double hour %',(SELECT row_to_json(x) FROM public.gm_r58_runs x WHERE rule_id=pg_temp.v('rule_dh')); END IF;
 -- the second one at the same time is refused by R49 (one open window), recorded as skipped, never retried
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE rule_id=pg_temp.v('rule_dh2'))<>'skipped/CONFLICT'
  OR (SELECT status FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_dh2'))<>'skipped' THEN RAISE EXCEPTION 'second double hour'; END IF;
 IF (SELECT jsonb_array_length(windows) FROM public.gm_r33_bonus_windows WHERE campaign_id=c)<>1 THEN RAISE EXCEPTION 'R49 windows'; END IF;
 -- WhatsApp draft: facts filled, {קישור} left for the device; nothing sent
 SELECT * INTO d FROM public.gm_r58_drafts WHERE rule_id=pg_temp.v('rule_wa');
 IF d.kind<>'whatsapp' OR d.body NOT LIKE 'כבר 13 משתתפים ב%R58 QA!%' OR d.body NOT LIKE '%{קישור}' THEN RAISE EXCEPTION 'draft %',d.body; END IF;
 -- the weekly rule booked its next occurrence (tomorrow 21:00)
 IF (SELECT count(*) FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_wa') AND status='due')<>1 THEN RAISE EXCEPTION 'weekly next'; END IF;
 -- a T1 report sent inside the double hour on the challenge day: x2 once (R33 first, R54 sees the base and stays out)
 s:=public.gm_submit(c,r,pg_temp.v('m1'),pg_temp.v('p4'),tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
 RESET ROLE; UPDATE public.submissions SET created_at=clock_timestamp() WHERE id=s; SET ROLE service_role;
 PERFORM public.gm_approve(o,s);
 SELECT amount,gm_r33_bonus_base INTO amt,base FROM public.score_ledger WHERE submission_id=s;
 IF base<>3 OR amt<>6 THEN RAISE EXCEPTION 'stacking: amount % base %',amt,base; END IF;
END $$;

-- ---------------------------------------------------------------- 6. banner via special event (manager), exactly once per request
DO $$ DECLARE mg uuid:='c5800000-0000-4000-8000-000000000003'; c uuid:=pg_temp.v('c'); req uuid:=gen_random_uuid(); a jsonb; b jsonb; anns jsonb;
BEGIN
 a:=public.gm_r58_fire_manual(mg,c,pg_temp.v('rule_banner'),req);
 b:=public.gm_r58_fire_manual(mg,c,pg_temp.v('rule_banner'),req);
 IF a->>'status'<>'done' OR a->>'replayed'<>'false' OR b->>'replayed'<>'true' THEN RAISE EXCEPTION 'manual % %',a,b; END IF;
 SELECT announcements INTO anns FROM public.gm_campaign_story WHERE campaign_id=c;
 IF jsonb_array_length(anns)<>1 OR anns->0->>'text'<>'כבר 13 משתתפים!' OR ((anns->0->>'ends_at')::timestamptz-(anns->0->>'starts_at')::timestamptz)<>interval '2 hours' THEN RAISE EXCEPTION 'banner %',anns; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='campaign.story.updated')<>1 THEN RAISE EXCEPTION 'story path'; END IF;
 BEGIN PERFORM public.gm_r58_fire_manual(mg,c,pg_temp.v('rule_wa'),gen_random_uuid()); RAISE EXCEPTION 'manual on a timed rule'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
END $$;

-- ---------------------------------------------------------------- 7. watches: goal reached, ranking change
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; c uuid:=pg_temp.v('c'); r uuid:=pg_temp.v('r'); j jsonb; res jsonb; lead uuid; other uuid;
BEGIN
 j:=public.gm_r58_rule_save(o,c,'save','{"name":"חצי יעד","trigger":"goal_reached","trigger_params":{"percent":50},"action":"publish_message","action_params":{"text":"עברנו את חצי היעד! {יעד}"}}'); INSERT INTO t58 VALUES ('rule_goal',(j->>'id')::uuid);
 j:=public.gm_r58_rule_save(o,c,'save','{"name":"מוביל חדש","trigger":"ranking_change","action":"prepare_flyer","action_params":{"note":"פלייר למובילים"}}'); INSERT INTO t58 VALUES ('rule_rank',(j->>'id')::uuid);
 res:=public.gm_r58_tick(50);   -- goal: impact >= 10 of 20 -> fire item queued; ranking: remembers the leader, no fire
 res:=public.gm_r58_tick(50);   -- runs the goal fire
 IF (SELECT status||'/'||code FROM public.gm_r58_runs WHERE rule_id=pg_temp.v('rule_goal'))<>'done/MESSAGE_SAVED_HIDDEN' THEN RAISE EXCEPTION 'goal run %',(SELECT row_to_json(x) FROM public.gm_r58_runs x WHERE rule_id=pg_temp.v('rule_goal')); END IF;
 IF (SELECT status FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_goal') AND kind='watch')<>'done' THEN RAISE EXCEPTION 'goal watch not finished'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r58_runs WHERE rule_id=pg_temp.v('rule_rank')) THEN RAISE EXCEPTION 'rank fired without a change'; END IF;
 SELECT (state->>'leader')::uuid INTO lead FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_rank') AND kind='watch';
 SELECT id INTO other FROM public.campaign_groups WHERE campaign_id=c AND id<>lead;
 -- the other group overtakes (manual bonus to one of its members), the watch is due again
 PERFORM public.gm_adjust_score(o,c,r,(SELECT id FROM public.participant_profiles WHERE campaign_id=c AND group_id=other AND archived_at IS NULL ORDER BY id LIMIT 1),gen_random_uuid(),500,'R58 QA overtake');
 RESET ROLE; UPDATE public.gm_r58_queue SET next_due_at=clock_timestamp()-interval '1 second' WHERE rule_id=pg_temp.v('rule_rank') AND kind='watch'; SET ROLE service_role;
 res:=public.gm_r58_tick(50); res:=public.gm_r58_tick(50);
 IF (SELECT status||'/'||code||'/'||occurrence_key FROM public.gm_r58_runs WHERE rule_id=pg_temp.v('rule_rank'))<>'done/DRAFT_READY/leader:1' THEN RAISE EXCEPTION 'rank change'; END IF;
END $$;

-- ---------------------------------------------------------------- 8. failure recording, retries, platform admin view
RESET ROLE;
CREATE FUNCTION pg_temp.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'R58 QA injected outage' USING errcode='XX000'; END $$;
CREATE TRIGGER r58_qa_boom BEFORE UPDATE ON public.gm_campaign_story FOR EACH ROW EXECUTE FUNCTION pg_temp.boom();
SET ROLE service_role;
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; op uuid:='c5800000-0000-4000-8000-000000000006'; c uuid:=pg_temp.v('c'); j jsonb; q uuid; i int; f jsonb; v jsonb;
BEGIN
 j:=public.gm_r58_rule_save(o,c,'save','{"name":"נפילה","trigger":"special_event","action":"show_banner","action_params":{"text":"בדיקה"}}');
 v:=public.gm_r58_fire_manual(o,c,(j->>'id')::uuid,'c5800000-0000-4000-8000-0000000000ff');
 SELECT id INTO q FROM public.gm_r58_queue WHERE rule_id=(j->>'id')::uuid;
 IF v->>'status'<>'failed' OR (SELECT status||'/'||attempts FROM public.gm_r58_queue WHERE id=q)<>'due/1' THEN RAISE EXCEPTION 'first failure %',v; END IF;
 FOR i IN 1..2 LOOP
  RESET ROLE; UPDATE public.gm_r58_queue SET next_due_at=clock_timestamp()-interval '1 second' WHERE id=q; SET ROLE service_role;
  PERFORM public.gm_r58_tick(50);
 END LOOP;
 IF (SELECT status||'/'||attempts FROM public.gm_r58_queue WHERE id=q)<>'failed/3' OR (SELECT count(*) FROM public.gm_r58_runs WHERE queue_id=q AND status='failed')<>3 THEN RAISE EXCEPTION 'retries'; END IF;
 f:=public.gm_r58_platform_failures(op);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(f->'failures') e WHERE e->>'rule_name'='נפילה' AND e->>'state'='XX000' AND e->>'message'='R58 QA injected outage') THEN RAISE EXCEPTION 'platform view %',f; END IF;
 BEGIN PERFORM public.gm_r58_platform_failures(o); RAISE EXCEPTION 'owner read platform failures'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- the owner's view shows the code, never the server message
 v:=public.gm_r58_automations(o,c);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v->'runs') e WHERE e->>'rule_name'='נפילה' AND e->>'code'='ACTION_FAILED') OR v::text LIKE '%injected outage%' THEN RAISE EXCEPTION 'owner view leaks'; END IF;
 IF v->'capabilities'->>'external_send'<>'false' OR jsonb_array_length(v->'rules')<9 THEN RAISE EXCEPTION 'automations view %',v->'capabilities'; END IF;
 -- pause cancels due items; archive hides the rule
 PERFORM public.gm_r58_rule_save(o,c,'pause',jsonb_build_object('id',pg_temp.v('rule_wa'),'version',1));
 IF EXISTS(SELECT 1 FROM public.gm_r58_queue WHERE rule_id=pg_temp.v('rule_wa') AND status='due') THEN RAISE EXCEPTION 'pause'; END IF;
 PERFORM public.gm_r58_rule_save(o,c,'archive',jsonb_build_object('id',pg_temp.v('rule_wa'),'version',2));
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.gm_r58_automations(o,c)->'rules') e WHERE e->>'id'=pg_temp.v('rule_wa')::text) THEN RAISE EXCEPTION 'archive'; END IF;
END $$;
RESET ROLE;
DROP TRIGGER r58_qa_boom ON public.gm_campaign_story;

-- ---------------------------------------------------------------- 9. Israel time: weekly rule across DST and day boundary
DO $$ BEGIN
 -- Friday 2026-12-11 10:00 UTC -> next Sunday 09:00 Jerusalem (winter, UTC+2) = 07:00 UTC
 IF public.gm_r58_next_weekly('Asia/Jerusalem',ARRAY[0],'09:00','2026-12-11 10:00+00')<>'2026-12-13 07:00+00' THEN RAISE EXCEPTION 'winter'; END IF;
 -- summer (UTC+3): Sunday 2026-07-05 09:00 Jerusalem = 06:00 UTC
 IF public.gm_r58_next_weekly('Asia/Jerusalem',ARRAY[0],'09:00','2026-07-03 10:00+00')<>'2026-07-05 06:00+00' THEN RAISE EXCEPTION 'summer'; END IF;
 -- 23:30 UTC Saturday is already Sunday 01:30 in Jerusalem: Sunday 00:15 has passed, next is the following Sunday
 IF public.gm_r58_next_weekly('Asia/Jerusalem',ARRAY[0],'00:15','2026-12-12 23:30+00')<>'2026-12-19 22:15+00' THEN RAISE EXCEPTION 'day boundary'; END IF;
END $$;

-- ---------------------------------------------------------------- 10. organization view, shared goal, two-step transfer
SET ROLE service_role;
DO $$ DECLARE o uuid:='c5800000-0000-4000-8000-000000000001'; x uuid:='c5800000-0000-4000-8000-000000000002'; h uuid:='c5800000-0000-4000-8000-000000000005';
 c uuid:=pg_temp.v('c'); c2 uuid; cx uuid; ov jsonb; a jsonb; g jsonb; tk text:=repeat('d',64); res jsonb;
BEGIN
 c2:=public.gm_create_campaign_s39(o,'{"name":"R58 Second","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"S1","points":1,"repeat":"unlimited"}]}');
 cx:=public.gm_create_campaign_s39(x,'{"name":"R58 Other","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"X1","points":1,"repeat":"unlimited"}]}');
 ov:=public.gm_r58_org_overview(o); a:=public.gm_r58_analytics(o,c,31);
 IF jsonb_array_length(ov->'campaigns')<>2 OR (SELECT e->'totals' FROM jsonb_array_elements(ov->'campaigns') e WHERE e->>'id'=c::text) IS DISTINCT FROM a->'totals'
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(ov->'campaigns') e WHERE e->>'id'=cx::text) THEN RAISE EXCEPTION 'org view %',ov; END IF;
 g:=public.gm_r58_org_goal(o,'save',jsonb_build_object('name','יעד משותף','unit',(SELECT goal_unit FROM public.campaigns WHERE id=c),'amount',100,'campaign_ids',jsonb_build_array(c,c2)));
 ov:=public.gm_r58_org_overview(o);
 IF (SELECT sum((p->>'amount')::numeric) FROM jsonb_array_elements(ov->'goals'->0->'parts') p)<>(a->'goal'->>'progress')::numeric THEN RAISE EXCEPTION 'shared goal %',ov->'goals'; END IF;
 BEGIN PERFORM public.gm_r58_org_goal(o,'save',jsonb_build_object('name','גניבה','unit','x','amount',1,'campaign_ids',jsonb_build_array(cx))); RAISE EXCEPTION 'foreign campaign in goal'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 -- transfer: the free campaign cannot move; the second one can, in two steps, only to the verified e-mail
 BEGIN PERFORM public.gm_r58_transfer(o,'start',jsonb_build_object('campaign_id',c,'email','r58heir@example.invalid','token_hash',repeat('e',64),'confirm_name','R58 QA')); RAISE EXCEPTION 'free moved'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r58_transfer(o,'start',jsonb_build_object('campaign_id',c2,'email','r58heir@example.invalid','token_hash',tk,'confirm_name','wrong')); RAISE EXCEPTION 'no confirmation'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_r58_transfer(x,'start',jsonb_build_object('campaign_id',c2,'email','r58other@example.invalid','token_hash',tk,'confirm_name','R58 Second')); RAISE EXCEPTION 'stranger started'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 res:=public.gm_r58_transfer(o,'start',jsonb_build_object('campaign_id',c2,'email','R58Heir@example.invalid','token_hash',tk,'confirm_name','R58 Second'));
 IF (public.gm_r58_transfer(h,'incoming','{}')->'incoming'->0->>'campaign_name')<>'R58 Second' THEN RAISE EXCEPTION 'incoming'; END IF;
 BEGIN PERFORM public.gm_r58_transfer(x,'accept',jsonb_build_object('token_hash',tk)); RAISE EXCEPTION 'wrong person accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 res:=public.gm_r58_transfer(h,'accept',jsonb_build_object('token_hash',tk));
 IF res->>'accepted'<>'true' OR public.gm_s42_owner(o,c2) OR NOT public.gm_s42_owner(h,c2) THEN RAISE EXCEPTION 'transfer %',res; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c2 AND action IN ('campaign.transfer.started','campaign.transfer.accepted','campaign.transfer.received'))<>3 THEN RAISE EXCEPTION 'transfer audit'; END IF;
 BEGIN PERFORM public.gm_r58_transfer(h,'accept',jsonb_build_object('token_hash',tk)); RAISE EXCEPTION 'accepted twice'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF jsonb_array_length(public.gm_r58_org_overview(o)->'campaigns')<>1 THEN RAISE EXCEPTION 'old owner still lists it'; END IF;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------- 11. privileges and no external sending
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'gm\_r58\_%' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'exposed function'; END IF;
 IF has_table_privilege('authenticated','public.gm_r58_rules','SELECT') OR has_table_privilege('anon','public.gm_r58_drafts','SELECT') THEN RAISE EXCEPTION 'exposed table'; END IF;
 IF has_function_privilege('service_role','public.gm_r58_process(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'internal function is API'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.proname LIKE 'gm\_r58\_%' AND p.prosrc ~* '(net\.http_|http_post|http_get|pg_net|dblink)') THEN RAISE EXCEPTION 'external call'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r58_rules WHERE action_kind LIKE 'send%') THEN RAISE EXCEPTION 'send action'; END IF;
END $$;
SELECT 'R58_DB_QA_PASS';
ROLLBACK;
