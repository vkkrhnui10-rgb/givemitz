-- R114 CANDIDATE (sales, 25.12.2026). NOT APPLIED. After R107. Adds one function and changes nothing that exists.
-- Until online payment is connected a customer pays by bank transfer, Bit or cash. The operator's only tool was a grant "without
-- payment", which starts the campaign at that moment and is written as a gift. This records the payment that was received: an order
-- that is already paid and waits for its owner, exactly like an online one. The owner activates it whenever they want, the paid
-- days count from the activation, and it is in the purchases, the revenue and the operator's audit log.
-- The operator writes the amount that was really received and the number of the receipt or invoice.
BEGIN;
DO $m$ BEGIN
 IF to_regprocedure('public.gm_r114_record_payment(uuid,uuid,uuid,text,integer,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'R114_ALREADY_APPLIED' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r107_full_blocked(uuid)') IS NULL OR to_regprocedure('public.gm_r107_refund_due(uuid)') IS NULL OR to_regprocedure('public.gm_s46_operator(uuid)') IS NULL THEN RAISE EXCEPTION 'R114_VERSION_DRIFT: R107 is needed first' USING errcode='55000'; END IF;
END $m$;
CREATE FUNCTION public.gm_r114_record_payment(p_actor uuid,p_campaign uuid,p_request uuid,p_plan text,p_amount integer,p_method text,p_receipt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c public.campaigns%ROWTYPE; o public.payment_orders%ROWTYPE; ref text; receipt text:=btrim(p_receipt);
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF p_campaign IS NULL OR p_request IS NULL OR p_plan IS NULL OR p_plan NOT IN ('regular','extended') OR p_amount IS NULL OR p_amount NOT BETWEEN 100 AND 10000000
  OR p_method IS NULL OR p_method NOT IN ('transfer','bit','cash','other') OR receipt IS NULL OR length(receipt) NOT BETWEEN 2 AND 60 OR receipt ~ '[[:cntrl:]<>]' THEN
  RAISE EXCEPTION 'Invalid payment' USING errcode='22023'; END IF;
 ref:='manual:'||p_method||':'||p_request;
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 -- a repeated click, or an answer that was lost: the same request is the same payment
 SELECT * INTO o FROM public.payment_orders WHERE provider_reference LIKE 'manual:%:'||p_request::text;
 IF FOUND THEN
  IF o.campaign_id<>c.id OR o.plan_code<>p_plan OR o.amount_agorot<>p_amount OR o.provider_reference<>ref THEN RAISE EXCEPTION 'Payment request conflict' USING errcode='23505'; END IF;
  RETURN jsonb_build_object('order_id',o.id,'replayed',true);
 END IF;
 -- a running paid campaign (renewal, upgrade) goes through the usual purchase; here: a campaign that is waiting for its package
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','ENDED') OR public.gm_r107_full_blocked(c.id) THEN RAISE EXCEPTION 'Campaign cannot purchase plan' USING errcode='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_orders po WHERE po.campaign_id=c.id AND (po.state='PENDING' OR (po.state='VERIFIED' AND NOT public.gm_r107_refund_due(po.id)
   AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions r WHERE r.order_id=po.id)))) THEN RAISE EXCEPTION 'Pending checkout exists' USING errcode='23505'; END IF;
 INSERT INTO public.payment_orders(campaign_id,plan_code,amount_agorot,state,provider_reference,verified_at,grow_request_id,purchase_kind,list_price_agorot,discount_basis_points)
  VALUES(c.id,p_plan,p_amount,'VERIFIED',ref,clock_timestamp(),p_request,'FULL',p_amount,0) RETURNING * INTO o;
 INSERT INTO public.gm_grow_checkout_requests(campaign_id,request_id,order_id) VALUES(c.id,p_request,o.id) ON CONFLICT(campaign_id,request_id) DO NOTHING;
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'payment.recorded',jsonb_build_object('campaign_id',c.id,'order_id',o.id,'plan_code',p_plan,'amount_agorot',p_amount,'method',p_method,'receipt',receipt));
 RETURN jsonb_build_object('order_id',o.id,'replayed',false);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r114_record_payment(uuid,uuid,uuid,text,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r114_record_payment(uuid,uuid,uuid,text,integer,text,text) TO service_role;
COMMIT;
