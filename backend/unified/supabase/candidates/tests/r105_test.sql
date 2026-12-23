-- Behaviour test for R105 (security hardening). Run after the full chain. Each numbered part: the hole is closed AND normal use works. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) SELECT ('00000000-0000-4000-8000-00000105a0a'||n)::uuid,'u'||n||'@r105.test',now() FROM generate_series(1,9) n;
CREATE TEMP TABLE k105(n text PRIMARY KEY,v text); GRANT ALL ON k105 TO service_role;
CREATE FUNCTION pg_temp.g(t text) RETURNS uuid LANGUAGE sql AS 'SELECT v::uuid FROM k105 WHERE n=t';
CREATE FUNCTION pg_temp.h(t text) RETURNS text LANGUAGE sql AS $$SELECT encode(extensions.digest(convert_to('r105:'||t,'UTF8'),'sha256'),'hex')$$;
-- runs a statement that must be refused with this SQLSTATE
CREATE FUNCTION pg_temp.refused(q text,st text,what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=st THEN RETURN; END IF; RAISE EXCEPTION 'R105 %: % %',what,SQLSTATE,SQLERRM; END;
 RAISE EXCEPTION 'R105 %: allowed',what USING errcode='P0099';
END $$;
INSERT INTO k105 SELECT x,'00000000-0000-4000-8000-00000105a0a'||n FROM unnest(ARRAY['owner','mgrA','viewer','buyer','late','teacher','full','readmgr','guideB']) WITH ORDINALITY t(x,n);
SET LOCAL ROLE service_role;
INSERT INTO k105 SELECT 'c',public.gm_create_campaign_s39(pg_temp.g('owner'),'{"name":"R105 camp","org_kind":"school","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"good-deed","title":"Good deed","points":10,"repeat":"unlimited","approval":"AUTO"}]}');
INSERT INTO k105 SELECT name,id FROM public.campaign_groups WHERE campaign_id=pg_temp.g('c');
INSERT INTO k105 SELECT 'm',id FROM public.missions WHERE campaign_id=pg_temp.g('c');
INSERT INTO k105 SELECT 'box',public.gm_r56_box_save(pg_temp.g('owner'),pg_temp.g('c'),NULL,NULL,'{"design":"gift","title":"goal","rewards":[{"kind":"points","amount":500}],"trigger":{"kind":"personal_goal"}}')->'box'->>'id';
INSERT INTO k105 SELECT 'r',public.gm_activate_free(pg_temp.g('owner'),pg_temp.g('c'))->>'run_id';
INSERT INTO k105 SELECT 'p'||n,public.gm_enroll_with_recovery(pg_temp.g('c'),pg_temp.g('r'),'Student '||n,pg_temp.g(CASE WHEN n<=3 THEN 'A' ELSE 'B' END),pg_temp.h('t'||n),pg_temp.h('rec'||n)) FROM generate_series(1,6) n;
RESET ROLE;
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
 (pg_temp.g('c'),pg_temp.g('mgrA'),'manager',pg_temp.g('A'),ARRAY['read','review']),(pg_temp.g('c'),pg_temp.g('viewer'),'viewer',NULL,ARRAY['read']),
 (pg_temp.g('c'),pg_temp.g('teacher'),'guide',pg_temp.g('A'),ARRAY['read','review']),(pg_temp.g('c'),pg_temp.g('full'),'manager',NULL,ARRAY['coach','read','review','studio']), -- what the app sends for "manager"
 (pg_temp.g('c'),pg_temp.g('readmgr'),'manager',NULL,ARRAY['read']),(pg_temp.g('c'),pg_temp.g('guideB'),'guide',pg_temp.g('B'),ARRAY['read','review']);
INSERT INTO public.gm_r63_teachers(campaign_id,user_id,can_mark,can_bonus,created_by) VALUES(pg_temp.g('c'),pg_temp.g('teacher'),true,true,pg_temp.g('owner'));
SET LOCAL ROLE service_role;

-- 1. one report = one step
DO $t$ DECLARE c uuid:=pg_temp.g('c'); r uuid:=pg_temp.g('r'); m uuid:=pg_temp.g('m'); p uuid:=pg_temp.g('p1'); q uuid:=gen_random_uuid(); a uuid; b uuid; BEGIN
 PERFORM pg_temp.refused(format('SELECT public.gm_submit(%L,%L,%L,%L,%L,gen_random_uuid(),%s,%L)',c,r,m,p,pg_temp.h('t1'),x,jsonb_build_object('quantity',x)),'22023','forged quantity '||x) FROM unnest(ARRAY[2,5000,1.01]) x;
 IF EXISTS(SELECT 1 FROM public.submissions WHERE profile_id=p) THEN RAISE EXCEPTION 'R105 forged report stored'; END IF;
 a:=public.gm_submit(c,r,m,p,pg_temp.h('t1'),q,1,'{"quantity":1}'); b:=public.gm_submit(c,r,m,p,pg_temp.h('t1'),q,1,'{"quantity":1}');
 IF a IS NULL OR a<>b OR (SELECT sum(amount) FROM public.score_ledger WHERE profile_id=p)<>10 THEN RAISE EXCEPTION 'R105 normal report'; END IF;
END $t$;
-- a report stored before R105 with a larger quantity still answers its retry
RESET ROLE;
INSERT INTO public.submissions(campaign_id,run_id,mission_id,profile_id,client_request_id,answers,quantity,rules_snapshot)
 SELECT campaign_id,run_id,mission_id,profile_id,'00000000-0000-4000-8000-00000105b001','{"quantity":3}',3,rules_snapshot FROM public.submissions WHERE profile_id=pg_temp.g('p1') LIMIT 1;
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF public.gm_submit(pg_temp.g('c'),pg_temp.g('r'),pg_temp.g('m'),pg_temp.g('p1'),pg_temp.h('t1'),'00000000-0000-4000-8000-00000105b001',3,'{"quantity":3}') IS NULL THEN RAISE EXCEPTION 'R105 old receipt'; END IF;
END $t$;

-- 3. participants list
DO $t$ DECLARE c uuid:=pg_temp.g('c'); j jsonb; BEGIN
 PERFORM pg_temp.refused(format('SELECT public.gm_r58_participants(%L,%L,%L)',pg_temp.g(x),c,'{}'),'42501',x||' reads names') FROM unnest(ARRAY['viewer','readmgr']) x;
 IF public.gm_r58_analytics(pg_temp.g('viewer'),c,31) IS NULL THEN RAISE EXCEPTION 'R105 viewer analytics'; END IF;
 IF (public.gm_r58_participants(pg_temp.g('owner'),c,'{}')->>'total')::int<>6 OR (public.gm_r58_participants(pg_temp.g('full'),c,'{}')->>'total')::int<>6 THEN RAISE EXCEPTION 'R105 list for owner/manager'; END IF;
 j:=public.gm_r58_participants(pg_temp.g('teacher'),c,'{}');
 IF (j->>'total')::int<>3 OR j::text LIKE '%Student 4%' THEN RAISE EXCEPTION 'R105 teacher list %',j; END IF;
END $t$;

-- 4. co-manager = whole campaign + review
DO $t$ DECLARE c uuid:=pg_temp.g('c'); r uuid:=pg_temp.g('r'); u text; w text:='{"enabled":true,"slices":[{"label":"a","points":5},{"label":"b","points":10}]}'; z uuid; j jsonb; BEGIN
 z:=(public.gm_r72_quiz_save(pg_temp.g('owner'),c,'{"title":"Quiz","settings":{"scoring":"speed"},"questions":[{"id":"q1","kind":"single","text":"2+2?","options":[{"id":"o1","text":"4"},{"id":"o2","text":"5"}],"correct":["o1"],"points":"standard","timeSec":20}]}')->>'id')::uuid;
 FOREACH u IN ARRAY ARRAY['mgrA','readmgr','viewer','teacher'] LOOP
  PERFORM pg_temp.refused(format('SELECT public.gm_r74_save(%L,%L,%L)',pg_temp.g(u),c,w),'42501',u||' saves the wheel');
  PERFORM pg_temp.refused(format('SELECT public.gm_r74_get(%L,%L)',pg_temp.g(u),c),'42501',u||' reads the wheel');
  PERFORM pg_temp.refused(format('SELECT public.gm_r73_save(%L,%L,%L)',pg_temp.g(u),c,'{"enabled":true,"mode":"site"}'),'42501',u||' saves tehillim');
  PERFORM pg_temp.refused(format('SELECT public.gm_r72_quiz_list(%L,%L)',pg_temp.g(u),c),'42501',u||' reads the answer key');
  PERFORM pg_temp.refused(format('SELECT public.gm_r72_run_start(%L,%L,%L,1,false,%L,%L,%L)',pg_temp.g(u),c,z,'[]','{}','{}'),'42501',u||' hosts');
  PERFORM pg_temp.refused(format('SELECT public.gm_r78_grant(%L,%L,%L,%L,5,%L,gen_random_uuid())',pg_temp.g(u),c,r,pg_temp.g('p4'),'x'),'42501',u||' gives tickets freely');
 END LOOP;
 FOREACH u IN ARRAY ARRAY['owner','full'] LOOP
  IF public.gm_r74_save(pg_temp.g(u),c,w::jsonb)->>'enabled'<>'true' OR public.gm_r74_get(pg_temp.g(u),c) IS NULL OR public.gm_r73_save(pg_temp.g(u),c,'{"enabled":true,"mode":"site"}') IS NULL
   OR public.gm_r72_quiz_list(pg_temp.g(u),c)::text NOT LIKE '%correct%' OR public.gm_r78_grant(pg_temp.g(u),c,r,pg_temp.g('p4'),5,'x',gen_random_uuid())->>'grant_id' IS NULL THEN RAISE EXCEPTION 'R105 % lost a normal power',u; END IF;
 END LOOP;
 RESET ROLE; -- (the helper is called only by definer functions)
 -- the owner turns staff tickets on: a manager of class A and a guide of B give inside their own class only, five at most
 IF public.gm_r80_staff_group(pg_temp.g('mgrA'),c) IS DISTINCT FROM pg_temp.g('A') OR public.gm_r80_staff_group(pg_temp.g('guideB'),c) IS DISTINCT FROM pg_temp.g('B')
  OR public.gm_r80_staff_group(pg_temp.g('readmgr'),c) IS NOT NULL OR public.gm_r80_staff_group(pg_temp.g('viewer'),c) IS NOT NULL THEN RAISE EXCEPTION 'R105 staff group'; END IF;
END $t$;
RESET ROLE; INSERT INTO public.gm_r80_staff_tickets(campaign_id,enabled,updated_by) VALUES(pg_temp.g('c'),true,pg_temp.g('owner')) ON CONFLICT(campaign_id) DO UPDATE SET enabled=true; SET LOCAL ROLE service_role;
DO $t$ DECLARE c uuid:=pg_temp.g('c'); r uuid:=pg_temp.g('r'); BEGIN
 IF public.gm_r80_staff_grant(pg_temp.g('mgrA'),c,r,pg_temp.g('p1'),5,'x',gen_random_uuid())->>'given_today'<>'5' THEN RAISE EXCEPTION 'R105 class manager grant'; END IF;
 -- as service_role, like the Edge: before R105 every guide was refused here (gm_r63_teachers is closed to that role)
 IF public.gm_r80_staff_grant(pg_temp.g('guideB'),c,r,pg_temp.g('p4'),2,'x',gen_random_uuid())->>'given_today'<>'2' THEN RAISE EXCEPTION 'R105 guide grant'; END IF;
 PERFORM pg_temp.refused(format('SELECT public.gm_r80_staff_grant(%L,%L,%L,%L,1,%L,gen_random_uuid())',pg_temp.g('mgrA'),c,r,pg_temp.g('p4'),'x'),'42501','class manager gives outside the class');
END $t$;

-- 7. personal goal
DO $t$ DECLARE c uuid:=pg_temp.g('c'); r uuid:=pg_temp.g('r'); m uuid:=pg_temp.g('m'); n integer; boxes integer; BEGIN
 -- p2: a goal of 1 point, then 5 reports: no box (below the first level)
 PERFORM public.gm_set_personal_goal(r,pg_temp.g('p2'),pg_temp.h('t2'),1);
 FOR n IN 1..6 LOOP PERFORM public.gm_submit(c,r,m,pg_temp.g('p2'),pg_temp.h('t2'),gen_random_uuid(),1,'{"quantity":1}'); END LOOP;
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.g('p2') AND box_id=pg_temp.g('box')) THEN RAISE EXCEPTION 'R105 goal of 1 opened a box'; END IF;
 -- p2 has 60: lowering the goal to 50 or setting it to 60 (already earned) does not count, also after removing it first
 PERFORM public.gm_set_personal_goal(r,pg_temp.g('p2'),pg_temp.h('t2'),50); PERFORM public.gm_submit(c,r,m,pg_temp.g('p2'),pg_temp.h('t2'),gen_random_uuid(),1,'{"quantity":1}');
 PERFORM public.gm_set_personal_goal(r,pg_temp.g('p2'),pg_temp.h('t2'),NULL); PERFORM public.gm_set_personal_goal(r,pg_temp.g('p2'),pg_temp.h('t2'),70);
 PERFORM public.gm_submit(c,r,m,pg_temp.g('p2'),pg_temp.h('t2'),gen_random_uuid(),1,'{"quantity":1}');
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.g('p2') AND box_id=pg_temp.g('box')) THEN RAISE EXCEPTION 'R105 goal already earned opened a box'; END IF;
 -- a real goal: 100 set at 80, reached with two more reports
 PERFORM public.gm_set_personal_goal(r,pg_temp.g('p2'),pg_temp.h('t2'),100);
 PERFORM public.gm_submit(c,r,m,pg_temp.g('p2'),pg_temp.h('t2'),gen_random_uuid(),1,'{"quantity":1}');
 SELECT count(*) INTO boxes FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.g('p2') AND box_id=pg_temp.g('box');
 PERFORM public.gm_submit(c,r,m,pg_temp.g('p2'),pg_temp.h('t2'),gen_random_uuid(),1,'{"quantity":1}');
 IF boxes<>0 OR (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=pg_temp.g('p2') AND box_id=pg_temp.g('box'))<>1 THEN RAISE EXCEPTION 'R105 real goal'; END IF;
