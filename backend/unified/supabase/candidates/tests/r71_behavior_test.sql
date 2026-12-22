-- Behaviour test for R71 "תפוס" (applied on staging). Run after the full chain. Prints PASS.
-- Positive: the owner saves a switched-off catch with no box; hours written as "07" are accepted; every one of the 300 possible
--   windows puts the appearance minute inside the window (from the start hour, at least one minute before the end) and it is the
--   same for the whole day.
-- Refused: a negative hour, a start equal to the end, an end of 25, enabled given as text; a switched-off catch and a catch on an
--   ended campaign answer "off" and store no win.
-- Boundary: the widest window (0 to 24) and the narrowest (one hour, 23 to 24) are legal; if the box cannot be given at the moment of
--   the claim, nobody is recorded as the winner (the win rolls back with the grant), and the next claim can still win.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000071b0a1','owner71b@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000071b0a1';
 c uuid; r uuid; grpa uuid; pa uuid; pb uuid; box uuid; j jsonb; ok boolean; s int; e int; fs int; fe int; found boolean:=false;
 sch record; sch2 record; ha text:=repeat('a',64); hb text:=repeat('b',64);
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R71 behaviour","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"תפוס","rewards":[{"kind":"points","amount":30}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ha,repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'בטא',grpa,hb,repeat('e',64));

 -- positive: switched off with no box; "07" hours; the widest and the narrowest window
 j:=public.gm_r71_catch_save(O,c,'{"enabled":false,"kind":"button","start_hour":"07","end_hour":"09"}');
 IF (j->>'enabled')::boolean OR (j->>'start_hour')::int<>7 OR (j->>'end_hour')::int<>9 THEN RAISE EXCEPTION 'R71 behaviour: off catch: %',j; END IF;
 PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','button','start_hour',0,'end_hour',24,'box_id',box));
 PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','fruit','start_hour',23,'end_hour',24,'box_id',box));

 -- refused
 FOR j IN SELECT unnest(ARRAY['{"enabled":true,"kind":"button","start_hour":-1,"end_hour":5}'::jsonb,'{"enabled":true,"kind":"button","start_hour":5,"end_hour":5}'::jsonb,
   '{"enabled":true,"kind":"button","start_hour":0,"end_hour":25}'::jsonb,'{"enabled":"true","kind":"button","start_hour":0,"end_hour":24}'::jsonb,
   '{"enabled":true,"kind":"button","start_hour":6,"end_hour":5}'::jsonb]) LOOP
  ok:=false; BEGIN PERFORM public.gm_r71_catch_save(O,c,j||jsonb_build_object('box_id',box)); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
  IF NOT ok THEN RAISE EXCEPTION 'R71 behaviour: bad catch saved: %',j; END IF;
 END LOOP;

 -- boundary: every window puts the minute inside it, a whole minute from the start, and at least one minute before the end
 FOR s IN 0..23 LOOP FOR e IN s+1..24 LOOP
  SELECT * INTO sch FROM public.gm_r71_schedule(c,s,e);
  SELECT * INTO sch2 FROM public.gm_r71_schedule(c,s,e);
  IF sch.opens_<sch.starts_ OR sch.opens_>sch.ends_-interval '1 minute' OR extract(second FROM sch.opens_-sch.starts_)<>0 THEN
   RAISE EXCEPTION 'R71 behaviour: window %-% opens at % (from % to %)',s,e,sch.opens_,sch.starts_,sch.ends_; END IF;
  IF sch.opens_<>sch2.opens_ THEN RAISE EXCEPTION 'R71 behaviour: the minute changed within the day'; END IF;
 END LOOP; END LOOP;

 -- refused: a switched-off catch answers off and stores nothing
 PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',false,'kind','button','start_hour',0,'end_hour',24,'box_id',box));
 j:=public.gm_r71_catch_claim(c,r,pa,ha); IF (j->>'won')::boolean OR j->>'phase'<>'off' THEN RAISE EXCEPTION 'R71 behaviour: off catch claimed: %',j; END IF;
 IF public.gm_r71_catch_state(c,r,pa,ha)->>'phase'<>'off' THEN RAISE EXCEPTION 'R71 behaviour: off catch state'; END IF;

 -- boundary: a window open now, but the box cannot be given (switched off). The claim fails, and no winner is stored.
 <<find>> FOR s IN 0..23 LOOP FOR e IN s+1..24 LOOP
  SELECT * INTO sch FROM public.gm_r71_schedule(c,s,e);
  IF now()>=sch.opens_ AND now()<sch.ends_ THEN found:=true; fs:=s; fe:=e; EXIT find; END IF;
 END LOOP; END LOOP;
 IF found THEN
  PERFORM public.gm_r71_catch_save(O,c,jsonb_build_object('enabled',true,'kind','button','start_hour',fs,'end_hour',fe,'box_id',box));
  PERFORM public.gm_r56_box_save(O,c,box,1,'{"design":"gift","title":"תפוס","active":false,"rewards":[{"kind":"points","amount":30}],"trigger":{"kind":"manual"}}');
  ok:=false; BEGIN PERFORM public.gm_r71_catch_claim(c,r,pa,ha); EXCEPTION WHEN SQLSTATE 'P2601' THEN ok:=true; END;
  IF NOT ok THEN RAISE EXCEPTION 'R71 behaviour: a claim of a box that is off did not fail'; END IF;
  IF EXISTS(SELECT 1 FROM public.gm_r71_catch_wins WHERE campaign_id=c) THEN RAISE EXCEPTION 'R71 behaviour: a winner was stored without a reward'; END IF;
  -- the box is back on: the next claim (another participant) wins
  PERFORM public.gm_r56_box_save(O,c,box,2,'{"design":"gift","title":"תפוס","active":true,"rewards":[{"kind":"points","amount":30}],"trigger":{"kind":"manual"}}');
  j:=public.gm_r71_catch_claim(c,r,pb,hb); IF NOT (j->>'won')::boolean THEN RAISE EXCEPTION 'R71 behaviour: claim after the failed one: %',j; END IF;
  IF (SELECT grant_id FROM public.gm_r71_catch_wins WHERE campaign_id=c) IS NULL THEN RAISE EXCEPTION 'R71 behaviour: the win has no grant'; END IF;
 ELSE
  RAISE NOTICE 'R71 behaviour: no window can be open in the first minutes after midnight; the claim step is skipped this run';
 END IF;

 -- refused: the campaign ended -> off, no new win
 UPDATE public.campaigns SET status='ENDED' WHERE id=c;
 DELETE FROM public.gm_r71_catch_wins WHERE campaign_id=c;
 j:=public.gm_r71_catch_claim(c,r,pa,ha); IF (j->>'won')::boolean OR j->>'phase'<>'off' THEN RAISE EXCEPTION 'R71 behaviour: ended campaign claimed: %',j; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r71_catch_wins WHERE campaign_id=c) THEN RAISE EXCEPTION 'R71 behaviour: a win on an ended campaign'; END IF;
 -- one winner a day is the table's primary key, not the client's word
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.gm_r71_catch_wins'::regclass AND contype='p') THEN RAISE EXCEPTION 'R71 behaviour: no primary key on wins'; END IF;
 RAISE NOTICE 'R71 behaviour PASS';
END $t$;
ROLLBACK;
