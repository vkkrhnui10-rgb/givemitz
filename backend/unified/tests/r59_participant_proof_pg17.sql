-- R59 (mission rules: steps, prerequisites, group and shared challenges; photo-proof retention).
-- DISPOSABLE PG ONLY, after all base migrations and candidates through R59. Rolled back. One run row is moved in time
-- (ends_at) inside this transaction only, to exercise the retention window.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5900000-0000-4000-8000-000000000001','r59owner@example.invalid',now()),
 ('c5900000-0000-4000-8000-000000000002','r59stranger@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5900000-0000-4000-8000-000000000001'; xs uuid:='c5900000-0000-4000-8000-000000000002';
 c uuid; r uuid; ga uuid; gb uuid; ma uuid; mb uuid; ms uuid; mg uuid; mh uuid; mq uuid; mp uuid; mo uuid;
 p1 uuid; p2 uuid; p3 uuid; p4 uuid; s uuid; s2 uuid; j jsonb; v int; n int; e uuid; req uuid;
 t1 text:=repeat('1',64); t2 text:=repeat('2',64); t3 text:=repeat('3',64); t4 text:=repeat('4',64); h text:=repeat('a',64);
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R59 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Intro","points":5,"repeat":"once"},{"kind":"custom","title":"After intro","points":7,"repeat":"unlimited"},{"kind":"custom","title":"Steps","points":4,"repeat":"unlimited"},{"kind":"custom","title":"Group","points":3,"repeat":"unlimited"},{"kind":"custom","title":"Shared","points":2,"repeat":"unlimited"},{"kind":"quiz","title":"Quiz","points":6,"repeat":"once"},{"kind":"custom","title":"Photo","points":1,"repeat":"unlimited"},{"kind":"custom","title":"Once","points":1,"repeat":"once"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 SELECT id INTO ma FROM public.missions WHERE campaign_id=c AND title='Intro'; SELECT id INTO mb FROM public.missions WHERE campaign_id=c AND title='After intro';
 SELECT id INTO ms FROM public.missions WHERE campaign_id=c AND title='Steps'; SELECT id INTO mg FROM public.missions WHERE campaign_id=c AND title='Group';
 SELECT id INTO mh FROM public.missions WHERE campaign_id=c AND title='Shared'; SELECT id INTO mq FROM public.missions WHERE campaign_id=c AND title='Quiz';
 SELECT id INTO mp FROM public.missions WHERE campaign_id=c AND title='Photo'; SELECT id INTO mo FROM public.missions WHERE campaign_id=c AND title='Once';
 SELECT version INTO v FROM public.missions WHERE id=mq; PERFORM public.gm_r54_quiz(o,c,'save',mq,v,'["A","B"]'::jsonb,'A');
 SELECT version INTO v FROM public.missions WHERE id=mp; PERFORM public.gm_save_mission_s39(o,c,mp,v,'{"proof_mode":"REQUIRED"}');

 -- rules: owner only; validation; optimistic version; no cycles; quiz and once-only limits
 BEGIN PERFORM public.gm_r59_save_mission_rules(xs,c,mb,0,jsonb_build_object('requires',jsonb_build_array(ma))); RAISE EXCEPTION 'stranger saved' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,'{"kind":"SOLO","steps":11}'); RAISE EXCEPTION 'steps 11' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,'{"kind":"GROUP","steps":1}'); RAISE EXCEPTION 'group without target' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,'{"kind":"SOLO","steps":2.5}'); RAISE EXCEPTION 'fractional steps' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,'{"kind":"SOLO","steps":2,"extra":1}'); RAISE EXCEPTION 'extra key' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,jsonb_build_object('requires',jsonb_build_array(mb))); RAISE EXCEPTION 'self requirement' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,jsonb_build_object('requires',jsonb_build_array(gen_random_uuid()))); RAISE EXCEPTION 'foreign requirement' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mq,0,'{"kind":"SOLO","steps":2}'); RAISE EXCEPTION 'multi-step quiz' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mo,0,'{"kind":"SOLO","steps":2}'); RAISE EXCEPTION 'multi-step once' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 j:=public.gm_r59_save_mission_rules(o,c,mb,0,jsonb_build_object('requires',jsonb_build_array(ma)));
 IF j->>'configured'<>'true' OR (j->>'version')::int<>1 OR j->>'changed'<>'true' OR j->'requires'<>jsonb_build_array(ma) THEN RAISE EXCEPTION 'save: %',j; END IF;
 IF public.gm_r59_save_mission_rules(o,c,mb,1,jsonb_build_object('requires',jsonb_build_array(ma)))->>'changed'<>'false' THEN RAISE EXCEPTION 'no-op changed'; END IF;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,mb,0,jsonb_build_object('requires',jsonb_build_array(ma))); RAISE EXCEPTION 'stale version' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r59_save_mission_rules(o,c,ma,0,jsonb_build_object('requires',jsonb_build_array(mb))); RAISE EXCEPTION 'cycle' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.gm_r59_save_mission_rules(o,c,ms,0,'{"kind":"SOLO","steps":3}');
 PERFORM public.gm_r59_save_mission_rules(o,c,mg,0,'{"kind":"GROUP","target":2}');
 PERFORM public.gm_r59_save_mission_rules(o,c,mh,0,'{"kind":"SHARED","target":2}');
 -- the quiz unlocks only after the shared challenge is complete
 PERFORM public.gm_r59_save_mission_rules(o,c,mq,0,jsonb_build_object('requires',jsonb_build_array(mh)));
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='mission.rules.updated')<>5 THEN RAISE EXCEPTION 'audit count'; END IF;

 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p1:=public.gm_enroll_with_recovery(c,r,'R59 One',ga,t1,repeat('5',64)); p2:=public.gm_enroll_with_recovery(c,r,'R59 Two',ga,t2,repeat('6',64));
 p3:=public.gm_enroll_with_recovery(c,r,'R59 Three',gb,t3,repeat('7',64)); p4:=public.gm_enroll_with_recovery(c,r,'R59 Four',gb,t4,repeat('8',64)); PERFORM public.gm_admin_assign_group(o,c,p4,NULL);

 -- prerequisite: locked until Intro is APPROVED (pending is not enough); the batch path reports it, the canonical path scores it
 BEGIN PERFORM public.gm_submit(c,r,mb,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'locked task accepted' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 j:=public.gm_submit_batch(jsonb_build_array(jsonb_build_object('campaign_id',c,'run_id',r,'mission_id',mb,'profile_id',p1,'credential_hash',t1,'client_request_id',gen_random_uuid(),'quantity',1,'answers','{"quantity":1}'::jsonb)));
 IF j->0->>'status'<>'rejected' OR j->0->>'code'<>'CAMPAIGN_NOT_ACTIVE' THEN RAISE EXCEPTION 'batch lock: %',j; END IF;
 s:=public.gm_submit(c,r,ma,p1,t1,gen_random_uuid(),1,'{"quantity":1}');
 BEGIN PERFORM public.gm_submit(c,r,mb,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'pending unlocked' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 j:=public.gm_r59_participant_missions(r,p1,t1);
 IF (SELECT x->>'unlocked' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=mb::text)<>'false' THEN RAISE EXCEPTION 'progress lock: %',j; END IF;
 PERFORM public.gm_approve(o,s);
 s:=public.gm_submit(c,r,mb,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=s)<>7 THEN RAISE EXCEPTION 'unlocked task score'; END IF;
 j:=public.gm_r59_participant_missions(r,p1,t1);
 IF (SELECT x->>'unlocked' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=mb::text)<>'true' THEN RAISE EXCEPTION 'unlock not reported'; END IF;
 -- another participant is still locked (per person)
 BEGIN PERFORM public.gm_submit(c,r,mb,p2,t2,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'unlock leaked' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;

 -- multi-step: 3 steps (pending ones count against the limit), each approved step scores the task's points once
 req:=gen_random_uuid(); s:=public.gm_submit(c,r,ms,p1,t1,req,1,'{"quantity":1}');
 IF public.gm_submit(c,r,ms,p1,t1,req,1,'{"quantity":1}')<>s THEN RAISE EXCEPTION 'same request id not idempotent'; END IF;
 s2:=public.gm_submit(c,r,ms,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_submit(c,r,ms,p1,t1,gen_random_uuid(),1,'{"quantity":1}');
 BEGIN PERFORM public.gm_submit(c,r,ms,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'fourth step' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2101' THEN NULL; END;
 PERFORM public.gm_reject_submission(o,s2,'not this one');
 s2:=public.gm_submit(c,r,ms,p1,t1,gen_random_uuid(),1,'{"quantity":1}');
 PERFORM public.gm_approve(o,s); PERFORM public.gm_approve(o,s2);
 IF (SELECT sum(l.amount) FROM public.score_ledger l JOIN public.submissions x ON x.id=l.submission_id WHERE x.mission_id=ms AND x.profile_id=p1)<>8 THEN RAISE EXCEPTION 'step scoring'; END IF;
 j:=public.gm_r59_participant_missions(r,p1,t1);
 IF (SELECT (x->>'done')::int*10+(x->>'pending')::int FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=ms::text)<>21
  OR (SELECT x->>'complete' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=ms::text)<>'false' THEN RAISE EXCEPTION 'steps progress: %',j; END IF;

 -- group challenge: group A completes at 2 approved, then closes for A only; B stays open; no group = locked
 s:=public.gm_submit(c,r,mg,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 s:=public.gm_submit(c,r,mg,p2,t2,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 BEGIN PERFORM public.gm_submit(c,r,mg,p2,t2,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'group over target' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2101' THEN NULL; END;
 s:=public.gm_submit(c,r,mg,p3,t3,gen_random_uuid(),1,'{"quantity":1}');
 BEGIN PERFORM public.gm_submit(c,r,mg,p4,t4,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'no-group allowed' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 j:=public.gm_r59_participant_missions(r,p2,t2);
 IF (SELECT x->>'group_done' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=mg::text)<>'2' OR (SELECT x->>'complete' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=mg::text)<>'true' THEN RAISE EXCEPTION 'group progress: %',j; END IF;
 j:=public.gm_r59_participant_missions(r,p3,t3);
 IF (SELECT x->>'group_done' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=mg::text)<>'0' OR j::text LIKE '%R59 One%' THEN RAISE EXCEPTION 'group B progress / leak: %',j; END IF;
 j:=public.gm_r59_admin_mission_rules(o,c);
 IF (SELECT x->'groups' FROM jsonb_array_elements(j->'rules') x WHERE x->>'mission_id'=mg::text)<>jsonb_build_array(jsonb_build_object('group_id',least(ga,gb),'done',CASE WHEN least(ga,gb)=ga THEN 2 ELSE 0 END),jsonb_build_object('group_id',greatest(ga,gb),'done',CASE WHEN greatest(ga,gb)=ga THEN 2 ELSE 0 END))
  OR (j->'policy'->>'retention_days_after_end')::int<>30 THEN RAISE EXCEPTION 'admin read: %',j; END IF;
 BEGIN PERFORM public.gm_r59_admin_mission_rules(xs,c); RAISE EXCEPTION 'stranger read' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r59_participant_missions(r,p1,t2); RAISE EXCEPTION 'wrong credential' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- shared challenge and an unlock that depends on it (the quiz)
 BEGIN PERFORM public.gm_r54_quiz_answer(c,r,mq,p4,t4,gen_random_uuid(),'A'); RAISE EXCEPTION 'quiz before shared' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 s:=public.gm_submit(c,r,mh,p3,t3,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 s:=public.gm_submit(c,r,mh,p4,t4,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 BEGIN PERFORM public.gm_submit(c,r,mh,p1,t1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION 'shared over target' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2101' THEN NULL; END;
 j:=public.gm_r54_quiz_answer(c,r,mq,p4,t4,gen_random_uuid(),'A');
 IF j->>'correct'<>'true' OR (SELECT amount FROM public.score_ledger WHERE submission_id=(j->>'submission_id')::uuid)<>6 THEN RAISE EXCEPTION 'quiz after unlock: %',j; END IF;
 -- clearing a rule removes the lock and the audit records it
 SELECT version INTO v FROM public.gm_r59_mission_rules WHERE mission_id=mb;
 j:=public.gm_r59_save_mission_rules(o,c,mb,v,'{"kind":"SOLO","steps":1,"requires":[]}'); IF j->>'configured'<>'false' OR EXISTS(SELECT 1 FROM public.gm_r59_mission_rules WHERE mission_id=mb) THEN RAISE EXCEPTION 'clear: % %',j,v; END IF;
 PERFORM public.gm_submit(c,r,mb,p2,t2,gen_random_uuid(),1,'{"quantity":1}');

 -- photo proof retention: settings owner-only and versioned; delete-on-reject; 30 days after the run ends
 IF public.gm_r59_proof_settings(o,c,NULL,NULL)<>'{"retention_days_after_end":30,"unattached_grace_hours":1,"delete_on_reject_default":false,"delete_on_reject":false,"version":0,"changed":false}'::jsonb THEN RAISE EXCEPTION 'settings read'; END IF;
 BEGIN PERFORM public.gm_r59_proof_settings(xs,c,true,0); RAISE EXCEPTION 'stranger settings' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 req:=gen_random_uuid(); j:=public.gm_proof_reserve(c,r,mp,p1,t1,req,h,100); e:=(j->>'id')::uuid; PERFORM public.gm_proof_commit(e,p1,t1,h);
 s:=public.gm_submit(c,r,mp,p1,t1,req,1,'{"quantity":1}');
 IF public.gm_r59_proof_retention_claim(10)<>'[]'::jsonb THEN RAISE EXCEPTION 'pending proof claimed'; END IF;
 PERFORM public.gm_reject_submission(o,s,'blurry photo');
 IF public.gm_r59_proof_retention_claim(10)<>'[]'::jsonb THEN RAISE EXCEPTION 'rejected proof claimed without the option'; END IF;
 IF public.gm_r59_proof_settings(o,c,true,0)->>'delete_on_reject'<>'true' THEN RAISE EXCEPTION 'settings set'; END IF;
 BEGIN PERFORM public.gm_r59_proof_settings(o,c,false,0); RAISE EXCEPTION 'stale settings' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 j:=public.gm_r59_proof_retention_claim(10);
 IF j<>jsonb_build_array(jsonb_build_object('id',e,'key','proofs/'||c||'/'||e||'.png')) OR (SELECT state FROM public.gm_private_proofs WHERE id=e)<>'DELETING' THEN RAISE EXCEPTION 'claim: %',j; END IF;
 BEGIN PERFORM public.gm_proof_read(o,c,s); RAISE EXCEPTION 'deleting proof readable' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF NOT public.gm_r59_proof_retention_finish(e) THEN RAISE EXCEPTION 'finish'; END IF;
 IF NOT public.gm_r59_proof_retention_finish(e) OR (SELECT state FROM public.gm_private_proofs WHERE id=e)<>'DELETED' THEN RAISE EXCEPTION 'finish again'; END IF;
 -- an approved photo stays until 30 days after the end of the run
 req:=gen_random_uuid(); j:=public.gm_proof_reserve(c,r,mp,p2,t2,req,repeat('b',64),100); e:=(j->>'id')::uuid; PERFORM public.gm_proof_commit(e,p2,t2,repeat('b',64));
 s:=public.gm_submit(c,r,mp,p2,t2,req,1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 IF public.gm_r59_proof_retention_claim(10)<>'[]'::jsonb THEN RAISE EXCEPTION 'approved proof claimed early'; END IF;
 IF public.gm_proof_read(o,c,s)->>'hash'<>repeat('b',64) THEN RAISE EXCEPTION 'owner read'; END IF;
 RESET ROLE;
 UPDATE public.campaign_runs SET starts_at=starts_at-interval '40 days',entitlement_activated_at=entitlement_activated_at-interval '40 days',entitlement_deadline_at=entitlement_deadline_at-interval '40 days',scheduled_end_at=scheduled_end_at-interval '40 days',ends_at=ends_at-interval '40 days' WHERE id=r;
 SET LOCAL ROLE service_role;
 j:=public.gm_r59_proof_retention_claim(10);
 IF jsonb_array_length(j)<>1 OR j->0->>'id'<>e::text THEN RAISE EXCEPTION 'retention after end: %',j; END IF;
 BEGIN PERFORM public.gm_r59_proof_retention_claim(51); RAISE EXCEPTION 'unbounded claim' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF has_function_privilege('anon','public.gm_r59_proof_retention_claim(integer)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r59_save_mission_rules(uuid,uuid,uuid,integer,jsonb)','EXECUTE')
  OR has_table_privilege('authenticated','public.gm_r59_mission_rules','SELECT') THEN RAISE EXCEPTION 'direct access allowed'; END IF;
END $qa$;
RESET ROLE;
SELECT 'R59_DB_QA_PASS' AS result;
ROLLBACK;
