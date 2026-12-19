-- Disposable-PG acceptance for R78 (flexible raffle tickets). Run after the migrations + candidates through R77 + R78. Last line prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000078a1','owner78@test'),('00000000-0000-0000-0000-0000000078a2','stranger78@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000078b1','00000000-0000-0000-0000-0000000078a1','ארגון 78');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000078c1','00000000-0000-0000-0000-0000000078b1','test-r78','בדיקה 78','school','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000078d1','00000000-0000-0000-0000-0000000078c1','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-0000000078e1','00000000-0000-0000-0000-0000000078c1','נועה'),
 ('00000000-0000-0000-0000-0000000078e2','00000000-0000-0000-0000-0000000078c1','דוד');
INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) SELECT id, repeat(right(id::text,1),64), now()+interval '1 day' FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000078c1';
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000078d1', id, campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000078c1';
COMMIT;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000078c1'; R uuid:='00000000-0000-0000-0000-0000000078d1'; O uuid:='00000000-0000-0000-0000-0000000078a1'; S uuid:='00000000-0000-0000-0000-0000000078a2';
 P1 uuid:='00000000-0000-0000-0000-0000000078e1'; P2 uuid:='00000000-0000-0000-0000-0000000078e2'; H1 text:=repeat('1',64); H2 text:=repeat('2',64);
 j jsonb; k jsonb; req uuid:=gen_random_uuid(); i int; rules text; sub uuid; mis uuid; n bigint;
