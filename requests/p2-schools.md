# Requests from p2 worker "schools" (remote learning, R63) — for the integrator and the owner

Branch `claude/ws-schools` (base `claude/integration` @ 42870aa). Evidence: `backend/unified/evidence/unified/p2_schools.md`.

## Release plan (do not edit yourself: integrator)
`backend/operations/r34_release_plan.json`, append to `candidates` after R62:
```
{ "path": "unified/supabase/candidates/r63_schools_remote_learning_candidate.sql", "sha256": "f642effe931089d72cdeb549124e1e66ebaefb08aaa060ae1e5c8c7933011e47" }
```
and `backend/operations/r34_verify_release.py`: `ORDER=(…,61,62,63)`. Checked on a scratch copy: `VERIFIED SOURCE ONLY: … 37 ordered candidates`.
Test: `backend/unified/tests/r63_schools_remote_learning_pg17.sql` (prints `R63_DB_QA_PASS`).

## R63 redefines ONE existing function (md5-guarded, one asserted anchor)
| function | md5 expected (state after R62) | change | md5 after R63 |
|---|---|---|---|
| gm_adjust_score(uuid,uuid,uuid,uuid,uuid,bigint,text) | e1e36955a3c65d1aa5c976bbe5243f99 | `o.owner_id=p_owner` → `(o.owner_id=p_owner OR public.gm_r63_adjust_delegated(p_owner,p_campaign,p_profile))` | 373605f65c05b4b94820271c7c996d2a |

Any later candidate that pins gm_adjust_score must use the new md5. R56 pins the old one but runs before R63 (fine).
New triggers: `gm_r63_submit_gate` (BEFORE INSERT on submissions), `gm_r63_run_enroll` (AFTER INSERT/UPDATE OF status on campaign_runs),
`gm_r63_invite_consumed` (AFTER UPDATE OF consumed_at on gm_staff_invites). No change to gm_approve, gm_submit, snapshots or the owner record.

