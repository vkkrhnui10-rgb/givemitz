-- TEMPLATE ONLY. Deliberate human authorization required; do not run as part of install.
-- Check host identity, exact job, Edge/Vault matching secret and candidate deployment first.
-- In a restored DB do not run this; disable inherited cron before network access.
-- Inspect WITHOUT revealing command, headers or secret:
SELECT jobid,jobname,schedule,active FROM cron.job WHERE jobname='givemitz-snapshot-r17';
-- Explicit activation (commented out until approved):
-- SELECT cron.alter_job(jobid,active:=true) FROM cron.job WHERE jobname='givemitz-snapshot-r17' AND NOT active;
-- Emergency pause (does not undo in-flight HTTP):
-- SELECT cron.alter_job(jobid,active:=false) FROM cron.job WHERE jobname='givemitz-snapshot-r17' AND active;
