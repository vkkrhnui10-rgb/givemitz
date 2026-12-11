# GiveMitz phase 2: review round 1 fixes (ws-fixes, round 3), 2026-12-11

Worktree `claude/ws-fixes`, base `claude/integration` @ 42870aa (R56–R62, glue merged). Nothing applied, deployed or sent; no cloud,
no secrets. Local disposable PG16 only (`/tmp/pg16-fixes`, port 54391; stopped at the end). Review: `claude/ws-p2review` @ e426dab,
`backend/unified/evidence/unified/p2_review_round1.md`; its repro test is copied to `backend/unified/tests/p2_review_round1_pg17.sql`
and now prints `P2_REVIEW_R1_CLEAN`. Fixes live in the unapplied candidates R56, R57, R58 (and the R61 md5 guard); no R64 was needed.

## Decisions
- **One rule for derived points (P2-R1-02).** Points paid BY a box (request id = grant id) or BY an automation (request id =
  md5('gm_r58:'||queue id)) are registered in `gm_r56_derived_requests` before `gm_adjust_score` writes them. They count for the
  score, the leaderboard and the public page (still `gm_score_adjustments` rows in `gm_effective_score_ledger`), never for a trigger.
  ONE definition: `gm_r56_trigger_points(run, profile)` = effective score minus derived rows; a level (box 'level' AND automation
  'level_reached') is reached when trigger points reach `gm_r56_level_at(campaign levels, index)` (R46 ladder, same default ladder).
  R58 now requires R56 (guard). Owner corrections still count.
- **Hidden bonus task (P2-R1-03):** the unlock row is written by `gm_r56_open_box`, not at grant; a sealed box unlocks nothing.
- **Goals without re-summing (P2-R1-07):** `gm_r56_run_totals` (one row per run: total + per-group jsonb) is kept by a DEFERRED
  constraint trigger on score_ledger and non-derived adjustments, only for campaigns that have a campaign_points/group_goal box. The
  hot row is locked at COMMIT only (after every other lock, so batch approvals cannot deadlock on it). Writers only add; a row is
  started only under an EXCLUSIVE per-campaign advisory lock (box save via `gm_r56_totals_prepare`, run insert, tick recount), and
  writers take it SHARED before looking for a goal box, so a writer is either counted by the start or adds after it (proved by the
  9-session race below). Reaching a threshold writes `gm_r56_goal_reached` once; `gm_r56_goal_fanout` (called by `gm_r58_tick` and
  "run now") gives the box to everyone in scope in bounded batches (box NOWAIT, profiles SKIP LOCKED: never waits, idempotent). A
  later joiner gets it at their next approval (primary-key probe). A reached goal stays reached if a correction lowers the total.
- **Per-box savepoint (P2-R1-14)** in `gm_r56_evaluate` (transient errors still abort; others audited as `box.grant_failed` with box id).
- **Duplication (P2-R1-04):** hidden tasks are copied only with the boxes and stay hidden (else skipped `hidden_bonus_task_needs_boxes`);
  real boxes copied through `gm_r56_box_save` (definitions only: no grants, opens, codes (`codes_not_copied`), stock use); automation
  rules through `gm_r58_rule_save` and then PAUSED; R59 task rules through `gm_r59_save_mission_rules` (new component `mission_rules`);
  ids of tasks/boxes remapped; anything linked to a non-copied item is skipped with its reason. Preview counts are real (tasks
  without hidden + `hidden`, boxes, automations, mission_rules). Templates never carry hidden tasks.
- **public-get (P2-R1-06):** filters `gm_r56_hidden_missions` (`_shared/public-missions.mjs`), fail closed on a read error.
- **Transfer (P2-R1-12):** start AND accept refused (23514, reason in `status.blocked`) while a payment is PENDING, a VERIFIED order has
  no `gm_paid_redemptions` row (paid, not activated) or an R60 payment exception is OPEN. Purchase history stays with the campaign; the
  previous owner reads the receipts they paid with op `past-receipts` (orders of campaigns their org handed over, created before the
  acceptance; read only). Staff are paused at acceptance (`gm_r58_transfer_staff`) until the new owner confirms or drops each one
  (ops `staff-confirm` / `staff-drop`; UI in the transfer card; previous-owner receipts card in the organization view).
- **AI draft quota (P2-R1-13):** `gm_r57_ai_draft_take(actor, limit)` (one row per user and UTC day); the Edge takes one unit before any
  provider call, 429 `QUOTA_EXCEEDED` when spent, fails closed without the function. Owner setting `GIVEMITZ_GENERATOR_AI_DAILY_LIMIT`
  (1..200, default 20).
- **P2-R1-11 kept as is** (box points visible in score/leaderboard before opening): owner question.

## Glue-round items re-verified
- -01: rule saves need `box_id` (reviewer fixture adjusted; see the test header); run `done/BOX_GRANTED`.
- -05: slot registered (`features/glue/participantBoxes.tsx`), bonus tasks reportable through `useParticipantBoxes`. Remaining demo part
  fixed here: demo hidden tasks are not listed on the campaign page and a demo report on one is refused unless the participant OPENED
  their own unlocking box (`src/api/demoHiddenTasks.ts`, `MISSION_UNAVAILABLE`).
- -08: generator creates real boxes; the editor still said "יופעלו כשהיכולת תהיה זמינה בשרת" unconditionally: text replaced.
- -10: R61 counters present (`gm_r58_analytics.extensions.boxes.granted=6` in the repro).

