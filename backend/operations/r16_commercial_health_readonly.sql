-- Operator-only aggregate reconciliation. No PSP contact, no writes, no PII or secrets.
-- Counts reservations, not billed tokens; financial totals are internal records, not bank reconciliation.
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE state='PENDING') AS pending_orders,
 count(*) FILTER (WHERE state='PENDING' AND o.created_at<now()-interval '1 day') AS pending_older_than_day,
 count(*) FILTER (WHERE state='PENDING' AND grow_link_id IS NULL) AS pending_without_link,
 count(*) FILTER (WHERE state='VERIFIED' AND r.order_id IS NULL) AS verified_not_redeemed,
 count(*) FILTER (WHERE state IN ('REFUNDED','CANCELLED') AND r.order_id IS NOT NULL) AS reversed_with_redemption_review,
 coalesce(sum(o.amount_agorot) FILTER (WHERE state='VERIFIED'),0) AS verified_amount_agorot
FROM public.payment_orders o LEFT JOIN public.gm_paid_redemptions r ON r.order_id=o.id;
SELECT count(*) FILTER (WHERE created_at >= date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS reservations_today,
 count(*) FILTER (WHERE created_at >= now()-interval '1 hour') AS reservations_last_hour,
 coalesce((SELECT (value::text)::integer FROM public.gm_platform_settings WHERE key='studio_daily_limit'),100) AS daily_limit,
 coalesce((SELECT value='true'::jsonb FROM public.gm_platform_settings WHERE key='studio_enabled'),false) AS db_ai_enabled
FROM public.gm_studio_usage;
ROLLBACK;
