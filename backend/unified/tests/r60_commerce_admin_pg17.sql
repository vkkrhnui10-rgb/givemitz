-- DISPOSABLE PG ONLY, after all base migrations and candidates through R60. Rolled back.
-- Purchase journeys (owner) and the platform admin console (operator) on the real SQL, no provider, no network.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c6000000-0000-4000-8000-000000000001','r60owner@example.invalid',now()),
 ('c6000000-0000-4000-8000-000000000002','r60other@example.invalid',now()),
 ('c6000000-0000-4000-8000-000000000003','r60operator@example.invalid',now());
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('c6000000-0000-4000-8000-000000000003',true);
CREATE TEMP TABLE r60(k text PRIMARY KEY, v uuid);
GRANT ALL ON r60 TO service_role;
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c6000000-0000-4000-8000-000000000001'; x uuid:='c6000000-0000-4000-8000-000000000002'; k text; c uuid;
BEGIN
 FOREACH k IN ARRAY ARRAY['A','B','C','D','E'] LOOP
  c:=public.gm_create_campaign_s39(o,jsonb_build_object('name','R60 '||k,'org_kind','youth','competition','none','duration_hours',72,'start_mode','now','tasks',jsonb_build_array(jsonb_build_object('kind','custom','title','QA task','points',1,'repeat','unlimited'))));
  INSERT INTO r60 VALUES(k,c);
 END LOOP;
 c:=public.gm_create_campaign_s39(x,jsonb_build_object('name','R60 foreign','org_kind','youth','competition','none','duration_hours',72,'start_mode','now','tasks',jsonb_build_array(jsonb_build_object('kind','custom','title','QA task','points',1,'repeat','unlimited'))));
 INSERT INTO r60 VALUES('X',c);
END $$;

