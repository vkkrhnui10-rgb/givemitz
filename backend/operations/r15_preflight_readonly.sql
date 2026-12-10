-- Safe before installation. Aggregate only; no commands, secrets, IDs or payloads.
BEGIN READ ONLY;
SELECT current_setting('server_version') AS postgres_version,
 (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_cron','pg_net','supabase_vault')) AS required_extensions,
 (SELECT count(*) FROM cron.job WHERE active) AS active_cron_jobs,
 (SELECT count(*) FROM cron.job WHERE jobname='givemitz-snapshot-r15') AS r15_jobs,
 (SELECT count(*) FROM public.gm_public_snapshot_jobs) AS snapshot_jobs;
SELECT role_name,has_schema_privilege(role_name,'net','USAGE') AS net_usage,
 has_function_privilege(role_name,'net.http_post(text,jsonb,jsonb,jsonb,integer)','EXECUTE') AS post_execute,
 has_table_privilege(role_name,'net.http_request_queue','SELECT') AS queue_read,
 has_table_privilege(role_name,'net._http_response','SELECT') AS response_read
FROM (VALUES ('anon'),('authenticated')) roles(role_name);
ROLLBACK;
