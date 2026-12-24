-- DISPOSABLE PG17 ONLY, after all 46 base migrations and R27/R29 candidates.
-- Synthetic clock fixture: two named guards disabled ONLY inside this rolled-back transaction
-- to create historical ticket rows; all actual assertions run with guards enabled.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c2900000-0000-4000-8000-000000000001','r29op@example.invalid',now()),('c2900000-0000-4000-8000-000000000002','r29owner@example.invalid',now()),('c2900000-0000-4000-8000-000000000003','r29foreign@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c2900000-0000-4000-8000-000000000001',true);
-- R106 also checks daily dates when there is no final raffle; this fixture launches on purpose the day after its first raffle day.
ALTER TABLE public.campaign_runs DISABLE TRIGGER gm_r36_run_insert_guard;
SET LOCAL ROLE service_role;
DO $$ DECLARE op uuid:='c2900000-0000-4000-8000-000000000001'; o uuid:='c2900000-0000-4000-8000-000000000002'; c uuid; r uuid; p1 uuid;p2 uuid; d date:=(clock_timestamp() AT TIME ZONE 'Asia/Jerusalem')::date; terms text; schedule jsonb; a jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R29 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 terms:='Participation is free. One ticket per day. No payment for entries.'||E'\n'||(d-1)::text||': First prize | Second prize | Third prize'||E'\n'||d::text||': Today prize';
 schedule:=jsonb_build_object((d-1)::text,jsonb_build_array('First prize','Second prize','Third prize'),d::text,jsonb_build_array('Today prize'));
 PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',terms));
 PERFORM public.gm_r27_approve_raffle(op,c,'Final prize',terms);
 BEGIN PERFORM public.gm_r29_approve_daily(o,c,schedule);RAISE EXCEPTION 'Owner approval allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_r29_approve_daily(op,c,jsonb_build_object(d::text,jsonb_build_array('Changed prize')));RAISE EXCEPTION 'Unpublished prize accepted' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 a:=public.gm_r29_approve_daily(op,c,schedule);
 IF a->>'approved'<>'true' OR public.gm_r29_approve_daily(op,c,schedule)<>a THEN RAISE EXCEPTION 'Approval retry failed' USING errcode='55000';END IF;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p1:=public.gm_enroll_with_recovery(c,r,'QA A',NULL,repeat('a',64),repeat('b',64));
 p2:=public.gm_enroll_with_recovery(c,r,'QA B',NULL,repeat('c',64),repeat('d',64));
 PERFORM public.gm_claim_daily_surprise(r,p1,repeat('a',64));
 BEGIN PERFORM public.gm_r29_daily_draw(o,c,r,d,gen_random_uuid());RAISE EXCEPTION 'Early draw allowed' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN UPDATE public.campaign_runs SET ends_at=ends_at+interval '1 hour' WHERE id=r;RAISE EXCEPTION 'Run window changed' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 PERFORM set_config('gmtest.r29_campaign',c::text,true);PERFORM set_config('gmtest.r29_run',r::text,true);PERFORM set_config('gmtest.r29_p1',p1::text,true);PERFORM set_config('gmtest.r29_p2',p2::text,true);PERFORM set_config('gmtest.r29_day',(d-1)::text,true);
END $$;
RESET ROLE;
-- Historical fixture only; never disable triggers in a real campaign.
ALTER TABLE public.campaign_runs DISABLE TRIGGER gm_r29_run_guard;
ALTER TABLE public.gm_daily_surprise_claims DISABLE TRIGGER gm_r29_daily_claim_guard;
DO $$ DECLARE r uuid:=current_setting('gmtest.r29_run')::uuid;c uuid:=current_setting('gmtest.r29_campaign')::uuid;d date:=current_setting('gmtest.r29_day')::date;t timestamptz:=((d::timestamp+interval '12 hours') AT TIME ZONE 'Asia/Jerusalem');
BEGIN
 UPDATE public.campaign_runs SET starts_at=t,entitlement_activated_at=t,entitlement_deadline_at=t+interval '72 hours',scheduled_end_at=t+interval '72 hours',ends_at=t+interval '72 hours' WHERE id=r;
 INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day,claimed_at) VALUES(c,r,current_setting('gmtest.r29_p1')::uuid,d,t+interval '1 hour'),(c,r,current_setting('gmtest.r29_p2')::uuid,d,t+interval '2 hours');
