# P2 worker "schools": remote learning for schools (R63) — evidence

Branch `claude/ws-schools` (base `claude/integration` @ 42870aa). Nothing deployed, nothing applied to any cloud project.
Local disposable PG16 cluster `/tmp/pg16-schools` (port 54392), stopped at the end.

## What was built (trust based, no Zoom or any external integration)
- **Server, `candidates/r63_schools_remote_learning_candidate.sql`** (BEGIN/COMMIT, drift guard, verify block):
  - task reporting modes `gm_r63_task_modes`: `self` (gm_submit; optional daily time window), `teacher` (self reports refused,
    P2103, by trigger `gm_r63_submit_gate`), `both`. Photo-required tasks stay `self` (R3/R59 proof unchanged).
  - teacher marking `gm_r63_teacher(...,'mark')`: an ordinary submission created on the student's behalf
    (client_request_id = uuid(md5(task:student:day))) approved by the canonical `gm_approve` as the teacher (her S42 `review` scope);
    a PENDING self report of the same day is approved instead of a second report; one row per (task, student, day) in `gm_r63_marks`
    (who/when). Undo (default 15 min) and re-mark = compensating rows through `gm_adjust_score`. Batch audit `school.marked`.
  - teacher role = S42 guide of a class with `review` + `gm_r63_teachers` (can_mark, can_bonus); owner flags; a pending team invite
    can be flagged (`gm_r63_teacher_invites`, applied by trigger when accepted). Managers with S45 `participants` manage the school.
  - bonus ("לצ'פר") `gm_r63_teacher(...,'bonus')`: only via `gm_adjust_score`; per-student and per-teacher daily caps under
    advisory/row locks, idempotent per request id, reason without ID/phone/e-mail, audit `school.bonus`.
    `gm_adjust_score` is patched at ONE anchor (md5-guarded `e1e36955…`): owner OR `gm_r63_adjust_delegated` (a transaction-local
    delegation set only inside `gm_r63_adjust`, re-checked against the R63 scope). New md5 after R63: `373605f65c05b4b94820271c7c996d2a`.
  - roster import `gm_r63_admin(...,'import')`: rows `{class,name,key?}` only (any other key refused), dry-run preview, classes
    become groups, idempotent per request id, re-import updates (stable key = hash(class+name) or hash of the browser-hashed student
    number), capacity check, enrolment in the active run and in every new run (trigger `gm_r63_run_enroll`).
  - claim: personal card = recovery key (secret made in the organiser's browser, hash stored; existing `recover-profile` binds the
    device); class code (hash stored) → unclaimed names → `gm_r63_class_claim` (Turnstile at the Edge, idempotent per request hash).
  - removal `remove-student`: alias erased, archived, credentials revoked, recovery/roster/claims deleted, report texts cleared,
    proofs queued for deletion (R59 retention job), bonus reasons and correction-audit reasons cleared; anonymous immutable point rows stay.
  - `gm_r63_stats`: attendance and self reports per class per day (teacher: her class only).
  - Only five entry points executable, by `service_role` only; all R63 tables RLS on with no grants (not even service_role).
- **Edge**: `_shared/schools.mjs` (+2 guarded lines in `campaign-api/index.ts`): `school-admin`, `school-teacher`, `school-stats`
  (after the Auth boundary), `participant-school-class`, `participant-school-claim` (before it; rate-limited as participant reads,
  claim needs Turnstile; secrets derived like enrollment in their own domain `r63-claim:`). Allowlisted answers, fail closed.
- **Web app** (`src/features/schools/*`, `src/api/schools.ts`, `src/api/live/schools.ts`, `src/api/demoSchools.ts`):
  teacher roster `#/teach/<id>` (tasks of the day, class list, one tap, "כולם נכחו" + untick, 5 s undo outbox kept offline,
  bonus sheet with caps, 64 px touch targets, RTL, aria-pressed rows), school panel (dashboard › משתתפים וקבוצות › בית ספר:
  import wizard, task modes + windows, teacher invite, QR cards print sheet, class code + QR, attendance per class, caps, removal,
  parent privacy text, "שבוע מלא" R56 streak box), claim page `#/claim/<slug>`, staff-only attendance strip on the TV screen,
  "למידה מרחוק" library template + parser keywords (זום, מטלה, נוכחות, למידה מרחוק; שיעור in a remote request = lesson).
- **.xlsx reader**: own minimal reader (zip directory + `DecompressionStream('deflate-raw')` + DOMParser), ~120 lines, no dependency.
  Justification: SheetJS is ~400 kB minified for one table read; the whole school panel chunk is 34 kB.

