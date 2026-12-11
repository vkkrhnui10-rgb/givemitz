# Phase 2, worker "glue" (round 2): box opening polish + cross-track wiring

Branch `claude/ws-glue` (base `claude/integration` @ 7949733, R56–R60 merged, none applied). Local disposable PG16 only
(`/tmp/pg16-glue`, port 54382, stopped at the end). No cloud, no deploy, no secrets.

## Package 1: box opening polish (src/features/boxes, Canvas renderer)
Reference: `/mnt/project-files/givemitz/box-motion-reference.md` (timings are estimates; nothing copied from any game).
- Phases: drop-in entrance (accelerating fall, landing squash + bounce) → idle (breathing 1.00→1.03 / 1.8 s, float, shadow shrinks,
  ambient motes per design, metal sheen sweep on gold/trophy, tap-hint ring after 1.3 s) → charging (each tap or HOLD = one knock:
  instant squash impulse, wobble impulse alternating side, lid rattle, small flash ≤0.36, sparks; glow 0.15→0.4→0.7→1, god rays
  appear at knock 2 and speed up at 3; a pause of 650 ms knocks by itself; the request starts on the FIRST tap) → upgrade (when the
  server's content is a bigger good deed: colour change, ring, flash) → windup (sink + squash, camera zoom 1.07, room dims via CSS)
  → burst (light column, shockwave rings, flash ≤0.7, camera shake with exponential damping, per-design lid spring) → reveal one
  reward at a time, best last (dramatic pause for tier ≥4), points count up with ticks and a pop, "נשארו X", "הבא" → summary.
- Tiers ("size of the good deed": ניצוץ / אור / להבה / כוכב / מאור גדול) are DISPLAY ONLY, derived from the server content;
  shown as text + icon (colour-blind safe); particle count, shake, sound and duration scale with it.
- Per design: lid springs (heavy chest, snappy drum), idle life (bow bob, chest lid breathing light, flaps flutter, star spins,
  drum hop), signature particles (ribbon curls, bouncing coins, gold dust + 4-point glints, paper scraps, bubbles, rising flames and
  8 candles lit knock by knock for Hanukkah, streamers, hearts for the campaign drawer).
- Performance: one fixed particle pool (170 opener / 48 shelf), glow dots and god rays drawn from cached sprites (no gradient per
  particle per frame), DPR cap 2 (1.5 on shelf thumbnails), shelf idle at ~30 fps, paused when hidden/off-screen, low-end guess
  (cores ≤4 / memory ≤2 GB) and runtime frame timing halve particles and drop shake. No layout reads in the loop.
- Haptics (`haptics.ts`): navigator.vibrate short pulses per knock / burst / reveal; off with reduced motion; toggle remembered
  (`gm:boxes:haptics`). Sounds (Web Audio, original): knock per tap rising, a riser under the charge, upgrade sweep, tier-scaled
  burst with a chord from tier 3, count ticks (throttled), reveal chimes, fanfare; mute toggle remembered (unchanged key).
- Skip: a tap during an animation shortens it to the end of the current phase; "דלג" goes to the summary.
- Reduced motion: no charge, no particles, shake or flash; summary at once with a 200 ms fade; tier in text.
- Opener rendered through a portal (above the personal-area modal), Escape/Tab captured by the top dialog, body overflow restored.
- Frame sheet: `p2_glue_box_phases.png` (8 designs × idle | knock 1 | knock 3 | windup | burst | opened), rendered offline by
  `node --experimental-strip-types scripts/boxes-frames.mjs ./src/features/boxes/stage.ts 240 220 <out.png>` (same software
  rasterizer as A's `scripts/boxes-preview.mjs`, which still renders: `ok gift:closed … brand:open`). Gradients are averaged and
  glow sprites fall back to flat dots in that rasterizer; a real browser draws them soft.
- Lazy chunk sizes (gzip, `npm run build`), before → after: BoxCanvas (stage) 7.51 → 11.81 kB, BoxOpener 2.77 → 4.48 kB,
  boxes.css 4.32 → 4.86 kB, MyBoxesPanel 2.72 → 2.61 kB. Opener path total 14.60 → 21.15 kB.
- Not done: no real-device fps measurement (no browser here). Default sound stays ON as worker A shipped it (the reference
  suggests muted by default: owner question).

## Package 2: cross-track wiring
| item | what | where |
|---|---|---|
| Automation "grant box" → R56 | R58 `gm_r58_act` calls `gm_r56_box_grant(owner, campaign, box_id, profile, md5('gm_r58:'‖queue id))`; P2601 → skipped BOX_UNAVAILABLE; without R56 → BOX_MODULE_ABSENT; `gm_r58_validate` requires a `box_id` of THIS campaign when R56 exists; capability `grant_box` checks the real signature | R58 candidate (edited, not applied), AutomationsView box picker (`features/glue/BoxPick.tsx`), `ruleInputError`, demo act |
| One pending-boxes UI | personal area shows A's panel via E's slot `pending-boxes` (registered in `features/glue/participantBoxes.tsx`); campaign page shows a teaser only, hidden while the personal area is open | CampaignPage, MyArea (slot props), slots.tsx |
| Hidden bonus tasks reportable | page reads the participant's unlocked tasks (`mine().missions`, server-gated), offers them in the teaser and the quick report sheet; `useParticipant.report(id, {task})` accepts them; proof sheet too | CampaignPage, useParticipant, MyBoxesPanel |
| Staff boxes | `StaffBoxes` in the team view for 'review': grant inside scope (participants from the server's scoped list), hand over / cancel prizes | StaffPage |
| Generator plan.boxes | `saveAsDraft` step "boxes": one level box per planned level (fixed text/badge only), never twice per level; no capability → honest skip, plan keeps the boxes (`applied:false`) | `features/glue/planBoxes.ts`, apply.ts, types.ts |
| Analytics/end report | R61 fills R58's extension point with box counters (run + group scoped); card in נתונים, section in דוח סיום; demo counters | R61, `features/glue/boxStats*.ts(x)`, AnalyticsView, ReportView, demoOps |
| Automation suggestions | generator/library blueprints → opening banner, daily WhatsApp draft, last-evening double hour, certificates; preview before save, one-click apply after save (R58 / demo store) | `features/glue/automationSuggestions.tsx`, GeneratorPage |

## Commands and real output (this worktree)
```
npx tsc -b                                  (no output)
npm test                                    Test Files  44 passed (44) · Tests  427 passed (427)
npm run build / build:public / build:staging   exit 0 / exit 0 / exit 0
cd backend/unified && node --test tests/*.test.mjs   # pass 633 · # fail 0
local_pg16_harness.sh (gm + gm_tpl, all migrations + candidates through R61)   rebuilt
run_pg17_all.sh   PASS r56 R56_DB_QA_PASS · r57 · r58 R58_DB_QA_PASS · r59 · r60 · r61 R61_DB_QA_PASS
                  TOTAL pass=37 fail=1  (only r35_creation_idempotency: known, "column active does not exist")
tools/r58/concurrent_ticks.sh   runs=120 distinct items run=120 failed=0 · R58_CONCURRENT_TICKS_PASS
tests/r56_surprise_boxes_race.sh   R56_RACE_PASS
python3 backend/operations/r34_verify_release.py   FAIL: CANDIDATE_SET_OR_ORDER (expected: R61 unlisted, R58 sha changed)
  scratch copy with the two release-plan lines below + ORDER …,60,61:
  VERIFIED SOURCE ONLY: 46 baseline migrations, 35 ordered candidates, 3 manual operator files. NO SQL EXECUTED. (reverted)
```
R61 test proves: one automation occurrence → exactly one grant (source manual, granted_by owner, request id = occurrence),
points 7 through gm_score_adjustments with request_id = grant id, prize reserved once, audit box.granted once; second tick,
replay of the same request (replayed:true), duplicate occurrence and re-process change nothing; foreign/missing/invalid box and
campaign-wide triggers refused; inactive box → skipped BOX_UNAVAILABLE; renamed R56 function → skipped BOX_MODULE_ABSENT and
capability false; analytics box counters equal direct counts, guide sees only their group, no names/texts, stats not callable
by API roles.
Vitest: `tests/boxes-motion.test.tsx` (6), `tests/glue.test.tsx` (8), existing `tests/boxes.test.tsx` (11) unchanged and green.