END $$;
ALTER TABLE public.campaign_runs ENABLE TRIGGER gm_r29_run_guard;
ALTER TABLE public.campaign_runs ENABLE TRIGGER gm_r36_run_insert_guard;
ALTER TABLE public.gm_daily_surprise_claims ENABLE TRIGGER gm_r29_daily_claim_guard;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c2900000-0000-4000-8000-000000000002';f uuid:='c2900000-0000-4000-8000-000000000003';c uuid:=current_setting('gmtest.r29_campaign')::uuid;r uuid:=current_setting('gmtest.r29_run')::uuid;d date:=current_setting('gmtest.r29_day')::date;q uuid:=gen_random_uuid();x jsonb;y jsonb;s jsonb;
BEGIN
 -- The shared picker has no public execution grant and must preserve run/day/exclusion scope.
 IF has_function_privilege('anon','public.gm_raffle_pick_ticket(uuid,uuid,date,uuid[])','EXECUTE') OR has_function_privilege('authenticated','public.gm_raffle_pick_ticket(uuid,uuid,date,uuid[])','EXECUTE') THEN RAISE EXCEPTION 'Public picker access' USING errcode='55000';END IF;
 IF EXISTS(SELECT 1 FROM public.gm_raffle_pick_ticket(gen_random_uuid(),r,d,ARRAY[]::uuid[])) OR EXISTS(SELECT 1 FROM public.gm_raffle_pick_ticket(c,gen_random_uuid(),d,ARRAY[]::uuid[])) OR EXISTS(SELECT 1 FROM public.gm_raffle_pick_ticket(c,r,d-2,ARRAY[]::uuid[])) THEN RAISE EXCEPTION 'Picker scope leak' USING errcode='55000';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_raffle_pick_ticket(c,r,d,ARRAY[current_setting('gmtest.r29_p1')::uuid]) t WHERE t.winner_profile=current_setting('gmtest.r29_p2')::uuid AND t.eligible_tickets=1 AND t.selected_index=0 AND octet_length(t.entropy)=8) THEN RAISE EXCEPTION 'Picker exclusion failed' USING errcode='55000';END IF;
 IF EXISTS(SELECT 1 FROM public.gm_raffle_pick_ticket(c,r,d,ARRAY[current_setting('gmtest.r29_p1')::uuid,current_setting('gmtest.r29_p2')::uuid])) THEN RAISE EXCEPTION 'Picker must return empty after exclusions' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_r29_daily_draw(f,c,r,d,q);RAISE EXCEPTION 'Foreign draw allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 x:=public.gm_r29_daily_draw(o,c,r,d,q);y:=public.gm_r29_daily_draw(o,c,r,d,q);
 IF x->>'already_drawn'<>'false' OR y->>'already_drawn'<>'true' OR x->'awards' IS DISTINCT FROM y->'awards' OR jsonb_array_length(x->'awards')<>3 OR x->'awards'->0->>'eligible_tickets'<>'2' OR x->'awards'->1->>'eligible_tickets'<>'1' OR x->'awards'->0->>'winning_claim_id'=x->'awards'->1->>'winning_claim_id' OR x->'awards'->2->>'state'<>'UNAWARDED' THEN RAISE EXCEPTION 'Daily draw receipt failed' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_r29_daily_draw(o,c,r,d,gen_random_uuid());RAISE EXCEPTION 'Second draw allowed' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 s:=public.gm_r29_daily_status(o,c,r);IF jsonb_array_length(s->'results')<>1 OR s->'results'->0->'awards' IS DISTINCT FROM x->'awards' THEN RAISE EXCEPTION 'Status readback failed' USING errcode='55000';END IF;
 BEGIN INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day) VALUES(c,r,current_setting('gmtest.r29_p1')::uuid,d);RAISE EXCEPTION 'Late claim allowed' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 IF has_table_privilege('anon','public.gm_r29_daily_results','SELECT') OR has_function_privilege('authenticated','public.gm_r29_daily_draw(uuid,uuid,uuid,date,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Public access' USING errcode='55000';END IF;
END $$;
RESET ROLE;
ROLLBACK;
