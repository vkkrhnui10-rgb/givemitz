-- Behaviour test for R110. Run after the full chain. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-4000-8000-00000110a0a1','owner110@test'),('00000000-0000-4000-8000-00000110a0a2','op110@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000110a0b1','00000000-0000-4000-8000-00000110a0a1','ארגון 110');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,competition_mode) VALUES ('00000000-0000-4000-8000-00000110a0c1','00000000-0000-4000-8000-00000110a0b1','test-r110a','אישית','youth','DRAFT','personal'),('00000000-0000-4000-8000-00000110a0c2','00000000-0000-4000-8000-00000110a0b1','test-r110b','קבוצות','youth','DRAFT','group');
DO $t$ BEGIN
 IF (public.gm_default_campaign_modules('00000000-0000-4000-8000-00000110a0c1')->>'individual_leaderboard')<>'true'
  OR (public.gm_default_campaign_modules('00000000-0000-4000-8000-00000110a0c2')->>'individual_leaderboard')<>'false' THEN RAISE EXCEPTION 'R110: the personal board does not follow the competition'; END IF;
 IF (public.gm_effective_campaign_modules('00000000-0000-4000-8000-00000110a0c1')->>'individual_leaderboard')<>'true' THEN RAISE EXCEPTION 'R110: the page does not get the board'; END IF;
END $t$;
INSERT INTO public.payment_orders(id,campaign_id,plan_code,amount_agorot,state,provider_reference,verified_at) VALUES ('00000000-0000-4000-8000-00000110a0d1','00000000-0000-4000-8000-00000110a0c1','regular',24900,'VERIFIED','grow:r110-a',now()),('00000000-0000-4000-8000-00000110a0d2','00000000-0000-4000-8000-00000110a0c2','regular',24900,'VERIFIED','grow:r110-b',now());
INSERT INTO public.gm_r60_service_requests(id,owner_id,organization_id,campaign_id,order_id,kind,message,policy_version) VALUES
 ('00000000-0000-4000-8000-00000110a0e1','00000000-0000-4000-8000-00000110a0a1','00000000-0000-4000-8000-00000110a0b1','00000000-0000-4000-8000-00000110a0c1','00000000-0000-4000-8000-00000110a0d1','REFUND','מבקשים החזר על החבילה','p1'),
 ('00000000-0000-4000-8000-00000110a0e2','00000000-0000-4000-8000-00000110a0a1','00000000-0000-4000-8000-00000110a0b1','00000000-0000-4000-8000-00000110a0c2','00000000-0000-4000-8000-00000110a0d2','REFUND','מבקשים החזר על החבילה','p1');
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-4000-8000-00000110a0a2',true);
DO $t$ DECLARE ends timestamptz:=now()+interval '30 days'; BEGIN
 -- the second order was used, the first was not
 INSERT INTO public.campaign_runs(id,campaign_id,mode,status,starts_at,ends_at,participant_limit) VALUES ('00000000-0000-4000-8000-00000110a0f2','00000000-0000-4000-8000-00000110a0c2','LIVE','ACTIVE',now(),ends,80);
 INSERT INTO public.gm_paid_redemptions(order_id,campaign_id,plan_code,kind,run_id,effective_deadline_at) VALUES ('00000000-0000-4000-8000-00000110a0d2','00000000-0000-4000-8000-00000110a0c2','regular','INITIAL','00000000-0000-4000-8000-00000110a0f2',ends);
 PERFORM public.gm_r60_admin('00000000-0000-4000-8000-00000110a0a2','support-update',jsonb_build_object('id','00000000-0000-4000-8000-00000110a0e1','status','RESOLVED','version',1,'reply','ההחזר בוצע'));
 PERFORM public.gm_r60_admin('00000000-0000-4000-8000-00000110a0a2','support-update',jsonb_build_object('id','00000000-0000-4000-8000-00000110a0e2','status','RESOLVED','version',1,'reply','ההחזר בוצע'));
 IF (SELECT state FROM public.payment_orders WHERE id='00000000-0000-4000-8000-00000110a0d1')<>'REFUNDED' THEN RAISE EXCEPTION 'R110: an unused refunded order is still paid'; END IF;
 IF (SELECT state FROM public.payment_orders WHERE id='00000000-0000-4000-8000-00000110a0d2')<>'VERIFIED' THEN RAISE EXCEPTION 'R110: a used order was changed'; END IF;
 RAISE NOTICE 'R110 PASS';
END $t$;
ROLLBACK;
