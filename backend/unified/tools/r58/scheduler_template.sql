-- R58 automations: hook the ONE automation tick onto the EXISTING scheduler job. OPERATOR TEMPLATE, NOT A MIGRATION.
-- Not run by anyone yet. Run only after: R58 applied, the R17 scheduler installed (backend/operations/r17_scheduler_install_candidate.sql)
-- and the owner's explicit "yes". It changes the command of the existing job only; the job's active/inactive state is untouched.
-- Cost when idle: one index probe on gm_r58_queue_due_idx per run (no HTTP, no secret, no extra job).
-- The tick is bounded (50 items per run); two overlapping runs never execute the same item (SKIP LOCKED + UNIQUE key).
-- Without this, automations still work through "הפעלה עכשיו" in the dashboard (gm_r58_run_due), and nothing runs by itself.
BEGIN;
DO $guard$ DECLARE j record; BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R58_OPERATOR_REQUIRED'; END IF;
 IF to_regprocedure('public.gm_r58_tick(integer)') IS NULL THEN RAISE EXCEPTION 'R58_NOT_APPLIED'; END IF;
 SELECT * INTO j FROM cron.job WHERE jobname='givemitz-snapshot-r17';
 IF NOT FOUND THEN RAISE EXCEPTION 'R58_R17_SCHEDULER_REQUIRED: install the R17 scheduler first'; END IF;
 IF j.command <> 'SELECT givemitz_ops_r17.dispatch_snapshot_publisher()' THEN RAISE EXCEPTION 'R58_SCHEDULER_COMMAND_CHANGED: review by hand'; END IF;
 -- The R17 job runs every 15 seconds; the tick only does work when an item is due.
 PERFORM cron.alter_job(j.jobid, command:='SELECT givemitz_ops_r17.dispatch_snapshot_publisher(); SELECT public.gm_r58_tick(50);');
END $guard$;
COMMIT;
-- Rollback (operator): SELECT cron.alter_job(jobid, command:='SELECT givemitz_ops_r17.dispatch_snapshot_publisher()') FROM cron.job WHERE jobname='givemitz-snapshot-r17';
-- Health (operator, read-only): SELECT last_tick_at, last_result FROM public.gm_r58_scheduler;
--   failures for the platform admin: the control console route ops-platform-failures (operator + MFA) or gm_r58_platform_failures(<operator id>).
