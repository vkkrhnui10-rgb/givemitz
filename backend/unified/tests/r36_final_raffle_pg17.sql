-- Disposable local PG17 ONLY. Requires baseline + all candidates, including R36.
-- All synthetic fixtures roll back. Actual operator, owner, enrollment and claim RPCs.
-- The one synthetic clock-shift is isolated to the fixture and guards are restored before any draw.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c3600000-0000-4000-8000-000000000001','r36-op@example.invalid',now()),
 ('c3600000-0000-4000-8000-000000000002','r36-owner@example.invalid',now()),
 ('c3600000-0000-4000-8000-000000000003','r36-foreign@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c3600000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE service_role;
DO $$ DECLARE op uuid:='c3600000-0000-4000-8000-000000000001';o uuid:='c3600000-0000-4000-8000-000000000002';f uuid:='c3600000-0000-4000-8000-000000000003';c uuid;r uuid;p uuid;tok text;terms text:=E'Participation is free. No payment for entries.\nFINAL: First prize | Second prize | Third prize';prizes jsonb:='["First prize","Second prize","Third prize"]';a jsonb;q uuid:=gen_random_uuid();i int;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R36 final QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 PERFORM public.gm_set_campaign_story(o,c,jsonb_build_object('rules',terms));
 BEGIN PERFORM public.gm_r36_approve_final(o,c,prizes,terms);RAISE EXCEPTION 'Owner bypassed operator' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_r36_approve_final(op,c,'["Other prize","Third prize"]',terms);RAISE EXCEPTION 'Changed plan accepted' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 a:=public.gm_r36_approve_final(op,c,prizes,terms);
 IF a->>'approved'<>'true' OR public.gm_r36_approve_final(op,c,prizes,terms) IS DISTINCT FROM a THEN RAISE EXCEPTION 'Approval replay failed';END IF;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 FOR i IN 1..2 LOOP
  tok:=repeat(i::text,64);
  p:=public.gm_enroll_with_recovery(c,r,'QA participant '||i,NULL,tok,repeat((i+2)::text,64));
  PERFORM public.gm_claim_daily_surprise(r,p,tok);
 END LOOP;
 BEGIN PERFORM public.gm_r36_final_draw(o,c,r,q);RAISE EXCEPTION 'Early draw allowed' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM public.gm_r36_final_draw(f,c,r,q);RAISE EXCEPTION 'Foreign draw allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.gm_r36_final_status(f,c,r);RAISE EXCEPTION 'Foreign status allowed' USING errcode='55000';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN UPDATE public.campaign_runs SET scheduled_end_at=ends_at-interval '1 hour',ends_at=ends_at-interval '1 hour' WHERE id=r;RAISE EXCEPTION 'Window changed after approval' USING errcode='55000';EXCEPTION WHEN check_violation THEN IF SQLERRM<>'Approved final plan fixes run window' THEN RAISE;END IF;END;
 IF public.gm_raffle_admin_status(o,r)->>'enabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Legacy route advertised';END IF;
 BEGIN INSERT INTO public.campaign_runs(campaign_id,mode,starts_at,ends_at,participant_limit,status) VALUES(c,'LIVE',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour',10,'ENDED');RAISE EXCEPTION 'Second run accepted' USING errcode='55000';EXCEPTION WHEN check_violation THEN IF SQLERRM<>'Final plan permits one run only' THEN RAISE;END IF;END;
 IF has_table_privilege('anon','public.gm_r36_final_results','SELECT') OR has_table_privilege('authenticated','public.gm_r36_final_plans','SELECT') OR has_function_privilege('anon','public.gm_r36_final_draw(uuid,uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r36_approve_final(uuid,uuid,jsonb,text)','EXECUTE') THEN RAISE EXCEPTION 'Private contract exposed';END IF;
 PERFORM set_config('gm.qa.campaign',c::text,true);PERFORM set_config('gm.qa.run',r::text,true);PERFORM set_config('gm.qa.request',q::text,true);
END $$;
RESET ROLE;
-- Fixture setup only: represent elapsed time without waiting 72h. Real cutoff/lock tests remain required.
ALTER TABLE public.campaign_runs DISABLE TRIGGER gm_r36_final_run_guard;
-- Use one timestamp to satisfy the equality constraints exactly.
WITH t AS (SELECT clock_timestamp() AS v) UPDATE public.campaign_runs SET starts_at=t.v-interval '2 hours',entitlement_activated_at=t.v-interval '2 hours',entitlement_deadline_at=t.v+interval '70 hours',scheduled_end_at=t.v-interval '1 hour',ends_at=t.v-interval '1 hour',status='ENDED' FROM t WHERE id=current_setting('gm.qa.run')::uuid;
ALTER TABLE public.campaign_runs ENABLE TRIGGER gm_r36_final_run_guard;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c3600000-0000-4000-8000-000000000002';c uuid:=current_setting('gm.qa.campaign')::uuid;r uuid:=current_setting('gm.qa.run')::uuid;q uuid:=current_setting('gm.qa.request')::uuid;x jsonb;y jsonb;terms text:=E'Participation is free. No payment for entries.\nFINAL: First prize | Second prize | Third prize';
BEGIN
 BEGIN PERFORM public.gm_raffle_draw(o,r,q,'First prize',terms);RAISE EXCEPTION 'Legacy draw bypassed plan' USING errcode='55000';EXCEPTION WHEN check_violation THEN IF SQLERRM<>'Use approved final plan' THEN RAISE;END IF;END;
 x:=public.gm_r36_final_draw(o,c,r,q);y:=public.gm_r36_final_draw(o,c,r,q);
 IF x->>'already_drawn'<>'false' OR y->>'already_drawn'<>'true' OR x->'awards' IS DISTINCT FROM y->'awards' OR x->'awards'->0->>'state'<>'AWARDED' OR x->'awards'->1->>'state'<>'AWARDED' OR x->'awards'->2->>'state'<>'UNAWARDED' OR x->'awards'->0->>'winning_claim_id'=x->'awards'->1->>'winning_claim_id' THEN RAISE EXCEPTION 'Incorrect final result';END IF;
 IF (SELECT count(*) FROM public.gm_r36_final_results WHERE campaign_id=c)<>1 OR EXISTS(SELECT 1 FROM public.gm_raffle_draws WHERE campaign_id=c) THEN RAISE EXCEPTION 'Duplicate persisted results';END IF;
 IF public.gm_r36_final_status(o,c,r)->'result'->'awards' IS DISTINCT FROM x->'awards' THEN RAISE EXCEPTION 'Status receipt mismatch';END IF;
 BEGIN PERFORM public.gm_r36_final_draw(o,c,r,gen_random_uuid());RAISE EXCEPTION 'Second draw accepted' USING errcode='55000';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN UPDATE public.campaign_runs SET scheduled_end_at=clock_timestamp()+interval '1 hour',ends_at=clock_timestamp()+interval '1 hour',status='ACTIVE' WHERE id=r;RAISE EXCEPTION 'Drawn run reopened' USING errcode='55000';EXCEPTION WHEN check_violation THEN NULL;END;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'R36_FINAL_RAFFLE_PG17_PASS';
