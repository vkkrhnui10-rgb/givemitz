-- DISPOSABLE PG ONLY, after all base migrations and candidates through R48. Rolled back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c4800000-0000-4000-8000-000000000001','r48owner@example.invalid',now()),('c4800000-0000-4000-8000-000000000002','r48other@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c4800000-0000-4000-8000-000000000001'; x uuid:='c4800000-0000-4000-8000-000000000002'; c uuid; run uuid; p1 uuid; p2 uuid; r jsonb;
 t1 text:=repeat('a',64); t2 text:=repeat('c',64);
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R48 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","goal":{"label":"מעשים","target":500},"tasks":[{"kind":"custom","title":"QA task","points":5,"repeat":"unlimited"}]}');
 r:=public.gm_admin_campaign_record(o,c);
 IF r->'personal_goal_enabled'<>'true'::jsonb THEN RAISE EXCEPTION 'owner record missing personal_goal_enabled: %', r; END IF;
 -- organizer switch: no-op, real change, foreign owner
 r:=public.gm_set_campaign_personal_goal(o,c,true); IF r->>'changed'<>'false' THEN RAISE EXCEPTION 'no-op wrote'; END IF;
 BEGIN PERFORM public.gm_set_campaign_personal_goal(x,c,false); RAISE EXCEPTION 'foreign owner wrote'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 run:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p1:=public.gm_enroll_with_recovery(c,run,'QA A',NULL,t1,repeat('b',64));
 p2:=public.gm_enroll_with_recovery(c,run,'QA B',NULL,t2,repeat('d',64));
 r:=public.gm_participant_progress(run,p1,t1);
 IF r->'goal'<>'null'::jsonb OR r->'goal_enabled'<>'true'::jsonb THEN RAISE EXCEPTION 'default progress: %', r; END IF;
 -- participant sets, reads back, no-op, changes, invalid, wrong credential, other profile
 r:=public.gm_set_personal_goal(run,p1,t1,50); IF r->>'changed'<>'true' OR (r->>'goal')::int<>50 THEN RAISE EXCEPTION 'set: %', r; END IF;
 IF (public.gm_participant_progress(run,p1,t1)->>'goal')::int<>50 THEN RAISE EXCEPTION 'readback'; END IF;
 IF public.gm_participant_progress(run,p2,t2)->'goal'<>'null'::jsonb THEN RAISE EXCEPTION 'goal leaked to another profile'; END IF;
 r:=public.gm_set_personal_goal(run,p1,t1,50); IF r->>'changed'<>'false' THEN RAISE EXCEPTION 'no-op goal wrote'; END IF;
 r:=public.gm_set_personal_goal(run,p1,t1,120); IF (public.gm_participant_progress(run,p1,t1)->>'goal')::int<>120 THEN RAISE EXCEPTION 'update'; END IF;
 BEGIN PERFORM public.gm_set_personal_goal(run,p1,t1,0); RAISE EXCEPTION 'zero accepted'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_set_personal_goal(run,p1,t1,1000001); RAISE EXCEPTION 'huge accepted'; EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 BEGIN PERFORM public.gm_set_personal_goal(run,p1,t2,10); RAISE EXCEPTION 'wrong credential wrote'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_set_personal_goal(run,p2,t1,10); RAISE EXCEPTION 'cross profile wrote'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- the goal is private: not in the public snapshot, not in the owner record
 r:=public.gm_public_snapshot_payload_v2(c);
 IF r->'campaign'->'personal_goal_enabled'<>'true'::jsonb THEN RAISE EXCEPTION 'snapshot flag missing'; END IF;
 IF r::text LIKE '%120%' AND r::text LIKE '%"goal": 120%' THEN RAISE EXCEPTION 'goal leaked to snapshot'; END IF;
 -- D9: key-independent check. Apart from the campaign's own public goal ($.campaign.goal), no goal-like key
 -- anywhere, and the private target value appears nowhere.
 IF jsonb_path_exists(r #- '{campaign,goal}','strict $.**.goal') OR jsonb_path_exists(r,'strict $.**.target') OR jsonb_path_exists(r,'strict $.**.personal_goal')
  THEN RAISE EXCEPTION 'goal key leaked to snapshot'; END IF;
 IF jsonb_path_exists(r #- '{campaign,goal}','$.** ? (@ == 120 || @ == "120")') THEN RAISE EXCEPTION 'goal value leaked to snapshot'; END IF;
 IF public.gm_admin_campaign_record(o,c)::text LIKE '%gm_personal_goals%' THEN RAISE EXCEPTION 'owner record leak'; END IF;
 -- organizer turns it off: card disappears, new goals refused, removing still allowed, stored goal kept
 r:=public.gm_set_campaign_personal_goal(o,c,false); IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'switch off'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='campaign.personal_goal.updated')<>1 THEN RAISE EXCEPTION 'audit count'; END IF;
 r:=public.gm_participant_progress(run,p1,t1);
 IF r->'goal_enabled'<>'false'::jsonb OR r->'goal'<>'null'::jsonb THEN RAISE EXCEPTION 'off still shows goal: %', r; END IF;
 IF public.gm_public_snapshot_payload_v2(c)->'campaign'->'personal_goal_enabled'<>'false'::jsonb THEN RAISE EXCEPTION 'snapshot flag not off'; END IF;
 BEGIN PERFORM public.gm_set_personal_goal(run,p2,t2,10); RAISE EXCEPTION 'off accepted a goal'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT target FROM public.gm_personal_goals WHERE run_id=run AND profile_id=p1)<>120 THEN RAISE EXCEPTION 'stored goal deleted by switch'; END IF;
 PERFORM public.gm_set_campaign_personal_goal(o,c,true);
 IF (public.gm_participant_progress(run,p1,t1)->>'goal')::int<>120 THEN RAISE EXCEPTION 'goal not back after switch on'; END IF;
 r:=public.gm_set_personal_goal(run,p1,t1,NULL); IF r->'goal'<>'null'::jsonb OR public.gm_participant_progress(run,p1,t1)->'goal'<>'null'::jsonb THEN RAISE EXCEPTION 'remove'; END IF;
 IF has_function_privilege('anon','public.gm_set_personal_goal(uuid,uuid,text,integer)','EXECUTE') OR has_function_privilege('authenticated','public.gm_set_campaign_personal_goal(uuid,uuid,boolean)','EXECUTE')
  OR has_table_privilege('anon','public.gm_personal_goals','SELECT') OR has_table_privilege('authenticated','public.gm_personal_goals','INSERT') THEN RAISE EXCEPTION 'exposed'; END IF;
 UPDATE public.campaigns SET status='ENDED' WHERE id=c;
 BEGIN PERFORM public.gm_set_campaign_personal_goal(o,c,false); RAISE EXCEPTION 'ended campaign changed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_set_personal_goal(run,p2,t2,10); RAISE EXCEPTION 'ended campaign accepted a goal'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
