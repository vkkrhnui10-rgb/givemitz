-- Disposable local PG17 only, baseline + candidates through R37. All changes roll back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c3700000-0000-4000-8000-000000000001','r37-op@example.invalid',now()),
 ('c3700000-0000-4000-8000-000000000002','r37-owner@example.invalid',now()),
 ('c3700000-0000-4000-8000-000000000003','r37-other@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c3700000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE service_role;
DO $$ DECLARE op uuid:='c3700000-0000-4000-8000-000000000001';o uuid:='c3700000-0000-4000-8000-000000000002';f uuid:='c3700000-0000-4000-8000-000000000003';c uuid;r uuid;m uuid;pa uuid;pb uuid;s1 uuid;s2 uuid;s3 uuid;pending uuid;w jsonb;d date;terms text:=E'Participation is free. No payment for entries.\nFINAL: First prize | Second prize | Third prize\nFINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS';prizes jsonb:='["First prize","Second prize","Third prize"]';
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R37 task tickets QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 PERFORM public.gm_save_mission_s39(o,c,m,1,'{"entries_per_step":3}');
 PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',terms));
 PERFORM public.gm_r36_approve_final(op,c,prizes,terms);
 IF NOT public.gm_r37_task_final(c) THEN RAISE EXCEPTION 'Opt-in not recognized';END IF;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'QA weighted A',NULL,repeat('a',64),repeat('c',64));
 pb:=public.gm_enroll_with_recovery(c,r,'QA weighted B',NULL,repeat('b',64),repeat('d',64));
 s1:=public.gm_submit(c,r,m,pa,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}');s3:=public.gm_submit(c,r,m,pa,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}'); -- R105: one report = one step
 s2:=public.gm_submit(c,r,m,pb,repeat('b',64),gen_random_uuid(),1,'{"quantity":1}');
 pending:=public.gm_submit(c,r,m,pa,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}');
 PERFORM public.gm_approve(o,s1);PERFORM public.gm_approve(o,s3);PERFORM public.gm_approve(o,s2);
 PERFORM public.gm_claim_daily_surprise(r,pb,repeat('b',64));
 SELECT campaign_day INTO d FROM public.gm_daily_surprise_claims WHERE run_id=r AND profile_id=pb;
 IF (SELECT sum(weight) FROM public.gm_r37_raffle_entries(c,r,NULL,ARRAY[]::uuid[])) IS DISTINCT FROM 10::numeric OR (SELECT count(*) FROM public.gm_r37_raffle_entries(c,r,NULL,ARRAY[]::uuid[]))<>4 THEN RAISE EXCEPTION 'Incorrect canonical weighted pool';END IF;
 IF (SELECT sum(weight) FROM public.gm_r37_raffle_entries(c,r,d,ARRAY[]::uuid[])) IS DISTINCT FROM 1::numeric OR EXISTS(SELECT 1 FROM public.gm_r37_raffle_entries(c,r,d,ARRAY[]::uuid[]) WHERE entry_kind<>'BONUS') THEN RAISE EXCEPTION 'Daily pool contains earned tickets';END IF;
 IF (SELECT sum(weight) FROM public.gm_r37_raffle_entries(c,r,NULL,ARRAY[pa])) IS DISTINCT FROM 4::numeric THEN RAISE EXCEPTION 'Winner exclusion incorrect';END IF;
 w:=public.gm_participant_ticket_wallet(r,pa,repeat('a',64));
 IF w->'final_entries' IS DISTINCT FROM '{"earned":"6","bonus":0,"issued":"6","remaining":"6","state":"NOT_DRAWN"}'::jsonb THEN RAISE EXCEPTION 'Wrong pre-draw wallet';END IF;
 BEGIN PERFORM public.gm_participant_ticket_wallet(r,pa,repeat('b',64));RAISE EXCEPTION 'Foreign wallet allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_function_privilege('anon','public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])','EXECUTE') OR has_function_privilege('authenticated','public.gm_raffle_pick_entry(uuid,uuid,date,uuid[])','EXECUTE') THEN RAISE EXCEPTION 'Picker publicly callable';END IF;
 PERFORM set_config('gm.qa.r37.c',c::text,true);PERFORM set_config('gm.qa.r37.r',r::text,true);PERFORM set_config('gm.qa.r37.pa',pa::text,true);PERFORM set_config('gm.qa.r37.pending',pending::text,true);
