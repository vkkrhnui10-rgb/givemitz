-- S18 targeted cost-aware index for group leaderboard snapshot generation.
-- Query pattern: profile rows joined by campaign_id and group_id in gm_public_snapshot_payload.
-- One index write per profile enrollment; no new index on high-volume report/ledger inserts.
-- Staging first; production requires independent EXPLAIN/buffer and write-cost review.
create index if not exists gm_profiles_campaign_group_id_idx
  on public.participant_profiles(campaign_id, group_id, id);
