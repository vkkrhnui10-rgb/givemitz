-- R116 CANDIDATE (audit 27.12.2026, owner's "as you say"). NOT APPLIED. A coupon's discount is for one purchase.
-- coupon-apply wrote discount rows that stayed for 60 days, so renewals and upgrades got the discount again.
-- Now: when an order that carries the coupon's discount becomes VERIFIED, the rows that coupon wrote go to 0.
-- A failed or unpaid checkout uses nothing. Operator and organisation discounts are not touched (the rows are recognised
-- as the coupon's by the same percentage and the time they were written: together with the redemption).
BEGIN;
DO $g$ BEGIN
 IF to_regclass('public.gm_r60_coupon_redemptions') IS NULL OR to_regclass('public.gm_campaign_discounts') IS NULL
  OR to_regprocedure('public.gm_r116_coupon_used()') IS NOT NULL THEN RAISE EXCEPTION 'R116_VERSION_DRIFT' USING errcode='55000'; END IF;
END $g$;
CREATE FUNCTION public.gm_r116_coupon_used() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE k text:=CASE WHEN public.gm_r60_order_kind(NEW)='UPGRADE' THEN 'upgrade' ELSE NEW.plan_code END;
BEGIN
 UPDATE public.gm_campaign_discounts d SET basis_points=0,version=d.version+1,updated_at=clock_timestamp()
  FROM public.gm_r60_coupon_redemptions r JOIN public.gm_r60_coupons c ON c.id=r.coupon_id
  WHERE r.campaign_id=NEW.campaign_id AND d.campaign_id=r.campaign_id AND d.code=ANY(c.applies_to)
   AND d.basis_points=c.basis_points AND d.updated_at>=r.created_at AND d.updated_at<r.created_at+interval '1 minute'
   -- only the coupon whose discount this order actually carries
   AND k=ANY(c.applies_to) AND NEW.discount_basis_points=c.basis_points;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r116_coupon_used() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r116_coupon_used AFTER UPDATE OF state ON public.payment_orders FOR EACH ROW
 WHEN (NEW.state='VERIFIED' AND OLD.state IS DISTINCT FROM 'VERIFIED' AND NEW.discount_basis_points>0)
 EXECUTE FUNCTION public.gm_r116_coupon_used();
COMMIT;