-- 1. Price list and the first checkout (abandoned).
DO $$ DECLARE o uuid:='c6000000-0000-4000-8000-000000000001'; a uuid:=(SELECT v FROM r60 WHERE k='A'); q jsonb; p jsonb;
BEGIN
 IF jsonb_array_length(public.gm_r60_public_prices())<>3 OR (public.gm_r60_public_prices()->0->>'amount_agorot') IS NULL THEN RAISE EXCEPTION 'public prices'; END IF;
 q:=public.gm_prepare_grow_order(o,a,gen_random_uuid(),'regular',false);
 INSERT INTO r60 VALUES('A1',(q->>'order_id')::uuid);
 p:=public.gm_r60_owner_commerce(o,'purchases','{}');
 IF jsonb_array_length(p->'items')<>1 OR p->'items'->0->>'state'<>'PENDING' OR (p->'items'->0->>'cancellable')::boolean OR p->'items'->0->>'pay_url' IS NOT NULL THEN RAISE EXCEPTION 'fresh pending: %',p; END IF;
 PERFORM public.gm_bind_grow_link(o,a,(q->>'order_id')::uuid,'qa60-a1','https://checkout.example.invalid/qa60-a1');
 IF public.gm_r60_owner_commerce(o,'purchases','{}')->'items'->0->>'pay_url'<>'https://checkout.example.invalid/qa60-a1' THEN RAISE EXCEPTION 'pay url'; END IF;
 -- Changing plan while the regular order is pending is refused by the existing checkout (one pending order per campaign).
 BEGIN PERFORM public.gm_prepare_grow_order(o,a,gen_random_uuid(),'extended',false); RAISE EXCEPTION 'second pending allowed'; EXCEPTION WHEN unique_violation THEN NULL; END;
 -- Too soon to abandon (buyer may still be on the payment page).
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'cancel-pending',jsonb_build_object('order_id',q->>'order_id')); RAISE EXCEPTION 'cancelled too soon'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- Someone else cannot cancel it.
 BEGIN PERFORM public.gm_r60_owner_commerce('c6000000-0000-4000-8000-000000000002','cancel-pending',jsonb_build_object('order_id',q->>'order_id')); RAISE EXCEPTION 'foreign cancel'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.payment_orders SET created_at=now()-interval '20 minutes' WHERE id=(SELECT v FROM r60 WHERE k='A1');
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c6000000-0000-4000-8000-000000000001'; a uuid:=(SELECT v FROM r60 WHERE k='A'); a1 uuid:=(SELECT v FROM r60 WHERE k='A1'); r jsonb; q jsonb; e jsonb;
BEGIN
 IF NOT (public.gm_r60_owner_commerce(o,'purchases','{}')->'items'->0->>'cancellable')::boolean THEN RAISE EXCEPTION 'not cancellable after 15 min'; END IF;
 r:=public.gm_r60_owner_commerce(o,'cancel-pending',jsonb_build_object('order_id',a1));
 IF r->>'state'<>'CANCELLED' OR (r->>'replayed')::boolean THEN RAISE EXCEPTION 'cancel: %',r; END IF;
 IF NOT (public.gm_r60_owner_commerce(o,'cancel-pending',jsonb_build_object('order_id',a1))->>'replayed')::boolean THEN RAISE EXCEPTION 'cancel replay'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_events WHERE subject_id=a1 AND action='payment.order_abandoned') THEN RAISE EXCEPTION 'abandon not audited'; END IF;
 -- The abandoned order's link is paid late: the ledger refuses, and the payment is recorded for an operator (never activates).
 BEGIN PERFORM public.gm_accept_grow_payment(a1,'qa60-a1','qa60-tx-late',24900,'ILS'); RAISE EXCEPTION 'cancelled order paid'; EXCEPTION WHEN check_violation THEN NULL; END;
 e:=public.gm_r60_record_payment_exception(a1,'qa60-a1','qa60-tx-late',24900,'ILS');
 IF e->>'reason'<>'ORDER_NOT_PAYABLE' OR (e->>'replayed')::boolean THEN RAISE EXCEPTION 'late exception: %',e; END IF;
 IF NOT (public.gm_r60_record_payment_exception(a1,'qa60-a1','qa60-tx-late',24900,'ILS')->>'replayed')::boolean THEN RAISE EXCEPTION 'exception replay'; END IF;
 BEGIN PERFORM public.gm_r60_record_payment_exception(a1,'qa60-a1','qa60-tx-late',100,'ILS'); RAISE EXCEPTION 'exception conflict'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r60_record_payment_exception(gen_random_uuid(),'qa60-x','qa60-tx-x',100,'USD'); RAISE EXCEPTION 'bad currency recorded'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.gm_r60_record_payment_exception(gen_random_uuid(),'qa60-x','qa60-tx-unknown',100,'ILS')->>'reason'<>'ORDER_UNKNOWN' THEN RAISE EXCEPTION 'unknown order'; END IF;
 IF (SELECT state FROM public.payment_orders WHERE id=a1)<>'CANCELLED' THEN RAISE EXCEPTION 'exception changed the order'; END IF;
 -- Plan change after abandoning: a new order (extended) can be made.
 q:=public.gm_prepare_grow_order(o,a,gen_random_uuid(),'extended',false);
 IF q->>'state'<>'PENDING' OR (q->>'order_id')::uuid=a1 THEN RAISE EXCEPTION 'new order after abandon: %',q; END IF;
 INSERT INTO r60 VALUES('A2',(q->>'order_id')::uuid);
 PERFORM public.gm_bind_grow_link(o,a,(q->>'order_id')::uuid,'qa60-a2','https://checkout.example.invalid/qa60-a2');
 -- A paid order the provider is paid for twice: the second transaction is a duplicate payment.
 PERFORM public.gm_accept_grow_payment((q->>'order_id')::uuid,'qa60-a2','qa60-tx-a2',(q->>'amount_agorot')::int,'ILS');
 IF public.gm_settle_verified_order(o,a,(q->>'order_id')::uuid)->>'activated'<>'false' THEN RAISE EXCEPTION 'draft purchase activated by payment'; END IF;
 BEGIN PERFORM public.gm_accept_grow_payment((q->>'order_id')::uuid,'qa60-a2','qa60-tx-a2-dup',(q->>'amount_agorot')::int,'ILS'); RAISE EXCEPTION 'double paid'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF public.gm_r60_record_payment_exception((q->>'order_id')::uuid,'qa60-a2','qa60-tx-a2-dup',(q->>'amount_agorot')::int,'ILS')->>'reason'<>'DUPLICATE_PAYMENT' THEN RAISE EXCEPTION 'duplicate not detected'; END IF;
 IF public.gm_r60_record_payment_exception((q->>'order_id')::uuid,'qa60-a2','qa60-tx-a2-amt',100,'ILS')->>'reason'<>'AMOUNT_MISMATCH' THEN RAISE EXCEPTION 'amount mismatch'; END IF;
 -- The genuine replay of the first transaction is not an exception.
 BEGIN PERFORM public.gm_r60_record_payment_exception((q->>'order_id')::uuid,'qa60-a2','qa60-tx-a2',(q->>'amount_agorot')::int,'ILS'); RAISE EXCEPTION 'replay recorded as exception'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT provider_reference FROM public.payment_orders WHERE id=(q->>'order_id')::uuid)<>'grow:qa60-tx-a2' THEN RAISE EXCEPTION 'reference changed'; END IF;
