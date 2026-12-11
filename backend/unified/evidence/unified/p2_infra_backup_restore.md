# P2 infra · package 5: backup and restore — evidence

Tool: `backend/unified/tools/p2_infra/campaign_backup.py` (export / restore / verify; stdlib + psql; connection only from the environment). Runbook for the owner: `docs/BACKUP_RESTORE_HE.md` (full pg_dump weekly + per-campaign JSON).
Test: `PGSOCK=/tmp/pg16-infra/sock PGPORT=54383 backend/unified/tools/p2_infra/backup_roundtrip.sh` on the local disposable cluster (never staging):
```
source: campaigns=3 ; campaign #2 = 44d04b55-63e5-47a3-b44a-92e9f0eba92d
{"campaign_id": "44d04b55-63e5-47a3-b44a-92e9f0eba92d", "tables": 17, "rows": 265, "sha256": "57420bedc8564335399ad286cf3acc4e68534a18009bbd96c67acbf622b85b28"}
file mode: 600
tables with rows: 17
users=1 audit_events=43 campaign_groups=6 campaign_runs=1 campaigns=1 gm_enrollment_requests=10 gm_profile_recovery=10 gm_public_snapshot_jobs=1 impact_ledger=40 missions=1 organizations=1 participant_profiles=10 participations=10 profile_credentials=10 reward_ledger=40 score_ledger=40 submissions=40
restore without GM_RESTORE_CONFIRM: refused
{"restored": "44d04b55-63e5-47a3-b44a-92e9f0eba92d", "rows": 265}
  gmbk_empty: SAME
  gmbk_empty: second restore = no-op OK
{"restored": "44d04b55-63e5-47a3-b44a-92e9f0eba92d", "rows": 265}
  gmbk_other: SAME
  gmbk_other: second restore = no-op OK
campaigns in gmbk_other after restore: 2
restored snapshot bytes: 2534
restored owner record ok: t
damaged file: refused
conflicting restore: refused (RESTORE_CONFLICT in public.campaigns); profiles before/after: 10/10
BACKUP_ROUNDTRIP_PASS
```
Design: tables are found by walking the foreign keys from `public.campaigns` (plus every `campaign_id` column), so new tables (R56–R62 and later) are included without editing the tool; one read-only repeatable-read transaction; restore = one transaction, triggers off (no re-scoring, no automations), ON CONFLICT DO NOTHING, then every row of the file must exist identically by primary key or the whole restore rolls back (`RESTORE_CONFLICT`). Files are chmod 600 and carry a sha256.
Not covered: R2 objects (logo/cover/proof photos), project settings and secrets (documented).
