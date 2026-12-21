-- Disposable-PG acceptance for R85 (M4: manual boxes by staff). Run after the full chain. Prints PASS.
-- Attacks that must fail: a co-manager with no group hands out boxes to anyone; a guide hands out boxes outside the group;
-- a guide hands out boxes without limit; the points show the owner as the giver.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000085a1','owner85@test',now()),
 ('00000000-0000-0000-0000-0000000085a2','guideA85@test',now()),('00000000-0000-0000-0000-0000000085a3','comgr85@test',now()),
 ('00000000-0000-0000-0000-0000000085a4','viewer85@test',now()),('00000000-0000-0000-0000-0000000085a5','guideB85@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000085a1'; GA uuid:='00000000-0000-0000-0000-0000000085a2'; M uuid:='00000000-0000-0000-0000-0000000085a3';
 V uuid:='00000000-0000-0000-0000-0000000085a4'; GB uuid:='00000000-0000-0000-0000-0000000085a5';
 c uuid; r uuid; grpa uuid; grpb uuid; pa uuid; pb uuid; box uuid; j jsonb; i int; ok boolean; req uuid:=gen_random_uuid(); adj uuid;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R85 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO grpb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
  (c,GA,'guide',grpa,ARRAY['read','review']),(c,M,'manager',NULL,ARRAY['read','review']),(c,V,'viewer',NULL,ARRAY['read']),(c,GB,'guide',grpb,ARRAY['read','review']);
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"תיבת צוות","rewards":[{"kind":"points","amount":50}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,repeat('a',64),repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'בטא',grpb,repeat('b',64),repeat('e',64));

 -- attack 1: a co-manager with no group gave boxes to anyone in the campaign
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(M,c,box,pa,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'co-manager with no group granted a box'; END IF;
 -- a read-only viewer and a guide outside the group: refused (as before)
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(V,c,box,pa,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'viewer granted a box'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box,pb,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'guide granted outside the group'; END IF;

 -- a guide inside the group: allowed, and the journal names the guide, not the owner
 j:=public.gm_r56_box_grant(GA,c,box,pa,req);
 IF (j->>'replayed')::boolean OR (j->>'points')::int<>50 THEN RAISE EXCEPTION 'guide grant: %',j; END IF;
 IF (SELECT giver FROM public.gm_r85_staff_box_grants WHERE grant_id=(j->>'grant_id')::uuid) IS DISTINCT FROM GA THEN RAISE EXCEPTION 'giver not recorded'; END IF;
 SELECT id INTO adj FROM public.gm_score_adjustments WHERE run_id=r AND request_id=(j->>'grant_id')::uuid;
 IF adj IS NULL THEN RAISE EXCEPTION 'no points row'; END IF;
 IF (SELECT actor_id FROM public.audit_events WHERE action='score.corrected' AND subject_id=adj) IS DISTINCT FROM GA THEN
  RAISE EXCEPTION 'journal shows the owner as the giver of the points'; END IF;
 IF (SELECT actor_id FROM public.audit_events WHERE action='box.granted' AND subject_id=(j->>'grant_id')::uuid) IS DISTINCT FROM GA THEN RAISE EXCEPTION 'box.granted actor'; END IF;
 -- replay: same answer; another guide reusing the request id: refused
 j:=public.gm_r56_box_grant(GA,c,box,pa,req);
 IF NOT (j->>'replayed')::boolean THEN RAISE EXCEPTION 'replay not idempotent'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(O,c,box,pb,req); EXCEPTION WHEN unique_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'request id reused for another person'; END IF;

 -- attack 2: unlimited hand-outs. 20 a day per giver (1 given above): 19 more pass, the next is refused
 FOR i IN 1..19 LOOP PERFORM public.gm_r56_box_grant(GA,c,box,pa,gen_random_uuid()); END LOOP;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box,pa,gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2607' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'guide passed the daily cap'; END IF;
 -- the cap is per giver: the other guide still gives in their group, and the owner is not capped
 PERFORM public.gm_r56_box_grant(GB,c,box,pb,gen_random_uuid());
 FOR i IN 1..25 LOOP PERFORM public.gm_r56_box_grant(O,c,box,pb,gen_random_uuid()); END LOOP;
 IF (SELECT count(*) FROM public.gm_r85_staff_box_grants WHERE campaign_id=c)<>21 THEN RAISE EXCEPTION 'staff rows: %',(SELECT count(*) FROM public.gm_r85_staff_box_grants WHERE campaign_id=c); END IF;
 -- the owner's points keep the owner as the actor
 IF EXISTS(SELECT 1 FROM public.audit_events a JOIN public.gm_score_adjustments s ON s.id=a.subject_id WHERE a.action='score.corrected' AND s.profile_id=pb AND a.actor_id NOT IN (O,GB)) THEN
  RAISE EXCEPTION 'owner rows re-attributed'; END IF;
 -- the giver log cannot be edited
 ok:=false; BEGIN UPDATE public.gm_r85_staff_box_grants SET giver=O; EXCEPTION WHEN OTHERS THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'giver log editable'; END IF;
 -- bad input
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box,NULL,gen_random_uuid()); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'null profile accepted'; END IF;
 RAISE NOTICE 'R85 PASS';
END $t$;
ROLLBACK;
