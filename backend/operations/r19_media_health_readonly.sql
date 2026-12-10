-- Run only after R2 and R3 candidates have been accepted. No identifiers or object keys.
-- These are investigation counts, NOT authorization to delete any object.
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE NOT ready AND created_at < now()-interval '24 hours') AS public_unconfirmed_older_than_day,
       count(*) FILTER (WHERE ready) AS public_ready,
       coalesce(sum(bytes) FILTER (WHERE ready),0) AS public_registered_ready_bytes
FROM public.gm_r2_public_media;
SELECT count(*) FILTER (WHERE submission_id IS NULL AND state IN ('RESERVED','READY') AND expires_at+interval '1 hour'<=now() AND last_attempt_at+interval '1 hour'<=now()) AS private_expired_unattached,
       count(*) FILTER (WHERE state='DELETING') AS private_deletion_unconfirmed,
       count(*) FILTER (WHERE state='ATTACHED') AS private_attached,
       coalesce(sum(content_bytes) FILTER (WHERE state<>'DELETED'),0) AS private_registered_non_deleted_bytes
FROM public.gm_private_proofs;
ROLLBACK;
