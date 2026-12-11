# Requests from worker D "ops" (phase 2) — for the integrator

Branch `claude/ws-ops` (from `claude/integration` @ d09c352). Evidence: `backend/unified/evidence/unified/p2_ops_analytics_automations.md`.

## Release plan (do not edit yourself was my rule; please add)
Append to `backend/operations/r34_release_plan.json` → `candidates` (after R55, and after any R56/R57 of other workers):
```
{"path": "unified/supabase/candidates/r58_automations_analytics_candidate.sql", "sha256": "6318d91a402736295c693b22d7ba86cf5dd321640075a277b25f9ddb2cdd7a4e"}
```
sha256 at my last commit: `6318d91a402736295c693b22d7ba86cf5dd321640075a277b25f9ddb2cdd7a4e` (unchanged since f285f65). R58 redefines no function, so it does not
depend on the md5 of anything another worker changes; it needs R55's chain (R30/R31, R33, R46, R47, R49, R54, S42/S45/S46).
`backend/unified/tools/r58/scheduler_template.sql` is an operator template (not a migration). If you want it under
`backend/operations/` + `operator_review_only`, r34_verify_release.py hard-codes that list (line 13) and needs the same edit.

## Shared-file edits (all additive, marked `ws-ops`)
| file | edit |
|---|---|
| `src/api/contracts.ts` | `GiveMitzApi.ops?: import('./ops').OpsApi` (one line + comment) |
| `src/api/index.ts` | 2 imports, `ops: routedOps(ready, opsAcceptedFrom())` |
| `src/api/live/liveAdapter.ts` | 2 imports, `const ops = createLiveOps({...})` (same scoped runtime + mapError), `ops,` in the returned object |
| `src/App.tsx` | lazy `TransferAcceptPage` + `r.name === 'transfer'` |
| `src/lib/router.ts` | route `{ name: 'transfer'; token }` + `case 'transfer'` |
| `src/lib/errors.ts` | 6 REJECTED texts (OPS_NOT_FOUND, OPS_LIMIT, OPS_CONFLICT, OPS_VERSION_CONFLICT, OPS_INVALID_ACK, DEMO_SINGLE_ACCOUNT) |
| `src/pages/dashboard/DashboardPage.tsx` | tab `insights` ("נתונים ואוטומציות"): TabId/TABS, side nav, Tabs, bottom nav, render; tour text "שבע לשוניות" |
| `src/pages/dashboard/tabs/Charts.tsx` | WeekChart / KindDonut read `useAnalytics` (removed the fixed DEMO_WEEK / DEMO_KINDS) |
| `src/pages/dashboard/tabs/People.tsx` | CSV export pages every participant from the server first |
| `backend/unified/supabase/functions/campaign-api/index.ts` | import `handleOpsAction` + 3 lines right after `callerUser` (typeof guard keeps the existing Edge test harnesses working) |
Bottom nav on phones now has 7 items (my `ops.css` overrides `.dsh__bnav` columns to 7). Please re-check if another worker adds a tab too.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Real analytics (all reports, Jerusalem days/hours, groups, tasks, participation, inactive, retention, goal, ranking trend, shop, ext. point for boxes) | `src/api/ops.ts`, `demoOps.ts`, `live/ops.ts`, `features/ops/AnalyticsView.tsx`, `charts.tsx` | R58 `gm_r58_analytics`, `gm_r58_participants` | tab נתונים ואוטומציות › נתונים; Overview charts | `ops-analytics`, `ops-participants`; fallback `admin-campaign-analytics` (partial) | pg17, node, vitest | apply R58 on staging; token `ops-analytics` | browser check | evidence §1-4 | d706256 |
| CSV exports (BOM, quoting, formula guard) | `features/ops/exports.ts` (uses `lib/csv.ts`) | aggregates | buttons in נתונים, People | – | vitest | – | – | §4 | d706256 |
| Printable end-of-campaign report | `features/ops/ReportView.tsx` | aggregates | דוח סיום (print / PDF / HTML download) | – | tsc only | – | print preview in a real browser | – | d706256 |
| Recommendations (rules, no AI) | `features/ops/recommend.ts` | – | נתונים | – | vitest | – | – | §4 | d706256 |
| Automations center (12 triggers x 10 actions, timeline + month calendar, drafts, run now) | `features/ops/AutomationsView.tsx`, `labels.ts` | R58 rules/queue/tick/runs/drafts | אוטומציות | `ops-automations/rule/rule-fire/run-due/draft-dismiss` | pg17, concurrency, node, vitest | token `ops-automations`; scheduler (below) | browser check | §2 | d706256 |
| Scheduled double hours | rule action `double_hour` | via `gm_r49_double_hour` (R49 limits) | editor | same | pg17 (no x4 with R54) | – | – | §2 | f285f65 |
| Box grant | action `grant_box` | stub: `to_regprocedure('public.gm_box_grant(uuid,uuid,uuid,uuid,text)')`, else skipped BOX_MODULE_ABSENT | hidden unless the server has it | – | pg17 | worker A's function name/signature | align name with worker A | §2 | f285f65 |
| Platform failures view | – | `gm_r58_platform_failures` (operator) | none yet (control console) | `ops-platform-failures` (operator + aal2) | pg17, node | – | a panel in Control | §2-3 | 59d1ec2 |
| Organization view + inter-branch competition + consolidated CSV | `features/ops/OrgView.tsx` | `gm_r58_org_overview` | הארגון | `ops-org` | pg17, vitest | token `ops-org` | – | §2 | d706256 |
| Shared goal across campaigns | OrgView | `gm_r58_org_goal` | הארגון | `ops-org-goal` | pg17 | token `ops-org` | – | §2 | d706256 |
| Ownership transfer (two-step, audited) | OrgView `TransferCard`, `TransferAcceptPage.tsx` | `gm_r58_transfer` | הארגון; `#/transfer/<token>` | `ops-transfer` | pg17, node | token `ops-org` | browser check of the accept flow | §2 | d706256 |

## What the owner must enable (nothing was enabled by me)
1. Apply R58 (after the release plan line). 2. Scheduler: after the R17 scheduler is installed, run
`backend/unified/tools/r58/scheduler_template.sql` (adds `SELECT public.gm_r58_tick(50)` to the SAME cron job; no new job,
no HTTP, no secret). Until then automations run only when the organizer presses "הפעלה עכשיו". 3. Build token(s) in
`VITE_GM_ACCEPTED`: `ops-analytics`, `ops-automations`, `ops-org` (after staging checks). 4. Banners/page messages are
shown publicly only when the campaign's "הודעות מנהל" module is on (the run says MESSAGE_SAVED_HIDDEN otherwise).

## Open questions for the owner
1. Who may create automations: today the owner for everything; a campaign-wide manager (missions permission) only for
   messages, drafts and opening tasks (no points, boxes, double hours, challenge). OK?
2. Bonus per automation is capped at 500 points per occurrence and goes through the normal correction path (audited as a
   correction by the owner). OK, or a lower cap for minors' campaigns?
3. Ownership transfer is refused for the organization's free campaign and while a payment is pending; the previous owner
   loses access (can be re-invited as staff). OK?
4. Activity-drop check runs once a day at 20:00 Israel time; new-record needs at least 5 reports that day. OK?

## Not done / remaining
- No real-browser check (phone 360/414 and desktop); jsdom + axe only.
- Staff page (guides): the server scopes analytics per group (tested), but `StaffPage` has no analytics view yet.
- Control console panel for `ops-platform-failures` (route + SQL exist and are tested).
- Box grant needs worker A's function name/signature (stub guarded by `to_regprocedure`).
