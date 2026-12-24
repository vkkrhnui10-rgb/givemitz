-- DISPOSABLE PG ONLY (task 5, part 10 "money"). After all migrations and candidates. Rolled back.
-- The payment ledger on the real server functions, the way grow-make-billing calls them (prepare -> bind -> accept ->
-- settle / record exception, then activate). One rule over everything: who paid gets what they paid for, once; who did not pay
-- never gets it. Cases:
--  M1 success: paid DRAFT -> credit (not started), activation -> LIVE 30 days; a paid order cannot be activated twice.
--  M2 no payment / failed payment: nothing to activate.
--  M3 the same webhook twice (and after activation): same receipt, no second period, no exception row.
--  M4 double payment (2nd transaction on a paid order): one exception DUPLICATE_PAYMENT, recorded once, nothing activated.
--  M5 out of order: the payment arrives before the link is bound -> retry code 40001; after binding it is accepted.
--  M6 late payment after the owner abandoned the order -> exception ORDER_NOT_PAYABLE, nothing activated.
--  M7 wrong amount / wrong link -> exception, nothing activated.
--  M8 coupon: refused while an order is pending; after abandoning it the new order carries the discount; a webhook with the old
--     full amount is an exception, the discounted amount activates.
--  M9 early renewal paid twice: one extra 30 days, not 60.
--  M10 (KNOWN GAP P10-1, expected failure) a refund leaves no trace in the ledger: after the operator resolves a REFUND request,
--      the unactivated credit can still be activated.
--  M11 (KNOWN GAP P10-2, expected failure) the campaign is cancelled while its checkout is open; the customer pays; the payment is
--      accepted as VERIFIED with no exception row for the operator, and it can never be used.
--  M12 (KNOWN GAP P10-3, expected failure) an upgrade checkout opened inside the paid period is paid after it ended: accepted as
--      VERIFIED, no exception row, and activation refuses it ("Invalid upgrade receipt"); it also blocks every new checkout ("Pending checkout exists").
\set ON_ERROR_STOP 1
SET TIME ZONE 'UTC';
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('00000000-0000-4000-8000-0000000010a1','p10owner@example.invalid',now()),
 ('00000000-0000-4000-8000-0000000010a2','p10operator@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-4000-8000-0000000010a2',true);
CREATE TEMP TABLE p10(k text PRIMARY KEY, cid uuid, oid uuid, amt int);
GRANT ALL ON p10 TO service_role;
SET LOCAL ROLE service_role;

CREATE FUNCTION pg_temp.camp(p_name text) RETURNS uuid LANGUAGE sql AS $f$
 SELECT public.gm_create_campaign_s39('00000000-0000-4000-8000-0000000010a1',jsonb_build_object('name','P10 '||p_name,'org_kind','youth','competition','none','duration_hours',72,'start_mode','now',
  'tasks',jsonb_build_array(jsonb_build_object('kind','custom','title','משימה','points',1,'repeat','unlimited')))) $f$;