BEGIN
 -- a stranger cannot grant, read the table, or grant to a person outside the run
 BEGIN PERFORM public.gm_r78_grant(S,C,R,P1,5,'x',gen_random_uuid()); RAISE EXCEPTION 'stranger granted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r78_ticket_table(S,C,R,NULL); RAISE EXCEPTION 'stranger read table'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- validation
 BEGIN PERFORM public.gm_r78_grant(O,C,R,P1,0,'x',gen_random_uuid()); RAISE EXCEPTION 'zero accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r78_grant(O,C,R,P1,101,'x',gen_random_uuid()); RAISE EXCEPTION '101 accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r78_grant(O,C,R,P1,5,'   ',gen_random_uuid()); RAISE EXCEPTION 'empty reason accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r78_grant(O,C,R,P1,5,repeat('א',121),gen_random_uuid()); RAISE EXCEPTION 'long reason accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r78_grant(O,C,R,gen_random_uuid(),5,'x',gen_random_uuid()); RAISE EXCEPTION 'unknown person accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- a grant, and replay of the same request changes nothing
 j:=public.gm_r78_grant(O,C,R,P1,5,'עזרה בארגון האירוע',req);
 IF (j->>'manual_total')::int<>5 OR (j->>'already_granted')::boolean THEN RAISE EXCEPTION 'grant: %',j; END IF;
 j:=public.gm_r78_grant(O,C,R,P1,5,'עזרה בארגון האירוע',req);
 IF (j->>'manual_total')::int<>5 OR NOT (j->>'already_granted')::boolean THEN RAISE EXCEPTION 'replay: %',j; END IF;
 BEGIN PERFORM public.gm_r78_grant(O,C,R,P1,6,'עזרה בארגון האירוע',req); RAISE EXCEPTION 'reused request id accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=C AND action='raffle.tickets.granted')<>1 THEN RAISE EXCEPTION 'audit rows wrong'; END IF;
 -- the ledger is append-only
 BEGIN UPDATE public.gm_r78_ticket_grants SET tickets=99; RAISE EXCEPTION 'update allowed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'update allowed' THEN RAISE; END IF; END;
 BEGIN DELETE FROM public.gm_r78_ticket_grants; RAISE EXCEPTION 'delete allowed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'delete allowed' THEN RAISE; END IF; END;
 -- cap 1000 per person (5 already granted): 9 x 100 = 905 ok, then 100 more passes 1000? 905+100=1005 -> refused
 FOR i IN 1..9 LOOP PERFORM public.gm_r78_grant(O,C,R,P1,100,'מענק '||i,gen_random_uuid()); END LOOP;
 BEGIN PERFORM public.gm_r78_grant(O,C,R,P1,100,'יותר מדי',gen_random_uuid()); RAISE EXCEPTION 'cap passed'; EXCEPTION WHEN SQLSTATE 'P2602' THEN NULL; END;
 PERFORM public.gm_r78_grant(O,C,R,P1,95,'עד הסוף',gen_random_uuid());
 IF (SELECT sum(tickets) FROM public.gm_r78_ticket_grants WHERE profile_id=P1)<>1000 THEN RAISE EXCEPTION 'sum not 1000'; END IF;
 -- participant view: credentials checked, own numbers only
 BEGIN PERFORM public.gm_r78_my_tickets(C,R,P1,H2); RAISE EXCEPTION 'wrong credential accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r78_my_tickets(C,R,P2,H2);
 IF (j->>'manager')::int<>0 OR (j->>'total')::int<>0 THEN RAISE EXCEPTION 'other person sees grants: %',j; END IF;
 j:=public.gm_r78_my_tickets(C,R,P1,H1);
 IF (j->>'manager')::int<>1000 OR (j->>'daily')::int<>0 OR (j->>'tasks')::int<>0 OR (j->>'total')::int<>1000 OR (j->>'counts_in_final')::boolean THEN RAISE EXCEPTION 'my tickets: %',j; END IF;
 IF jsonb_array_length(j->'grants')<>11 THEN RAISE EXCEPTION 'grant list: %',j; END IF;
 -- gate OFF (rules not approved): the final pool does NOT include manager tickets, chance counts only the daily pool
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]);
 IF n<>0 THEN RAISE EXCEPTION 'pool without approved rules: %',n; END IF;
 -- a daily surprise ticket for P2 (always counts)
 INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,award_kind,amount) VALUES(C,R,P2,current_date,'BONUS_TICKET',1);
 -- a task ticket for P2: mission pays 3 tickets per step, one approved report of quantity 1
 INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,verify_mode) VALUES(gen_random_uuid(),C,'משימה','custom','פעולות',1,10,3,'MANUAL') RETURNING id INTO mis;
 INSERT INTO public.submissions(id,campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status)
  VALUES(gen_random_uuid(),C,R,mis,P2,gen_random_uuid(),'{"step_size":1,"points_per_step":10,"entries_per_step":3,"impact_unit":"פעולות","verify_mode":"MANUAL"}',1,'PENDING') RETURNING id INTO sub;
 PERFORM public.gm_approve(O,sub);
 IF (SELECT amount FROM public.reward_ledger WHERE submission_id=sub)<>3 THEN RAISE EXCEPTION 'task did not pay 3 tickets'; END IF;
 j:=public.gm_r78_my_tickets(C,R,P2,H2);
 IF (j->>'daily')::int<>1 OR (j->>'tasks')::int<>3 OR (j->>'total')::int<>4 THEN RAISE EXCEPTION 'P2 sources: %',j; END IF;
 -- gate OFF: only the daily ticket is in the final pool, so P2 has 100% of 1 ticket
 IF (j->>'final_tickets')::int<>1 OR (j->>'final_pool')::int<>1 OR (j->>'chance_pct')::numeric<>100 THEN RAISE EXCEPTION 'gate off odds: %',j; END IF;
 -- gate ON: approve rules that contain the opt-in line, with the matching hash
 rules:='חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS';
 INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES(C,rules,O) ON CONFLICT(campaign_id) DO UPDATE SET rules_text=excluded.rules_text;
 INSERT INTO public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by) VALUES(C,'פרס',encode(extensions.digest(convert_to(rules,'UTF8'),'sha256'),'hex'),O);
 INSERT INTO public.gm_r36_final_plans(campaign_id,prizes,approved_by) VALUES(C,'[{"name":"פרס א"},{"name":"פרס ב"}]',O);
 IF NOT public.gm_r37_task_final(C) THEN RAISE EXCEPTION 'gate did not open'; END IF;
 -- pool = 1 daily + 3 task + 1000 manager
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]);
 IF n<>1004 THEN RAISE EXCEPTION 'pool with gate: %',n; END IF;
 -- the daily draw (p_day set) never sees task or manager tickets
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,current_date,ARRAY[]::uuid[]);
 IF n<>1 THEN RAISE EXCEPTION 'daily pool leaked: %',n; END IF;
 -- an excluded winner is out of the pool
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[P1]);
 IF n<>4 THEN RAISE EXCEPTION 'exclusion: %',n; END IF;
 j:=public.gm_r78_my_tickets(C,R,P1,H1);
 IF NOT (j->>'counts_in_final')::boolean OR (j->>'final_tickets')::int<>1000 OR (j->>'final_pool')::int<>1004 OR (j->>'chance_pct')::numeric<>99.6 THEN RAISE EXCEPTION 'gate on odds P1: %',j; END IF;
 -- the real picker still works and only ever returns someone with tickets
 SELECT count(*) INTO n FROM public.gm_raffle_pick_entry(C,R,NULL,ARRAY[]::uuid[]) e WHERE e.winner_profile IN (P1,P2);
 IF n<>1 THEN RAISE EXCEPTION 'picker'; END IF;
 -- manager table: sources add up, sorted, strangers refused
 k:=public.gm_r78_ticket_table(O,C,R,NULL);
 IF (k->>'people')::int<>2 OR (k->>'tickets')::int<>1004 OR k->'rows'->0->>'name'<>'נועה' OR (k->'rows'->0->>'manager')::int<>1000
  OR (k->'rows'->1->>'daily')::int<>1 OR (k->'rows'->1->>'tasks')::int<>3 THEN RAISE EXCEPTION 'table: %',k; END IF;
 -- search by name: prefix, case-insensitive, wildcards are literal
 k:=public.gm_r78_ticket_table(O,C,R,'דו');
 IF (k->>'people')::int<>1 OR k->'rows'->0->>'name'<>'דוד' THEN RAISE EXCEPTION 'search: %',k; END IF;
 k:=public.gm_r78_ticket_table(O,C,R,'%');
 IF (k->>'people')::int<>0 THEN RAISE EXCEPTION 'wildcard leaked: %',k; END IF;
 -- people with no tickets are listed too (so the manager can give them the first ones)
 INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES('00000000-0000-0000-0000-0000000078e3',C,'שירה');
 INSERT INTO public.participations(run_id,profile_id,campaign_id) VALUES(R,'00000000-0000-0000-0000-0000000078e3',C);
 k:=public.gm_r78_ticket_table(O,C,R,NULL);
 IF (k->>'people')::int<>3 OR k->'rows'->2->>'name'<>'שירה' OR (k->'rows'->2->>'total')::int<>0 THEN RAISE EXCEPTION 'zero-ticket person missing: %',k; END IF;
 -- the function surface is closed to client roles
 IF has_function_privilege('anon','public.gm_r78_grant(uuid,uuid,uuid,uuid,integer,text,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r78_ticket_table(uuid,uuid,uuid,text)','EXECUTE')
  OR has_table_privilege('anon','public.gm_r78_ticket_grants','SELECT') OR has_table_privilege('authenticated','public.gm_r78_ticket_grants','SELECT') THEN RAISE EXCEPTION 'client role can reach R78'; END IF;
 RAISE NOTICE 'R78 PASS';
END $t$;
