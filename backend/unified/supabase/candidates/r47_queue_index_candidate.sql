-- R47 candidate: approval queue stays fast as the platform grows. NOT APPLIED. Additive index only; no function or grant change.
-- Found in the local load run (50 campaigns x 120 participants x 4+ reports): gm_admin_submission_queue(...,'ALL',...) sorted every
-- report of the campaign and hash-joined the WHOLE score_ledger (all campaigns) on each page load. Cost grew with total platform data.
-- With this index the page walks the newest rows of one campaign only: 6.4 ms -> 1.9 ms at 24k rows, and flat as data grows.
-- Plain CREATE INDEX (not CONCURRENTLY): Supabase migrations run inside a transaction, where CONCURRENTLY is refused
-- (found on staging PG17, error 25001). It briefly blocks writes to submissions while the index builds: seconds at launch size.
-- If the table is ever large, build it by hand with CONCURRENTLY outside a migration first; the guard then stops this file.
-- Drift guard: refuses if submissions is missing or an index with this name already exists.
DO $guard$ BEGIN
 IF to_regclass('public.submissions') IS NULL THEN RAISE EXCEPTION 'R47_VERSION_DRIFT: submissions missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r47_submissions_queue_idx') IS NOT NULL THEN RAISE EXCEPTION 'R47_VERSION_DRIFT: index exists' USING errcode='55000'; END IF;
END $guard$;
CREATE INDEX gm_r47_submissions_queue_idx ON public.submissions (campaign_id, created_at DESC, id DESC);
DO $verify$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname='gm_r47_submissions_queue_idx' AND i.indisvalid) THEN
  RAISE EXCEPTION 'R47 verify failed: index invalid, drop it and re-run' USING errcode='55000'; END IF;
END $verify$;