-- a checkout as grow-make-billing makes it (prepare, then Make's link is bound)
CREATE FUNCTION pg_temp.checkout(p_c uuid, p_link text, p_plan text DEFAULT 'regular', p_upgrade boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE q jsonb;
BEGIN
 q:=public.gm_prepare_grow_order('00000000-0000-4000-8000-0000000010a1',p_c,gen_random_uuid(),p_plan,p_upgrade);
 IF q->>'state'='PENDING' AND q->>'link_id' IS NULL THEN PERFORM public.gm_bind_grow_link('00000000-0000-4000-8000-0000000010a1',p_c,(q->>'order_id')::uuid,p_link,'https://sandbox.meshulam.co.il/s/'||p_link); END IF;
 RETURN q;
END $f$;
-- the verified-payment webhook path of grow-make-billing: accept, else record an exception; then settle
CREATE FUNCTION pg_temp.webhook(p_o uuid, p_link text, p_tx text, p_amt int) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r jsonb; s jsonb; st text; x jsonb;
BEGIN
 BEGIN r:=public.gm_accept_grow_payment(p_o,p_link,p_tx,p_amt,'ILS');
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS st=RETURNED_SQLSTATE;
  IF st NOT IN ('23514','23505','42501') THEN RETURN 'retry:'||st; END IF;
  x:=public.gm_r60_record_payment_exception(p_o,p_link,p_tx,p_amt,'ILS');
  RETURN 'exception:'||(x->>'reason');
 END;
 s:=public.gm_settle_verified_order((r->>'owner_id')::uuid,(r->>'campaign_id')::uuid,(r->>'order_id')::uuid);
 RETURN CASE WHEN (s->>'activated')::boolean THEN 'activated' ELSE 'credit' END;
END $f$;
CREATE FUNCTION pg_temp.activate(p_c uuid, p_o uuid) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN RETURN coalesce(public.gm_apply_verified_order('00000000-0000-4000-8000-0000000010a1',p_c,p_o)->>'replayed','?');
EXCEPTION WHEN OTHERS THEN RETURN 'refused:'||SQLERRM; END $f$;
CREATE FUNCTION pg_temp.redemptions(p_o uuid) RETURNS int LANGUAGE sql AS $f$ SELECT count(*)::int FROM public.gm_paid_redemptions WHERE order_id=p_o $f$;
CREATE FUNCTION pg_temp.exceptions(p_o uuid) RETURNS int LANGUAGE sql AS $f$ SELECT count(*)::int FROM public.gm_r60_payment_exceptions WHERE order_id=p_o $f$;

DO $$ DECLARE c uuid; q jsonb; o uuid; a int; w text; d1 timestamptz; d2 timestamptz;
BEGIN
 -- M1 success
 c:=pg_temp.camp('m1'); q:=pg_temp.checkout(c,'p10-m1'); o:=(q->>'order_id')::uuid; a:=(q->>'amount_agorot')::int;
 IF a<>24900 THEN RAISE EXCEPTION 'M1 price %',a; END IF;
 w:=pg_temp.webhook(o,'p10-m1','p10-tx-m1',a);
 IF w<>'credit' OR (SELECT status FROM public.campaigns WHERE id=c)<>'DRAFT' THEN RAISE EXCEPTION 'M1 paid draft must wait as a credit: % %',w,(SELECT status FROM public.campaigns WHERE id=c); END IF;
 w:=pg_temp.activate(c,o); IF w<>'false' OR (SELECT status FROM public.campaigns WHERE id=c)<>'LIVE' THEN RAISE EXCEPTION 'M1 activation %',w; END IF;
 IF pg_temp.activate(c,o)<>'true' OR pg_temp.redemptions(o)<>1 OR (SELECT count(*) FROM public.campaign_runs WHERE campaign_id=c)<>1 THEN RAISE EXCEPTION 'M1 second activation must replay'; END IF;
 INSERT INTO p10 VALUES('m1',c,o,a);
 RAISE NOTICE 'M1 PASS (paid -> credit -> one activation)';

 -- M2 no payment
 c:=pg_temp.camp('m2'); q:=pg_temp.checkout(c,'p10-m2'); o:=(q->>'order_id')::uuid;
 IF pg_temp.activate(c,o) NOT LIKE 'refused:Payment not verified%' OR (SELECT state FROM public.payment_orders WHERE id=o)<>'PENDING' THEN RAISE EXCEPTION 'M2 unpaid order activated'; END IF;
 RAISE NOTICE 'M2 PASS (unpaid / failed payment: nothing to activate)';

 -- M3 same webhook twice, before and after activation
 SELECT cid,oid,amt INTO c,o,a FROM p10 WHERE k='m1';
 d1:=(SELECT entitlement_deadline_at FROM public.campaign_runs WHERE campaign_id=c);
 w:=pg_temp.webhook(o,'p10-m1','p10-tx-m1',a);
 d2:=(SELECT entitlement_deadline_at FROM public.campaign_runs WHERE campaign_id=c);
 IF w<>'activated' OR d1<>d2 OR pg_temp.redemptions(o)<>1 OR pg_temp.exceptions(o)<>0 THEN RAISE EXCEPTION 'M3 replay: % % %',w,d1,d2; END IF;
 RAISE NOTICE 'M3 PASS (same webhook again: same receipt, no extra days, no exception)';

 -- M4 double payment on the same order
 w:=pg_temp.webhook(o,'p10-m1','p10-tx-m1-second',a);
 IF w<>'exception:DUPLICATE_PAYMENT' THEN RAISE EXCEPTION 'M4 %',w; END IF;
 w:=pg_temp.webhook(o,'p10-m1','p10-tx-m1-second',a);
 IF w<>'exception:DUPLICATE_PAYMENT' OR pg_temp.exceptions(o)<>1 OR pg_temp.redemptions(o)<>1 OR (SELECT entitlement_deadline_at FROM public.campaign_runs WHERE campaign_id=c)<>d1 THEN RAISE EXCEPTION 'M4 must be one exception and no extra period'; END IF;
 RAISE NOTICE 'M4 PASS (second transaction: one refund case for the operator, nothing extra activated)';

 -- M5 payment before the link is bound
 c:=pg_temp.camp('m5'); q:=public.gm_prepare_grow_order('00000000-0000-4000-8000-0000000010a1',c,gen_random_uuid(),'regular',false); o:=(q->>'order_id')::uuid; a:=(q->>'amount_agorot')::int;
 w:=pg_temp.webhook(o,'p10-m5','p10-tx-m5',a);
 -- before R109 the retry code was 40001 (PostgREST repeats it in a loop, H1); from R109 it is our own GM409
 IF w NOT IN ('retry:40001','retry:GM409') THEN RAISE EXCEPTION 'M5 early webhook must ask for a retry: %',w; END IF;
 PERFORM public.gm_bind_grow_link('00000000-0000-4000-8000-0000000010a1',c,o,'p10-m5','https://sandbox.meshulam.co.il/s/p10-m5');
 IF pg_temp.webhook(o,'p10-m5','p10-tx-m5',a)<>'credit' THEN RAISE EXCEPTION 'M5 retry'; END IF;
 RAISE NOTICE 'M5 PASS (out of order: retried until the link is bound, then accepted)';

 -- M7 wrong amount / wrong link
 c:=pg_temp.camp('m7'); q:=pg_temp.checkout(c,'p10-m7'); o:=(q->>'order_id')::uuid; a:=(q->>'amount_agorot')::int;
 IF pg_temp.webhook(o,'p10-m7','p10-tx-m7a',a-100)<>'exception:AMOUNT_MISMATCH' OR pg_temp.webhook(o,'p10-other','p10-tx-m7b',a)<>'exception:LINK_MISMATCH'
  OR (SELECT state FROM public.payment_orders WHERE id=o)<>'PENDING' OR pg_temp.activate(c,o) NOT LIKE 'refused:%' THEN RAISE EXCEPTION 'M7'; END IF;
 RAISE NOTICE 'M7 PASS (wrong amount or link: refund case, nothing activated)';

 -- M9 early renewal paid twice (the M1 campaign is LIVE with a running paid period)
 SELECT cid INTO c FROM p10 WHERE k='m1';
 d1:=(SELECT entitlement_deadline_at FROM public.campaign_runs WHERE campaign_id=c);
 q:=pg_temp.checkout(c,'p10-m9'); o:=(q->>'order_id')::uuid; a:=(q->>'amount_agorot')::int;
 IF pg_temp.webhook(o,'p10-m9','p10-tx-m9',a)<>'activated' OR pg_temp.webhook(o,'p10-m9','p10-tx-m9',a)<>'activated' THEN RAISE EXCEPTION 'M9 renewal'; END IF;
 d2:=(SELECT entitlement_deadline_at FROM public.campaign_runs WHERE campaign_id=c);
 IF d2-d1<>interval '30 days' THEN RAISE EXCEPTION 'M9 renewal twice gave %',d2-d1; END IF;
 RAISE NOTICE 'M9 PASS (early renewal delivered twice adds 30 days once)';
END $$;

-- M6 late payment after the owner abandoned the order (abandon is allowed after 15 minutes)
DO $$ DECLARE c uuid; q jsonb; o uuid; a int;
BEGIN
 c:=pg_temp.camp('m6'); q:=pg_temp.checkout(c,'p10-m6'); o:=(q->>'order_id')::uuid; a:=(q->>'amount_agorot')::int;
 INSERT INTO p10 VALUES('m6',c,o,a);
END $$;
RESET ROLE;
UPDATE public.payment_orders SET created_at=created_at-interval '20 minutes' WHERE id=(SELECT oid FROM p10 WHERE k='m6');
SET LOCAL ROLE service_role;
DO $$ DECLARE r p10%ROWTYPE; x jsonb;
BEGIN
 SELECT * INTO r FROM p10 WHERE k='m6';
 x:=public.gm_r60_owner_commerce('00000000-0000-4000-8000-0000000010a1','cancel-pending',jsonb_build_object('order_id',r.oid));
 IF x->>'state'<>'CANCELLED' THEN RAISE EXCEPTION 'M6 cancel %',x; END IF;
 IF pg_temp.webhook(r.oid,'p10-m6','p10-tx-m6',r.amt)<>'exception:ORDER_NOT_PAYABLE' OR pg_temp.activate(r.cid,r.oid) NOT LIKE 'refused:%' OR (SELECT status FROM public.campaigns WHERE id=r.cid)<>'DRAFT' THEN RAISE EXCEPTION 'M6'; END IF;
 RAISE NOTICE 'M6 PASS (paid after abandoning: refund case, nothing activated)';
END $$;

-- M8 coupon
RESET ROLE;
INSERT INTO public.gm_r60_coupons(code,basis_points,applies_to,max_redemptions,expires_at,note,created_by) VALUES ('PTENQA2027',2000,ARRAY['regular','extended'],5,now()+interval '10 days','p10 test','00000000-0000-4000-8000-0000000010a2');
SET LOCAL ROLE service_role;
DO $$ DECLARE c uuid; q jsonb; o uuid; x jsonb;
BEGIN
 c:=pg_temp.camp('m8'); q:=pg_temp.checkout(c,'p10-m8a'); o:=(q->>'order_id')::uuid;
 BEGIN x:=public.gm_r60_owner_commerce('00000000-0000-4000-8000-0000000010a1','coupon-apply',jsonb_build_object('campaign_id',c,'code','PTENQA2027')); RAISE EXCEPTION 'M8 coupon applied over a pending order: %',x;
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO p10 VALUES('m8',c,o,(q->>'amount_agorot')::int);
END $$;
RESET ROLE;
UPDATE public.payment_orders SET created_at=created_at-interval '20 minutes' WHERE id=(SELECT oid FROM p10 WHERE k='m8');
SET LOCAL ROLE service_role;
DO $$ DECLARE r p10%ROWTYPE; q jsonb; o uuid; x jsonb;
BEGIN
 SELECT * INTO r FROM p10 WHERE k='m8';
 PERFORM public.gm_r60_owner_commerce('00000000-0000-4000-8000-0000000010a1','cancel-pending',jsonb_build_object('order_id',r.oid));
 x:=public.gm_r60_owner_commerce('00000000-0000-4000-8000-0000000010a1','coupon-apply',jsonb_build_object('campaign_id',r.cid,'code','PTENQA2027'));
 IF x->>'status'<>'applied' THEN RAISE EXCEPTION 'M8 coupon %',x; END IF;
 q:=pg_temp.checkout(r.cid,'p10-m8b'); o:=(q->>'order_id')::uuid;
 IF (q->>'amount_agorot')::int<>19920 THEN RAISE EXCEPTION 'M8 discounted price %',q; END IF;
 IF pg_temp.webhook(o,'p10-m8b','p10-tx-m8-full',24900)<>'exception:AMOUNT_MISMATCH' OR pg_temp.webhook(o,'p10-m8b','p10-tx-m8',19920)<>'credit' THEN RAISE EXCEPTION 'M8 payment'; END IF;
 IF pg_temp.webhook(r.oid,'p10-m8a','p10-tx-m8-old',r.amt)<>'exception:ORDER_NOT_PAYABLE' THEN RAISE EXCEPTION 'M8 old order paid late'; END IF;
 RAISE NOTICE 'M8 PASS (coupon: not over a pending order; discounted order activates; full or old amounts are refund cases)';
END $$;

-- M10 (expected failure P10-1): a refunded credit can still be activated
DO $$ DECLARE c uuid; q jsonb; o uuid; x jsonb; v jsonb; r text;
BEGIN
 c:=pg_temp.camp('m10'); q:=pg_temp.checkout(c,'p10-m10'); o:=(q->>'order_id')::uuid;
 IF pg_temp.webhook(o,'p10-m10','p10-tx-m10',(q->>'amount_agorot')::int)<>'credit' THEN RAISE EXCEPTION 'M10 pay'; END IF;
 x:=public.gm_r60_owner_commerce('00000000-0000-4000-8000-0000000010a1','service-request',jsonb_build_object('request_id',gen_random_uuid(),'kind','REFUND','message','אני מבקש החזר על התשלום הזה','policy_version','2026-12','order_id',o));
 v:=public.gm_r60_admin('00000000-0000-4000-8000-0000000010a2','support-update',jsonb_build_object('id',x->>'request_id','status','RESOLVED','version',1,'reply','ההחזר בוצע'));
 IF v->>'status'<>'RESOLVED' THEN RAISE EXCEPTION 'M10 resolve %',v; END IF;
 r:=pg_temp.activate(c,o);
 IF r LIKE 'refused:%' THEN RAISE EXCEPTION 'M10 UNEXPECTED PASS: a refunded order can no longer be activated; turn this into a plain assertion';
 ELSE RAISE NOTICE 'M10 EXPECTED FAILURE P10-1: after the REFUND request was resolved the order is still % and the paid plan activated (campaign %)',(SELECT state FROM public.payment_orders WHERE id=o),(SELECT status FROM public.campaigns WHERE id=c); END IF;
END $$;

-- M12 (expected failure P10-3): an upgrade checkout opened inside the paid period, paid after the period ended
DO $$ DECLARE c uuid; q jsonb; o uuid;
BEGIN
 c:=pg_temp.camp('m12'); q:=pg_temp.checkout(c,'p10-m12a'); o:=(q->>'order_id')::uuid;
 IF pg_temp.webhook(o,'p10-m12a','p10-tx-m12a',(q->>'amount_agorot')::int)<>'credit' OR pg_temp.activate(c,o)<>'false' THEN RAISE EXCEPTION 'M12 base'; END IF;
 q:=pg_temp.checkout(c,'p10-m12b','extended',true); o:=(q->>'order_id')::uuid;
 IF (q->>'amount_agorot')::int<>10000 THEN RAISE EXCEPTION 'M12 upgrade price %',q; END IF;
 INSERT INTO p10 VALUES('m12',c,o,10000);
END $$;
RESET ROLE;
UPDATE public.campaign_runs SET ends_at=now()-interval '1 minute',scheduled_end_at=now()-interval '1 minute',entitlement_deadline_at=now()-interval '1 minute',starts_at=now()-interval '30 days',entitlement_activated_at=now()-interval '30 days' WHERE campaign_id=(SELECT cid FROM p10 WHERE k='m12');
SET LOCAL ROLE service_role;
DO $$ DECLARE r p10%ROWTYPE; w text; a text;
BEGIN
 SELECT * INTO r FROM p10 WHERE k='m12';
 w:=pg_temp.webhook(r.oid,'p10-m12b','p10-tx-m12b',r.amt); a:=pg_temp.activate(r.cid,r.oid);
 IF w LIKE 'exception:%' OR a NOT LIKE 'refused:%' THEN RAISE EXCEPTION 'M12 UNEXPECTED PASS (% / %): turn this into a plain assertion',w,a;
 ELSE RAISE NOTICE 'M12 EXPECTED FAILURE P10-3: the late upgrade payment was accepted as % with % refund case(s), and it can never be used: %',w,pg_temp.exceptions(r.oid),a; END IF;
 -- and the stuck credit blocks every new purchase for this campaign
 BEGIN PERFORM public.gm_prepare_grow_order('00000000-0000-4000-8000-0000000010a1',r.cid,gen_random_uuid(),'regular',false); RAISE NOTICE 'M12 a renewal can still be bought';
 EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'M12 EXPECTED FAILURE P10-3: a new renewal checkout is refused too: %',SQLERRM; END;
END $$;

-- M11 (expected failure P10-2): paid after the campaign was cancelled
DO $$ DECLARE c uuid; q jsonb; o uuid; w text;
BEGIN
 c:=pg_temp.camp('m11'); q:=pg_temp.checkout(c,'p10-m11'); o:=(q->>'order_id')::uuid;
 PERFORM public.gm_cancel_public_campaign('00000000-0000-4000-8000-0000000010a1',c);
 w:=pg_temp.webhook(o,'p10-m11','p10-tx-m11',(q->>'amount_agorot')::int);
 IF w LIKE 'exception:%' THEN RAISE EXCEPTION 'M11 UNEXPECTED PASS: a payment on a cancelled campaign is now a refund case; turn this into a plain assertion';
 ELSE RAISE NOTICE 'M11 EXPECTED FAILURE P10-2: the payment on the cancelled campaign was accepted as % (order %), no refund case was recorded (% rows) and activation says: %',
   w,(SELECT state FROM public.payment_orders WHERE id=o),pg_temp.exceptions(o),pg_temp.activate(c,o); END IF;
 RAISE NOTICE 'P10 PASS';
END $$;
ROLLBACK;
