-- Operator-only, reviewed staging installation candidate. NOT an automatic migration.
-- Run only on givemitz-staging AFTER PG17/Edge acceptance; creates an INACTIVE job.
-- Set the same >=32 character random secret in Edge and Vault via dashboards.
BEGIN;
DO $guard$
BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R17_OPERATOR_REQUIRED'; END IF;
 IF has_schema_privilege('anon','net','USAGE') OR has_schema_privilege('authenticated','net','USAGE') OR
    has_function_privilege('anon','net.http_post(text,jsonb,jsonb,jsonb,integer)','EXECUTE') OR
    has_function_privilege('authenticated','net.http_post(text,jsonb,jsonb,jsonb,integer)','EXECUTE') THEN
  RAISE EXCEPTION 'R17_NETWORK_ACL_REQUIRED'; END IF;
 IF (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_net','pg_cron','supabase_vault'))<>3 THEN
  RAISE EXCEPTION 'R17_REQUIRED_EXTENSIONS_MISSING'; END IF;
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname IN ('givemitz-snapshot-r15','givemitz-snapshot-r17') OR command ILIKE '%snapshot-publisher%' OR command ILIKE '%dispatch_snapshot_publisher%') THEN
  RAISE EXCEPTION 'R17_EXISTING_SCHEDULER_REVIEW_REQUIRED'; END IF;
 IF (SELECT count(*) FROM vault.decrypted_secrets WHERE name='givemitz_snapshot_job_secret' AND decrypted_secret ~ '^[A-Za-z0-9_-]{32,128}$')<>1 OR
    (SELECT count(*) FROM vault.secrets WHERE name='givemitz_snapshot_job_secret')<>1 THEN
  RAISE EXCEPTION 'R17_VAULT_SECRET_REQUIRED'; END IF;
