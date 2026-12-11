# Requests from claude/ws-server (Worker 1, server), round 2, to the integrator

Round 1 (R52-R54 in the release plan, ORDER through 54) is already applied on claude/integration (ecec855). This file now
holds round 2 only. Round-1 items that still wait on the owner (project settings `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`,
`GIVEMITZ_R30_REWARD_SHOP_ENABLED`; staging apply of R52-R54) are unchanged: see this file at d91a71c.

## 1. Release plan (backend/operations/r34_release_plan.json): append to `candidates`, after R54

```json
    {
      "path": "unified/supabase/candidates/r55_scale_locks_indexes_candidate.sql",
      "sha256": "d7de9d2ab966806cf8e6d5a407818f340a0794711286dc8e08b06200f7ffec88"
    }
```
Position 29 (after `r54_game_modules_candidate.sql`). Same JSON formatting as the file (indent 2).

And in `backend/operations/r34_verify_release.py`:
```diff
-ORDER=(3,4,5,13,17,21,22,27,28,29,30,33,35,36,37,38,39,44,45,46,47,48,49,50,51,52,53,54)
+ORDER=(3,4,5,13,17,21,22,27,28,29,30,33,35,36,37,38,39,44,45,46,47,48,49,50,51,52,53,54,55)
```
Checked in a scratch copy with both edits: `VERIFIED SOURCE ONLY: 46 baseline migrations, 29 ordered candidates, 3 manual
operator files.` Until both edits land, `python3 r34_verify_release.py` on this branch fails with CANDIDATE_SET_OR_ORDER
(expected: one new candidate file, plan not updated).

## 2. Staging (needs the owner's yes), in order

1. Apply R55 after R54. Its drift guard expects the state after R54 (local PG16, 46 migrations + R3..R54):

   | function | md5(pg_get_functiondef) before R55 | after R55 |
   |---|---|---|
   | gm_approve_batch(uuid,uuid[]) | 862b74ec1cf10b733044cfd8ba87608f | 7f5bb07446b3118459679f412d971158 |
   | gm_s45_team_dashboard(uuid,uuid) | c927db4f95410615f555ef2cf85c111c | 83eb82499454978ab0dd6b8ad8e6f0c2 |
   | gm_public_snapshot_payload(uuid) | 5af6f2ed74af1408958efa62cb7bbbb5 | b0c92398dde1eaa3fe06a0be2eec0bbc |
   | gm_public_snapshot_payload_v2(uuid) | 3d41c8f3510d284213148d6c7662cd48 | 72c1c15beb66b8d7d1850ed5c4e2381b |

   Read these four md5s on staging first (read-only). If they differ, R55 refuses (R55_VERSION_DRIFT) and nothing changes.
   R55 also creates two indexes with a plain CREATE INDEX (brief write lock on score_ledger / impact_ledger; small on staging).
2. Deploy Edge function **campaign-api** (W5 security fixes S2-S6). No other Edge function changed in this round.
   Independent of R55 (either order is safe).
3. Run on staging inside BEGIN…ROLLBACK: `tests/r55_scale_locks_indexes_pg17.sql` (inserts back-dated ledger fixture rows
   inside its own transaction only; rolled back). Then 0 users / 0 campaigns left, as usual.

## 3. Behaviour changes the integrator / owner should know (campaign-api)

- `admin-media-upload-url` (legacy raw upload into the public bucket) now answers **409 MODULE_LOCKED** unless
  `GIVEMITZ_LEGACY_STORAGE_UPLOAD_ENABLED=true`. The app uploads through campaign-media; the new `src/` never calls it.
- `admin-pending-submissions` (deprecated) now answers **409 MODULE_LOCKED** unless `GIVEMITZ_LEGACY_PENDING_READ_ENABLED=true`.
  The app uses `admin-submission-queue`.
- `participant-progress` is field-allowlisted: `score, entries, impact, approved, pending`, plus `goal_enabled, goal` only
  when the database reports them (so liveAdapter's "no goal_enabled = keep the goal local" fallback still works before R48).
- Body read is bounded (chunked bodies over 16 KB: 413 without buffering); `approve-submission` needs a UUID (400 otherwise);
  batch approve dedupe is case-insensitive (400 on `[id, ID]`).
- No owner setting is needed: both legacy flags stay unset.

No shared frontend file change is needed for this round.
