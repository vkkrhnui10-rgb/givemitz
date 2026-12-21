-- Disposable-PG acceptance for R70 (boxes that draw one reward by percent, and ticket rewards). Run after the full chain. Prints PASS.
-- A1: R56's raffle_ticket kind and the R56 pick_mode key stay "locked" (P2302), not "invalid" (22023), so the old R56 test passes again.
-- L14 (finish 3): the draw uses gen_random_bytes, not random().
-- Also: a valid draw box saves and grants exactly one stored reward; a guide cannot save boxes; bad weights are refused.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000070a1','owner70@test',now()),('00000000-0000-0000-0000-0000000070a2','guide70@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000070a1'; G uuid:='00000000-0000-0000-0000-0000000070a2';
 c uuid; r uuid; grp uuid; pa uuid; box uuid; tbox uuid; j jsonb; g1 uuid; g2 uuid; ok boolean; i int; k text;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R70 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grp FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,G,'guide',grp,ARRAY['read','review']);

 -- A1: locked, not invalid
 ok:=false; BEGIN PERFORM public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"T","rewards":[{"kind":"raffle_ticket"}],"trigger":{"kind":"manual"}}'); EXCEPTION WHEN SQLSTATE 'P2302' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'raffle_ticket not locked'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"T","pick_mode":"random","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}'); EXCEPTION WHEN SQLSTATE 'P2302' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'pick_mode random not locked'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"T","rewards":[{"kind":"group_points","amount":5}],"trigger":{"kind":"manual"}}'); EXCEPTION WHEN SQLSTATE 'P2302' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'group_points not locked'; END IF;
 -- bad input: weights that do not add up to 100, a weight of 0, one reward only, an unknown mode
 FOR k IN SELECT unnest(ARRAY[
   '{"design":"gift","title":"T","mode":"draw","weights":[50,40],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}',
   '{"design":"gift","title":"T","mode":"draw","weights":[100,0],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":9}],"trigger":{"kind":"manual"}}',
   '{"design":"gift","title":"T","mode":"draw","weights":[100],"rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}',
   '{"design":"gift","title":"T","mode":"lottery","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}']) LOOP
  ok:=false; BEGIN PERFORM public.gm_r56_box_save(O,c,NULL,NULL,k::jsonb); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
  IF NOT ok THEN RAISE EXCEPTION 'bad box accepted: %',k; END IF;
 END LOOP;
 -- permission: a guide cannot create a box
 ok:=false; BEGIN PERFORM public.gm_r56_box_save(G,c,NULL,NULL,'{"design":"gift","title":"T","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'guide saved a box'; END IF;

 -- the valid path: a draw box (70/30) and a ticket box
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"הגרלה","mode":"draw","weights":[70,30],"rewards":[{"kind":"points","amount":5},{"kind":"points","amount":50}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 IF (SELECT pick_mode FROM public.gm_r56_boxes WHERE id=box)<>'draw' THEN RAISE EXCEPTION 'draw box not stored'; END IF;
 tbox:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"festive","title":"כרטיס","rewards":[{"kind":"ticket","label":"כרטיס לטיול"}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grp,repeat('a',64),repeat('d',64));
 FOR i IN 1..10 LOOP
  j:=public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid());
  IF (j->>'points')::int NOT IN (5,50) THEN RAISE EXCEPTION 'draw gave %',j; END IF;
  IF jsonb_array_length((SELECT content FROM public.gm_r56_box_grants WHERE id=(j->>'grant_id')::uuid))<>1 THEN RAISE EXCEPTION 'draw stored more than one reward'; END IF;
 END LOOP;
 -- L14 (finish 3): the draw takes its randomness from the CSPRNG (gen_random_bytes), never from random()
 SELECT prosrc INTO k FROM pg_proc WHERE oid='public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)'::regprocedure;
 IF k LIKE '%random()%' OR k NOT LIKE '%extensions.gen_random_bytes(8)%' THEN RAISE EXCEPTION 'L14: box draw still uses random()'; END IF;
 -- tickets get the next number of their box
 g1:=(public.gm_r56_box_grant(O,c,tbox,pa,gen_random_uuid())->>'grant_id')::uuid;
 g2:=(public.gm_r56_box_grant(O,c,tbox,pa,gen_random_uuid())->>'grant_id')::uuid;
 IF (SELECT content->0->>'number' FROM public.gm_r56_box_grants WHERE id=g1)<>'1' OR (SELECT content->0->>'number' FROM public.gm_r56_box_grants WHERE id=g2)<>'2' THEN
  RAISE EXCEPTION 'ticket numbers: %, %',(SELECT content FROM public.gm_r56_box_grants WHERE id=g1),(SELECT content FROM public.gm_r56_box_grants WHERE id=g2); END IF;
 -- a guide still only reads the list (cannot manage)
 j:=public.gm_r56_box_list(G,c);
 IF j->>'can_manage'<>'false' THEN RAISE EXCEPTION 'guide list: %',j; END IF;
 RAISE NOTICE 'R70 PASS';
END $t$;
ROLLBACK;