END $guard$;
CREATE SCHEMA givemitz_ops_r17;
REVOKE ALL ON SCHEMA givemitz_ops_r17 FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE givemitz_ops_r17.dispatch_log (
 request_id bigint PRIMARY KEY, dispatched_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX dispatch_log_time ON givemitz_ops_r17.dispatch_log(dispatched_at);
ALTER TABLE givemitz_ops_r17.dispatch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE givemitz_ops_r17.dispatch_log FROM PUBLIC,anon,authenticated,service_role;
-- No secret or response body is stored in this log. pg_net itself temporarily
-- stores the request headers internally; access to net/vault must stay restricted.
CREATE FUNCTION givemitz_ops_r17.dispatch_snapshot_publisher() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE secret text; request bigint; t timestamptz:=clock_timestamp(); urgent boolean;
BEGIN
 -- Serialize duplicate manual/cron invocation.
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R17_OPERATOR_REQUIRED'; END IF;
 IF NOT pg_try_advisory_xact_lock(152026,1) THEN RETURN; END IF;
 DELETE FROM givemitz_ops_r17.dispatch_log WHERE dispatched_at<t-interval '48 hours';
 -- One global dispatcher; no HTTP in idle periods. Only urgent due work
 -- permits a sub-minute invocation; ordinary campaigns retain the old cadence.
 SELECT EXISTS(SELECT 1 FROM public.gm_public_snapshot_jobs j JOIN public.campaigns c ON c.id=j.campaign_id
  JOIN LATERAL (SELECT r.starts_at,r.ends_at FROM public.campaign_runs r WHERE r.campaign_id=c.id ORDER BY r.created_at DESC LIMIT 1) r ON true
  WHERE c.status IN ('FREE_ACTIVE','LIVE','ENDED') AND r.ends_at>=t-interval '3 days'
    AND (j.leased_until IS NULL OR j.leased_until<t)
    AND (public.gm_r17_final_window(t,r.starts_at,r.ends_at,c.status::text) OR (r.ends_at<=t AND j.published_at<r.ends_at))
    AND public.gm_r17_snapshot_due_at(t,r.starts_at,r.ends_at,c.status::text,j.published_at,j.next_due_at,j.updated_at,j.failures)<=t) INTO urgent;
 IF EXISTS(SELECT 1 FROM givemitz_ops_r17.dispatch_log WHERE dispatched_at>t-CASE WHEN urgent THEN interval '10 seconds' ELSE interval '55 seconds' END) THEN RETURN; END IF;
 -- An outstanding or failed HTTP request may still have reached Edge.
 -- Leave time for the 120-second leases to expire; never read response bodies.
 IF EXISTS(SELECT 1 FROM (SELECT request_id,dispatched_at FROM givemitz_ops_r17.dispatch_log
        ORDER BY dispatched_at DESC,request_id DESC LIMIT 1) d
      LEFT JOIN net._http_response r ON r.id=d.request_id
      WHERE d.dispatched_at>t-interval '3 minutes' AND
        (r.id IS NULL OR r.status_code IS NULL OR r.status_code NOT BETWEEN 200 AND 299
         OR coalesce(r.timed_out,false) OR r.error_msg IS NOT NULL)) THEN RETURN; END IF;
 -- Match the S34 claim predicates (including effective score ledger). No idle HTTP
 -- dispatch merely because next_due_at passed. The claim RPC rechecks atomically.
 IF NOT EXISTS (
  SELECT 1 FROM public.gm_public_snapshot_jobs j JOIN public.campaigns c ON c.id=j.campaign_id
  WHERE (j.leased_until IS NULL OR j.leased_until<t)
    AND ((c.status='CANCELLED' AND j.next_due_at<=t AND c.public_revoked_at IS NOT NULL AND
      (j.revocation_completed_at IS NULL OR c.public_revoked_at>t-interval '15 minutes'))
      OR (c.status IN ('FREE_ACTIVE','LIVE','ENDED') AND EXISTS (
        SELECT 1 FROM (SELECT r.id,r.starts_at,r.ends_at FROM public.campaign_runs r WHERE r.campaign_id=c.id ORDER BY r.created_at DESC LIMIT 1) latest
        WHERE latest.ends_at>=t-interval '3 days'
          AND public.gm_r17_snapshot_due_at(t,latest.starts_at,latest.ends_at,c.status::text,j.published_at,j.next_due_at,j.updated_at,j.failures)<=t
          AND (j.published_at IS NULL
            OR public.gm_r17_final_window(t,latest.starts_at,latest.ends_at,c.status::text)
            OR (latest.ends_at>t AND j.published_at<t-interval '15 minutes')
            OR EXISTS(SELECT 1 FROM public.gm_effective_score_ledger s WHERE s.run_id=latest.id AND s.created_at>j.published_at-interval '5 minutes')
            OR EXISTS(SELECT 1 FROM public.participations p WHERE p.run_id=latest.id AND p.created_at>j.published_at-interval '5 minutes')
            OR EXISTS(SELECT 1 FROM public.audit_events a WHERE a.campaign_id=c.id AND a.created_at>j.published_at-interval '5 minutes')
            OR (latest.ends_at<=t AND j.published_at<latest.ends_at)))))
 ) THEN RETURN; END IF;
 SELECT decrypted_secret INTO STRICT secret FROM vault.decrypted_secrets WHERE name='givemitz_snapshot_job_secret';
 IF secret IS NULL OR secret !~ '^[A-Za-z0-9_-]{32,128}$' THEN RAISE EXCEPTION 'R17_VAULT_SECRET_REQUIRED'; END IF;
 SELECT net.http_post(url:='https://npzqmbtnmmdonupjpvlz.supabase.co/functions/v1/snapshot-publisher',
   body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-givemitz-job-secret',secret),timeout_milliseconds:=110000) INTO request;
 INSERT INTO givemitz_ops_r17.dispatch_log(request_id) VALUES(request);
END $f$;
REVOKE ALL ON FUNCTION givemitz_ops_r17.dispatch_snapshot_publisher() FROM PUBLIC,anon,authenticated,service_role;
DO $install$
DECLARE jid bigint;
BEGIN
 SELECT cron.schedule('givemitz-snapshot-r17','15 seconds','SELECT givemitz_ops_r17.dispatch_snapshot_publisher()') INTO jid;
 PERFORM cron.alter_job(jid,active:=false);
END $install$;
COMMIT;
-- STOP: inspect the inactive job; do not activate until explicit authorization.