END $t$;

-- 8. cards of a teacher who left
DO $t$ DECLARE c uuid:=pg_temp.g('c'); tch uuid:=pg_temp.g('teacher'); o uuid:=pg_temp.g('owner'); BEGIN
 PERFORM public.gm_r63_admin(tch,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',pg_temp.g('p1'),'hash',pg_temp.h('card1')),jsonb_build_object('profile_id',pg_temp.g('p2'),'hash',pg_temp.h('card2')))));
 PERFORM public.gm_r63_admin(o,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',pg_temp.g('p5'),'hash',pg_temp.h('card5')))));
 -- normal use: student 1 enters with the card
 IF public.gm_recover_profile(c,pg_temp.g('p1'),pg_temp.h('card1'),pg_temp.h('n1'),pg_temp.h('nr1'))->>'profile_id'<>pg_temp.g('p1')::text THEN RAISE EXCEPTION 'R105 card'; END IF;
 PERFORM public.gm_s42_team(o,'revoke',c,jsonb_build_object('user_id',tch));
 PERFORM pg_temp.refused(format('SELECT public.gm_recover_profile(%L,%L,%L,%L,%L)',c,pg_temp.g('p2'),pg_temp.h('card2'),pg_temp.h('x2'),pg_temp.h('xr2')),'42501','card of a removed teacher');
 PERFORM pg_temp.refused(format('SELECT public.gm_recover_profile(%L,%L,%L,%L,%L)',c,pg_temp.g('p1'),pg_temp.h('card1'),pg_temp.h('n1'),pg_temp.h('nr1')),'42501','replay of a used card');
 -- student 1 stays in and keeps the own recovery key; the owner's card still works; student 2 was never logged out
 IF public.gm_participant_progress(pg_temp.g('r'),pg_temp.g('p1'),pg_temp.h('n1')) IS NULL OR public.gm_participant_progress(pg_temp.g('r'),pg_temp.g('p2'),pg_temp.h('t2')) IS NULL
  OR public.gm_recover_profile(c,pg_temp.g('p1'),pg_temp.h('nr1'),pg_temp.h('n1b'),pg_temp.h('nr1b')) IS NULL
  OR public.gm_recover_profile(c,pg_temp.g('p5'),pg_temp.h('card5'),pg_temp.h('n5'),pg_temp.h('nr5')) IS NULL THEN RAISE EXCEPTION 'R105 students after removal'; END IF;
END $t$;
RESET ROLE;
DO $t$ DECLARE c uuid:=pg_temp.g('c'); tch uuid:=pg_temp.g('teacher'); step integer; BEGIN
 FOR step IN 1..4 LOOP -- moved to another class, a permission lost, teacher-remove, and a change that takes nothing away
  UPDATE public.gm_campaign_staff SET active=true,group_id=pg_temp.g('A'),permissions=ARRAY['read','review'] WHERE campaign_id=c AND user_id=tch;
  INSERT INTO public.gm_r63_teachers(campaign_id,user_id,can_mark,can_bonus,created_by) VALUES(c,tch,true,true,pg_temp.g('owner')) ON CONFLICT DO NOTHING;
  PERFORM public.gm_r63_admin(tch,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',pg_temp.g('p3'),'hash',pg_temp.h('card3'||step)))));
  IF step=1 THEN UPDATE public.gm_campaign_staff SET group_id=pg_temp.g('B') WHERE campaign_id=c AND user_id=tch;
  ELSIF step=2 THEN UPDATE public.gm_campaign_staff SET permissions=ARRAY['read'] WHERE campaign_id=c AND user_id=tch;
  ELSIF step=3 THEN PERFORM public.gm_r63_admin(pg_temp.g('owner'),c,'teacher-remove',jsonb_build_object('user_id',tch));
  ELSE UPDATE public.gm_campaign_staff SET permissions=ARRAY['review','read'] WHERE campaign_id=c AND user_id=tch; END IF;
  IF EXISTS(SELECT 1 FROM public.gm_profile_recovery WHERE profile_id=pg_temp.g('p3') AND recovery_hash=pg_temp.h('card3'||step))<>(step=4) THEN RAISE EXCEPTION 'R105 card after change %',step; END IF;
 END LOOP;
END $t$;

-- 9. the catch minute: stable within the day, inside the window, not the old public formula, follows the secret
DO $t$ DECLARE a record; b record; n integer; same integer:=0; w integer:=12*60; BEGIN
 SET LOCAL ROLE service_role;
 SELECT * INTO a FROM public.gm_r71_schedule(pg_temp.g('c'),8,20); SELECT * INTO b FROM public.gm_r71_schedule(pg_temp.g('c'),8,20);
 IF a IS DISTINCT FROM b THEN RAISE EXCEPTION 'R105 schedule not stable'; END IF;
 SELECT count(*) INTO n FROM generate_series(1,300) i, LATERAL public.gm_r71_schedule(md5('r105'||i)::uuid,8,20) s WHERE s.opens_<s.starts_ OR s.opens_>=s.ends_;
 IF n<>0 THEN RAISE EXCEPTION 'R105 catch outside the window'; END IF;
 SELECT count(*) INTO same FROM generate_series(1,300) i, LATERAL public.gm_r71_schedule(md5('r105'||i)::uuid,8,20) s
  WHERE s.opens_=s.starts_+make_interval(mins=>(abs(hashtextextended(md5('r105'||i)::uuid::text||s.day_::text,71)) % (w-1))::integer);
 IF same>10 THEN RAISE EXCEPTION 'R105 catch still computable (% of 300)',same; END IF;
 CREATE TEMP TABLE s105 AS SELECT i,s.opens_ FROM generate_series(1,300) i, LATERAL public.gm_r71_schedule(md5('r105'||i)::uuid,8,20) s;
 RESET ROLE; UPDATE public.gm_r105_secret SET secret=extensions.gen_random_bytes(32) WHERE id;
 SELECT count(*) INTO same FROM s105, LATERAL public.gm_r71_schedule(md5('r105'||s105.i)::uuid,8,20) s WHERE s.opens_=s105.opens_;
 IF same>10 THEN RAISE EXCEPTION 'R105 catch ignores the secret'; END IF;
END $t$;

-- 2. transfer: an open staff invitation and unused cards do not survive
SET LOCAL ROLE service_role;
INSERT INTO k105 SELECT 'c2',public.gm_create_campaign_s39(pg_temp.g('owner'),'{"name":"R105 sold","org_kind":"school","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"T","points":10,"repeat":"once"}]}');
RESET ROLE;
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES('00000000-0000-4000-8000-00000105c001',pg_temp.g('c2'),'Kid');
SET LOCAL ROLE service_role;
DO $t$ DECLARE c uuid:=pg_temp.g('c2'); o uuid:=pg_temp.g('owner'); bu uuid:=pg_temp.g('buyer'); inv jsonb; BEGIN
 inv:=jsonb_build_object('email','u5@r105.test','role','manager','group_id',NULL,'permissions','["read","review","participants","missions"]'::jsonb,'token_hash',pg_temp.h('inv'));
 PERFORM public.gm_s42_team(o,'invite',c,inv);
 -- the owner's staff list: open invitations without their token, then (below) the staff
 IF jsonb_array_length(public.gm_s42_team(o,'list',c,'{}')->'invites')<>1 OR public.gm_s42_team(o,'list',c,'{}')->'invites'->0->>'email'<>'u5@r105.test' OR public.gm_s42_team(o,'list',c,'{}')::text LIKE '%token_hash%' THEN RAISE EXCEPTION 'R105 list invites'; END IF;
 PERFORM pg_temp.refused(format('SELECT public.gm_s42_team(%L,%L,%L,%L)',bu,'list',c,'{}'),'42501','stranger reads the staff list');
 PERFORM public.gm_r63_admin(o,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id','00000000-0000-4000-8000-00000105c001','hash',pg_temp.h('cardk')))));
 PERFORM public.gm_r58_transfer(o,'start',jsonb_build_object('campaign_id',c,'email','u4@r105.test','confirm_name','R105 sold','token_hash',pg_temp.h('tr')));
 IF public.gm_r58_transfer(bu,'accept',jsonb_build_object('token_hash',pg_temp.h('tr')))->>'accepted'<>'true' THEN RAISE EXCEPTION 'R105 transfer'; END IF;
 PERFORM pg_temp.refused(format('SELECT public.gm_s42_team(%L,%L,NULL,%L)',pg_temp.g('late'),'accept',jsonb_build_object('token_hash',pg_temp.h('inv'))),'42501','invitation of the previous owner');
 IF EXISTS(SELECT 1 FROM public.gm_campaign_staff WHERE campaign_id=c) OR EXISTS(SELECT 1 FROM public.gm_profile_recovery WHERE recovery_hash=pg_temp.h('cardk')) THEN RAISE EXCEPTION 'R105 access left after transfer'; END IF;
 -- the new owner invites as usual
 PERFORM public.gm_s42_team(bu,'invite',c,inv||jsonb_build_object('token_hash',pg_temp.h('inv2'))); PERFORM public.gm_s42_team(pg_temp.g('late'),'accept',NULL,jsonb_build_object('token_hash',pg_temp.h('inv2')));
 IF NOT EXISTS(SELECT 1 FROM public.gm_campaign_staff WHERE campaign_id=c AND user_id=pg_temp.g('late') AND active) OR public.gm_s42_team(bu,'list',c,'{}')->'staff'->0->>'user_id'<>pg_temp.g('late')::text
  OR public.gm_s42_team(bu,'list',c,'{}')->'invites'<>'[]' THEN RAISE EXCEPTION 'R105 new invitation'; END IF;
END $t$;
RESET ROLE;

-- nothing here is open to the browser
DO $t$ DECLARE bad text; BEGIN
 SELECT string_agg(p.oid::regprocedure::text,', ') INTO bad FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND (p.proname LIKE 'gm\_r105\_%' OR p.proname IN
  ('gm_s42_team','gm_submit','gm_set_personal_goal','gm_r56_evaluate','gm_r58_participants','gm_r58_transfer','gm_r63_admin','gm_r71_schedule','gm_r72_access','gm_r73_save','gm_r74_get','gm_r74_save','gm_r80_staff_group','gm_r80_full_manager'))
  AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR p.proconfig IS NULL);
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'R105 open to browser roles or without search_path: %',bad; END IF;
 SELECT string_agg(t||':'||ro,', ') INTO bad FROM unnest(ARRAY['public.gm_r105_secret','public.gm_r105_card_issues']) t, unnest(ARRAY['anon','authenticated']) ro
  WHERE has_table_privilege(ro,t,'SELECT,INSERT,UPDATE,DELETE') OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass);
 IF bad IS NOT NULL OR has_table_privilege('service_role','public.gm_r105_secret','INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'R105 tables: %',bad; END IF;
 RAISE NOTICE 'R105 PASS';
END $t$;
ROLLBACK;