END $$;
RESET ROLE;
-- Synthetic elapsed-time fixture only. This is not a real-time or concurrency test.
ALTER TABLE public.campaign_runs DISABLE TRIGGER gm_r36_final_run_guard;
WITH t AS (SELECT clock_timestamp() AS v) UPDATE public.campaign_runs SET starts_at=t.v-interval '2 hours',entitlement_activated_at=t.v-interval '2 hours',entitlement_deadline_at=t.v+interval '70 hours',scheduled_end_at=t.v-interval '1 hour',ends_at=t.v-interval '1 hour',status='ENDED' FROM t WHERE id=current_setting('gm.qa.r37.r')::uuid;
ALTER TABLE public.campaign_runs ENABLE TRIGGER gm_r36_final_run_guard;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c3700000-0000-4000-8000-000000000002';c uuid:=current_setting('gm.qa.r37.c')::uuid;r uuid:=current_setting('gm.qa.r37.r')::uuid;pa uuid:=current_setting('gm.qa.r37.pa')::uuid;pending uuid:=current_setting('gm.qa.r37.pending')::uuid;q uuid:=gen_random_uuid();a jsonb;b jsonb;x jsonb;w jsonb;before_hash text;
BEGIN
 BEGIN PERFORM public.gm_r36_final_draw(o,c,r,q);RAISE EXCEPTION 'Pending submission did not block draw' USING errcode='55000';EXCEPTION WHEN check_violation THEN IF SQLERRM<>'Pending reports affect final eligibility' THEN RAISE;END IF;END;
 PERFORM public.gm_approve(o,pending);
 a:=public.gm_r21_results(o,c,'preview',NULL,NULL,NULL);before_hash:=a->>'digest';
 IF a->>'eligible' IS DISTINCT FROM 'false' OR a->'snapshot'->>'pending' IS DISTINCT FROM '0' OR a->'snapshot'->>'raffle_ready' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Unresolved raffle not represented';END IF;
 BEGIN PERFORM public.gm_r21_results(o,c,'approve',gen_random_uuid(),before_hash,0);RAISE EXCEPTION 'Unresolved raffle certified' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 a:=public.gm_r36_final_draw(o,c,r,q);b:=public.gm_r36_final_draw(o,c,r,q);
 IF a->'awards' IS DISTINCT FROM b->'awards' OR b->>'already_drawn' IS DISTINCT FROM 'true' OR a->'awards'->0->>'eligible_tickets' IS DISTINCT FROM '13' OR a->'awards'->2->>'state' IS DISTINCT FROM 'UNAWARDED' THEN RAISE EXCEPTION 'Wrong weighted final result';END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a->'awards') z WHERE z?'winning_reward_id' AND (z->>'winning_reward_ordinal')::bigint>=0) THEN RAISE EXCEPTION 'Earned provenance missing';END IF;
 w:=public.gm_participant_ticket_wallet(r,pa,repeat('a',64));
 IF w->'final_entries' IS DISTINCT FROM '{"earned":"9","bonus":0,"issued":"9","remaining":"0","state":"DRAWN"}'::jsonb THEN RAISE EXCEPTION 'Pool not consumed logically';END IF;
 x:=public.gm_r21_results(o,c,'preview',NULL,NULL,NULL);
 IF x->>'eligible' IS DISTINCT FROM 'true' OR x->'snapshot'->>'raffle_ready' IS DISTINCT FROM 'true' OR x->>'digest' IS NOT DISTINCT FROM before_hash THEN RAISE EXCEPTION 'Resolution not reflected in certificate digest';END IF;
 x:=public.gm_r21_results(o,c,'approve',gen_random_uuid(),x->>'digest',0);
 IF x->>'public_final' IS DISTINCT FROM 'false' OR x->>'current_matches_certificate' IS DISTINCT FROM 'true' OR (x->'certificate'->'payload')::text LIKE '%QA weighted%' THEN RAISE EXCEPTION 'Incorrect private certification';END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'R37_RAFFLE_ELIGIBILITY_PG17_PASS';