END $$;

-- 2. Paid but not activated: history shows the window, then activation through the one engine.
DO $$ DECLARE o uuid:='c6000000-0000-4000-8000-000000000001'; a uuid:=(SELECT v FROM r60 WHERE k='A'); a2 uuid:=(SELECT v FROM r60 WHERE k='A2'); p jsonb; it jsonb; s jsonb;
BEGIN
 p:=public.gm_r60_owner_commerce(o,'purchases','{}');
 SELECT j INTO it FROM jsonb_array_elements(p->'items') j WHERE j->>'order_id'=a2::text;
 IF it->>'state'<>'VERIFIED' OR (it->>'redeemed')::boolean OR it->>'activate_by' IS NULL OR it->>'late_until' IS NULL OR it->>'kind'<>'FULL' OR (it->>'amount_agorot')::int<>34900 THEN RAISE EXCEPTION 'verified unredeemed: %',it; END IF;
 IF (it->>'late_until')::timestamptz-(it->>'activate_by')::timestamptz<>interval '30 days' THEN RAISE EXCEPTION 'late window'; END IF;
 s:=public.gm_apply_verified_order(o,a,a2);
 p:=public.gm_r60_owner_commerce(o,'purchases','{}');
 SELECT j INTO it FROM jsonb_array_elements(p->'items') j WHERE j->>'order_id'=a2::text;
 IF NOT (it->>'redeemed')::boolean OR it->>'redemption_kind'<>'INITIAL' OR it->>'deadline_at' IS NULL OR it->>'activate_by' IS NOT NULL THEN RAISE EXCEPTION 'redeemed: %',it; END IF;
 IF public.gm_r60_owner_commerce('c6000000-0000-4000-8000-000000000002','purchases','{}')->'items'<>'[]'::jsonb THEN RAISE EXCEPTION 'foreign history visible'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(public.gm_r60_owner_commerce(o,'purchases','{"limit":1}')->'items'))<>1 OR public.gm_r60_owner_commerce(o,'purchases','{"limit":1}')->>'next_before' IS NULL THEN RAISE EXCEPTION 'paging'; END IF;
END $$;

