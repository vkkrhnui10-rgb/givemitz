# P2 worker A (boxes): surprise boxes, R56 — evidence (2026-12-11)

Branch `claude/ws-boxes` (from `claude/integration` @ d09c352). Local only: disposable PG16 cluster `/tmp/pg16-boxes` (port 54351),
no Supabase cloud, no deploy, no secrets. No browser in this container: the UI was checked with jsdom (vitest) and the 3D stage with
an offline software renderer (`scripts/boxes-preview.mjs`, output `p2_boxes_designs.png` in this folder: the 8 designs closed/open).

## What was run (real output lines)

```
== tsc
tsc OK
== npm test
 Test Files  31 passed (31)
      Tests  255 passed (255)
== build
dist/assets/boxes-dlrQPKMX.css        17.20 kB │ gzip:  4.32 kB
dist/assets/MyBoxesPanel-*.js          6.74 kB │ gzip:  2.66 kB
dist/assets/BoxOpener-*.js             7.84 kB │ gzip:  2.77 kB
dist/assets/BoxCanvas-*.js            19.55 kB │ gzip:  7.51 kB    (stage: renderer + 8 designs + particles)
dist/assets/BoxesManager-*.js         20.21 kB │ gzip:  6.29 kB    (owner screen, lazy)
dist/assets/boxes-*.js                24.97 kB │ gzip:  9.59 kB    (entry slots + API + demo store)
✓ built in 733ms
== build:public / build:staging
  OK: no Polin / Bingo font file, @font-face or url()   (both)
== node tests (backend/unified)
# tests 585
# pass 585
# fail 0
== release verify
FAIL: CANDIDATE_SET_OR_ORDER        <- expected: R56 is not in the release plan yet (integrator adds it, see requests/p2-boxes.md)
   with the plan line + ORDER 56 applied locally (then reverted):
   VERIFIED SOURCE ONLY: 46 baseline migrations, 30 ordered candidates, 3 manual operator files. NO SQL EXECUTED.
== pg16 harness (all migrations + candidates r3..r56)
rebuilt
== r56 pg17
NOTICE:  R56 main checks passed
R56_DB_QA_PASS
== race x3 (tests/r56_surprise_boxes_race.sh, two real sessions released together by an advisory lock)
 open: openings=1 fresh=1 replayed=1 distinct_contents=1 box_points_rows=1
 level: approved_reports=3 automatic_level_grants=1
R56_RACE_PASS        (3 of 3 runs)
== full pg17 suite
 TOTAL pass=32 fail=1 (campaigns left in the last copy after rollback: 0)
 FAIL tests/r35_creation_idempotency_pg17.sql :: column "active" does not exist
```
The r35 failure is pre-existing and not related: its preflight refuses any database that is not `givemitz_r35_qa*` on PG17.
Checked on a fresh build WITHOUT R56 (candidate moved away, `gmbase_tpl`): the same line fails the same way.
`r54_modules_pg17.sql` was adjusted (one line) to ignore the four new capability keys; R54's own keys are still compared exactly.
Raw log: `/tmp/boxes-checks.log` (not committed).

## What the pg17 test proves (tests/r56_surprise_boxes_pg17.sql, rolled back)
1. Owner record: `surprise_boxes:true`, `surprise_boxes_random/raffle_tickets/group_points:false`, raffles/wheel still false.
2. Legal locks: raffle ticket reward, group-only points and `pick_mode:"random"` -> P2302; 10 invalid inputs -> 22023.
3. Permissions: stranger and read-only viewer refused (42501); reviewing guide lists (reward kinds only, no texts/codes) but cannot save, add codes or read history.
4. Automatic grant inside the approval path (score_ledger AFTER INSERT): level (default ladder), points, approved reports, special task,
   streak (2 days), personal goal (R48). Exactly one automatic grant per box/participant/run.
5. Chain prevention: the level box gives 100 points (S34 adjustment, request_id = grant id, visible in gm_effective_score_ledger = 150);
   `gm_r56_own_points` = 50; the 120-point box and the level-2 (150) box are NOT granted until real approvals reach them, then once each.
6. Participant view: wrong credential refused; sealed boxes carry no content and no secret text; next boxes listed by threshold.
7. Idempotent open: same request id -> replay; second request id (second device) -> replay, same content; one `box.opened` audit row; points row once;
   someone else's box refused.
8. Manual grant: same request id -> same grant; same id with another participant -> 23505; audited with the actor (owner, guide).
9. Stock: stock 1 -> second grant P2601; cancel returns stock; redeem idempotent; cancelled prize cannot be redeemed; stock cannot go below reserved.
10. Codes: two codes -> two grants with distinct codes, third refused (P2601); no code value in any audit row.
11. Hidden bonus task: hidden on save; another participant's report refused through gm_submit (23514); the unlocked participant's report accepted;
    listed for the participant only after opening; cannot be unhidden while a box unlocks it.
12. Snapshots v1 + v2 + story: no box title, code, prize, text, and no hidden task; public tasks still present.
13. An archived box is never granted.
14. A failing box grant (simulated, rolled back) never blocks the approval; `box.evaluate_failed` is audited with the SQLSTATE.

## Vitest (tests/boxes.test.tsx, 11 tests)
Opener: reduced motion reveal + aria-live announcement + double tap = one request; skip shows all after the answer; unknown outcome shows an honest
retry and the retry succeeds; mute persisted with aria-pressed; Escape closes; an opened box re-shows without a call.
Live adapter: sealed content stripped; same request id reused after an unknown outcome and cleared after success; malformed answer -> uncertain;
MODULE_LOCKED -> not connected; owner save validated before the network and mapped to the server shape. Demo store: sample boxes, automatic grant
from approved reports only, no chain from box points, idempotent open, greeting with the name, stock and codes each once, cancel returns stock.

## Not verified here
Real browser/phone rendering and 60 fps on a mid phone (no browser in this container): the offline render shows the geometry, lighting and opening
poses of all 8 designs; motion, particles, sound and touch need a device check. No Edge or staging run (not allowed without the owner's yes).
