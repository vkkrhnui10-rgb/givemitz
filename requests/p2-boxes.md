# Requests from p2 worker A "boxes" (surprise boxes, R56) — for the integrator

Branch `claude/ws-boxes` (base `claude/integration` @ d09c352). Evidence: `backend/unified/evidence/unified/p2_boxes_surprise_boxes.md`
(+ `p2_boxes_designs.png`, offline render of the 8 designs closed/open).

## Release plan (do not edit yourself: integrator)
`backend/operations/r34_release_plan.json`, after the r55 entry in `candidates`:
```
{ "path": "unified/supabase/candidates/r56_surprise_boxes_candidate.sql", "sha256": "aba13904ea592c6e78d3b19b2b70e9669ed0a6810f23c133264f79a194d4fdde" }
```
and `backend/operations/r34_verify_release.py`: `ORDER=(…,54,55,56)`. Verified locally with both (then reverted): "VERIFIED SOURCE ONLY: … 30 ordered candidates".

## R56 redefines (md5-guarded, programmatic one-anchor patch; a drifted function aborts)
| function | md5 expected (state after R55) | change |
|---|---|---|
| gm_public_snapshot_payload_v2(uuid) | 72c1c15beb66b8d7d1850ed5c4e2381b | missions skip `gm_r56_hidden_missions` |
| gm_public_snapshot_payload(uuid) | b0c92398dde1eaa3fe06a0be2eec0bbc | same (v1 config) |
| gm_public_campaign_story(uuid) | 47c7d66f368be7200c5c5da8cd62aa7d | spotlights skip hidden tasks |
| gm_admin_campaign_record(uuid,uuid) | 7f4ccdbe75c7690bfcb78b0bdae8a7e7 | capabilities + `surprise_boxes:true` and 3 locked flags |
Also pinned (not changed): gm_adjust_score e1e36955a3c65d1aa5c976bbe5243f99, gm_s42_review_allowed 9a55b207ba1e31d6eab46dd806d8b7cb.
If another worker's candidate redefines one of these first, R56's guard md5 must be updated to that state (the patch itself is anchor-based,
so it re-applies cleanly as long as the anchor text is still there). No gm_approve redefinition: the hook is an AFTER INSERT trigger on score_ledger.

## Shared-file edits (all additive, marked `ws-boxes`)
- `backend/unified/supabase/functions/campaign-api/index.ts`: 1 comment + 1 import line; 1 guarded line before the Auth boundary
  (`participant-box*`), 1 guarded line right after `const user=await callerUser(req);` (`admin-box*`). Routes in `_shared/surprise-boxes.mjs`.
- `src/api/contracts.ts`: appended block `// ---- ws-boxes ----` (interface merge: `GiveMitzApi.boxes?`).
- `src/api/index.ts`: import + `boxes: routedBoxes(ready),`.
- `src/api/live/liveAdapter.ts`: import + `const boxes = createLiveBoxes(...)` + `boxes,` in the returned object.
- `src/config/live.ts`: accepted token `surprise-boxes` -> `accepted.surpriseBoxes` (type + parse, same pattern as reward-shop).
- `src/pages/campaign/CampaignPage.tsx`: import + one line under MyProgress (`<MyBoxesSlot …/>`).
- `src/pages/dashboard/tabs/Features.tsx`: import + `<BoxesFeatureCard c={c} />` before "בדרך אלינו".
- `src/pages/dashboard/tabs/Settings.tsx`: import + `<LevelBoxes c={c} levels={rows} />` at the end of LevelsEditor ("box at this level").
- `backend/unified/tests/r54_modules_pg17.sql`: capabilities compared without the 4 new keys (R54 keys still exact).
New files only otherwise: candidate, pg17 test, race script, node test, `_shared/surprise-boxes.mjs`, `src/api/{boxes,demoBoxes}.ts`,
`src/api/live/boxes.ts`, `src/features/boxes/*`, `tests/boxes.test.tsx`, `scripts/boxes-preview.mjs`.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Box definitions (8 designs, rewards, trigger, stock, max, codes) | `gm_r56_box_save/_codes_add/_list` | R56 | BoxesManager (live preview + try-open) | campaign-api `admin-box*` | pg17 §2-4, node, vitest | R56 not applied; token `surprise-boxes` off | — | p2_boxes_surprise_boxes.md | 75aef48 |
| Automatic eligibility (level, points, reports, special task, N tasks, personal goal, group goal, streak, campaign points) | `gm_r56_after_score` trigger | R56 | next-box progress, streak chip | server only | pg17 §4-5, race | same | group goal / campaign points: per participant on their next approval (no fan-out) | same | f675f78 |
| Chain prevention | `gm_r56_own_points` excludes box grant ids | R56 | — | — | pg17 §5 | — | — | same | f675f78 |
| Idempotent atomic open | `gm_r56_open_box` | R56 | BoxOpener | `participant-box-open` | pg17 §7, race, vitest | same | — | same | 75aef48 |
| Manual grant (owner/staff review, group scope) | `gm_r56_box_grant` | R56 | Manager "הענקה" | `admin-box-grant` | pg17 §8, node | same | staff team view has no entry point yet (owner dashboard only) | same | 75aef48 |
| Physical prize stock + hand-over | `gm_r56_box_redeem` | R56 | "פרסים למסירה" | `admin-box-redeem` | pg17 §9 | same | — | same | 75aef48 |
| Codes pool | `gm_r56_box_codes_add` | R56 | editor | `admin-box-codes` | pg17 §10 | same | — | same | 75aef48 |
| Bonus task unlock (hidden task) | hidden_missions + submissions gate | R56 | panel list | snapshot filter | pg17 §11 | same | LIVE reporting of an unlocked hidden task: the report sheet only knows snapshot tasks (needs CampaignPage/report-flow integration) | same | 75aef48 |
| Badges from boxes, streak, next box | `gm_r56_my_boxes` | R56 | MyBoxesPanel | `participant-boxes` | vitest | same | server-side badges other than boxes do not exist | same | 75aef48 |
| Random rewards / raffle tickets / group-only points | locked (P2302, CHECK pick_mode='all') | R56 | shown locked | — | pg17 §2, node | legal / engine decision | — | same | f675f78 |

## Owner questions
1. Points from a box are credited when the box is GIVEN (persisted, survives everything) and revealed on opening. OK, or should points wait for the opening?
2. "Points to their group" is locked: the one scoring engine has no group-only row (every point belongs to a participant and counts for their group).
   Allow a group-level adjustment row (engine change), or keep it locked?
3. Group goal / campaign milestone boxes are given to each participant on their NEXT approved report after the goal is reached (cheap, no fan-out).
   OK, or should everyone in the group get it at once (one bulk write per goal)?
4. A box with a prize whose stock ran out (or a code box with no codes left) is simply not given automatically until restocked. OK?
5. Enabling live: apply R56, deploy campaign-api with the box routes, then add `surprise-boxes` to `VITE_GM_ACCEPTED`. Needs your yes (deploy).