## Commands and real output
| check | command | result |
|---|---|---|
| R63 pg17 | `local_pg16_harness.sh` then `psql -f tests/r63_schools_remote_learning_pg17.sql` | `R63_DB_QA_PASS` |
| full pg17 suite | `PGSOCK=/tmp/pg16-schools/sock PGPORT=54392 tools/w1b_r55/run_pg17_all.sh` | `TOTAL pass=39 fail=1 (campaigns left in the last copy after rollback: 0)`; the FAIL is `r35_creation_idempotency_pg17.sql :: column "active" does not exist` (its preflight accepts only a `givemitz_r35_qa` PG17 database; fails identically on the base, see p2_commerce evidence). R56, R59, S42, R63 PASS. |
| node | `cd backend/unified && node --test tests/*.test.mjs` | `# pass 651` `# fail 0` (8 new in `r63-schools.test.mjs`) |
| vitest | `npm test` | `Test Files 49 passed (49)` `Tests 477 passed (477)` (14 new in `tests/schools.test.tsx`) |
| tsc | `npx tsc -b` | no output (clean) |
| builds | `npm run build` / `build:public` / `build:staging` | all OK; `OK: no Polin / Bingo`; `CSP OK` ×3 |
| release | `python3 backend/operations/r34_verify_release.py` | `FAIL: CANDIDATE_SET_OR_ORDER` (expected: R63 not in the plan yet). On a scratch copy with the line below + `ORDER=(…,62,63)`: `VERIFIED SOURCE ONLY: 46 baseline migrations, 37 ordered candidates, 3 manual operator files. NO SQL EXECUTED.` |
| import cost | 2,000-row import in a rolled-back transaction | `import 2000 rows: 319 ms` (40 new classes); `re-import 2000 rows: 161 ms, new=0 unchanged=2000` |

pg17 sections (all in one rolled-back transaction): 1 scope; 2 import (8 bad rosters refused incl. phone/e-mail/ID-like names/
duplicates, teacher refused, DRAFT import then run start enrols 5, replay, reused request refused, re-import unchanged, student-number
key updates a renamed+moved student, raw key never stored, capacity refused); 3 teachers (guide without review refused, manager
cannot flag, invite→accept applies flags); 4 task modes (window rules, proof-required refused, teacher cannot set); 5 claim
(class code other class refused, list, claim, replay, double claim refused, card via `gm_recover_profile`, card for other class
refused); 6 self-report gate (teacher-only refused, window); 7 marking (plain guide refused, bulk with per-item FORBIDDEN/LOCKED,
3 ledger rows 15 points, pending self report approved not doubled, idempotent, owner same mark = ALREADY, provenance);
8 undo/re-mark via corrections (other class refused, window closed); 9 bonus (direct teacher gm_adjust_score refused, no-bonus
teacher, other class, PII reason, points + audit, delegation reset, replay, reused request, student cap, teacher cap);
10 class-scoped roster/stats/state; 11 removal (teacher refused; everything identifying gone; ledger rows kept; removed student
cannot report); 12 no PII columns; 13 privileges (anon/authenticated nothing; helpers not callable even by service_role).

vitest `tests/schools.test.tsx` (fixtures in `tests/fixtures/schools/`: `roster.xlsx` written by openpyxl with ת"ז/phone columns
and bad rows, `roster-shared.xlsx` with shared strings and rich text, `roster.csv` UTF-8 BOM `;`, `roster-1255.csv`):
```
✓ tests/schools.test.tsx > roster file reading (in the browser only) > xlsx written by a spreadsheet program: first sheet, Hebrew headers, sensitive columns dropped, problems found 68ms
✓ tests/schools.test.tsx > roster file reading (in the browser only) > xlsx with shared strings, rich text, a renamed sheet part and numeric cells 10ms
✓ tests/schools.test.tsx > roster file reading (in the browser only) > CSV: UTF-8 with BOM, semicolons, quotes; an e-mail column is dropped 1ms
✓ tests/schools.test.tsx > roster file reading (in the browser only) > CSV saved by older Hebrew Excel (Windows-1255) is decoded 1ms
✓ tests/schools.test.tsx > roster file reading (in the browser only) > refuses a file over 5 MB, an old .xls and a corrupt zip; no header: two columns are class + name 5ms
✓ tests/schools.test.tsx > roster file reading (in the browser only) > too many rows is flagged (2,000 max) 6ms
✓ tests/schools.test.tsx > teacher outbox > keeps the last wish per student; a mark undone before sending sends nothing; old days are dropped 1ms
✓ tests/schools.test.tsx > teacher roster screen (demo) > bulk "כולם נכחו", untick an absent student, send after the undo moment, then a capped bonus 12830ms
✓ tests/schools.test.tsx > student claim page (demo) > class code: pick your own name once; the name leaves the list; a personal card enters directly 6061ms
✓ tests/schools.test.tsx > remote-learning template and parser > library template: lessons, assignments, Tehillim, classes, daily lines and the school note 188ms
✓ tests/schools.test.tsx > remote-learning template and parser > keywords: זום / מטלה / נוכחות → remote learning; "שיעור" in a remote request is a lesson, not Torah 7ms
✓ tests/schools.test.tsx > live adapter (strict, fail closed) > maps the roster; a malformed answer is uncertain; a locked module is "not connected" 3ms
✓ tests/schools.test.tsx > live adapter (strict, fail closed) > mark results must answer every item; import keeps its request id until answered; class code only as a hash 5ms
✓ tests/schools.test.tsx > live adapter (strict, fail closed) > class-code claim stores the device credential like enrollment, and needs a human check 3ms
```

## Not verified here
- No real browser in this environment (Playwright has no downloadable browser here): the screens were checked with jsdom + axe
  (no serious/critical violations) and the three production builds; a phone/desktop pass on `build:staging` is still needed.
- Nothing ran against Supabase cloud; R63 is not applied anywhere; the Edge routes are not deployed.
