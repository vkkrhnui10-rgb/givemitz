-- R63 schools / remote learning. DISPOSABLE PG ONLY, after all base migrations and candidates through R63. Rolled back.
-- Covers: roster import (preview, minimal fields, PII refusal, duplicates, capacity, idempotent replay, re-import updates instead of
-- duplicating), teacher role (S42 guide + R63 flags, invite flow), task modes (teacher-only gate, daily window, proof rule),
-- claim (class code + personal card through the existing recovery flow), teacher marking through gm_approve (idempotent per
-- task/student/day, approves a pending self report instead of a second one, undo + re-mark through gm_adjust_score, undo window),
-- bonus through gm_adjust_score (caps, idempotency, audit, delegation cannot be reused), class isolation (teacher of class A never
-- touches class B), stats, removal of a student and all identifying data, no PII columns, function privileges.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c6300000-0000-4000-8000-000000000001','r63owner@example.invalid',now()),
 ('c6300000-0000-4000-8000-000000000002','r63stranger@example.invalid',now()),
 ('c6300000-0000-4000-8000-000000000003','r63teacher.a@example.invalid',now()),
 ('c6300000-0000-4000-8000-000000000004','r63teacher.b@example.invalid',now()),
 ('c6300000-0000-4000-8000-000000000005','r63guide.a@example.invalid',now()),
 ('c6300000-0000-4000-8000-000000000006','r63manager@example.invalid',now()),
 ('c6300000-0000-4000-8000-000000000007','r63invited@example.invalid',now());
DO $fx$ DECLARE o uuid:='c6300000-0000-4000-8000-000000000001'; c uuid; ga uuid; gb uuid; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R63 School QA","org_kind":"school","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א1","color":"sky"},{"name":"ב2","color":"sun"}],"tasks":[{"kind":"custom","title":"נכנסתי לשיעור בזום","points":5,"repeat":"daily"},{"kind":"custom","title":"הגשתי מטלה","points":10,"repeat":"daily"},{"kind":"custom","title":"קראתי פרק","points":3,"repeat":"unlimited"},{"kind":"custom","title":"צילום","points":2,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='א1'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='ב2';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
  (c,'c6300000-0000-4000-8000-000000000003','guide',ga,ARRAY['read','review']),
  (c,'c6300000-0000-4000-8000-000000000004','guide',gb,ARRAY['read','review']),
  (c,'c6300000-0000-4000-8000-000000000005','guide',ga,ARRAY['read']),
  (c,'c6300000-0000-4000-8000-000000000006','manager',NULL,ARRAY['participants','read','review']);
 PERFORM set_config('r63.c',c::text,true);
END $fx$;

DO $qa$ DECLARE o uuid:='c6300000-0000-4000-8000-000000000001'; x uuid:='c6300000-0000-4000-8000-000000000002';
 ta uuid:='c6300000-0000-4000-8000-000000000003'; tb uuid:='c6300000-0000-4000-8000-000000000004'; gua uuid:='c6300000-0000-4000-8000-000000000005';
 mgr uuid:='c6300000-0000-4000-8000-000000000006'; inv_user uuid:='c6300000-0000-4000-8000-000000000007';
 c uuid:=current_setting('r63.c')::uuid; r uuid; ga uuid; gb uuid; gc uuid; mz uuid; mt uuid; ms uuid; mp uuid; j jsonb; k jsonb; n int; n2 int; v bigint; v2 bigint;
 s1 uuid; s2 uuid; s3 uuid; sb uuid; sid uuid; req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); rows jsonb; tok text;
 cred1 text:=repeat('1',64); rec1 text:=repeat('2',64); cardsecret text:=repeat('ab',32);
