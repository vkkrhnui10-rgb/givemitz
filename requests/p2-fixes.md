# Requests from worker "fixes" (phase 2, round 3: review round 1 fixes): for the integrator

Branch `claude/ws-fixes` (base `claude/integration` @ 42870aa). Evidence: `backend/unified/evidence/unified/p2_fixes_round3.md`.
No new candidate (no R64): every fix belongs to unapplied R56/R57/R58; R61 only gets the new md5 of `gm_r58_act` in its guard.

## Release plan (integrator edits; I did not)
`backend/operations/r34_release_plan.json` → `candidates`, replace the sha256 of:
- `unified/supabase/candidates/r56_surprise_boxes_candidate.sql` → `3d35096745e050fdaf88d455a59fa5cc3cd144118725df5c25c9364ca5110ae5` (was aba13904…)
- `unified/supabase/candidates/r57_templates_duplication_candidate.sql` → `ec996dcea746607ef217039da9412e15b1146ef4c40623d06d915496527111b1` (was 29fa229d…)
- `unified/supabase/candidates/r58_automations_analytics_candidate.sql` → `2c3aeebc0e5cc40f6ea58dca4272fb0b5b006368cf75d1b2b47e1bf0759f9c6e` (was 00ac0684…)
- `unified/supabase/candidates/r61_glue_candidate.sql` → `4a1f5bd0a8d44ed52b8581939c7a77ed7792fb633bc858d45eb22e30014e4627` (was 5c4a24da…)
Order unchanged. Checked on a scratch copy: `VERIFIED SOURCE ONLY: 46 baseline migrations, 36 ordered candidates, 3 manual operator files.`
New dependencies: R57 and R58 now require R56 (guards); R61 guard md5 gm_r58_act = 17cf997d6195f1b958db48dca8cbdda2.
Other files referencing R56–R58 functions md5: none (R62 guards nothing of these).

## Shared-file edits (small, marked `ws-fixes`)
| file | edit |
|---|---|
| `backend/unified/supabase/functions/campaign-api/index.ts` | import `publicMissions`; public-get reads `gm_r56_hidden_missions` in the same Promise.all and returns `publicMissions(...)` |
| `src/api/demoAdapter.ts` | import `demoHiddenTaskIds, demoTaskUnlocked`; demo `reports.submit` refuses a hidden task not unlocked by an opened own box |
| `src/pages/campaign/CampaignPage.tsx` | import `demoHiddenTaskIds`; demo task list leaves out hidden bonus tasks |
Other workers' files (no active worker on them): `_shared/campaign-generator.mjs` (AI quota, `mission_rules`), `_shared/ops-routes.mjs`
(transfer ops), `src/api/{ops,routedOps,demoOps,generator,demoGenerator}.ts`, `src/api/live/{ops,generator}.ts`, `src/features/ops/OrgView.tsx`
+ `ops.css` (`.op__row`), `src/pages/generator/BlueprintEditor.tsx` (note text), `src/lib/errors.ts` (`MISSION_UNAVAILABLE`).
Not touched: reward shop UI (modules.tsx RewardShop, dashboard/parts/RewardShop.tsx), schools/R63, MCP.
New files: `_shared/public-missions.mjs`, `src/api/demoHiddenTasks.ts`, tests `backend/unified/tests/{p2-fixes.test.mjs,r56_goal_totals_race.sh}`,
`tests/p2-fixes.test.ts`, tools `backend/unified/tools/p2_fixes/perf_goal_{seed.sql,run.sh}`. Updated tests: `p2_review_round1_pg17.sql` (copied
from ws-p2review and adjusted, see its header), `r56_surprise_boxes_pg17.sql` (sealed box refuses the bonus task; per-box audit),
`r56-boxes.test.mjs`, `r57-generator.test.mjs`.

## Owner settings / questions
- `GIVEMITZ_GENERATOR_AI_DAILY_LIMIT` (1..200, default 20) per user per UTC day, only relevant once the AI adapter is enabled.
- P2-R1-11 (kept): box points enter the score/leaderboard/public page at GRANT time, before the box is opened. Keep, or add the points at opening?
- Derived points rule: box and automation payouts count for score and leaderboard but never for a box or automation trigger. OK?
- Transfer: staff are paused at acceptance and the new owner confirms each one; the previous owner keeps read access to the receipts they paid.
- A reached campaign-wide/group goal stays reached even if a later correction lowers the total.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| derived points rule (no chain) | R56/R58 | gm_r56_trigger_points, gm_r56_derived_requests | n/a | box + automation | repro -02, r56-boxes, p2-fixes | none | owner OK | p2_fixes_round3.md | see branch |
| goal totals + fan-out | R56/R58 tick | gm_r56_run_totals, goal_reached, goal_fanout | n/a | tick / run now | repro -07, goal race, perf | scheduler for fan-out (else next approval) | streak still per approval | same | |
| bonus task on open | R56 | open_box writes unlock | glue UI | live + demo | repro -03, r56 pg17, p2-fixes.test.ts | none | none | same | |
| duplication of boxes/automations/task rules | R57 | duplicate + preview | DuplicatePage (+mission_rules) | live, demo hides hidden | repro -04, p2-fixes | none | demo copies no real boxes | same | |
| public-get hidden filter | Edge | gm_r56_hidden_missions read | n/a | campaign-api | p2-fixes.test.mjs | none | none | same | |
| transfer guards / staff / receipts | R58 + Edge | gm_r58_transfer ops | OrgView transfer + receipts | live; demo returns none | repro -12, p2-fixes (node+vitest) | none | browser pass | same | |
| AI draft quota | R57 + Edge | gm_r57_ai_draft_take | n/a (AI off) | campaign-generator | r57-generator, repro -13 | AI off | none | same | |
| per-box savepoint | R56 | gm_r56_evaluate | n/a | approvals | repro -14, r56 pg17 | none | none | same | |
