-- Disposable-PG acceptance for R88 (M7: raffle ticket caps + a final draw that works on a big pool). Run after the full chain. Prints PASS.
-- Attack that must fail: one participant earns 1,000,000 task tickets with one approved report (entries_per_step 100000 x 10),
-- takes over the odds, and the final draw stops with "Too many tickets" (so no approved draw can run at all).
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000088a1','owner88@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000088b1','00000000-0000-0000-0000-0000000088a1','ארגון 88');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000088c1','00000000-0000-0000-0000-0000000088b1','test-r88','בדיקה 88','school','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000088d1','00000000-0000-0000-0000-0000000088c1','TRIAL',now()-interval '60 days',now()+interval '30 days',100000);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-0000000088e1','00000000-0000-0000-0000-0000000088c1','תוקף'),
 ('00000000-0000-0000-0000-0000000088e2','00000000-0000-0000-0000-0000000088c1','ותיק'),
 ('00000000-0000-0000-0000-0000000088e3','00000000-0000-0000-0000-0000000088c1','רגיל');
INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) SELECT id, repeat(right(id::text,1),64), now()+interval '1 day' FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000088c1';
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000088d1', id, campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000088c1';
-- the approved rules count task and manager tickets in the final pool
INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES('00000000-0000-0000-0000-0000000088c1','חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS','00000000-0000-0000-0000-0000000088a1')
 ON CONFLICT(campaign_id) DO UPDATE SET rules_text=excluded.rules_text;
INSERT INTO public.gm_r27_raffle_approvals(campaign_id,prize_name,terms_sha256,approved_by)
 VALUES('00000000-0000-0000-0000-0000000088c1','פרס',encode(extensions.digest(convert_to('חוקי ההגרלה'||E'\n'||'FINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS','UTF8'),'sha256'),'hex'),'00000000-0000-0000-0000-0000000088a1');
INSERT INTO public.gm_r36_final_plans(campaign_id,prizes,approved_by) VALUES('00000000-0000-0000-0000-0000000088c1','[{"name":"פרס א"},{"name":"פרס ב"},{"name":"פרס ג"}]','00000000-0000-0000-0000-0000000088a1');
COMMIT;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000088c1'; R uuid:='00000000-0000-0000-0000-0000000088d1'; O uuid:='00000000-0000-0000-0000-0000000088a1';
 P1 uuid:='00000000-0000-0000-0000-0000000088e1'; P2 uuid:='00000000-0000-0000-0000-0000000088e2'; P3 uuid:='00000000-0000-0000-0000-0000000088e3';
 big uuid; small uuid; sub uuid; i int; n bigint; j jsonb; pick record; aw jsonb; t0 timestamptz;
 snap text:='{"step_size":1,"points_per_step":1,"entries_per_step":%s,"impact_unit":"פעולות","verify_mode":"MANUAL"}';