## Shared-file edits (all additive, marked `ws-schools`)
| file | edit |
|---|---|
| `backend/unified/supabase/functions/campaign-api/index.ts` | 1 comment + 1 import; 1 guarded line before the Auth boundary (`participant-school-*`), 1 guarded line after the box line (`school-*`) |
| `src/api/contracts.ts` | appended block `// ---- ws-schools ----` (interface merge `GiveMitzApi.schools?`) |
| `src/api/index.ts` | import + `schools: routedSchools(ready),` |
| `src/api/live/liveAdapter.ts` | import + `const schools = createLiveSchools(...)` (4 lines) + `schools,` |
| `src/config/live.ts` | accepted token `schools` → `accepted.schools` (type + parse) |
| `src/App.tsx` | 2 lazy imports + 2 route lines (`teach`, `claim`) |
| `src/lib/router.ts` | routes `#/teach/<campaignId>`, `#/claim/<slug>` |
| `src/lib/errors.ts` | appended block of school error texts (added only where the code has no text yet) |
| `src/pages/dashboard/tabs/People.tsx` | sub-tab "בית ספר" (only when `schoolsFor(c)`), lazy SchoolPanel |
| `src/pages/screen/ScreenPage.tsx` | 1 import + 1 line: staff-only attendance strip (anonymous viewers: no request) |
| `src/pages/misc/StaffPage.tsx` | 1 import + 1 line: "מסך המורה" link for a class guide with review (live + token) |
| `src/features/generator/{types,catalog,analyze,build,refine,library}.ts` (worker B) | topic `remote-learning`, its tasks, keywords, daily lines, a note, template `lib-remote` |
| `tests/generator-schema.test.ts`, `tests/generator-ui.test.tsx` | library count 15 → 16 (`lib-remote`) |
New files only otherwise: candidate, pg17 test, `_shared/schools.mjs`, `tests/r63-schools.test.mjs`, `src/api/{schools,demoSchools}.ts`,
`src/api/live/schools.ts`, `src/features/schools/*`, `tests/schools.test.tsx`, `tests/fixtures/schools/*`.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Report mode per task (self / teacher / both, daily window, proof stays self) | `gm_r63_task_modes`, gate trigger | R63 | panel › משימות ומי מדווח | `school-admin task-mode` | pg17 §4,§6; node; vitest (demo) | R63 not applied; token `schools` off | — | p2_schools.md | 2241e6d, 2af1826 |
| Teacher marking (one per task/student/day, gm_approve, undo/re-mark) | `gm_r63_mark_core`, `gm_r63_teacher mark/unmark` | R63 | `#/teach/<id>` | `school-teacher` | pg17 §7-8, vitest roster screen | same | undo leaves the impact count (impact_ledger immutable) | same | same |
| Teacher role + invite (S42 guide + R63 flags) | `gm_r63_teachers`, invite trigger | R63 | panel › מורות ומורים | `team-invite` + `school-admin teacher-*` | pg17 §3 | same | if the 2nd call fails the invite stays a plain guide invite (flag after accept) | same | same |
| Bonus "צ'ופר" via gm_adjust_score, caps, audit | `gm_r63_teacher bonus`, `gm_r63_adjust` | R63 (+gm_adjust_score patch) | bonus sheet | `school-teacher bonus` | pg17 §9, vitest | same | — | same | same |
| Mobile roster (bulk, untick, undo, offline outbox) | `TeacherPage.tsx`, `markQueue.ts` | — | `#/teach/<id>` | — | vitest (demo e2e + axe, outbox) | no real-browser pass here | phone check on build:staging | same | 2af1826 |
| Roster import xlsx/csv (minimal fields, PII dropped, preview, idempotent) | `rosterFile.ts`, `ImportWizard.tsx`, `gm_r63_admin import` | R63 | panel › ייבוא תלמידים | `school-admin import` | pg17 §2, vitest 6 fixtures, node | same | — | same | same |
| Claim (personal QR card = recovery key; class code + name) | `ClaimPage.tsx`, `PrintCards.tsx`, `gm_r63_class_*` | R63 | `#/claim/<slug>`, print sheet | `participant-school-*`, `recover-profile` | pg17 §5, vitest claim, node | Turnstile + derivation secret (as enrollment) | — | same | same |
| Remove a student and all identifying data | `gm_r63_erase` | R63 | panel › פרטיות להורים | `school-admin remove-student` | pg17 §11 | same | anonymous points stay (immutable ledger) | same | same |
| Attendance / self reports per class | `gm_r63_stats`, `AttendanceView`, `SchoolTvStrip` | R63 | panel › נוכחות; TV strip for signed-in staff | `school-stats` | pg17 §10 | same | public TV/campaign page needs the public snapshot (Q1); not merged into the R58 Insights screen | same | same |
| Template "למידה מרחוק" + keywords, daily lines, week box | `library.ts`, `catalog.ts`, `analyze.ts`, `WeekBox` (R56 streak 5) | R56 for the box | `#/new` library; panel overview | generator save path; `boxes.save` | vitest template/parser | R56 token for the box | task modes are set in the school panel after saving (generator does not set them) | same | db54f31 |
| Plain-language data notice for parents/teachers | `PRIVACY_NOTE` | — | panel + claim page | — | vitest (claim) | legal review | — | same | 2af1826 |

## Enabling live (needs the owner's yes: apply + deploy)
Apply R63 (after R62); deploy `campaign-api` (with `_shared/schools.mjs`); then `VITE_GM_ACCEPTED` += `schools`.
The class-code claim needs the same Edge secrets as enrollment (`GIVEMITZ_TURNSTILE_SECRET`, `GIVEMITZ_RECOVERY_DERIVATION_SECRET`).

## Owner questions
1. Attendance % per class on the PUBLIC TV screen / campaign page: needs a field in the public snapshot (no names, only class %).
   Now it shows only to a signed-in organiser/teacher. Publish it publicly?
2. Defaults: bonus up to 10 points per student per day, 100 per teacher per day, undo window 15 minutes (all editable). OK?
3. Class code: anyone with the code may pick any name not yet taken (trust based; a taken name disappears; the teacher can re-issue a
   personal card). OK, or personal cards only for young classes?
4. Undo of a teacher mark gives the points back, but the "impact" count (e.g. lessons attended) stays, because that ledger cannot change.
   OK, or should attendance figures come only from the marks table (they already do in the school screens)?
5. Removing a student keeps anonymous points so class totals stay right. OK? Who may remove: owner + managers with "participants" (now).
6. Without a student-number column the stable key is class+name: a student who moved class is imported as a new profile
   (the old one can be removed). OK, or should we ask for a student number column?
