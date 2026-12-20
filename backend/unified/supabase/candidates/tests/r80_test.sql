-- Disposable-PG acceptance for R80 (who may give raffle tickets). Run after the full chain through R80. Last line prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000080a1','owner80@test'),('00000000-0000-0000-0000-0000000080a2','guideA80@test'),
 ('00000000-0000-0000-0000-0000000080a3','viewer80@test'),('00000000-0000-0000-0000-0000000080a4','comgr80@test'),('00000000-0000-0000-0000-0000000080a5','teacherNoBonus80@test'),('00000000-0000-0000-0000-0000000080a6','guideB80@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000080b1','00000000-0000-0000-0000-0000000080a1','ארגון 80');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080b1','test-r80','בדיקה 80','school','FREE_ACTIVE');
INSERT INTO public.campaign_groups(id,campaign_id,name) VALUES ('00000000-0000-0000-0000-0000000080f1','00000000-0000-0000-0000-0000000080c1','א1'),('00000000-0000-0000-0000-0000000080f2','00000000-0000-0000-0000-0000000080c1','ב2');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000080d1','00000000-0000-0000-0000-0000000080c1','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias,group_id) VALUES
 ('00000000-0000-0000-0000-0000000080e1','00000000-0000-0000-0000-0000000080c1','נועה','00000000-0000-0000-0000-0000000080f1'),
 ('00000000-0000-0000-0000-0000000080e2','00000000-0000-0000-0000-0000000080c1','דוד','00000000-0000-0000-0000-0000000080f2');
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000080d1', id, campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000080c1';
INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES
 ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080a2','guide','00000000-0000-0000-0000-0000000080f1',ARRAY['read','review']),
 ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080a3','viewer',NULL,ARRAY['read']),
 ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080a4','manager',NULL,ARRAY['read','review']),
 ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080a5','guide','00000000-0000-0000-0000-0000000080f1',ARRAY['read','review']),
 ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080a6','guide','00000000-0000-0000-0000-0000000080f2',ARRAY['read','review']);
INSERT INTO public.gm_r63_teachers(campaign_id,user_id,can_mark,can_bonus,created_by) VALUES ('00000000-0000-0000-0000-0000000080c1','00000000-0000-0000-0000-0000000080a5',true,false,'00000000-0000-0000-0000-0000000080a1');
COMMIT;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000080c1'; R uuid:='00000000-0000-0000-0000-0000000080d1';
 O uuid:='00000000-0000-0000-0000-0000000080a1'; GA uuid:='00000000-0000-0000-0000-0000000080a2'; V uuid:='00000000-0000-0000-0000-0000000080a3'; M uuid:='00000000-0000-0000-0000-0000000080a4'; T uuid:='00000000-0000-0000-0000-0000000080a5'; GB uuid:='00000000-0000-0000-0000-0000000080a6';
 P1 uuid:='00000000-0000-0000-0000-0000000080e1'; P2 uuid:='00000000-0000-0000-0000-0000000080e2'; j jsonb; req uuid:=gen_random_uuid(); i int; ok boolean;