BEGIN
 IF NOT public.gm_r37_task_final(C) THEN RAISE EXCEPTION 'fixture: gate closed'; END IF;
 INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,verify_mode) VALUES(gen_random_uuid(),C,'ענקית','custom','פעולות',1,1,100000,'MANUAL') RETURNING id INTO big;
 INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,verify_mode) VALUES(gen_random_uuid(),C,'קטנה','custom','פעולות',1,1,80,'MANUAL') RETURNING id INTO small;

 -- the attack: one approved report of quantity 10 on a 100,000-tickets-per-step task = 1,000,000 tickets in one ledger row
 INSERT INTO public.submissions(id,campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status)
  VALUES(gen_random_uuid(),C,R,big,P1,gen_random_uuid(),format(snap,100000)::jsonb,10,'PENDING') RETURNING id INTO sub;
 PERFORM public.gm_approve(O,sub);
 IF (SELECT amount FROM public.reward_ledger WHERE submission_id=sub)<>1000000 THEN RAISE EXCEPTION 'fixture: ledger is not 1,000,000'; END IF;
 -- counted: 100 a day
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) WHERE profile_id=P1;
 IF n<>100 THEN RAISE EXCEPTION 'attacker counted % tickets, not 100',n; END IF;
 -- and the final draw runs (it used to stop with "Too many tickets" above 500,000)
 SELECT * INTO pick FROM public.gm_raffle_pick_entry(C,R,NULL,ARRAY[]::uuid[]);
 IF pick.eligible_tickets<>100 OR pick.winner_profile<>P1 THEN RAISE EXCEPTION 'draw with the attacker: %',row_to_json(pick); END IF;

 -- daily cap across two reports of the same day: 80 + 80 earned, 100 counted (80 + 20)
 FOR i IN 1..2 LOOP
  INSERT INTO public.submissions(id,campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status)
   VALUES(gen_random_uuid(),C,R,small,P3,gen_random_uuid(),format(snap,80)::jsonb,1,'PENDING') RETURNING id INTO sub;
  PERFORM public.gm_approve(O,sub);
 END LOOP;
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) WHERE profile_id=P3;
 IF n<>100 THEN RAISE EXCEPTION 'two reports same day counted %',n; END IF;

 -- run cap: 40 reports of 80 on 40 different days (3,200 earned) + 1,000 manager tickets = 3,000 counted (oldest first)
 FOR i IN 1..40 LOOP
  INSERT INTO public.submissions(id,campaign_id,run_id,mission_id,profile_id,client_request_id,rules_snapshot,quantity,status)
   VALUES(gen_random_uuid(),C,R,small,P2,gen_random_uuid(),format(snap,80)::jsonb,1,'PENDING') RETURNING id INTO sub;
  PERFORM public.gm_approve(O,sub);
 END LOOP;
 -- fixture only: spread those 40 ledger rows over 40 earlier days (the ledger is append-only, so its guard is paused inside this rolled-back test)
 ALTER TABLE public.reward_ledger DISABLE TRIGGER immutable_reward_ledger;
 UPDATE public.reward_ledger l SET created_at=now()-make_interval(days=>x.k::int)
  FROM (SELECT id,row_number() OVER (ORDER BY id) AS k FROM public.reward_ledger WHERE profile_id=P2) x WHERE l.id=x.id;
 ALTER TABLE public.reward_ledger ENABLE TRIGGER immutable_reward_ledger;
 FOR i IN 1..10 LOOP PERFORM public.gm_r78_grant(O,C,R,P2,100,'מענק '||i,gen_random_uuid()); END LOOP;
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]) WHERE profile_id=P2;
 IF n<>3000 THEN RAISE EXCEPTION 'run cap: % counted, not 3000',n; END IF;
 -- the participant's odds use the same capped pool (100 + 100 + 3000)
 j:=public.gm_r78_my_tickets(C,R,P1,repeat('1',64));
 IF (j->>'final_tickets')::bigint<>100 OR (j->>'final_pool')::bigint<>3200 THEN RAISE EXCEPTION 'my tickets: %',j; END IF;
 -- a daily draw is not touched by the caps
 SELECT coalesce(sum(weight),0) INTO n FROM public.gm_r37_raffle_entries(C,R,current_date,ARRAY[]::uuid[]);
 IF n<>0 THEN RAISE EXCEPTION 'daily pool: %',n; END IF;

 -- a big pool: 1,100 more participants with 1,000 manager tickets each = 1,100,000 tickets in 11,000 weighted rows (never one row per ticket)
 INSERT INTO public.participant_profiles(id,campaign_id,alias) SELECT ('00000000-0000-0000-0000-'||lpad(to_hex(k+1000000),12,'0'))::uuid,C,'משתתף '||k FROM generate_series(1,1100) k;
 INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT R,('00000000-0000-0000-0000-'||lpad(to_hex(k+1000000),12,'0'))::uuid,C FROM generate_series(1,1100) k;
 INSERT INTO public.gm_r78_ticket_grants(campaign_id,run_id,profile_id,request_id,tickets,reason,granted_by)
  SELECT C,R,('00000000-0000-0000-0000-'||lpad(to_hex(k+1000000),12,'0'))::uuid,gen_random_uuid(),100,'מאגר גדול',O FROM generate_series(1,1100) k, generate_series(1,10) g;
 SELECT count(*),coalesce(sum(weight),0) INTO i,n FROM public.gm_r37_raffle_entries(C,R,NULL,ARRAY[]::uuid[]);
 IF n<>1103200 THEN RAISE EXCEPTION 'big pool weight %',n; END IF;
 IF i>12000 THEN RAISE EXCEPTION 'entries are expanded per ticket: % rows',i; END IF;
 t0:=clock_timestamp();
 SELECT * INTO pick FROM public.gm_raffle_pick_entry(C,R,NULL,ARRAY[]::uuid[]);
 IF pick.eligible_tickets<>1103200 OR pick.winner_profile IS NULL OR pick.selected_index NOT BETWEEN 0 AND 1103199 THEN RAISE EXCEPTION 'big draw: %',row_to_json(pick); END IF;
 aw:=public.gm_raffle_pick_awards(C,R,NULL,'["פרס א","פרס ב","פרס ג"]');
 IF jsonb_array_length(aw)<>3 OR EXISTS(SELECT 1 FROM jsonb_array_elements(aw) e WHERE e->>'state'<>'AWARDED')
  OR (SELECT count(DISTINCT e->>'winner_alias') FROM jsonb_array_elements(aw) e)<>3 THEN RAISE EXCEPTION 'big awards: %',aw; END IF;
 RAISE NOTICE 'R88 big pool: % tickets in % rows, one pick + three awards in % ms',n,i,round(extract(epoch FROM clock_timestamp()-t0)*1000);
 RAISE NOTICE 'R88 PASS';
END $t$;