## Runs (real output)
Repro `tests/p2_review_round1_pg17.sql`:
```
P2-R1-01 capabilities.grant_box=true ; run for join:e4f68668 = done/BOX_GRANTED ; Join box granted to Alpha=t
P2-R1-02 own approved points=60, gm_r56_trigger_points=60 , effective score=160 ; grants: level box=1 , 120-points box=0 ; adjustments=[{"delta": 100, "reason": "תיבת הפתעה: L1"}]
P2-R1-02 reverse: Beta own=150 trigger points=150 ; automation bonus paid=t (derived=t)
P2-R1-03 sealed box: report refused (23514)
P2-R1-03 opened box: report accepted
P2-R1-04 preview tasks={"quiz": 0, "count": 1, "flash": 0, "hidden": 1, "scheduled": 0} boxes={"plan": false, "count": 4, "present": true, "codes_not_copied": false} automations={"count": 2, "present": true, "copied_paused": true} mission_rules={"count": 1, "present": true} (source has 4 boxes, 2 au
P2-R1-04 duplicate: SecretBonus copied active=t hidden in copy=t ; boxes in copy=4 ; rules in copy=2 (all paused=t) ; task rules=1 ; skipped=[]
P2-R1-04 template from campaign contains SecretBonus=f
P2-R1-10 analytics extensions.boxes.granted=6
P2-R1-14 failing box granted=f ; other box of the same approval granted=t ; failure audited with box id=t
P2-R1-07 totals run=260 (ledger 260) groups={"4e4839b6-405a-433a-a1c2-b56c114b5f76": 230, "7ce4ac8c-56ea-4b10-98e1-aad7e7ed4eb0": 30} ; reached=[{"at": 230, "box": "c2027756", "scope": "group"}, {"at": 260, "box": "fe73bd7e", "scope": "run"}] ; Alpha has Goal before fan-out=f
P2-R1-07 tick box_goals={"jobs": 2, "granted": 5, "recounted": 0, "participants": 5} ; Goal granted to 3/3 participants ; group goal 100 to 2 (group A 230 points: Alpha+Beta; group B 30: nobody)
P2-R1-12 status.blocked=PAID_NOT_ACTIVATED ; start refused while paid-not-activated=t
P2-R1-12 accepted=true staff_paused=1 ; staff active=f ; previous owner receipts=1
P2_REVIEW_R1_CLEAN
 P2_REVIEW_R1_CLEAN_PASS
```
Full pg17 suite (`run_pg17_all.sh`, fresh gm_tpl): `TOTAL pass=39 fail=1`; the one FAIL is the known `r35_creation_idempotency_pg17.sql`
(`column "active" does not exist`, preflight refuses this cluster). R56…R62 and the repro all PASS.
Races: `tests/r56_surprise_boxes_race.sh` → `R56_RACE_PASS`; `tools/r58/concurrent_ticks.sh` → `R58_CONCURRENT_TICKS_PASS`;
new `tests/r56_goal_totals_race.sh` (8 sessions × batches of 5, real commits, goal boxes saved mid-stream) → run 4 times:
`approved when the first goal box was saved: 90..130/400 ; totals_match_ledger total groups_match = true 4000 true ; reached rows=3 ;
Goal grants/distinct=40/40 ; Group grants/distinct=40/40` → `R56_GOAL_RACE_PASS`.

Perf (`tools/p2_fixes/perf_goal_run.sh`, pgbench, one approval per transaction, COMMIT included, 2,000 participants / 20,000 ledger
rows; "before" = base 42870aa built from a detached worktree, "after" = this branch):
```
 before S0 avg gm_approve latency (300 approvals, commit included) = 1.520 ms (pending left 0)
 before S1 avg gm_approve latency (300 approvals, commit included) = 3.540 ms (pending left 0)
 before S2 avg gm_approve latency (300 approvals, commit included) = 4.384 ms (pending left 0)
 before S3 avg gm_approve latency (300 approvals, commit included) = 4.283 ms (pending left 0)
 after S0 avg gm_approve latency (300 approvals, commit included) = 1.502 ms (pending left 0)
 after S1 avg gm_approve latency (300 approvals, commit included) = 2.085 ms (pending left 0)
 after S2 avg gm_approve latency (300 approvals, commit included) = 1.766 ms (pending left 0)
 after S3 avg gm_approve latency (300 approvals, commit included) = 2.111 ms (pending left 0)
```
S1 unmet campaign_points box, S2 unmet group_goal box, S3 reached (and fanned-out) campaign_points box. After: no run-wide sum on the
approval path (static test asserts `gm_r56_evaluate` has no `sum(`); the remaining ~0.3–0.6 ms is the commit-time row update.

Other suites: `npx tsc -b` clean; `npm test` 49 files / 467 tests passed (incl. new `tests/p2-fixes.test.ts`; one run right after the node
suite reported 1 failed test without a name in the summary grep, not reproduced in 3 reruns: treat as a timing flake to watch); `node --test
tests/*.test.mjs` 650/650 (incl. new `tests/p2-fixes.test.mjs`, updated r56/r57 tests); `npm run build`, `build:public` (entry 104.1/120 KB),
`build:staging` OK (dist-public restored, not committed); `r34_verify_release.py` → `FAIL: HASH_OR_PATH_MISMATCH` for the edited
candidates (expected, integrator updates the plan); with the four new sha256 on a scratch copy: `VERIFIED SOURCE ONLY: 46 baseline
migrations, 36 ordered candidates, 3 manual operator files.` (reverted).

Not done: real browser/phone pass of the two new UI bits (transfer staff list, past receipts card); the streak metric is still
computed per approval (per participant only, indexed; reviewer's optional note).
