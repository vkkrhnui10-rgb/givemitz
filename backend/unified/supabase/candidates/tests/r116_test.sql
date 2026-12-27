-- R116: a coupon discounts one purchase; a checkout that was not paid uses nothing; other discounts stay.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a161','owner116@test',now()),('00000000-0000-0000-0000-00000000a162','op116@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a161'; P uuid:='00000000-0000-0000-0000-00000000a162'; c uuid; q jsonb; full_price int;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R116 QA","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 INSERT INTO public.gm_r60_coupons(code,basis_points,applies_to,max_redemptions,expires_at,note,created_by) VALUES('QA116ONCE',2500,ARRAY['regular','extended'],5,now()+interval '30 days','QA one purchase',P);
 INSERT INTO public.gm_campaign_discounts(campaign_id,code,basis_points,expires_at,updated_by,updated_at) VALUES(c,'upgrade',1000,now()+interval '30 days',P,now()-interval '1 day');
 full_price:=(public.gm_s46_quote(c,'regular')->>'amount_agorot')::int;
 IF public.gm_r60_owner_commerce(O,'coupon-apply',jsonb_build_object('campaign_id',c,'code','QA116ONCE'))->>'status'<>'applied' THEN RAISE EXCEPTION 'apply'; END IF;
 q:=public.gm_prepare_grow_order(O,c,gen_random_uuid(),'regular',false);
 IF (q->>'amount_agorot')::int>=full_price THEN RAISE EXCEPTION 'no discount: %',q; END IF;
 IF (public.gm_s46_quote(c,'regular')->>'discount_basis_points')::int<>2500 THEN RAISE EXCEPTION 'an unpaid checkout used the coupon'; END IF;
 UPDATE public.payment_orders SET state='VERIFIED',verified_at=now(),provider_reference='qa116' WHERE id=(q->>'order_id')::uuid;
 IF (public.gm_s46_quote(c,'regular')->>'amount_agorot')::int<>full_price OR (public.gm_s46_quote(c,'extended')->>'discount_basis_points')::int<>0 THEN RAISE EXCEPTION 'coupon discount survived the purchase'; END IF;
 IF (public.gm_s46_quote(c,'upgrade')->>'discount_basis_points')::int<>1000 THEN RAISE EXCEPTION 'another discount was removed'; END IF;
 IF public.gm_r60_owner_commerce(O,'coupon-apply',jsonb_build_object('campaign_id',c,'code','QA116ONCE'))->>'status'<>'already' THEN RAISE EXCEPTION 'applied twice'; END IF;
 RAISE NOTICE 'R116 PASS';
END $t$;
ROLLBACK;
\echo PASS
