-- Behaviour test for R70 (applied on staging): a draw box, its edge cases and the stored result. Run after the full chain. Prints PASS.
-- Positive: a 1/99 box saves (the smallest legal weight), two rewards of the same kind are allowed in a draw, a draw is stored once and
--   opening the box shows the same reward (never re-drawn).
-- Refused: weights as text, a weight of 100 (it leaves no second reward), a draw with 9 rewards, two rewards of one kind outside a draw.
-- Boundary: a prize whose stock runs out is skipped and the draw gives the other reward; when nothing is left the box is "not available"
--   (P2601); max_grants stops the box exactly at its number.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000070b0a1','owner70b@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000070b0a1';
 c uuid; r uuid; grp uuid; pa uuid; box uuid; j jsonb; g uuid; ok boolean; i int; n int; k text; content0 jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R70 behaviour","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grp FROM public.campaign_groups WHERE campaign_id=c AND name='A';

 -- refused
 FOR k IN SELECT unnest(ARRAY[
   -- weights given as text
   '{"design":"gift","title":"T","mode":"draw","weights":["50","50"],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}',
   -- a weight of 100 (above 99)
   '{"design":"gift","title":"T","mode":"draw","weights":[100,0],"rewards":[{"kind":"points","amount":5},{"kind":"prize","name":"x"}],"trigger":{"kind":"manual"}}',
   -- a fraction
   '{"design":"gift","title":"T","mode":"draw","weights":[50.5,49.5],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}',
   -- 9 rewards (the limit is 8)
   '{"design":"gift","title":"T","mode":"draw","weights":[12,11,11,11,11,11,11,11,11],"rewards":[{"kind":"points","amount":1},{"kind":"points","amount":2},{"kind":"points","amount":3},{"kind":"points","amount":4},{"kind":"points","amount":5},{"kind":"points","amount":6},{"kind":"points","amount":7},{"kind":"points","amount":8},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}',
   -- two rewards of the same kind when the box gives everything
   '{"design":"gift","title":"T","rewards":[{"kind":"points","amount":5},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}',
   -- weights on a box that gives everything are ignored, but the number of weights must match in a draw
   '{"design":"gift","title":"T","mode":"draw","weights":[50,25,25],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}']) LOOP
  ok:=false; BEGIN PERFORM public.gm_r56_box_save(O,c,NULL,NULL,k::jsonb); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
  IF NOT ok THEN RAISE EXCEPTION 'R70 behaviour: refused box accepted: %',k; END IF;
 END LOOP;

 -- positive: the smallest weights (1 and 99), two point rewards in one draw, and the largest draw (8 rewards)
 j:=public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"1/99","mode":"draw","weights":[1,99],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":50}],"trigger":{"kind":"manual"}}');
 IF j->'box'->>'mode'<>'draw' OR j->'box'->'weights'<>'[1,99]'::jsonb THEN RAISE EXCEPTION 'R70 behaviour: 1/99 box: %',j; END IF;
 PERFORM public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"8","mode":"draw","weights":[16,12,12,12,12,12,12,12],"rewards":[{"kind":"points","amount":1},{"kind":"points","amount":2},{"kind":"points","amount":3},{"kind":"points","amount":4},{"kind":"points","amount":5},{"kind":"points","amount":6},{"kind":"points","amount":7},{"kind":"points","amount":8}],"trigger":{"kind":"manual"}}');

 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'בטא',grp,repeat('a',64),repeat('d',64));

 -- boundary: a prize with stock 1 at 99%, points at 1%. After the prize is gone, every draw gives the points.
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"מלאי","mode":"draw","weights":[99,1],"prize_stock":1,"rewards":[{"kind":"prize","name":"כדור"},{"kind":"points","amount":7}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 FOR i IN 1..12 LOOP PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid()); END LOOP;
 SELECT count(*) INTO n FROM public.gm_r56_box_grants WHERE box_id=box AND prize_name IS NOT NULL;
 IF n>1 THEN RAISE EXCEPTION 'R70 behaviour: prize given % times with stock 1',n; END IF;
 SELECT count(*) INTO n FROM public.gm_r56_box_grants WHERE box_id=box AND points=7;
 IF n<11 THEN RAISE EXCEPTION 'R70 behaviour: after the stock ran out the draw did not give the other reward (% of 12)',n; END IF;
 IF (SELECT prize_reserved FROM public.gm_r56_boxes WHERE id=box)>1 THEN RAISE EXCEPTION 'R70 behaviour: prize reserved beyond stock'; END IF;

 -- boundary: every reward ineligible -> not available (P2601). A draw of a prize (stock 1) and a code with no codes loaded.
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"ריק","mode":"draw","weights":[50,50],"prize_stock":1,"rewards":[{"kind":"prize","name":"כדור"},{"kind":"code","label":"קוד"}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid());  -- only the prize is eligible: it is taken
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2601' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R70 behaviour: an empty draw box still granted'; END IF;

 -- boundary: max_grants 2 -> the third manual grant is refused
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"שתיים","mode":"draw","weights":[50,50],"max_grants":2,"rewards":[{"kind":"points","amount":1},{"kind":"points","amount":2}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid());
 g:=(public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid())->>'grant_id')::uuid;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2601' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R70 behaviour: max_grants 2 gave a third box'; END IF;

 -- positive: the draw is stored once; opening shows exactly the stored reward, a second open changes nothing
 SELECT content INTO content0 FROM public.gm_r56_box_grants WHERE id=g;
 IF jsonb_array_length(content0)<>1 THEN RAISE EXCEPTION 'R70 behaviour: draw stored % rewards',jsonb_array_length(content0); END IF;
 PERFORM public.gm_r56_open_box(c,r,pa,repeat('a',64),g,gen_random_uuid());
 PERFORM public.gm_r56_open_box(c,r,pa,repeat('a',64),g,gen_random_uuid());
 IF (SELECT content FROM public.gm_r56_box_grants WHERE id=g)<>content0 OR (SELECT state FROM public.gm_r56_box_grants WHERE id=g)<>'OPENED' THEN
  RAISE EXCEPTION 'R70 behaviour: opening changed the drawn reward'; END IF;
 RAISE NOTICE 'R70 behaviour PASS';
END $t$;
ROLLBACK;
