-- Read only; run on staging/production separately after real traffic.
-- No report payloads, identities, secrets or full query text.
SELECT current_setting('server_version') AS postgres_version;
SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='submissions' ORDER BY indexname;
SELECT relname,n_live_tup,n_dead_tup,seq_scan,idx_scan,n_tup_ins,n_tup_upd,last_analyze,last_autoanalyze
FROM pg_stat_user_tables WHERE schemaname='public' AND relname IN ('submissions','score_ledger','participations','gm_public_snapshot_jobs') ORDER BY relname;
SELECT count(*) FILTER (WHERE wait_event_type='Lock') AS lock_waiters,count(*) FILTER (WHERE state='active') AS active_connections FROM pg_stat_activity WHERE datname=current_database();
SELECT count(*) FILTER (WHERE active) AS active_jobs,count(*) FILTER (WHERE active AND (jobname ILIKE '%snapshot%' OR command ILIKE '%snapshot-publisher%')) AS active_snapshot_jobs FROM cron.job;
