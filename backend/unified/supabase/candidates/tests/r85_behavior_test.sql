-- Behaviour test for R85 (manual boxes by staff, applied on staging). Run after the full chain. Prints PASS.
-- Positive: a guide gives a box in their own group; once the guide is at 20 for the day, repeating an earlier request still answers
--   (a replay is not a new box and does not count).
-- Refused: a guide whose staff row has no 'review'; a participant who moved to another group; an archived participant; a box of another
--   campaign; a guide of another campaign.
-- Boundary: the day is the campaign's day (time zone): boxes given just before the campaign's midnight do not count, boxes given just
--   after it do; exactly 20 pass and the 21st is refused (P2607).
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000085b0a1','owner85b@test',now()),
 ('00000000-0000-0000-0000-00000085b0a2','guide85b@test',now()),('00000000-0000-0000-0000-00000085b0a3','reader85b@test',now()),
 ('00000000-0000-0000-0000-00000085b0a4','other85b@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000085b0a1'; GA uuid:='00000000-0000-0000-0000-00000085b0a2'; RD uuid:='00000000-0000-0000-0000-00000085b0a3';
 GX uuid:='00000000-0000-0000-0000-00000085b0a4';
 c uuid; c2 uuid; r uuid; grpa uuid; grpb uuid; grp2 uuid; pa uuid; pm uuid; parch uuid; box uuid; box2 uuid; j jsonb; i int; ok boolean;
 first_req uuid:=gen_random_uuid(); g uuid; v_mid timestamptz; tz text;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R85 behaviour","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 c2:=public.gm_create_campaign_s39(O,'{"name":"R85 behaviour 2","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO grpb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 SELECT id INTO grp2 FROM public.campaign_groups WHERE campaign_id=c2 AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
  (c,GA,'guide',grpa,ARRAY['read','review']),(c,RD,'guide',grpa,ARRAY['read']),(c2,GX,'guide',grp2,ARRAY['read','review']);
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"צוות","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 box2:=(public.gm_r56_box_save(O,c2,NULL,NULL,'{"design":"gift","title":"אחר","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,repeat('a',64),repeat('d',64));
 pm:=public.gm_enroll_with_recovery(c,r,'עובר',grpa,repeat('b',64),repeat('e',64));
 parch:=public.gm_enroll_with_recovery(c,r,'ארכיון',grpa,repeat('c',64),repeat('f',64));

 -- refused
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(RD,c,box,pa,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R85 behaviour: a guide without review gave a box'; END IF;
 UPDATE public.participant_profiles SET group_id=grpb WHERE id=pm;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box,pm,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R85 behaviour: a guide gave a box to someone who moved to another group'; END IF;
 UPDATE public.participant_profiles SET archived_at=now() WHERE id=parch;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box,parch,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R85 behaviour: a guide gave a box to an archived participant'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box2,pa,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R85 behaviour: a box of another campaign was given'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GX,c,box,pa,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R85 behaviour: a guide of another campaign gave a box'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r85_staff_box_grants WHERE campaign_id=c) THEN RAISE EXCEPTION 'R85 behaviour: a refused grant was logged'; END IF;

 -- boundary: the campaign's day. 10 boxes "given" one minute before the campaign's midnight do not count; 5 given one minute after do.
 SELECT timezone INTO tz FROM public.campaigns WHERE id=c;
 v_mid:=date_trunc('day',clock_timestamp() AT TIME ZONE tz) AT TIME ZONE tz;
 FOR i IN 1..15 LOOP
  g:=(public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid())->>'grant_id')::uuid;
  INSERT INTO public.gm_r85_staff_box_grants(grant_id,campaign_id,run_id,giver,profile_id,created_at)
   VALUES(g,c,r,GA,pa,CASE WHEN i<=10 THEN v_mid-interval '1 minute' ELSE v_mid+interval '1 minute' END);
 END LOOP;
 -- positive: 15 more by the guide (5 counted + 15 = 20)
 PERFORM public.gm_r56_box_grant(GA,c,box,pa,first_req);
 FOR i IN 2..15 LOOP PERFORM public.gm_r56_box_grant(GA,c,box,pa,gen_random_uuid()); END LOOP;
 -- the 21st of the day is refused
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(GA,c,box,pa,gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2607' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R85 behaviour: the 21st box of the day passed (yesterday''s boxes may have been counted wrong)'; END IF;
 -- positive at the cap: a replay of an earlier request still answers, and nothing new is written
 j:=public.gm_r56_box_grant(GA,c,box,pa,first_req);
 IF NOT (j->>'replayed')::boolean THEN RAISE EXCEPTION 'R85 behaviour: a replay at the cap: %',j; END IF;
 IF (SELECT count(*) FROM public.gm_r85_staff_box_grants WHERE campaign_id=c AND giver=GA AND created_at>=v_mid)<>20 THEN RAISE EXCEPTION 'R85 behaviour: count after the cap'; END IF;
 RAISE NOTICE 'R85 behaviour PASS';
END $t$;
ROLLBACK;
