# Requests from worker "glue" (phase 2, round 2): for the integrator

Branch `claude/ws-glue` (base `claude/integration` @ 7949733). Evidence: `backend/unified/evidence/unified/p2_glue_round2.md`
(+ `p2_glue_box_phases.png`, offline phase frames of the 8 designs).

## Release plan (integrator edits; I did not)
`backend/operations/r34_release_plan.json` → `candidates`:
- R58 changed (not applied yet): `{"path": "unified/supabase/candidates/r58_automations_analytics_candidate.sql", "sha256": "00ac0684c8791139eb30b36eba25987edeb548783d4b67301d4ee0f74aa3e70d"}`
  (was 6318d91a…). Change: `grant_box` validates a `box_id` of this campaign and calls `gm_r56_box_grant` (guarded), capability
  checks the real signature. No other function body changed.
- New, after R60: `{"path": "unified/supabase/candidates/r61_glue_candidate.sql", "sha256": "5c4a24da30a65fd08001dbe1dcb2e90060ace275f739da323341e57a1b6b6582"}`
- `backend/operations/r34_verify_release.py`: `ORDER=(…,58,59,60,61)`.
Checked on a scratch copy with exactly these edits: `VERIFIED SOURCE ONLY: 46 baseline migrations, 35 ordered candidates, 3 manual operator files.` (reverted).
R56, R57, R59, R60 unchanged (sha256 as in the plan). Test: `backend/unified/tests/r61_glue_pg17.sql` → `R61_DB_QA_PASS`.
R61 guards (from a local build through R60 with the R58 above): gm_r58_analytics_ext 49c8b10c0cb6184d169d274e4833917c,
gm_r58_act 1c8ec182362f03d9fac010f07c4afc5c, gm_r58_validate 108ef0e5faad8bfc34443464449bbcdf. R61 redefines only gm_r58_analytics_ext.

## Also edited (not applied candidates' tests)
- `backend/unified/tests/r58_automations_analytics_pg17.sql`: the level → grant_box rule now names a box when R56 is present and
  expects `done/BOX_GRANTED`; the extension check accepts R61's counters.
- `backend/unified/tests/r58-ops.test.mjs`: asserts the R56 grant call instead of the old stub name.

## Shared-file / other-worker file edits (all small, marked `ws-glue`)
| file | edit |
|---|---|
| `src/pages/campaign/CampaignPage.tsx` | import swap (MyBoxesSlot → glue teaser/hook); `useParticipantBoxes` + `taskById`; doReport uses taskById and passes `{ task }`; the MyBoxesSlot line → `BoxesTeaser` (hidden while MyArea is open); bonus tasks at the top of the quick report sheet; ProofSheet `report` wrapper passes the task |
| `src/features/participant/slots.tsx` (E) | SlotProps + optional `points`, `onMission` |
| `src/features/participant/MyArea.tsx` (E) | Progress gets `onMission` (closes the area, then reports); slot gets `points`, `onMission` |
| `src/features/participant/useParticipant.ts` (E) | `report(id, { task })`: a task the page list does not carry; unknown task → null (was a crash) |
| `src/pages/misc/StaffPage.tsx` | import + `<StaffBoxes>` for 'review' |
| `src/features/ops/AutomationsView.tsx`, `labels.ts`, `AnalyticsView.tsx`, `ReportView.tsx` (D) | box picker for grant_box; 3 codes; box card; report section |
| `src/api/ops.ts`, `src/api/demoOps.ts` (D) | grant_box needs box_id; demo grant_box through demoBoxes, `caps.grantBox: true`; demo analytics box counters |
| `src/features/generator/apply.ts`, `types.ts`, `build.ts`, `src/pages/generator/GeneratorPage.tsx` (B) | step "boxes" before the plan; `BoxPlan.applied: boolean` + `boxIds`; note text; automation preview + apply |
| `src/features/boxes/*` (A) | opener/stage/sound rewrite (Package 1), `haptics.ts`, portal + capture keys, panel report button for unlocked tasks, change signal |
New files: `src/features/glue/*` (BoxPick, participantBoxes, boxEvents, StaffBoxes, planBoxes, automationSuggestions, boxStats, boxStatsData, glue.css), `scripts/boxes-frames.mjs`, tests `tests/glue.test.tsx`, `tests/boxes-motion.test.tsx`, `backend/unified/tests/r61-glue.test.mjs`.
No edit to contracts.ts, liveAdapter.ts, modules.ts, demoAdapter.ts, index.ts, App.tsx, campaign-api, vendor files.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Box opening polish (phases, tiers, haptics, sounds, perf) | `features/boxes/stage.ts`, `BoxOpener.tsx`, `sound.ts`, `haptics.ts` | none (display of R56 content) | opener, shelf idle | same lazy chunks | vitest boxes-motion (6) + boxes (11) | — | real-phone fps check | p2_glue_round2.md §1, p2_glue_box_phases.png | see branch |
| Automation gives a box | R58 `gm_r58_act`/`_validate` | R58 + R56 | AutomationsView picker | ops-rule (unchanged route) | pg R61 §1, pg R58, node r61/r58, vitest | apply R56+R58 | — | §2 | |
| One pending-boxes UI | `glue/participantBoxes.tsx` | R56 participant-boxes | MyArea slot + page teaser | E slot | vitest glue (2) | `surprise-boxes` token | — | §2 | |
| Report an unlocked hidden task | CampaignPage, useParticipant | R56 gate (unchanged) | teaser + quick sheet + panel | gm_submit path | vitest glue | R56 | real live check | §2 | |
| Staff grant / prize hand-over | `glue/StaffBoxes.tsx` | R56 (review scope) + R58 participants | team view | admin-box-*, ops-participants | vitest glue | tokens `surprise-boxes`, `ops-analytics` | — | §2 | |
| Generator boxes → real boxes | `glue/planBoxes.ts` | R56 owner API | generator result steps | box-save | vitest glue | R56 | — | §2 | |
| Box numbers in analytics/report | R61, `glue/boxStats*` | R61 | נתונים, דוח סיום | ops-analytics passthrough | pg R61 §2, node r61, vitest | R61 apply | — | §2 | |
| Automation suggestions | `glue/automationSuggestions.tsx` | R58 rules | generator preview + one-click apply | ops-rule | vitest glue | token `ops-automations` | library page itself shows them only after "open in generator" | §2 | |

## Owner questions
1. Box sounds: default ON (as shipped by worker A) or muted until the participant turns them on (the motion reference suggests muted)?
2. Boxes given by an automation are recorded as a manual grant by the owner (R56 canonical path). OK, or a separate "automation" source label?
3. A generator "bonus task" box is created as a text box (no hidden task is invented). Should the generator also create a hidden bonus task?
4. Haptics on by default (only where the phone supports it, never with reduced motion). OK?
