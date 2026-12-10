-- Read-only operator inspection. Do not expose this output to participants.
BEGIN READ ONLY;
SELECT count(*) AS total_jobs,
 count(*) FILTER (WHERE next_due_at<=now() AND (leased_until IS NULL OR leased_until<now())) AS due_candidates,
 count(*) FILTER (WHERE failures>0) AS failed_jobs,
 count(*) FILTER (WHERE leased_until>now()) AS active_leases,
 count(*) FILTER (WHERE leased_until<=now() AND claim_token IS NOT NULL) AS expired_leases,
 max(failures) AS max_failures,
 min(next_due_at) AS oldest_due_at,
 max(published_at) AS last_publish_at
FROM public.gm_public_snapshot_jobs;
-- Count only: never print command or Vault contents.
SELECT count(*) FILTER (WHERE active) AS active_cron_jobs,
 count(*) FILTER (WHERE active AND (jobname ILIKE '%snapshot%' OR command ILIKE '%snapshot-publisher%')) AS active_snapshot_jobs
FROM cron.job;
ROLLBACK;