-- 3. Service and refund requests.
DO $$ DECLARE o uuid:='c6000000-0000-4000-8000-000000000001'; a2 uuid:=(SELECT v FROM r60 WHERE k='A2'); rid uuid:=gen_random_uuid(); r jsonb; i integer;
BEGIN
 r:=public.gm_r60_owner_commerce(o,'service-request',jsonb_build_object('request_id',rid,'kind','REFUND','order_id',a2,'message','QA refund request for the paid period','policy_version','draft-2026-12'));
 IF r->>'status'<>'OPEN' OR (r->>'replayed')::boolean THEN RAISE EXCEPTION 'request: %',r; END IF;
 IF NOT (public.gm_r60_owner_commerce(o,'service-request',jsonb_build_object('request_id',rid,'kind','REFUND','order_id',a2,'message','QA refund request for the paid period','policy_version','draft-2026-12'))->>'replayed')::boolean THEN RAISE EXCEPTION 'request replay'; END IF;
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'service-request',jsonb_build_object('request_id',rid,'kind','OTHER','order_id',a2,'message','QA refund request for the paid period','policy_version','draft-2026-12')); RAISE EXCEPTION 'request conflict'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r60_owner_commerce('c6000000-0000-4000-8000-000000000002','service-request',jsonb_build_object('request_id',gen_random_uuid(),'kind','REFUND','order_id',a2,'message','foreign order request text','policy_version','draft-2026-12')); RAISE EXCEPTION 'foreign order request'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'service-request',jsonb_build_object('request_id',gen_random_uuid(),'kind','REFUND','message','short','policy_version','draft-2026-12')); RAISE EXCEPTION 'short request'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT p->>'purchases' FROM (SELECT public.gm_r60_owner_commerce(o,'purchases','{}') p) z) IS NOT NULL THEN NULL; END IF;
 IF (SELECT j->'request'->>'status' FROM jsonb_array_elements(public.gm_r60_owner_commerce(o,'purchases','{}')->'items') j WHERE j->>'order_id'=a2::text)<>'OPEN' THEN RAISE EXCEPTION 'request not on purchase'; END IF;
 FOR i IN 1..4 LOOP PERFORM public.gm_r60_owner_commerce(o,'service-request',jsonb_build_object('request_id',gen_random_uuid(),'kind','OTHER','message','QA question number '||i,'policy_version','draft-2026-12')); END LOOP;
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'service-request',jsonb_build_object('request_id',gen_random_uuid(),'kind','OTHER','message','QA question number six','policy_version','draft-2026-12')); RAISE EXCEPTION 'sixth open request'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF jsonb_array_length(public.gm_r60_owner_commerce(o,'service-requests','{}'))<>5 THEN RAISE EXCEPTION 'request list'; END IF;
END $$;

-- 4. Operator: gate, coupons, agreements (operator side first).
DO $$ DECLARE op uuid:='c6000000-0000-4000-8000-000000000003'; o uuid:='c6000000-0000-4000-8000-000000000001'; cp jsonb; ag jsonb;
BEGIN
 BEGIN PERFORM public.gm_r60_admin(o,'customers','{}'); RAISE EXCEPTION 'owner is not operator'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 cp:=public.gm_r60_admin(op,'coupon-save',jsonb_build_object('code','qa60spring','basis_points',2500,'applies_to',jsonb_build_array('regular','extended'),'max_redemptions',2,'expires_at',now()+interval '30 days','active',true,'reason','QA spring coupon'));
 IF cp->>'code'<>'QA60SPRING' OR (cp->>'version')::int<>1 OR cp ? 'created_by' THEN RAISE EXCEPTION 'coupon: %',cp; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'coupon-save',jsonb_build_object('code','QA60SPRING','basis_points',9500,'applies_to',jsonb_build_array('regular'),'max_redemptions',2,'expires_at',now()+interval '30 days','active',true,'reason','QA too much')); RAISE EXCEPTION 'coupon over 90 percent'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r60_admin(op,'coupon-save',jsonb_build_object('code','QA60BAD','basis_points',1000,'applies_to',jsonb_build_array('vip'),'max_redemptions',2,'expires_at',now()+interval '30 days','active',true,'reason','QA bad target')); RAISE EXCEPTION 'coupon bad target'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 ag:=public.gm_r60_admin(op,'agreement-save',jsonb_build_object('organization_id',(SELECT organization_id FROM public.campaigns WHERE id=(SELECT v FROM r60 WHERE k='D')),'basis_points',2000,'campaign_quota',1,'expires_at',now()+interval '90 days','reason','QA network agreement'));
 IF (ag->>'campaign_quota')::int<>1 OR ag ? 'updated_by' THEN RAISE EXCEPTION 'agreement: %',ag; END IF;
 IF (SELECT count(*) FROM public.gm_operator_audit WHERE actor_id=op AND action IN ('coupon.saved','agreement.saved'))<>2 THEN RAISE EXCEPTION 'operator writes not audited'; END IF;
END $$;

