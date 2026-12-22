-- Behaviour test for R87 ("the run is open" = ACTIVE and before ends_at; applied on staging). Run after the full chain. Prints PASS.
-- Positive: two seconds before the end time a manager gives tickets, the owner gives a box and a participant spins the wheel.
-- Refused: a run whose row says ENDED even though its end time is still ahead; once the end time passes, a replay of a ticket request
--   that was given in time is also refused (55000), and nothing is given twice.
-- Boundary: the same calls, a moment after the end time (the run row still says ACTIVE): tickets 55000, box and wheel P2606.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000087b0a1','owner87b@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000087b0a1';
 c uuid; r uuid; grp uuid; pa uuid; box uuid; ok boolean; h text:=repeat('a',64); req uuid:=gen_random_uuid(); d interval;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R87 behaviour","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grp FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"תיבה","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grp,h,repeat('d',64));
 INSERT INTO public.gm_r74_wheel(campaign_id,enabled,slices) VALUES(c,true,'[{"label":"חמש","points":5},{"label":"עשר","points":10}]');

 -- refused: the row says ENDED, the end time is still ahead
 UPDATE public.campaign_runs SET status='ENDED' WHERE id=r;
 ok:=false; BEGIN PERFORM public.gm_r78_grant(O,c,r,pa,1,'סגור',gen_random_uuid()); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R87 behaviour: tickets on an ENDED run'; END IF;
 IF public.gm_r87_run_open(r) THEN RAISE EXCEPTION 'R87 behaviour: an ENDED run reported open'; END IF;
 UPDATE public.campaign_runs SET status='ACTIVE' WHERE id=r;

 -- move the free run's whole 72-hour entitlement so that its end time is two seconds from now (every free-run rule still holds)
 SELECT ends_at-(clock_timestamp()+interval '2 seconds') INTO d FROM public.campaign_runs WHERE id=r;
 UPDATE public.campaign_runs SET starts_at=starts_at-d, entitlement_activated_at=entitlement_activated_at-d,
  entitlement_deadline_at=entitlement_deadline_at-d, scheduled_end_at=scheduled_end_at-d, ends_at=ends_at-d WHERE id=r;

 -- positive: just before the end
 IF NOT public.gm_r87_run_open(r) THEN RAISE EXCEPTION 'R87 behaviour: the run is not open two seconds before its end'; END IF;
 PERFORM public.gm_r78_grant(O,c,r,pa,2,'בזמן',req);
 PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid());
 PERFORM public.gm_r74_spin(c,r,pa,h);

 -- boundary: a moment after the end
 PERFORM pg_sleep(2.3);
 IF public.gm_r87_run_open(r) THEN RAISE EXCEPTION 'R87 behaviour: the run is open after its end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r78_grant(O,c,r,pa,2,'מאוחר',gen_random_uuid()); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R87 behaviour: tickets a moment after the end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2606' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R87 behaviour: a box a moment after the end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r74_spin(c,r,pa,h); EXCEPTION WHEN SQLSTATE 'P2606' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R87 behaviour: a spin a moment after the end'; END IF;
 -- refused: replaying the in-time ticket request after the end; still exactly one grant
 ok:=false; BEGIN PERFORM public.gm_r78_grant(O,c,r,pa,2,'בזמן',req); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R87 behaviour: a replay after the end was answered'; END IF;
 IF (SELECT count(*) FROM public.gm_r78_ticket_grants WHERE run_id=r)<>1 OR (SELECT count(*) FROM public.gm_r56_box_grants WHERE run_id=r)<>1
  OR (SELECT count(*) FROM public.gm_r74_spins WHERE run_id=r)<>1 THEN RAISE EXCEPTION 'R87 behaviour: something was given after the end'; END IF;
 RAISE NOTICE 'R87 behaviour PASS';
END $t$;
ROLLBACK;
