-- Disposable-PG acceptance for R87 (M6: "the run is open" = ACTIVE and before ends_at). Run after the full chain. Prints PASS.
-- Attack that must fail: after the campaign's end time (the run still says ACTIVE, nothing ends it) a manager or a guide keeps
-- giving raffle tickets or boxes, and participants keep spinning the wheel and catching the daily box.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000087a1','owner87@test',now()),('00000000-0000-0000-0000-0000000087a2','guide87@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000087a1'; G uuid:='00000000-0000-0000-0000-0000000087a2';
 c uuid; r uuid; grp uuid; pa uuid; box uuid; j jsonb; ok boolean; h text:=repeat('a',64);
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R87 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grp FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,G,'guide',grp,ARRAY['read','review']);
 box:=(public.gm_r56_box_save(O,c,NULL,NULL,'{"design":"gift","title":"תיבה","rewards":[{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grp,h,repeat('d',64));
 INSERT INTO public.gm_r74_wheel(campaign_id,enabled,slices) VALUES(c,true,'[{"label":"חמש","points":5},{"label":"עשר","points":10}]');
 INSERT INTO public.gm_r71_catch(campaign_id,enabled,kind,start_hour,end_hour,box_id) VALUES(c,true,'button',0,23,box);
 PERFORM public.gm_r80_set_staff_tickets(O,c,true);

 -- inside the window everything works
 PERFORM public.gm_r78_grant(O,c,r,pa,2,'בזמן',gen_random_uuid());
 PERFORM public.gm_r80_staff_grant(G,c,r,pa,1,'בזמן',gen_random_uuid());
 PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid());

 -- the end time passes; the run row still says ACTIVE (nothing moves it to ENDED)
 -- (a free run: move its whole 72-hour entitlement back by 4 days, so the end time is a day ago and every free-run rule still holds)
 UPDATE public.campaign_runs SET starts_at=starts_at-interval '4 days', entitlement_activated_at=entitlement_activated_at-interval '4 days',
  entitlement_deadline_at=entitlement_deadline_at-interval '4 days', scheduled_end_at=scheduled_end_at-interval '4 days', ends_at=ends_at-interval '4 days' WHERE id=r;
 IF (SELECT status FROM public.campaign_runs WHERE id=r)<>'ACTIVE' THEN RAISE EXCEPTION 'fixture: run status changed'; END IF;

 ok:=false; BEGIN PERFORM public.gm_r78_grant(O,c,r,pa,2,'אחרי הסוף',gen_random_uuid()); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'manager gave tickets after the end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(G,c,r,pa,1,'אחרי הסוף',gen_random_uuid()); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'guide gave tickets after the end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r56_box_grant(O,c,box,pa,gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2606' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'box given after the end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r74_spin(c,r,pa,h); EXCEPTION WHEN SQLSTATE 'P2606' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'wheel spun after the end'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r71_catch_claim(c,r,pa,h); EXCEPTION WHEN SQLSTATE 'P2606' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'daily catch claimed after the end'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r74_spins WHERE campaign_id=c) THEN RAISE EXCEPTION 'a spin was stored'; END IF;
 IF (SELECT sum(tickets) FROM public.gm_r78_ticket_grants WHERE run_id=r)<>3 THEN RAISE EXCEPTION 'tickets changed after the end'; END IF;

 IF public.gm_r87_run_open(r) THEN RAISE EXCEPTION 'ended run reported open'; END IF;
 -- a cancelled run is closed too; bad input is still refused first
 UPDATE public.campaign_runs SET starts_at=starts_at+interval '4 days', entitlement_activated_at=entitlement_activated_at+interval '4 days',
  entitlement_deadline_at=entitlement_deadline_at+interval '4 days', scheduled_end_at=scheduled_end_at+interval '4 days', ends_at=ends_at+interval '4 days', status='CANCELLED' WHERE id=r;
 IF public.gm_r87_run_open(r) THEN RAISE EXCEPTION 'cancelled run open'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r78_grant(O,c,r,pa,2,'בוטל',gen_random_uuid()); EXCEPTION WHEN SQLSTATE '55000' THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'tickets on a cancelled run'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r74_spin(c,r,pa,'x'); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'bad credential not refused first'; END IF;
 IF public.gm_r87_run_open(NULL) THEN RAISE EXCEPTION 'null run open'; END IF;
 RAISE NOTICE 'R87 PASS';
END $t$;
ROLLBACK;