-- 5. Owner coupon and organisation agreement go through the existing price path.
DO $$ DECLARE o uuid:='c6000000-0000-4000-8000-000000000001'; b uuid:=(SELECT v FROM r60 WHERE k='B'); c uuid:=(SELECT v FROM r60 WHERE k='C'); d uuid:=(SELECT v FROM r60 WHERE k='D'); e uuid:=(SELECT v FROM r60 WHERE k='E'); r jsonb; q jsonb; i integer;
BEGIN
 r:=public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',b,'code','nope-nope'));
 IF r->>'status'<>'invalid' THEN RAISE EXCEPTION 'wrong coupon: %',r; END IF;
 r:=public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',b,'code',' qa60spring '));
 IF r->>'status'<>'applied' OR (r->>'basis_points')::int<>2500 OR r->'codes'->>'regular'<>'applied' THEN RAISE EXCEPTION 'coupon apply: %',r; END IF;
 IF public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',b,'code','QA60SPRING'))->>'status'<>'already' THEN RAISE EXCEPTION 'coupon twice'; END IF;
 IF (public.gm_s46_quote(b,'regular')->>'amount_agorot')::int<>18675 OR (public.gm_s46_quote(b,'upgrade')->>'discount_basis_points')::int<>0 THEN RAISE EXCEPTION 'quote: %',public.gm_s46_quote(b,'regular'); END IF;
 q:=public.gm_prepare_grow_order(o,b,gen_random_uuid(),'regular',false);
 IF (q->>'amount_agorot')::int<>18675 THEN RAISE EXCEPTION 'checkout ignores coupon: %',q; END IF;
 -- A pending order has a fixed price: a coupon cannot change it.
 q:=public.gm_prepare_grow_order(o,c,gen_random_uuid(),'regular',false);
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',c,'code','QA60SPRING')); RAISE EXCEPTION 'coupon on pending'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- The coupon is limited to 2 campaigns.
 IF public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',e,'code','QA60SPRING'))->>'status'<>'applied' THEN RAISE EXCEPTION 'second campaign coupon'; END IF;
 IF public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',d,'code','QA60SPRING'))->>'status'<>'used_up' THEN RAISE EXCEPTION 'coupon limit'; END IF;
 -- Organisation agreement (quota 1).
 r:=public.gm_r60_owner_commerce(o,'org-plan','{}');
 IF jsonb_array_length(r)<>1 OR (r->0->>'basis_points')::int<>2000 OR (r->0->>'claimed')::int<>0 THEN RAISE EXCEPTION 'org plan: %',r; END IF;
 r:=public.gm_r60_owner_commerce(o,'org-claim',jsonb_build_object('campaign_id',d));
 IF r->>'status'<>'applied' OR r->'codes'->>'upgrade'<>'applied' THEN RAISE EXCEPTION 'org claim: %',r; END IF;
 IF (public.gm_s46_quote(d,'extended')->>'amount_agorot')::int<>27920 THEN RAISE EXCEPTION 'agreement price'; END IF;
 -- A better coupon discount already on E is kept when the agreement is lower.
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'org-claim',jsonb_build_object('campaign_id',e)); RAISE EXCEPTION 'quota exceeded'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF public.gm_r60_owner_commerce('c6000000-0000-4000-8000-000000000002','org-plan','{}')<>'[]'::jsonb THEN RAISE EXCEPTION 'foreign agreement visible'; END IF;
 -- Brute force: wrong codes are counted (the count survives because a wrong code is an answer, not an error).
 FOR i IN 1..8 LOOP PERFORM public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',b,'code','WRONG'||i||'XYZ')); END LOOP;
 BEGIN PERFORM public.gm_r60_owner_commerce(o,'coupon-apply',jsonb_build_object('campaign_id',b,'code','WRONGXYZ')); RAISE EXCEPTION 'coupon brute force'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;

