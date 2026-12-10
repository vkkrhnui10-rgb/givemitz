-- Operator only; query after R15 scheduler installation. Never expose to clients.
BEGIN READ ONLY;
SELECT count(*) AS jobs,count(*) FILTER(WHERE j.failures>0) AS failed_jobs,
 count(*) FILTER(WHERE j.claim_token IS NOT NULL AND j.leased_until<=now()) AS expired_claims,
 count(*) FILTER(WHERE j.leased_until>now()) AS active_claims,
 count(*) FILTER(WHERE j.next_due_at<=now() AND (j.leased_until IS NULL OR j.leased_until<=now())) AS due_candidates,
 count(*) FILTER(WHERE c.status='CANCELLED' AND c.public_revoked_at IS NOT NULL AND j.revocation_completed_at IS NULL) AS unpublished_takedowns,
 count(*) FILTER(WHERE c.status IN ('FREE_ACTIVE','LIVE') AND j.published_at IS NULL) AS active_never_published,
 max(j.failures) AS max_consecutive_failures,max(j.published_at) AS most_recent_publication
FROM public.gm_public_snapshot_jobs j JOIN public.campaigns c ON c.id=j.campaign_id;
SELECT count(*) AS matching_jobs,count(*) FILTER(WHERE active) AS enabled_jobs FROM cron.job WHERE jobname='givemitz-snapshot-r15';
SELECT count(*) AS dispatches_last_hour,
 count(*) FILTER(WHERE r.status_code BETWEEN 200 AND 299 AND NOT coalesce(r.timed_out,false) AND r.error_msg IS NULL) AS http_success,
 count(*) FILTER(WHERE r.id IS NOT NULL AND (r.status_code IS NULL OR r.status_code NOT BETWEEN 200 AND 299 OR coalesce(r.timed_out,false) OR r.error_msg IS NOT NULL)) AS http_failed,
 count(*) FILTER(WHERE r.id IS NULL AND d.dispatched_at<now()-interval '3 minutes') AS response_missing,
 count(*) FILTER(WHERE r.id IS NULL AND d.dispatched_at>=now()-interval '3 minutes') AS pending_response
FROM givemitz_ops_r15.dispatch_log d LEFT JOIN net._http_response r ON r.id=d.request_id
WHERE d.dispatched_at>=now()-interval '1 hour';
-- A 2xx response is NOT proof of campaign freshness. Cron and HTTP counters are separate.
SELECT count(*) AS cron_runs_last_hour,count(*) FILTER(WHERE rd.status='failed') AS cron_failed
FROM cron.job_run_details rd JOIN cron.job j ON j.jobid=rd.jobid
WHERE j.jobname='givemitz-snapshot-r15' AND rd.start_time>=now()-interval '1 hour';
ROLLBACK;
