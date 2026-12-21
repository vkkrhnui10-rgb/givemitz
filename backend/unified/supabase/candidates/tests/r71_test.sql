-- Disposable-PG acceptance for R71 (daily catch, "תפוס"). Run after the full chain. Prints PASS.
-- Valid path: the owner saves the catch; inside the day's window the first participant wins one box grant, the second gets "taken".
-- Refusals: a guide or stranger cannot save; a box of another campaign, bad hours or "on without a box" are refused; a wrong
-- credential cannot claim; outside the window nobody wins. (The window minute comes from campaign+date; the test finds a window
-- that is open now, and skips only the win step in the few minutes after midnight when no window can be open yet.)
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000071a1','owner71@test',now()),('00000000-0000-0000-0000-0000000071a2','guide71@test',now()),('00000000-0000-0000-0000-0000000071a3','x71@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000071a1'; G uuid:='00000000-0000-0000-0000-0000000071a2'; X uuid:='00000000-0000-0000-0000-0000000071a3';
 c uuid; c2 uuid; r uuid; grpa uuid; pa uuid; pb uuid; box uuid; box2 uuid; j jsonb; ok boolean; s int; e int; fs int; fe int; found boolean:=false; sch record; ha text:=repeat('a',64); hb text:=repeat('b',64);
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R71 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 c2:=public.gm_create_campaign_s39(O,'{"name":"R71 QA 2","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,G,'guide',grpa,ARRAY['read','review']);
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"תפוס","rewards":[{"kind":"points","amount":30}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 box2:=(public.gm_r56_box_save(O,c2,NULL,NULL,'{"design":"gift","title":"אחר","rewards":[{"kind":"points","amount":30}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ha,repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'בטא',grpa,hb,repeat('e',64));

 -- refusals on save
 ok:=false; BEGIN PERFORM public.gm_r71_catch_save(G,c,jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',24,'box_id',box)); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'guide saved'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r71_catch_save(X,c,jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',24,'box_id',box)); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger saved'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',24,'box_id',box2)); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'foreign box saved'; END IF;
 FOR j IN SELECT unnest(ARRAY[jsonb_build_object('enabled',true,'kind','button','start_hour',10,'end_hour',10,'box_id',box),jsonb_build_object('enabled',true,'kind','laser','start_hour',0,'end_hour',24,'box_id',box),
   jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',25,'box_id',box),jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',24)]) LOOP
  ok:=false; BEGIN PERFORM public.gm_r71_catch_save(O,c,j); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad catch saved: %',j; END IF;
 END LOOP;

 -- outside the window nobody wins: a window that already ended today, or one that has not opened yet
 SELECT * INTO sch FROM public.gm_r71_schedule(c,0,1);
 IF now()>=sch.ends_ THEN
  PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',1,'box_id',box));
  j:=public.gm_r71_catch_claim(c,r,pa,ha); IF (j->>'won')::boolean OR j->>'phase'<>'missed' THEN RAISE EXCEPTION 'won after the window: %',j; END IF;
 ELSE
  PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','button','start_hour',23,'end_hour',24,'box_id',box));
  j:=public.gm_r71_catch_claim(c,r,pa,ha); IF (j->>'won')::boolean OR j->>'phase'<>'waiting' THEN RAISE EXCEPTION 'won before the window: %',j; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r71_catch_wins WHERE campaign_id=c) THEN RAISE EXCEPTION 'a win was stored outside the window'; END IF;
 -- a wrong credential cannot claim
 ok:=false; BEGIN PERFORM public.gm_r71_catch_claim(c,r,pa,hb); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'wrong credential claimed'; END IF;

 -- a window that is open now: first claim wins one grant, the second is "taken"
 <<find>> FOR s IN 0..23 LOOP FOR e IN s+1..24 LOOP
  SELECT * INTO sch FROM public.gm_r71_schedule(c,s,e);
  IF now()>=sch.opens_ AND now()<sch.ends_ THEN found:=true; fs:=s; fe:=e; EXIT find; END IF;
 END LOOP; END LOOP;
 IF found THEN
  PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','fruit','start_hour',fs,'end_hour',fe,'box_id',box));
  IF public.gm_r71_catch_state(c,r,pb,hb)->>'phase'<>'live' THEN RAISE EXCEPTION 'state not live'; END IF;
  j:=public.gm_r71_catch_claim(c,r,pa,ha); IF NOT (j->>'won')::boolean THEN RAISE EXCEPTION 'first claim lost: %',j; END IF;
  j:=public.gm_r71_catch_claim(c,r,pb,hb); IF (j->>'won')::boolean OR j->>'phase'<>'taken' THEN RAISE EXCEPTION 'second claim: %',j; END IF;
  j:=public.gm_r71_catch_claim(c,r,pa,ha); IF (j->>'won')::boolean THEN RAISE EXCEPTION 'won twice'; END IF;
  IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE box_id=box)<>1 OR (SELECT profile_id FROM public.gm_r56_box_grants WHERE box_id=box)<>pa THEN RAISE EXCEPTION 'grants'; END IF;
  j:=public.gm_r71_catch_state(c,r,pb,hb); IF j->>'phase'<>'taken' OR j->>'winner'<>'אלפא' OR (j->>'you_won')::boolean THEN RAISE EXCEPTION 'state after: %',j; END IF;
 ELSE
  RAISE NOTICE 'R71: no window can be open in the first minutes after midnight; the win step is skipped this run';
 END IF;
 IF has_function_privilege('authenticated','public.gm_r71_catch_claim(uuid,uuid,uuid,text)','EXECUTE') OR has_function_privilege('anon','public.gm_r71_catch_save(uuid,uuid,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'catch functions open to browser roles'; END IF;
 RAISE NOTICE 'R71 PASS';
END $t$;
ROLLBACK;
