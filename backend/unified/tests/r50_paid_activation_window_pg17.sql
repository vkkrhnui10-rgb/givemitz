-- DISPOSABLE PG ONLY, after all base migrations and candidates through R50. Rolled back.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5000000-0000-4000-8000-000000000001','r50owner@example.invalid',now()),('c5000000-0000-4000-8000-000000000002','r50other@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c5000000-0000-4000-8000-000000000001'; x uuid:='c5000000-0000-4000-8000-000000000002'; c uuid; q jsonb; ord uuid; ord2 uuid; s jsonb; v timestamptz;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R50 QA","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 IF public.gm_admin_campaign_record(o,c)->'paid_credit'<>'null'::jsonb THEN RAISE EXCEPTION 'credit before payment'; END IF;
 q:=public.gm_prepare_grow_order(o,c,gen_random_uuid(),'regular',false); ord:=(q->>'order_id')::uuid;
 PERFORM public.gm_bind_grow_link(o,c,ord,'qa50-link','https://checkout.example.invalid/qa50');
 BEGIN PERFORM public.gm_settle_verified_order(o,c,ord); RAISE EXCEPTION 'unpaid settled'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.gm_accept_grow_payment(ord,'qa50-link','qa50-tx',(q->>'amount_agorot')::int,'ILS');
 SELECT verified_at INTO v FROM public.payment_orders WHERE id=ord;
 BEGIN PERFORM public.gm_settle_verified_order(x,c,ord); RAISE EXCEPTION 'foreign settle'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- 1. A paid DRAFT is NOT started by the payment: it waits as a credit for 30 days.
 s:=public.gm_settle_verified_order(o,c,ord);
 IF s->>'activated'<>'false' OR (s->>'activate_by')::timestamptz<>v+interval '30 days' THEN RAISE EXCEPTION 'settle draft: %', s; END IF;
 IF (SELECT status FROM public.campaigns WHERE id=c)<>'DRAFT' OR EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=ord) OR EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=c) THEN RAISE EXCEPTION 'payment started the campaign'; END IF;
 IF public.gm_settle_verified_order(o,c,ord)->>'activated'<>'false' THEN RAISE EXCEPTION 'retry changed outcome'; END IF;
 s:=public.gm_admin_campaign_record(o,c)->'paid_credit';
 IF s->>'order_id'<>ord::text OR s->>'plan_code'<>'regular' OR (s->>'activate_by')::timestamptz<>v+interval '30 days' THEN RAISE EXCEPTION 'paid_credit: %', s; END IF;
 s:=public.gm_grow_order_status(o,ord);
 IF s->>'activated'<>'false' OR (s->>'activate_by')::timestamptz<>v+interval '30 days' THEN RAISE EXCEPTION 'status: %', s; END IF;
 -- 2. The owner activates when they choose: the paid days count from activation (existing engine).
 s:=public.gm_apply_verified_order(o,c,ord);
 IF s->>'kind'<>'INITIAL' OR (SELECT status FROM public.campaigns WHERE id=c)<>'LIVE' OR (s->>'deadline_at')::timestamptz<clock_timestamp()+interval '29 days 23 hours' THEN RAISE EXCEPTION 'activation: %', s; END IF;
 IF public.gm_admin_campaign_record(o,c)->'paid_credit'<>'null'::jsonb OR public.gm_grow_order_status(o,ord)->'activate_by'<>'null'::jsonb THEN RAISE EXCEPTION 'credit not cleared'; END IF;
 s:=public.gm_settle_verified_order(o,c,ord);
 IF s->>'activated'<>'true' OR s->>'replayed'<>'true' THEN RAISE EXCEPTION 'webhook retry after activation: %', s; END IF;
 -- 3. While a paid period runs, an upgrade still applies at once (as before).
 q:=public.gm_prepare_grow_order(o,c,gen_random_uuid(),'extended',true); ord2:=(q->>'order_id')::uuid;
 PERFORM public.gm_bind_grow_link(o,c,ord2,'qa50-up','https://checkout.example.invalid/qa50-up');
 PERFORM public.gm_accept_grow_payment(ord2,'qa50-up','qa50-up-tx',(q->>'amount_agorot')::int,'ILS');
 s:=public.gm_settle_verified_order(o,c,ord2);
 IF s->>'activated'<>'true' OR s->>'kind'<>'UPGRADE' OR (SELECT plan_code FROM public.campaigns WHERE id=c)<>'extended' THEN RAISE EXCEPTION 'upgrade: %', s; END IF;
 IF has_function_privilege('anon','public.gm_settle_verified_order(uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_settle_verified_order(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'exposed'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