BEGIN
 -- the R78 fix: a viewer or a guide can no longer give tickets freely; the owner and a co-manager can
 ok:=false; BEGIN PERFORM public.gm_r78_grant(V,C,R,P1,5,'x',gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'viewer granted'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r78_grant(GA,C,R,P1,5,'x',gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'guide granted freely'; END IF;
 PERFORM public.gm_r78_grant(O,C,R,P2,10,'עזרה',gen_random_uuid());
 PERFORM public.gm_r78_grant(M,C,R,P2,10,'עזרה',gen_random_uuid());
 -- off by default: the guide sees the view but cannot give
 j:=public.gm_r80_staff_ticket_view(GA,C,R);
 IF (j->>'enabled')::boolean OR (j->>'left_today')::int<>30 OR jsonb_array_length(j->'rows')<>1 OR j->'rows'->0->>'name'<>'נועה' THEN RAISE EXCEPTION 'view wrong: %',j; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,P1,1,'השתתפות',gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2603' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'gave while off'; END IF;
 -- only the owner or a co-manager switches it; a guide or viewer cannot
 ok:=false; BEGIN PERFORM public.gm_r80_set_staff_tickets(GA,C,true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'guide switched'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_set_staff_tickets(V,C,true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'viewer switched'; END IF;
 PERFORM public.gm_r80_set_staff_tickets(M,C,true);
 IF NOT (public.gm_r80_staff_tickets_state(O,C)->>'enabled')::boolean THEN RAISE EXCEPTION 'state wrong'; END IF;
 -- own group only; a teacher with bonus off cannot; a viewer is not a giver
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,P2,1,'השתתפות',gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'other group'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(T,C,R,P1,1,'השתתפות',gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'teacher without bonus gave'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(V,C,R,P1,1,'השתתפות',gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'viewer gave'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_ticket_view(T,C,R); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'teacher without bonus viewed'; END IF;
 -- 1..5 per grant, reason required
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,P1,6,'x',gen_random_uuid()); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION '6 accepted'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,P1,1,'  ',gen_random_uuid()); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'empty reason'; END IF;
 -- a grant, its replay, and a reused id
 j:=public.gm_r80_staff_grant(GA,C,R,P1,3,'השתתפות פעילה',req);
 IF (j->>'already_granted')::boolean OR (j->>'given_today')::int<>3 OR (j->>'left_today')::int<>27 THEN RAISE EXCEPTION 'grant wrong: %',j; END IF;
 j:=public.gm_r80_staff_grant(GA,C,R,P1,3,'השתתפות פעילה',req);
 IF NOT (j->>'already_granted')::boolean OR (j->>'given_today')::int<>3 THEN RAISE EXCEPTION 'replay wrong: %',j; END IF;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,P1,2,'השתתפות פעילה',req); EXCEPTION WHEN unique_violation THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'reused id'; END IF;
 -- 5 a day to one student from one giver
 PERFORM public.gm_r80_staff_grant(GA,C,R,P1,2,'עזרה לחבר',gen_random_uuid());
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,P1,1,'עוד',gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2605' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'per-student cap'; END IF;
 -- 30 a day per giver (yesterday's grants do not count): fill the giver's day with rows dated today for other students of the group
 INSERT INTO public.participant_profiles(id,campaign_id,alias,group_id) SELECT gen_random_uuid(),C,'תלמיד '||g,'00000000-0000-0000-0000-0000000080f1' FROM generate_series(1,6) g;
 INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT R,id,campaign_id FROM public.participant_profiles WHERE campaign_id=C AND alias LIKE 'תלמיד %';
 FOR i IN 1..5 LOOP PERFORM public.gm_r80_staff_grant(GA,C,R,(SELECT id FROM public.participant_profiles WHERE alias='תלמיד '||i AND campaign_id=C),5,'מצוין',gen_random_uuid()); END LOOP;
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GA,C,R,(SELECT id FROM public.participant_profiles WHERE alias='תלמיד 6' AND campaign_id=C),1,'מצוין',gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2604' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'per-giver cap'; END IF;
 j:=public.gm_r80_staff_ticket_view(GA,C,R);
 IF (j->>'given_today')::int<>30 OR (j->>'left_today')::int<>0 THEN RAISE EXCEPTION 'view after caps wrong: %',j; END IF;
 -- another guide of another group has their own day
 PERFORM public.gm_r80_staff_grant(GB,C,R,P2,5,'עזרה',gen_random_uuid());
 -- staff tickets join the same pool as manager tickets (the participant view counts them as manager tickets)
 IF (SELECT sum(tickets) FROM public.gm_r78_ticket_grants WHERE run_id=R AND profile_id=P1)<>5 OR (SELECT sum(tickets) FROM public.gm_r78_ticket_grants WHERE run_id=R AND profile_id=P2)<>25 THEN RAISE EXCEPTION 'ledger totals wrong'; END IF;
 -- switching off stops giving again
 PERFORM public.gm_r80_set_staff_tickets(O,C,false);
 ok:=false; BEGIN PERFORM public.gm_r80_staff_grant(GB,C,R,P2,1,'x',gen_random_uuid()); EXCEPTION WHEN SQLSTATE 'P2603' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'gave after off'; END IF;
 -- the ledger stays append-only, and client roles have no access
 ok:=false; BEGIN UPDATE public.gm_r78_ticket_grants SET tickets=1 WHERE run_id=R; EXCEPTION WHEN OTHERS THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'ledger mutable'; END IF;
 IF has_function_privilege('authenticated','public.gm_r80_staff_grant(uuid,uuid,uuid,uuid,integer,text,uuid)','EXECUTE') OR has_table_privilege('anon','public.gm_r80_staff_tickets','SELECT') THEN RAISE EXCEPTION 'client role access'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=C AND action='raffle.tickets.staff_granted')<>8 THEN RAISE EXCEPTION 'audit rows: %',(SELECT count(*) FROM public.audit_events WHERE campaign_id=C AND action='raffle.tickets.staff_granted'); END IF;
 RAISE NOTICE 'R80 PASS';
END $t$;
