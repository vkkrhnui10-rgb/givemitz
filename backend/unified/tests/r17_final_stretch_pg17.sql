-- Run only in disposable PG17 after r17 candidate. Pure timing tests; no network.
BEGIN;
DO $$
DECLARE t timestamptz:='2026-11-26 10:00:00+00'; s timestamptz:=t-interval '1 hour';
BEGIN
 IF public.gm_r17_final_window(t,s,t+interval '20 minutes 1 second','LIVE') OR NOT public.gm_r17_final_window(t,s,t+interval '20 minutes','LIVE') OR public.gm_r17_final_window(t,t+interval '1 second',t+interval '2 minutes','LIVE') OR public.gm_r17_final_window(t,s,t,'LIVE') THEN RAISE EXCEPTION 'Final phase boundary'; END IF;
 IF public.gm_r17_snapshot_due_at(t,s,t+interval '30 minutes','LIVE',t-interval '20 seconds',t+interval '70 seconds',t-interval '20 seconds',0)<>t+interval '70 seconds' THEN RAISE EXCEPTION 'Normal cadence'; END IF;
 IF public.gm_r17_snapshot_due_at(t,s,t+interval '20 minutes','LIVE',t-interval '30 seconds',t+interval '60 seconds',t-interval '30 seconds',0)<>t THEN RAISE EXCEPTION 'Final cadence'; END IF;
 IF public.gm_r17_snapshot_due_at(t,s,t+interval '2 minutes','LIVE',t-interval '15 seconds',t+interval '75 seconds',t-interval '15 seconds',0)<>t THEN RAISE EXCEPTION 'Last two cadence'; END IF;
 IF public.gm_r17_snapshot_due_at(t,s,t,'LIVE',t-interval '5 seconds',t+interval '85 seconds',t-interval '5 seconds',0)<>t THEN RAISE EXCEPTION 'End flush'; END IF;
 IF public.gm_r17_snapshot_due_at(t,s,t+interval '1 minute','LIVE',t-interval '50 seconds',t+interval '100 seconds',t-interval '50 seconds',1)<>t+interval '100 seconds' THEN RAISE EXCEPTION 'Backoff bypass'; END IF;
 IF has_function_privilege('anon','public.gm_claim_public_snapshots(integer)','EXECUTE') OR has_function_privilege('authenticated','public.gm_claim_public_snapshots(integer)','EXECUTE') OR NOT has_function_privilege('service_role','public.gm_claim_public_snapshots(integer)','EXECUTE') THEN RAISE EXCEPTION 'Claim ACL'; END IF;
END $$;
ROLLBACK;