-- 6. Admin console reads and writes.
RESET ROLE;
UPDATE public.payment_orders SET created_at=now()-interval '30 hours' WHERE campaign_id=(SELECT v FROM r60 WHERE k='C') AND state='PENDING';
SET LOCAL ROLE service_role;
DO $$ DECLARE op uuid:='c6000000-0000-4000-8000-000000000003'; o uuid:='c6000000-0000-4000-8000-000000000001'; a uuid:=(SELECT v FROM r60 WHERE k='A'); r jsonb; it jsonb; ex uuid; rq jsonb; inc jsonb; org uuid:=(SELECT organization_id FROM public.campaigns WHERE id=(SELECT v FROM r60 WHERE k='A')); pr jsonb;
BEGIN
 r:=public.gm_r60_admin(op,'customers','{}');
 SELECT j INTO it FROM jsonb_array_elements(r->'items') j WHERE j->>'organization_id'=org::text;
 IF it->>'email'<>'r***@example.invalid' OR (it->>'campaigns')::int<>5 OR (it->>'paid_agorot')::int<>34900 OR (it->>'open_requests')::int<>5 OR (it->>'agreement_bp')::int<>2000 THEN RAISE EXCEPTION 'customers: %',it; END IF;
 IF r::text LIKE '%r60owner@%' THEN RAISE EXCEPTION 'full email in list'; END IF;
 IF jsonb_array_length(public.gm_r60_admin(op,'customers','{"q":"no-such-org-%"}')->'items')<>0 THEN RAISE EXCEPTION 'search wildcard'; END IF;
 r:=public.gm_r60_admin(op,'customer',jsonb_build_object('organization_id',org));
 IF r->>'email'<>'r60owner@example.invalid' OR jsonb_array_length(r->'campaigns')<>5 OR r::text LIKE '%alias%' THEN RAISE EXCEPTION 'customer: %',r; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_operator_audit WHERE actor_id=op AND action='customer.viewed' AND metadata->>'organization_id'=org::text) THEN RAISE EXCEPTION 'customer view not audited'; END IF;
 IF jsonb_array_length(public.gm_r60_admin(op,'purchases','{"state":"CANCELLED"}')->'items')<>1 OR jsonb_array_length(public.gm_r60_admin(op,'purchases','{"state":"UNREDEEMED"}')->'items')<>0 THEN RAISE EXCEPTION 'purchase filters'; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'purchases','{"state":"ALL"}'); RAISE EXCEPTION 'bad filter'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.gm_r60_admin(op,'exceptions','{"open":"true"}');
 IF jsonb_array_length(r)<>4 THEN RAISE EXCEPTION 'exceptions: %',jsonb_array_length(r); END IF;
 ex:=(SELECT (j->>'id')::uuid FROM jsonb_array_elements(r) j WHERE j->>'reason'='DUPLICATE_PAYMENT');
 BEGIN PERFORM public.gm_r60_admin(op,'exception-resolve',jsonb_build_object('id',ex,'status','APPLIED','reason','QA wrong status')); RAISE EXCEPTION 'apply status'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.gm_r60_admin(op,'exception-resolve',jsonb_build_object('id',ex,'status','REFUNDED','reason','Refunded in the Grow sandbox'));
 IF r->>'status'<>'REFUNDED' THEN RAISE EXCEPTION 'resolve: %',r; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'exception-resolve',jsonb_build_object('id',ex,'status','DISMISSED','reason','QA twice')); RAISE EXCEPTION 'resolve twice'; EXCEPTION WHEN check_violation THEN NULL; END;
 rq:=(SELECT j FROM jsonb_array_elements(public.gm_r60_admin(op,'support','{"status":"ACTIVE"}')) j WHERE j->>'kind'='REFUND');
 IF rq->'order'->>'state'<>'VERIFIED' OR rq->>'policy_version'<>'draft-2026-12' THEN RAISE EXCEPTION 'support row: %',rq; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'support-update',jsonb_build_object('id',rq->>'id','status','RESOLVED','version',(rq->>'version')::int)); RAISE EXCEPTION 'resolve without reply'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.gm_r60_admin(op,'support-update',jsonb_build_object('id',rq->>'id','status','RESOLVED','reply','Refund handled with the payment company','version',(rq->>'version')::int));
 BEGIN PERFORM public.gm_r60_admin(op,'support-update',jsonb_build_object('id',rq->>'id','status','IN_PROGRESS','version',(rq->>'version')::int)); RAISE EXCEPTION 'stale support version'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT j->>'reply' FROM jsonb_array_elements(public.gm_r60_owner_commerce(o,'service-requests','{}')) j WHERE j->>'id'=rq->>'id')<>'Refund handled with the payment company' THEN RAISE EXCEPTION 'reply not visible to owner'; END IF;
 inc:=public.gm_r60_admin(op,'incident-save',jsonb_build_object('title','QA payments delayed','severity','major','status','investigating','note','Make queue slow'));
 IF jsonb_array_length(public.gm_r60_admin(op,'status','{}')->'incidents')<>1 THEN RAISE EXCEPTION 'status incident'; END IF;
 inc:=public.gm_r60_admin(op,'incident-save',jsonb_build_object('id',inc->>'id','version',1,'title','QA payments delayed','severity','major','status','resolved','note','Recovered'));
 IF inc->>'resolved_at' IS NULL OR jsonb_array_length(public.gm_r60_admin(op,'status','{}')->'incidents')<>0 THEN RAISE EXCEPTION 'incident resolve'; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'incident-save',jsonb_build_object('id',inc->>'id','version',1,'title','QA payments delayed','severity','major','status','monitoring')); RAISE EXCEPTION 'stale incident'; EXCEPTION WHEN check_violation THEN NULL; END;
 r:=public.gm_r60_admin(op,'anomalies','{}');
 IF jsonb_array_length(r->'abandoned_orders')<>1 OR (r->>'payment_exceptions')::int<>3 OR NOT (r ? 'capacity_near' AND r ? 'submission_bursts' AND r ? 'snapshot_failing' AND r ? 'activation_closing' AND r ? 'activation_overdue') THEN RAISE EXCEPTION 'anomalies: %',r; END IF;
 r:=public.gm_r60_admin(op,'load','{}');
 IF (r->>'active_runs') IS NULL OR (r->>'database_bytes')::bigint<=0 THEN RAISE EXCEPTION 'load: %',r; END IF;
 r:=public.gm_r60_admin(op,'jobs','{}');
 IF NOT (r ? 'snapshot' AND r ? 'cron' AND r->>'cron_state' IN ('read','unreadable','absent')) THEN RAISE EXCEPTION 'jobs: %',r; END IF;
 r:=public.gm_r60_admin(op,'entitlements','{}');
 IF (r->>'agreements')::int<>1 OR (r->>'coupons_active')::int<>0 OR (r->>'discounts_active')::int<4 THEN RAISE EXCEPTION 'entitlements: %',r; END IF;
 IF jsonb_array_length(public.gm_r60_admin(op,'coupons','{}'))<>1 OR jsonb_array_length(public.gm_r60_admin(op,'agreements','{}'))<>1 OR jsonb_array_length(public.gm_r60_admin(op,'incidents','{}'))<>1 THEN RAISE EXCEPTION 'lists'; END IF;
 pr:=(SELECT j FROM jsonb_array_elements(public.gm_s46_control(op,'prices','{}')) j WHERE j->>'code'='regular');
 r:=public.gm_r60_admin(op,'price-save',jsonb_build_object('code','regular','amount_agorot',25900,'version',(pr->>'version')::int,'reason','QA price change'));
 IF (r->>'amount_agorot')::int<>25900 OR (public.gm_r60_public_prices()->1->>'amount_agorot')::int<>25900 THEN RAISE EXCEPTION 'price save: %',r; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'price-save',jsonb_build_object('code','regular','amount_agorot',26900,'version',(pr->>'version')::int,'reason','QA stale price')); RAISE EXCEPTION 'stale price'; EXCEPTION WHEN check_violation THEN NULL; END;
 r:=public.gm_r60_admin(op,'audit','{"limit":100}');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r) j WHERE j->>'action'='price.changed') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r) j WHERE j->>'action'='payment_exception.resolved') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r) j WHERE j->>'action'='support.updated') THEN RAISE EXCEPTION 'audit trail'; END IF;
 BEGIN PERFORM public.gm_r60_admin(op,'drop-everything','{}'); RAISE EXCEPTION 'unknown action'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 -- A suspended operator loses the console.
 INSERT INTO public.gm_account_suspensions(user_id,suspended,reason,updated_by) VALUES(op,true,'QA operator suspended',op);
 BEGIN PERFORM public.gm_r60_admin(op,'status','{}'); RAISE EXCEPTION 'suspended operator'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['public.gm_r60_public_prices()','public.gm_r60_record_payment_exception(uuid,text,text,integer,text)','public.gm_r60_owner_commerce(uuid,text,jsonb)','public.gm_r60_admin(uuid,text,jsonb)'] LOOP
  IF has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE') THEN RAISE EXCEPTION 'exposed %',f; END IF;
 END LOOP;
 IF has_table_privilege('authenticated','public.gm_r60_service_requests','SELECT') OR has_table_privilege('anon','public.gm_r60_coupons','SELECT') THEN RAISE EXCEPTION 'tables exposed'; END IF;
 RAISE NOTICE 'R60_DB_QA_PASS';
END $$;
ROLLBACK;
