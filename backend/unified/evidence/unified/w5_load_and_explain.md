# W5: local load test and EXPLAIN of the main screens (10.12.2026)

**Local only. NOT staging, NOT PG17, NOT Supabase Free hardware.** Disposable PostgreSQL 16.15 cluster in
`/tmp/pg16-w5` (port 54335), 4 CPU / 15 GB container, `shared_buffers=128MB`, `max_connections=60`, fsync on.
Supabase Free (shared CPU, 0.5 GB RAM) will be slower in absolute terms; the *ratios* and the *growth* findings carry over.

## Setup (reproducible)
- Schema: `tools/local_pg16_harness_env.sh` (env-parameterised copy of `local_pg16_harness.sh`) with `MAX_R=51`:
  46 migrations + every candidate R3..R51, no error. Catalog: 165 functions / 441 columns / 135 indexes / 364 constraints.
- Data: `tools/w5_load/seed_all.sql` (= `tools/local_load_seed.sql` for campaigns 1..50): 50 campaigns × 6 groups ×
  120 participants = **6,000 participants**, **24,000 approved reports**; plus 500 studio documents. Load-only change, as
  before: `gm_free_entitlement_bounds` dropped in the throwaway DB to allow 120 participants on a free run.
- Workloads: `tools/w5_load/*.pgb`, sequence `bench_sequence.sh` (fresh DB per run), screens `run_screens.sh`
  (30 calls each, then `auto_explain` ANALYZE+BUFFERS of the 9th call, so the plan is the **generic plan** a pooled
  connection uses after 5 executions; the first custom plans hid two of the problems below).
- Two runs: **base** = R51 as is; **proto** = base + the SQL changes requested from worker 1 (`requests/ws-perf.md`,
  R-SQL-1..4), applied to the throwaway DB only. R-SQL-5 (one index) was found later and measured separately (L3). Raw outputs: `evidence/unified/w5_load/`.

## Throughput (16 clients unless noted, fresh DB per column, 0 failed unless noted)

