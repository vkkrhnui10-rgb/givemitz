-- S26 cost: the unique (run_id,profile_id,campaign_day) btree already
-- serves the exact private state and claim lookups. Remove the duplicate
-- descending index so every awarded ticket writes only one lookup index.
-- The primary key and unique daily claim constraint remain intact.
drop index if exists public.gm_daily_surprise_profile_lookup;
