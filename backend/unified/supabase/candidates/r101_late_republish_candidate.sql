-- R101 CANDIDATE. Disposable PG first, then staging after the owner's "כן".
-- A results page stays online after the campaign, so removing a participant must also clear a page whose run ended long ago.
-- Until now gm_claim_public_snapshots skipped every run that ended more than 3 days ago, so the name stayed in the public file.
-- Now such a run is claimed too, but only when someone asked for it explicitly: published_at IS NULL (gm_r63_erase sets exactly
-- that). After the publish it has a published_at again and is skipped as before, so there is no new regular work.
-- Exact text replacement on the R17 body; guard = md5 of prosrc (checked on 2026-12-22: the repo chain and staging have the same body).
BEGIN;
DO $$ DECLARE s text; a text:='and r.ends_at >= clock_timestamp()-interval ''3 days'''; BEGIN
 IF to_regprocedure('public.gm_claim_public_snapshots(integer)') IS NULL OR
  (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_claim_public_snapshots(integer)'::regprocedure)<>'97823a6ec860687ebed073b3d84dcd1a' THEN
  RAISE EXCEPTION 'R101_VERSION_DRIFT: gm_claim_public_snapshots is not the R17 body (or R101 already applied)' USING errcode='55000'; END IF;
 s:=pg_get_functiondef('public.gm_claim_public_snapshots(integer)'::regprocedure);
 IF length(s)-length(replace(s,a,''))<>length(a) THEN RAISE EXCEPTION 'R101_VERSION_DRIFT: window not found once' USING errcode='55000'; END IF;
 EXECUTE replace(s,a,'and (r.ends_at >= clock_timestamp()-interval ''3 days'' or j.published_at is null) -- R101: an explicit republish has no last day');
END $$;
COMMIT;
