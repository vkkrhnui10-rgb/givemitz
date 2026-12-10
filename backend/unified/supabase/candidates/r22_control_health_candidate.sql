-- Explicit on-demand operator readback. No cron, network, or secrets.
BEGIN;
CREATE FUNCTION public.gm_r22_control_health(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t timestamptz:=statement_timestamp(); result jsonb;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 SELECT jsonb_build_object('as_of',t,
 'publication',(SELECT jsonb_build_object('failed',count(*) FILTER(WHERE j.failures>0),'expired_leases',count(*) FILTER(WHERE j.claim_token IS NOT NULL AND j.leased_until<=t),'active_never_published',count(*) FILTER(WHERE c.status IN ('LIVE','FREE_ACTIVE') AND j.published_at IS NULL),'cancelled_unpurged',count(*) FILTER(WHERE c.status='CANCELLED' AND c.public_revoked_at IS NOT NULL AND j.revocation_completed_at IS NULL)) FROM public.gm_public_snapshot_jobs j JOIN public.campaigns c ON c.id=j.campaign_id),
 'billing',(SELECT jsonb_build_object('pending',count(*) FILTER(WHERE o.state='PENDING'),'pending_older_day',count(*) FILTER(WHERE o.state='PENDING' AND o.created_at<t-interval '1 day'),'verified_unapplied',count(*) FILTER(WHERE o.state='VERIFIED' AND r.order_id IS NULL),'reversed_with_redemption',count(*) FILTER(WHERE o.state IN ('REFUNDED','CANCELLED') AND r.order_id IS NOT NULL)) FROM public.payment_orders o LEFT JOIN public.gm_paid_redemptions r ON r.order_id=o.id),
 'ai',(SELECT jsonb_build_object('reservations_today',count(*),'units','requests_not_money') FROM public.gm_studio_usage WHERE created_at>=date_trunc('day',t AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),
 'public_media',(SELECT jsonb_build_object('registered_ready_bytes',coalesce(sum(bytes) FILTER(WHERE ready),0)::text,'unconfirmed_older_day',count(*) FILTER(WHERE NOT ready AND created_at<t-interval '1 day')) FROM public.gm_r2_public_media),
 'external_reconciliation',false) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.gm_r22_control_health(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r22_control_health(uuid) TO service_role;
-- Keyset paging removes the historic 100-campaign ceiling without loading every record.
CREATE INDEX gm_r22_campaign_page_idx ON public.campaigns(created_at DESC,id DESC);
CREATE FUNCTION public.gm_r22_campaign_page(p_actor uuid,p_before timestamptz,p_before_id uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM public.gm_s46_operator(p_actor);
 IF (p_before IS NULL)<>(p_before_id IS NULL) OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023';END IF;
 WITH q AS MATERIALIZED (SELECT id,name,status,plan_code,created_at FROM public.campaigns WHERE p_before IS NULL OR (created_at,id)<(p_before,p_before_id) ORDER BY created_at DESC,id DESC LIMIT p_limit+1),
 page AS (SELECT * FROM q ORDER BY created_at DESC,id DESC LIMIT p_limit)
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY created_at DESC,id DESC) FROM page p),'[]'),
 'next_cursor',CASE WHEN (SELECT count(*) FROM q)>p_limit THEN (SELECT jsonb_build_object('before_at',created_at,'before_id',id) FROM page ORDER BY created_at,id LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.gm_r22_campaign_page(uuid,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r22_campaign_page(uuid,timestamptz,uuid,integer) TO service_role;
COMMIT;
