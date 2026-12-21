-- Disposable-PG acceptance for R39 (automatic approval per task). Run after the full chain. Prints PASS.
-- Valid path: an automatic task is approved and scored at once through gm_approve (one score row, audit "auto_approved");
-- a replay of the same report pays nothing more; a manual task stays pending. Refusals: automatic review together with a photo
-- proof; an unknown review mode; a guide or stranger changing the review mode. Switching a task to manual affects new reports only.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000039a1','owner39@test',now()),('00000000-0000-0000-0000-0000000039a2','guide39@test',now()),('00000000-0000-0000-0000-0000000039a3','x39@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000039a1'; G uuid:='00000000-0000-0000-0000-0000000039a2'; X uuid:='00000000-0000-0000-0000-0000000039a3';
 c uuid; r uuid; grpa uuid; pa uuid; ma uuid; mm uuid; s1 uuid; s2 uuid; s3 uuid; rq uuid:=gen_random_uuid(); ok boolean; u uuid; v int; ta text:=repeat('a',64);
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R39 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Manual","points":10,"repeat":"unlimited","approval":"MANUAL"},{"kind":"custom","title":"Auto","points":5,"repeat":"unlimited","approval":"AUTO"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 SELECT id INTO mm FROM public.missions WHERE campaign_id=c AND title='Manual'; SELECT id INTO ma FROM public.missions WHERE campaign_id=c AND title='Auto';
 IF (SELECT verify_mode FROM public.missions WHERE id=ma)<>'AUTO_TRUSTED' OR (SELECT verify_mode FROM public.missions WHERE id=mm)<>'MANUAL' THEN RAISE EXCEPTION 'wizard modes'; END IF;
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,G,'guide',grpa,ARRAY['read','review']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ta,repeat('b',64));

 -- automatic: approved and scored once, also when the same report is replayed
 s1:=public.gm_submit(c,r,ma,pa,ta,rq,1,'{"quantity":1}');
 IF (SELECT status FROM public.submissions WHERE id=s1)<>'APPROVED' OR (SELECT count(*) FROM public.score_ledger WHERE submission_id=s1)<>1 THEN RAISE EXCEPTION 'auto approval'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_events WHERE action='submission.auto_approved' AND subject_id=s1) THEN RAISE EXCEPTION 'audit'; END IF;
 s2:=public.gm_submit(c,r,ma,pa,ta,rq,1,'{"quantity":1}');
 IF s2<>s1 OR (SELECT count(*) FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id WHERE s.mission_id=ma)<>1 THEN RAISE EXCEPTION 'replay paid twice'; END IF;
 -- manual: stays pending
 s3:=public.gm_submit(c,r,mm,pa,ta,gen_random_uuid(),1,'{"quantity":1}');
 IF (SELECT status FROM public.submissions WHERE id=s3)<>'PENDING' THEN RAISE EXCEPTION 'manual approved'; END IF;

 -- refusals: guide and stranger cannot change the review mode
 SELECT version INTO v FROM public.missions WHERE id=mm;
 FOREACH u IN ARRAY ARRAY[G,X] LOOP
  ok:=false; BEGIN PERFORM public.gm_save_mission_s39(u,c,mm,v,'{"verify_mode":"AUTO_TRUSTED"}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  IF NOT ok THEN RAISE EXCEPTION 'review mode changed by %',u; END IF;
 END LOOP;
 -- an unknown mode, and automatic review with a photo proof, are refused
 ok:=false; BEGIN PERFORM public.gm_save_mission_s39(O,c,mm,v,'{"verify_mode":"ALWAYS"}'); EXCEPTION WHEN invalid_parameter_value OR check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'unknown mode saved'; END IF;
 ok:=false; BEGIN UPDATE public.missions SET proof_mode='PHOTO' WHERE id=ma; EXCEPTION WHEN check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'automatic review with a photo proof'; END IF;
 -- switching to manual: new reports wait, the earlier one stays approved
 SELECT version INTO v FROM public.missions WHERE id=ma;
 PERFORM public.gm_save_mission_s39(O,c,ma,v,'{"verify_mode":"MANUAL"}');
 s2:=public.gm_submit(c,r,ma,pa,ta,gen_random_uuid(),1,'{"quantity":1}');
 IF (SELECT status FROM public.submissions WHERE id=s2)<>'PENDING' OR (SELECT status FROM public.submissions WHERE id=s1)<>'APPROVED' THEN RAISE EXCEPTION 'switch to manual'; END IF;
 IF has_function_privilege('authenticated','public.gm_r39_auto_approve()','EXECUTE') OR has_function_privilege('anon','public.gm_r39_auto_approve()','EXECUTE') THEN RAISE EXCEPTION 'trigger function open'; END IF;
 RAISE NOTICE 'R39 PASS';
END $t$;
ROLLBACK;
