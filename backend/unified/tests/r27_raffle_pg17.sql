-- Disposable PG17 only; after all baseline migrations and R27 candidate.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c2700000-0000-4000-8000-000000000001','r27op@example.invalid',now()),('c2700000-0000-4000-8000-000000000002','r27owner@example.invalid',now()),('c2700000-0000-4000-8000-000000000003','r27foreign@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c2700000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE service_role;
DO $$ DECLARE op uuid:='c2700000-0000-4000-8000-000000000001'; o uuid:='c2700000-0000-4000-8000-000000000002'; f uuid:='c2700000-0000-4000-8000-000000000003'; c uuid; r uuid; p uuid; tok text:=repeat('a',64); terms text:='Participation is free. One bonus ticket per day. No payment for entries.'; prize text:='QA prize'; a jsonb; x jsonb; y jsonb; req uuid:=gen_random_uuid(); t timestamptz:=clock_timestamp();
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R27 raffle QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 IF public.gm_effective_campaign_modules(c)->>'random_raffle'<>'false' THEN RAISE EXCEPTION 'Default raffle unlocked' USING errcode='55000';END IF;
 PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',terms));
 BEGIN PERFORM public.gm_r27_approve_raffle(o,c,prize,terms);RAISE EXCEPTION 'Owner approval allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_r27_approve_raffle(op,c,prize,terms||' altered');RAISE EXCEPTION 'Terms mismatch allowed' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 a:=public.gm_r27_approve_raffle(op,c,prize,terms);
 IF a->>'approved'<>'true' OR public.gm_r27_approve_raffle(op,c,prize,terms)<>a THEN RAISE EXCEPTION 'Approval retry' USING errcode='55000';END IF;
 IF NOT public.gm_effective_campaign_modules(c) @> '{"random_raffle":true,"raffle_tickets":true,"daily_surprise_button":true,"campaign_rules":true}'::jsonb THEN RAISE EXCEPTION 'Missing effective flags' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',terms||' changed'));RAISE EXCEPTION 'Changed approved rules' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM public.gm_set_campaign_modules(o,c,'{"private_progress":false}');RAISE EXCEPTION 'Disabled approved wallet' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,r,'R27 QA',NULL,tok,repeat('b',64));
 x:=public.gm_claim_daily_surprise(r,p,tok);y:=public.gm_claim_daily_surprise(r,p,tok);
 IF x->>'claimed'<>'true' OR y->>'already_claimed'<>'true' OR x->>'award_id'<>y->>'award_id' THEN RAISE EXCEPTION 'Daily ticket duplicated' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_claim_daily_surprise(r,p,repeat('c',64));RAISE EXCEPTION 'Foreign credential allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_raffle_draw(o,r,req,prize,terms);RAISE EXCEPTION 'Early draw accepted' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM public.gm_raffle_draw(f,r,req,prize,terms);RAISE EXCEPTION 'Foreign draw accepted' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_table_privilege('anon','public.gm_r27_raffle_approvals','SELECT') OR has_function_privilege('authenticated','public.gm_r27_approve_raffle(uuid,uuid,text,text)','EXECUTE') THEN RAISE EXCEPTION 'Exposed approval' USING errcode='55000';END IF;
 -- Simulate passage of time with synthetic FREE fixture, never touch hosted data.
 UPDATE public.campaign_runs SET starts_at=t-interval '2 hours',entitlement_activated_at=t-interval '2 hours',entitlement_deadline_at=t+interval '70 hours',scheduled_end_at=t-interval '1 hour',ends_at=t-interval '1 hour',status='ENDED' WHERE id=r;
 BEGIN PERFORM public.gm_raffle_draw(o,r,req,'Different prize',terms);RAISE EXCEPTION 'Changed prize accepted' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 x:=public.gm_raffle_draw(o,r,req,prize,terms);y:=public.gm_raffle_draw(o,r,req,prize,terms);
 IF x->>'already_drawn'<>'false' OR y->>'already_drawn'<>'true' OR x->>'winning_claim_id'<>y->>'winning_claim_id' OR x->>'eligible_tickets'<>'1' OR x->>'selected_index'<>'0' THEN RAISE EXCEPTION 'Draw receipt mismatch' USING errcode='55000';END IF;
 BEGIN PERFORM public.gm_raffle_draw(o,r,gen_random_uuid(),prize,terms);RAISE EXCEPTION 'Second draw accepted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN UPDATE public.campaign_runs SET scheduled_end_at=t+interval '1 hour',ends_at=t+interval '1 hour',status='ACTIVE' WHERE id=r;RAISE EXCEPTION 'Drawn run extended' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 -- Concurrent draw/claim, public rules display and loss-after-midnight acceptance still separate.
END $$;
RESET ROLE;
ROLLBACK;
