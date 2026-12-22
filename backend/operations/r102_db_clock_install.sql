-- R102: the database's own clock (pg_cron). OPERATOR FILE, run once per environment after the owner's "כן".
-- Database work only: no HTTP, no secret, nothing readable by the site. The public pages have their own clock (Cloudflare Worker
-- givemitz-snapshot-clock), so this file does not touch snapshots and does not need the R17 scheduler.
--  * every 5 minutes: gm_r58_tick(50): automations that are due, and goal boxes that were reached. Idle cost: one index probe.
--  * nightly: gm_r66_mcp_cleanup() (Claude log: calls 180 days, decided drafts 90 days), and pg_cron's own log older than 7 days.
-- Replaces tools/r58/scheduler_template.sql wherever the R17 job is not installed (it needs that job).
DO $install$ BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'R102_OPERATOR_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN RAISE EXCEPTION 'R102_PG_CRON_REQUIRED'; END IF;
 IF to_regprocedure('public.gm_r58_tick(integer)') IS NULL OR to_regprocedure('public.gm_r66_mcp_cleanup(integer)') IS NULL THEN RAISE EXCEPTION 'R102_R58_R66_REQUIRED'; END IF;
 -- the tick must have exactly one clock
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname IN ('givemitz-tick','givemitz-nightly') OR command ILIKE '%gm_r58_tick%') THEN RAISE EXCEPTION 'R102_ALREADY_SCHEDULED'; END IF;
 PERFORM cron.schedule('givemitz-tick','*/5 * * * *','SELECT public.gm_r58_tick(50)');
 PERFORM cron.schedule('givemitz-nightly','17 1 * * *','SELECT public.gm_r66_mcp_cleanup(); DELETE FROM cron.job_run_details WHERE end_time<now()-interval ''7 days''');
END $install$;
-- Health: SELECT last_tick_at,last_result FROM public.gm_r58_scheduler;
-- Pause:  SELECT cron.alter_job(jobid,active:=false) FROM cron.job WHERE jobname='givemitz-tick';
-- Remove: SELECT cron.unschedule('givemitz-tick'); SELECT cron.unschedule('givemitz-nightly');