BEGIN
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='א1'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='ב2';
 SELECT id INTO mz FROM public.missions WHERE campaign_id=c AND title='נכנסתי לשיעור בזום'; SELECT id INTO mt FROM public.missions WHERE campaign_id=c AND title='הגשתי מטלה';
 SELECT id INTO ms FROM public.missions WHERE campaign_id=c AND title='קראתי פרק'; SELECT id INTO mp FROM public.missions WHERE campaign_id=c AND title='צילום';
 SELECT id INTO r FROM public.campaign_runs WHERE campaign_id=c AND status='ACTIVE';

 -- 1. state + scope: stranger and a plain guide see nothing; teacher not yet flagged sees nothing
 j:=public.gm_r63_admin(o,c,'state','{}');
 IF j->>'capability'<>'schools_v1' OR jsonb_array_length(j->'classes')<>2 THEN RAISE EXCEPTION '1 state: %',j; END IF;
 BEGIN PERFORM public.gm_r63_admin(x,c,'state','{}'); RAISE EXCEPTION '1 stranger' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'roster','{}'); RAISE EXCEPTION '1 unflagged teacher' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- 2. roster import: minimal fields only, preview, validation, idempotency, capacity (FREE run: 10 places)
 rows:='[{"class":"א1","name":"נועה כהן"},{"class":"א1","name":"יוסי לוי"},{"class":"א1","name":"דנה"},{"class":"ב2","name":"משה"},{"class":"ג3","name":"רותם"}]';
 FOR k IN SELECT value FROM jsonb_array_elements('[
   [{"class":"א1","name":"נועה","phone":"0521234567"}],
   [{"class":"א1","name":"נועה","email":"x@example.invalid"}],
   [{"class":"א1","name":"נועה 123456789"}],
   [{"class":"א1","name":"a@b.c"}],
   [{"class":"","name":"נועה"}],
   [{"class":"א1","name":"<b>"}],
   [{"class":"א1","name":"נועה","key":"123"}],
   [{"class":"א1","name":"נועה"},{"class":"א1","name":" נועה "}]]'::jsonb) LOOP
  BEGIN PERFORM public.gm_r63_admin(o,c,'import',jsonb_build_object('request_id',gen_random_uuid(),'rows',k)); RAISE EXCEPTION '2 accepted bad roster %',k USING errcode='55000';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 END LOOP;
 BEGIN PERFORM public.gm_r63_admin(ta,c,'import',jsonb_build_object('request_id',gen_random_uuid(),'rows',rows)); RAISE EXCEPTION '2 teacher import' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r63_admin(o,c,'import',jsonb_build_object('dry_run',true,'rows',rows));
 IF (j->>'new')::int<>5 OR (j->>'classes_new')::int<>1 OR j->>'run_active'<>'false' OR (SELECT count(*) FROM public.participant_profiles WHERE campaign_id=c)<>0 THEN RAISE EXCEPTION '2 preview: %',j; END IF;
 j:=public.gm_r63_admin(mgr,c,'import',jsonb_build_object('request_id',req,'rows',rows));
 -- imported before the campaign starts (DRAFT): profiles exist, no run yet; the run trigger enrols them when it starts
 IF (j->>'new')::int<>5 OR (j->>'enrolled')::int<>0 OR (j->>'classes_new')::int<>1 OR j->>'replayed'<>'false' OR j->>'run_active'<>'false' THEN RAISE EXCEPTION '2 import: %',j; END IF;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 SELECT id INTO gc FROM public.campaign_groups WHERE campaign_id=c AND name='ג3';
 IF gc IS NULL OR (SELECT count(*) FROM public.participations WHERE run_id=r)<>5 THEN RAISE EXCEPTION '2 groups/enrolment on run start'; END IF;
 j:=public.gm_r63_admin(o,c,'import',jsonb_build_object('dry_run',true,'rows',rows));
 IF (j->>'room')::int<>5 OR (j->>'new')::int<>0 OR j->>'run_active'<>'true' THEN RAISE EXCEPTION '2 preview after start: %',j; END IF;
 j:=public.gm_r63_admin(mgr,c,'import',jsonb_build_object('request_id',req,'rows',rows));
 IF j->>'replayed'<>'true' OR (SELECT count(*) FROM public.participant_profiles WHERE campaign_id=c)<>5 THEN RAISE EXCEPTION '2 replay: %',j; END IF;
 BEGIN PERFORM public.gm_r63_admin(mgr,c,'import',jsonb_build_object('request_id',req,'rows','[{"class":"א1","name":"אחר"}]'::jsonb)); RAISE EXCEPTION '2 reused request' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 -- re-import of the same file (new request): updates nothing, duplicates nothing; a moved student changes class (new key = new row by design)
 j:=public.gm_r63_admin(o,c,'import',jsonb_build_object('request_id',gen_random_uuid(),'rows',rows));
 IF (j->>'new')::int<>0 OR (j->>'unchanged')::int<>5 OR (SELECT count(*) FROM public.participant_profiles WHERE campaign_id=c)<>5 THEN RAISE EXCEPTION '2 re-import: %',j; END IF;
 -- student-number key (hashed in the browser; hashed again here): a renamed / moved student is UPDATED, not duplicated
 j:=public.gm_r63_admin(o,c,'import',jsonb_build_object('request_id',gen_random_uuid(),'rows',jsonb_build_array(jsonb_build_object('class','א1','name','אורי','key',repeat('e',64)))));
 j:=public.gm_r63_admin(o,c,'import',jsonb_build_object('request_id',gen_random_uuid(),'rows',jsonb_build_array(jsonb_build_object('class','ב2','name','אורי ש.','key',repeat('e',64)))));
 IF (j->>'updated')::int<>1 OR (j->>'new')::int<>0 OR NOT EXISTS(SELECT 1 FROM public.participant_profiles WHERE campaign_id=c AND alias='אורי ש.' AND group_id=gb)
  OR EXISTS(SELECT 1 FROM public.participant_profiles WHERE campaign_id=c AND alias='אורי') THEN RAISE EXCEPTION '2 number key update: %',j; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r63_roster WHERE ext_key_hash=repeat('e',64)) THEN RAISE EXCEPTION '2 raw key stored'; END IF;
 -- capacity: 6 enrolled, 10 places -> 5 new refused as a whole
 BEGIN PERFORM public.gm_r63_admin(o,c,'import',jsonb_build_object('request_id',gen_random_uuid(),'rows','[{"class":"א1","name":"ת1"},{"class":"א1","name":"ת2"},{"class":"א1","name":"ת3"},{"class":"א1","name":"ת4"},{"class":"א1","name":"ת5"}]'::jsonb));
  RAISE EXCEPTION '2 capacity' USING errcode='55000'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'GIVEMITZ_ROSTER_CAPACITY' THEN RAISE; END IF; END;
 SELECT id INTO s1 FROM public.participant_profiles WHERE campaign_id=c AND alias='נועה כהן'; SELECT id INTO s2 FROM public.participant_profiles WHERE campaign_id=c AND alias='יוסי לוי';
 SELECT id INTO s3 FROM public.participant_profiles WHERE campaign_id=c AND alias='דנה'; SELECT id INTO sb FROM public.participant_profiles WHERE campaign_id=c AND alias='משה';

 -- 3. teachers: owner flags; a guide without review cannot be a teacher; managers cannot flag; invite flow applies flags on accept
 BEGIN PERFORM public.gm_r63_admin(o,c,'teacher-set',jsonb_build_object('user_id',gua)); RAISE EXCEPTION '3 guide without review' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r63_admin(mgr,c,'teacher-set',jsonb_build_object('user_id',ta)); RAISE EXCEPTION '3 manager flags' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.gm_r63_admin(o,c,'teacher-set',jsonb_build_object('user_id',ta,'can_mark',true,'can_bonus',true));
 PERFORM public.gm_r63_admin(o,c,'teacher-set',jsonb_build_object('user_id',tb,'can_mark',true,'can_bonus',false));
 tok:=encode(extensions.digest('r63-invite-token','sha256'),'hex');
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','r63invited@example.invalid','role','guide','group_id',gc,'permissions',jsonb_build_array('read','review'),'token_hash',tok));
 PERFORM public.gm_r63_admin(o,c,'teacher-invite',jsonb_build_object('token_hash',tok,'can_mark',true,'can_bonus',false));
 PERFORM public.gm_s42_team(inv_user,'accept',NULL,jsonb_build_object('token_hash',tok));
 IF NOT EXISTS(SELECT 1 FROM public.gm_r63_teachers WHERE campaign_id=c AND user_id=inv_user AND can_mark AND NOT can_bonus) OR EXISTS(SELECT 1 FROM public.gm_r63_teacher_invites)
  OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=c AND action='school.teacher.accepted') THEN RAISE EXCEPTION '3 invite flow'; END IF;
 j:=public.gm_r63_teacher(inv_user,c,'roster','{}');
 IF (j->'scope'->>'group_id')::uuid<>gc OR jsonb_array_length(j->'students')<>1 THEN RAISE EXCEPTION '3 invited teacher roster: %',j; END IF;

 -- 4. task modes
 PERFORM public.gm_r63_admin(o,c,'task-mode',jsonb_build_object('mission_id',mz,'mode','teacher'));
 PERFORM public.gm_r63_admin(mgr,c,'task-mode',jsonb_build_object('mission_id',mt,'mode','both'));
 BEGIN PERFORM public.gm_r63_admin(o,c,'task-mode',jsonb_build_object('mission_id',mz,'mode','teacher','window_start','08:00','window_end','09:00')); RAISE EXCEPTION '4 window on teacher-only' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r63_admin(o,c,'task-mode',jsonb_build_object('mission_id',ms,'mode','self','window_start','09:00','window_end','08:00')); RAISE EXCEPTION '4 reversed window' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.missions SET proof_mode='REQUIRED' WHERE id=mp;
 BEGIN PERFORM public.gm_r63_admin(o,c,'task-mode',jsonb_build_object('mission_id',mp,'mode','teacher')); RAISE EXCEPTION '4 required proof teacher' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r63_admin(ta,c,'task-mode',jsonb_build_object('mission_id',ms,'mode','teacher')); RAISE EXCEPTION '4 teacher sets mode' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- 5. claim: class code (teacher of the class only), unclaimed list, claim, replay, second claim refused, other class refused
 BEGIN PERFORM public.gm_r63_admin(ta,c,'class-code',jsonb_build_object('group_id',gb,'code_hash',repeat('c',64))); RAISE EXCEPTION '5 code other class' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.gm_r63_admin(ta,c,'class-code',jsonb_build_object('group_id',ga,'code_hash',repeat('a',64)));
 j:=public.gm_r63_class_roster(c,repeat('a',64));
 IF (j->>'group_id')::uuid<>ga OR jsonb_array_length(j->'students')<>3 THEN RAISE EXCEPTION '5 class list: %',j; END IF;
 BEGIN PERFORM public.gm_r63_class_roster(c,repeat('f',64)); RAISE EXCEPTION '5 wrong code' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r63_class_claim(c,repeat('a',64),sb,repeat('9',64),repeat('8',64),repeat('7',64)); RAISE EXCEPTION '5 other class claim' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r63_class_claim(c,repeat('a',64),s1,repeat('3',64),cred1,rec1);
 IF (j->>'profile_id')::uuid<>s1 OR (j->>'run_id')::uuid<>r OR j->>'replayed'<>'false' THEN RAISE EXCEPTION '5 claim: %',j; END IF;
 j:=public.gm_r63_class_claim(c,repeat('a',64),s1,repeat('3',64),cred1,rec1);
 IF j->>'replayed'<>'true' THEN RAISE EXCEPTION '5 claim replay: %',j; END IF;
 BEGIN PERFORM public.gm_r63_class_claim(c,repeat('a',64),s1,repeat('4',64),repeat('5',64),repeat('6',64)); RAISE EXCEPTION '5 double claim' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF jsonb_array_length(public.gm_r63_class_roster(c,repeat('a',64))->'students')<>2 THEN RAISE EXCEPTION '5 claimed still listed'; END IF;
 -- personal card = a recovery key whose secret was made in the organiser's browser: the existing recovery flow binds the device
 BEGIN PERFORM public.gm_r63_admin(ta,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',sb,'hash',repeat('d',64))))); RAISE EXCEPTION '5 card other class' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r63_admin(ta,c,'cards',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('profile_id',s2,'hash',encode(extensions.digest(cardsecret,'sha256'),'hex')))));
 IF (j->>'issued')::int<>1 THEN RAISE EXCEPTION '5 cards: %',j; END IF;
 j:=public.gm_recover_profile(c,s2,encode(extensions.digest(cardsecret,'sha256'),'hex'),repeat('a1',32),repeat('b1',32));
 IF (j->>'profile_id')::uuid<>s2 OR NOT EXISTS(SELECT 1 FROM public.profile_credentials WHERE profile_id=s2 AND token_hash=repeat('a1',32) AND revoked_at IS NULL) THEN RAISE EXCEPTION '5 card claim: %',j; END IF;

 -- 6. self-report gate: teacher-only task refused; 'both' task accepted (pending); window outside -> refused
 BEGIN PERFORM public.gm_submit(c,r,mz,s1,cred1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION '6 self report on teacher task' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 sid:=public.gm_submit(c,r,mt,s1,cred1,gen_random_uuid(),1,'{"quantity":1}');
 IF (SELECT status FROM public.submissions WHERE id=sid)<>'PENDING' THEN RAISE EXCEPTION '6 self report'; END IF;
 PERFORM public.gm_r63_admin(o,c,'task-mode',jsonb_build_object('mission_id',ms,'mode','self','window_start',to_char((clock_timestamp() AT TIME ZONE 'Asia/Jerusalem')::time+interval '1 hour','HH24:MI'),'window_end','23:59'));
 IF (clock_timestamp() AT TIME ZONE 'Asia/Jerusalem')::time < '22:50' THEN
  BEGIN PERFORM public.gm_submit(c,r,ms,s1,cred1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION '6 outside window' USING errcode='55000'; EXCEPTION WHEN SQLSTATE 'P2103' THEN NULL; END;
 END IF;
 PERFORM public.gm_r63_admin(o,c,'task-mode',jsonb_build_object('mission_id',ms,'mode','self'));
 IF EXISTS(SELECT 1 FROM public.gm_r63_task_modes WHERE mission_id=ms) THEN RAISE EXCEPTION '6 default mode row kept'; END IF;

 -- 7. teacher marking: bulk, class scope, idempotent, through gm_approve -> score_ledger; pending self report approved, not doubled
 BEGIN PERFORM public.gm_r63_teacher(gua,c,'mark',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('mission_id',mz,'profile_id',s1)))); RAISE EXCEPTION '7 plain guide marks' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r63_teacher(ta,c,'mark',jsonb_build_object('items',jsonb_build_array(
   jsonb_build_object('mission_id',mz,'profile_id',s1),jsonb_build_object('mission_id',mz,'profile_id',s2),jsonb_build_object('mission_id',mz,'profile_id',s3),
   jsonb_build_object('mission_id',mz,'profile_id',sb),jsonb_build_object('mission_id',ms,'profile_id',s1),jsonb_build_object('mission_id',mt,'profile_id',s1))));
 IF (SELECT array_agg(e->>'state' ORDER BY ord) FROM jsonb_array_elements(j->'results') WITH ORDINALITY q(e,ord))<>ARRAY['MARKED','MARKED','MARKED','FORBIDDEN','LOCKED','MARKED'] THEN RAISE EXCEPTION '7 mark results: %',j; END IF;
 IF (SELECT count(*) FROM public.score_ledger sl JOIN public.submissions s ON s.id=sl.submission_id WHERE s.mission_id=mz AND s.campaign_id=c)<>3
  OR (SELECT sum(amount) FROM public.score_ledger sl JOIN public.submissions s ON s.id=sl.submission_id WHERE s.mission_id=mz AND s.campaign_id=c)<>15
  OR EXISTS(SELECT 1 FROM public.submissions WHERE mission_id=mz AND profile_id=sb) THEN RAISE EXCEPTION '7 ledger after mark'; END IF;
 IF (SELECT count(*) FROM public.submissions WHERE mission_id=mt AND profile_id=s1)<>1 OR (SELECT status FROM public.submissions WHERE id=sid)<>'APPROVED'
  OR (SELECT decided_by FROM public.submissions WHERE id=sid)<>ta OR (SELECT source FROM public.gm_r63_marks WHERE submission_id=sid)<>'self_approved' THEN RAISE EXCEPTION '7 self report approval'; END IF;
 j:=public.gm_r63_teacher(ta,c,'mark',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('mission_id',mz,'profile_id',s1))));
 IF j->'results'->0->>'state'<>'ALREADY' OR (SELECT count(*) FROM public.submissions WHERE mission_id=mz AND profile_id=s1)<>1 THEN RAISE EXCEPTION '7 idempotent: %',j; END IF;
 -- the owner marks the same student: still one (any teacher, any device)
 j:=public.gm_r63_teacher(o,c,'mark',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('mission_id',mz,'profile_id',s1))));
 IF j->'results'->0->>'state'<>'ALREADY' THEN RAISE EXCEPTION '7 owner same mark: %',j; END IF;
 IF (SELECT decided_by FROM public.submissions WHERE mission_id=mz AND profile_id=s2)<>ta OR NOT (SELECT rules_snapshot ? 'marked_by_teacher' FROM public.submissions WHERE mission_id=mz AND profile_id=s2) THEN RAISE EXCEPTION '7 provenance'; END IF;

 -- 8. undo + re-mark: compensating corrections through gm_adjust_score (ledger rows never change); other class teacher refused
 SELECT coalesce(sum(amount),0) INTO v FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=s2;
 BEGIN PERFORM public.gm_r63_teacher(tb,c,'unmark',jsonb_build_object('mission_id',mz,'profile_id',s2)); RAISE EXCEPTION '8 other class unmark' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r63_teacher(ta,c,'unmark',jsonb_build_object('mission_id',mz,'profile_id',s2));
 SELECT coalesce(sum(amount),0) INTO v2 FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=s2;
 IF j->>'state'<>'UNDONE' OR v2<>v-5 OR NOT EXISTS(SELECT 1 FROM public.gm_score_adjustments WHERE profile_id=s2 AND delta=-5 AND actor_id=ta) THEN RAISE EXCEPTION '8 undo: % % %',j,v,v2; END IF;
 IF (public.gm_r63_teacher(ta,c,'unmark',jsonb_build_object('mission_id',mz,'profile_id',s2)))->>'state'<>'ALREADY_UNDONE' THEN RAISE EXCEPTION '8 double undo'; END IF;
 j:=public.gm_r63_teacher(ta,c,'mark',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('mission_id',mz,'profile_id',s2))));
 SELECT coalesce(sum(amount),0) INTO v2 FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=s2;
 IF j->'results'->0->>'state'<>'MARKED' OR v2<>v OR (SELECT count(*) FROM public.submissions WHERE mission_id=mz AND profile_id=s2)<>1 THEN RAISE EXCEPTION '8 re-mark: % %',j,v2; END IF;
 UPDATE public.gm_r63_marks SET marked_at=marked_at-interval '2 hours' WHERE profile_id=s3 AND mission_id=mz;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'unmark',jsonb_build_object('mission_id',mz,'profile_id',s3)); RAISE EXCEPTION '8 undo window' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;

 -- 9. bonus ("לצ'פר"): only via gm_adjust_score, capped, idempotent, audited, class-scoped; delegation cannot leak
 BEGIN PERFORM public.gm_adjust_score(ta,c,r,s1,gen_random_uuid(),3,'direct by a teacher'); RAISE EXCEPTION '9 direct adjust' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r63_teacher(tb,c,'bonus',jsonb_build_object('profile_id',sb,'points',2,'reason','עזר לחבר','request_id',gen_random_uuid())); RAISE EXCEPTION '9 no-bonus teacher' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',sb,'points',2,'reason','עזר לחבר','request_id',gen_random_uuid())); RAISE EXCEPTION '9 other class bonus' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s1,'points',2,'reason','טלפון 0521234567','request_id',gen_random_uuid())); RAISE EXCEPTION '9 pii reason' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 SELECT coalesce(sum(amount),0) INTO v FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=s1;
 j:=public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s1,'points',3,'reason','עזרה לחבר בשיעור','request_id',req2));
 IF j->>'replayed'<>'false' OR (SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=s1)<>v+3
  OR NOT EXISTS(SELECT 1 FROM public.gm_score_adjustments WHERE request_id=req2 AND actor_id=ta AND delta=3 AND reason LIKE 'צ''ופר מהמורה:%')
  OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=c AND action='school.bonus' AND actor_id=ta) THEN RAISE EXCEPTION '9 bonus: %',j; END IF;
 IF current_setting('givemitz.r63_delegate',true)<>'' THEN RAISE EXCEPTION '9 delegation left set'; END IF;
 j:=public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s1,'points',3,'reason','עזרה לחבר בשיעור','request_id',req2));
 IF j->>'replayed'<>'true' OR (SELECT count(*) FROM public.gm_score_adjustments WHERE request_id=req2)<>1 THEN RAISE EXCEPTION '9 replay: %',j; END IF;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s1,'points',4,'reason','עזרה לחבר בשיעור','request_id',req2)); RAISE EXCEPTION '9 reused request' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s1,'points',8,'reason','עוד','request_id',gen_random_uuid())); RAISE EXCEPTION '9 student cap' USING errcode='55000';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'GIVEMITZ_BONUS_STUDENT_CAP' THEN RAISE; END IF; END;
 PERFORM public.gm_r63_admin(o,c,'settings','{"bonus_student_daily":10,"bonus_teacher_daily":5,"undo_minutes":15}');
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s3,'points',3,'reason','השתתפות','request_id',gen_random_uuid())); RAISE EXCEPTION '9 teacher cap' USING errcode='55000';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'GIVEMITZ_BONUS_TEACHER_CAP' THEN RAISE; END IF; END;
 PERFORM public.gm_r63_teacher(ta,c,'bonus',jsonb_build_object('profile_id',s3,'points',2,'reason','השתתפות','request_id',gen_random_uuid()));

 -- 10. reads are class-scoped: roster and stats of teacher A never contain class B; requesting class B is refused
 j:=public.gm_r63_teacher(ta,c,'roster','{}');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(j->'students') e WHERE (e->>'group_id')::uuid<>ga) OR jsonb_array_length(j->'students')<>3 OR jsonb_array_length(j->'tasks')<>2
  OR (j->>'my_bonus_today')::int<>5 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'students') e WHERE (e->>'id')::uuid=s1 AND (e->>'claimed')::boolean AND jsonb_array_length(e->'marks')=2) THEN RAISE EXCEPTION '10 roster: %',j; END IF;
 BEGIN PERFORM public.gm_r63_teacher(ta,c,'roster',jsonb_build_object('group_id',gb)); RAISE EXCEPTION '10 roster other class' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r63_stats(ta,c,7);
 IF jsonb_array_length(j->'classes')<>1 OR (j->'classes'->0->>'id')::uuid<>ga OR (j->'classes'->0->'series'->6->>'present')::int<>3 OR (j->'classes'->0->>'students')::int<>3 THEN RAISE EXCEPTION '10 teacher stats: %',j; END IF;
 j:=public.gm_r63_stats(o,c,1);
 IF jsonb_array_length(j->'classes')<>3 THEN RAISE EXCEPTION '10 owner stats: %',j; END IF;
 j:=public.gm_r63_admin(ta,c,'state','{}');
 IF jsonb_array_length(j->'classes')<>1 OR jsonb_array_length(j->'teachers')<>0 THEN RAISE EXCEPTION '10 teacher state: %',j; END IF;
 BEGIN PERFORM public.gm_r63_stats(x,c,7); RAISE EXCEPTION '10 stranger stats' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- 11. removing a student erases the name and everything identifying; anonymous point rows stay; teachers cannot remove
 BEGIN PERFORM public.gm_r63_admin(ta,c,'remove-student',jsonb_build_object('profile_id',s1)); RAISE EXCEPTION '11 teacher removes' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM public.score_ledger WHERE profile_id=s1;
 j:=public.gm_r63_admin(mgr,c,'remove-student',jsonb_build_object('profile_id',s1));
 IF j->>'removed'<>'true' OR (SELECT alias FROM public.participant_profiles WHERE id=s1)<>'תלמיד/ה שהוסר/ה' OR (SELECT archived_at FROM public.participant_profiles WHERE id=s1) IS NULL
  OR EXISTS(SELECT 1 FROM public.profile_credentials WHERE profile_id=s1 AND revoked_at IS NULL) OR EXISTS(SELECT 1 FROM public.gm_profile_recovery WHERE profile_id=s1)
  OR EXISTS(SELECT 1 FROM public.gm_r63_roster WHERE profile_id=s1) OR EXISTS(SELECT 1 FROM public.gm_r63_claims WHERE profile_id=s1)
  OR EXISTS(SELECT 1 FROM public.submissions WHERE profile_id=s1 AND answers<>'{}'::jsonb) OR EXISTS(SELECT 1 FROM public.gm_r63_bonuses WHERE profile_id=s1 AND reason<>'הוסר')
  OR EXISTS(SELECT 1 FROM public.audit_events WHERE action='score.corrected' AND metadata->>'profile_id'=s1::text AND metadata ? 'reason')
  OR (SELECT count(*) FROM public.score_ledger WHERE profile_id=s1)<>n THEN RAISE EXCEPTION '11 erase: %',j; END IF;
 BEGIN PERFORM public.gm_submit(c,r,mt,s1,cred1,gen_random_uuid(),1,'{"quantity":1}'); RAISE EXCEPTION '11 removed student reports' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.gm_r63_teacher(ta,c,'roster','{}')->'students') e WHERE (e->>'id')::uuid=s1) THEN RAISE EXCEPTION '11 removed in roster'; END IF;

 -- 12. minimal data: no PII columns anywhere in R63 (and none were added to participant_profiles)
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND (table_name LIKE 'gm\_r63\_%' OR table_name='participant_profiles')
   AND column_name ~ '(email|phone|mobile|address|birth|national|passport|id_number|teudat|student_number)') THEN RAISE EXCEPTION '12 pii column'; END IF;
 IF (SELECT array_agg(column_name::text ORDER BY column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='participant_profiles')
   <>ARRAY['alias','archived_at','campaign_id','created_at','group_id','id'] THEN RAISE EXCEPTION '12 profile columns changed'; END IF;
 RAISE NOTICE 'R63 sections 1-12 ok';
END $qa$;

-- 13. privileges: only the five entry points, only for the service role (the Edge); nothing for browsers
DO $acl$ BEGIN
 IF has_function_privilege('anon','public.gm_r63_admin(uuid,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r63_teacher(uuid,uuid,text,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r63_class_claim(uuid,text,uuid,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.gm_r63_class_roster(uuid,text)','EXECUTE')
  OR NOT has_function_privilege('service_role','public.gm_r63_teacher(uuid,uuid,text,jsonb)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r63_adjust(uuid,uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r63_adjust_delegated(uuid,uuid,uuid)','EXECUTE')
  OR has_table_privilege('service_role','public.gm_r63_marks','SELECT') OR has_table_privilege('authenticated','public.gm_r63_roster','SELECT') THEN
  RAISE EXCEPTION '13 privileges'; END IF;
END $acl$;
SET LOCAL ROLE service_role;
DO $sr$ DECLARE c uuid:=current_setting('r63.c')::uuid; j jsonb; BEGIN
 j:=public.gm_r63_teacher('c6300000-0000-4000-8000-000000000003',c,'roster','{}');
 IF jsonb_array_length(j->'students')<>2 THEN RAISE EXCEPTION '13 service role roster: %',j; END IF;
 BEGIN PERFORM public.gm_r63_adjust('c6300000-0000-4000-8000-000000000003',c,c,c,c,1,'x','bonus'); RAISE EXCEPTION '13 helper callable' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $sr$;
RESET ROLE;
SELECT 'R63_DB_QA_PASS';
ROLLBACK;