| Workload | base | proto |
|---|---|---|
| Report submit (`gm_submit`), 20 s | 3,822 tps, 4.2 ms | 4,404 tps, 3.6 ms |
| Approval queue page (50, `gm_admin_submission_queue`) | 1,111 tps, 14.4 ms | 1,222 tps, 13.1 ms |
| Public snapshot V2 build | 874 tps, 18.3 ms | 936 tps, 17.1 ms |
| Participant progress | 8,130 tps, 2.0 ms | 11,288 tps, 1.4 ms |
| Team dashboard (`gm_s45_team_dashboard`) | 280 tps, **57 ms** | 1,071 tps, 15 ms |
| Approve, 16 reviewers on random campaigns, batches of 20, 10 s | **8,244 approvals, 1,538 ms per batch** | 46,600 approvals, 66 ms per batch |
| Approve, 4 reviewers on the SAME campaign, 5 s | **89 approvals, 5.7 s per batch** | 1,747 approvals (campaign's whole queue), < 0.1 s per batch |
| Mixed 30 s: 80% submit, 8% progress, 6% queue, 4% approve, 2% snapshot | 1,323 tps; **6 failed (deadlocks submit↔approve)**; approve 97.6 ms, snapshot 29 ms, submit 8.9 ms | 2,090 tps; 0 failed; approve 43 ms, snapshot 17.7 ms, submit 6.2 ms |

Previous run (HANDOFF, 2 CPUs): ~1,740 tps, submit 9 ms, snapshot 3.4 ms. The snapshot is slower here because these
campaigns hold more data after the submit phase (≈2,700–3,300 reports per campaign instead of 480) and, mostly, because
of the feed query fixed in R-SQL-3.

### Finding L1 (Medium): approvals deadlock when two people review the same campaign
`gm_approve` locks the participant row `FOR UPDATE` (in `gm_s42_review_allowed` and in the ledger trigger
`gm_stamp_ledger_group`) in the order the ids arrive. Two overlapping batches lock the same participants in different
orders → deadlock. `gm_approve_batch` catches it per item (`RETRY`), but every deadlock first waits `deadlock_timeout`
(1 s). The FK `KEY SHARE` locks taken by `gm_submit` add submit↔approve deadlocks (6 failed submits in the mixed run).
Directly measured: 4 parallel batches of 20 on one campaign took 4.1–4.2 s each with 5 `RETRY`; with R-SQL-1 (lock the
batch's participants, then its reports, sorted, before the loop) 0.07–0.18 s and 0 `RETRY`; no deadlock in the proto
mixed run. Request R-SQL-1.

## The main screens: does the cost grow with the whole platform?
Single call, generic plan, campaign #7 (120 participants, ≈2,700–3,300 reports). "×2" = after adding 50 more
campaigns / 6,000 participants to the same DB (`seed_51_100.sql`) and re-measuring campaign #7, whose own data did not
change. If a column grows from 1× to ×2, the query reads other campaigns' data.

| Screen (function) | base ms | base ×2 ms | proto ms | proto ×2 ms | Buffers base → ×2 | Buffers proto → ×2 |
|---|---|---|---|---|---|---|
| Public snapshot V2 (`gm_public_snapshot_payload_v2`) | 36.1 | 36.6 | 7.7 | 8.3 | 28,286 → 37,913 | 1,182 → 1,335 |
| Public snapshot V1 (`gm_public_snapshot_payload`) | 10.9 | 12.5 | 5.9 | 5.4 | 12,489 → 12,495 | 1,036 → 1,038 |
| Owner dashboard record (`gm_admin_campaign_record`) | 0.48 | 0.50 | 0.37 | 0.44 | 7 → 10 | 7 → 10 |
| Owner campaign list (`gm_admin_list_campaigns`) | 0.74 | 0.71 | 0.91 | 0.76 | 19 → 25 | 19 → 25 |
| Approval queue PENDING (`gm_admin_submission_queue`) | 2.2 | 2.8 | 3.3 | 2.5 | 430 → 439 | 432 → 441 |
| Approval queue ALL | 2.2 | 2.5 | 3.0 | 2.4 | 403 → 412 | 407 → 416 |
| **Participants list** (`gm_admin_list_participants`) | 7.6 | **16.5** | 13.0 | **27.4** | **8,983 → 13,187** | **12,148 → 16,453** |
| Participants, name search | 6.2 | 10.9 | 8.6 | 13.5 | 5,739 → 8,431 | 7,742 → 10,499 |
| Participants, one group | 4.3 | 7.1 | 4.7 | 8.5 | 3,594 → 5,278 | 4,904 → 6,628 |
| Group totals / analytics (`gm_admin_campaign_analytics`) | 11.5 | 11.1 | 16.6 | 15.2 | 4,741 → 4,748 | 7,667 → 7,670 |
| **Team dashboard** (`gm_s45_team_dashboard`) | **96.5** | **99.7** | 4.4 | 3.8 | **133,199 → 160,188** | 3,984 → 3,988 |
| Team participants (`gm_s45_team_participants`) | 0.87 | 0.56 | 0.73 | 0.74 | 19 → 23 | 19 → 23 |
| Participant progress (`gm_participant_progress`) | 1.34 | 0.97 | 0.71 | 0.66 | 225 → 233 | 169 → 175 |
| Participant report history | 0.79 | 1.21 | 0.94 | 0.80 | 162 → 162 | 184 → 184 |
| Studio list (`gm_s47_document` list) | 0.85 | 0.87 | 0.72 | 0.74 | 22 → 28 | 22 → 28 |

(proto has more reports per campaign than base after its faster approve phase, so compare growth within a column pair.)

### Finding L2 (Medium): team dashboard scans every participant of the platform
In the generic plan the `participants` and `pending` sub-selects of `gm_s45_team_dashboard` have no campaign key, so
Postgres seq-scans all of `participant_profiles` (6,000 → 12,000 rows) and probes `submissions` once per row:
133k–160k buffers, ~100 ms per call. Fix R-SQL-2 (add `campaign_id=c.id` to both): 3,984 buffers, 4 ms, flat when the
platform doubles; identical output. Plans: `w5_load/plans/team_dashboard_before.log` / `_after.log`.

### Finding L3 (Medium): participants list reads a non-leading index column
`gm_admin_list_participants` sums each listed participant's points with
`score_ledger WHERE campaign_id=$c AND profile_id=pp.id`. There is no index starting with `profile_id`, so it walks
`idx_score_run (run_id, profile_id)` across **all runs of the platform**, once per row (≈300 buffers per participant).
Fix R-SQL-5: `CREATE INDEX ... ON score_ledger(profile_id)` (1.4 MB at 155k ledger rows; also covers the advisor's
unindexed FK `score_ledger_profile_id_fkey`). Measured at ×2: 27.4 → 3.5 ms, 16,453 → 2,453 buffers; search 13.5 → 2.2 ms;
group filter 8.5 → 2.1 ms. Plans: `w5_load/plans/participants_before_index.log` / `_after_index.log`.

### Finding L4 (Low): snapshot feeds read the whole run
The V1 feed (6 newest approved tasks) probes the ledger once per report of the mission (pending ones included) and the
V2 feed (12 newest with names) joins every ledger row of the run before sorting. Per campaign, but it was 28k buffers
and growing with the platform for V2 (37.9k at ×2, via the V1 call). R-SQL-3 walks the newest ledger rows through the
existing `gm_score_recent_idx`: V2 payload 36 → 8 ms, 28,286 → 1,182 buffers, flat at ×2; feed output identical (md5) on
3 campaigns. The publisher runs at most once per 90 s per campaign, so this is cheap already in practice.

### Finding L5 (Low): participant progress sums the whole run's impact rows
`impact_ledger` has no `(run_id, profile_id)` index; R-SQL-4 adds it (progress query 0.35 → 0.12 ms, 179 → 134 buffers).
It is the most frequent participant read.

### Everything else
- Queue, owner record, studio list, history, team participants, analytics: cost depends on one campaign only (buffers
  flat at ×2 within noise). The queue keeps the R47 index walk (430 buffers for 50 rows).
- Seq scans that remain are on tiny tables (`campaigns` 50–100 rows, `missions`, `campaign_groups`, `campaign_runs`,
  `organizations`: 1–4 pages), where Postgres prefers a seq scan; each has a campaign-keyed index for when it grows
  (`idx_campaigns_org`, `idx_missions_campaign`, `(campaign_id,name)`, `(campaign_id,created_at)`, `(owner_id)`). The
  +3–6 buffers at ×2 in owner record / campaign list / studio list are those pages.
- No `seq scan` on `submissions`, `score_ledger`, `impact_ledger`, `reward_ledger` or `participations` in any screen
  after the fixes.

## Privileges checked on the same DB
0 of 165 public functions executable by `anon`/`authenticated`; 0 table grants to them; RLS on every table; every
function pins `search_path` (see `w5_security_review.md`).

## Not done
- No run on PG17 or on Supabase hardware; no run on staging (not allowed).
- Approve throughput with the optional `FOR SHARE` change (R-SQL-1 note) not measured.
- R-SQL-1..5 were tested as edits of the throwaway DB, not as a candidate file: worker 1 writes the candidate, its
  `*_pg17.sql` test and drift guards.
