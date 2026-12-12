# GiveMitz phase 2: independent review, round 2 (2026-12-12)

Worktree `claude/ws-review2`, base `claude/integration` @ 84b03e1. Scope: everything merged after review round 1 (6220de1..84b03e1):
ws-schools (R63), ws-shop (R65), ws-mcp (R66 + givemitz-mcp), ws-city (R67 + snapshot-publisher city wave), ws-boxes2/3,
ws-herobox, ws-boxsound, ws-brand, ws-docs, ws-unity, ws-consistency. Round 1 findings (P2-R1-*) were not re-reviewed.
Local disposable PG16 only (`/tmp/pg16-rv2`, port 54381, stopped at the end). No cloud, staging, deploy, secrets, main or CI.

## Findings

| ID | Severity | Where (file:line) | Finding | Fix | Test |
|---|---|---|---|---|---|
| P2-R2-01 | Medium | `candidates/r63_schools_remote_learning_candidate.sql:444` (gm_r63_erase) | "Remove student" promises the name and everything identifying is erased, but the name was also COPIED at the time into an R56 box grant greeting (`{שם}` substituted at grant) and into R58 certificate drafts (`data.people[].alias`). Both stayed. Minors' data. | 5ca9b8a: erase rewrites the removed student's greetings and certificate entries (dynamic SQL, R63 still applies without R56/R58); R63 sha256 updated in the release plan | `tests/p2_review_round2_pg17.sql` (before the fix: `name left in box grants=1 ; ... drafts=1` → `P2-R2-01 OPEN`; after: 0/0, other student untouched); `tests/p2-review-round2.test.mjs` |
| P2-R2-02 | Medium | `functions/_shared/city.mjs:176` (curatedCitySnapshot) | A unit's window points can be negative (a correction inside the city window for points earned before it; the run balance stays >= 0). R67's board reports it correctly, but the curation refused any negative number, so ONE unit stopped the whole city board from publishing (every run 503, board goes stale, public page shows "unavailable"). | 5ca9b8a: value / score / totals.value / goal.value may be any finite number; counts stay >= 0 | SQL repro shows board and public payload value `-30` (run balance 15); node test publishes it (failed before the fix: 1 of 3) |
| P2-R2-03 | Low | `tests/design-system.test.ts:41` | Suite red at HEAD: the test still expected the pre-84b03e1 `assetsInlineLimit` regex (84b03e1 added webm/mp3). | 5ca9b8a: test accepts the extended list, still requires fonts never inlined | vitest 568/568 |
| P2-R2-04 | Low | R63 `gm_r63_teacher` 'unmark' | Undo compensates the points (gm_adjust_score) but the submission stays APPROVED, so an undone mark still counts in approved-report metrics (R67 default metric `approved`, R58 analytics, R56 streak). Limited to the 15-minute undo window. | listed (owner question 1) | — |
| P2-R2-05 | Low | R67 board / public snapshot | Per-unit raw value and participant count are published even for units below `min_participants` (a 1–2 participant unit exposes individual activity on the public board). | listed (owner question 2) | — |
| P2-R2-06 | Low | R67 `gm_r67_unit` / R58 transfer | Membership and its consent survive a campaign transfer; the new owner never consented (can leave at any time). Metric / normalisation may change after units consented (only mode is locked); `update` can move `starts_at` earlier than the 30-day limit `create` enforces. | listed (owner question 3) | — |
| P2-R2-07 | Low | R63 class-code claim | Anyone holding the class code can claim an unclaimed classmate's name. Mitigated: a teacher card re-issue + recover-profile revokes every earlier credential. Trust-based by design. | listed (owner question 4) | ad-hoc check of gm_recover_profile (revokes all) |
| P2-R2-08 | Low | `src/features/mcp/apply.ts:50` | Applying an automations draft saves the rule and THEN pauses it: a short active window, and a failed pause leaves the rule active while the UI says "created paused". (Manager's explicit click; nothing from MCP itself acts.) | listed | — |
| P2-R2-09 | Low | R63 bonus | Two concurrent calls with the same request id: the second gets `REQUEST_REUSED` (unique violation) instead of a replay. No double award. | listed | — |
| P2-R2-10 | Info | R66 `gm_r66_mcp_draft_save` | At 30 pending drafts the oldest pending one (possibly another manager's) is auto-dismissed; rate limited (10/10 min). | listed | — |
| P2-R2-11 | Info | `src/api/schools.ts:101`, `src/api/city.ts:141` | Codes use `byte % 31` (slight modulo bias); 8-char class code ≈ 39.6 bits, lookups rate limited and campaign-scoped: fine. | listed | — |
| P2-R2-12 | Info | `requests/p2-schools.md` | Still quotes the old R63 sha256 (historical request note). | listed | — |

Counts: Critical 0, High 0, Medium 2 (fixed), Low 7 (1 fixed), Info 3.

## Checked and found sound (evidence in the runs below)
- R63: every entry point SECURITY DEFINER + `search_path=''`; only 5 entry points granted to service_role; helpers (mark_core, adjust,
  erase) not callable; tables RLS on, no grants; teacher scope = S42 guide + class + 'review' + R63 flag; points only through
  gm_approve / gm_adjust_score (the anchor patch is md5-guarded and asserted once); delegation is transaction-local, re-checks scope,
  reset after use; caps counted under actor advisory lock + student row lock; import refuses any extra field, PII-shaped text,
  duplicates, capacity overflow; idempotent replays; mark of an AUTO_TRUSTED task works (ad-hoc: MARKED, ledger 40, undo → 0).
- R65: two R30 functions redefined with md5 guards; closed category list; grants unchanged. Wallet / order idempotency is R30/R31
  (applied) and the client keeps one request id per buy intent.
- R66: drafts only (no write path in tools.mjs other than gm_r66_mcp_draft_save); session checked on every call; audited; per-user
  limits; payload allowlist refuses grant/publish actions; flags default off (`GIVEMITZ_MCP_ENABLED`, draft clients default none);
  consent page follows only https/loopback redirects.
- R67: aggregates only (no alias/profile/group column; verify block); consent by the campaign owner, versioned; leave/remove stops
  aggregation and withdraws the badge; reconcile + delta delete in one statement; publisher wave flag-gated
  (`GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1`), curation strips badges (campaign ids) from the public city JSON.
- Client: hero/demo box only where `!LIVE` / `c.demo`, opener over a read-only sample ("נקבע מראש, בלי הגרלה"), grants nothing;
  no paid opens, no random rewards; city/schools/mcp-drafts gated by `VITE_GM_ACCEPTED` + server MODULE_LOCKED; live adapters set
  `demo:false` and never fall back to demo data; CSP: no data:/blob: fetches (sounds are files since 84b03e1; blob only for proof
  images, allowed by img-src); new screens use labelled inputs and alert/status banners.

## Runs (real output)
- Harness: `PGSOCK=/tmp/pg16-rv2/sock PGPORT=54381 GM_DB=gm backend/unified/tools/local_pg16_harness.sh` → `rebuilt` (46 baselines +
  40 candidates in release order, incl. edited R63).
- Repro before the fix (old gm_tpl): `P2-R2-01 remove-student=true ; name left in box grants=1 ; name left in certificate drafts=1`
  → `ERROR: P2-R2-01 OPEN: removed student's name still in a box greeting`.
- Repro after the fix:
```
NOTICE:  P2-R2-01 remove-student=true ; name left in box grants=0 ; name left in certificate drafts=0 ; other student untouched=t
NOTICE:  P2-R2-02 unit window points (board value)=-30 ; totals.value=-30 ; run balance stays >= 0: 15
NOTICE:  P2-R2-02 public payload unit value=-30 score=-30
NOTICE:  P2_REVIEW_R2_CLEAN
P2_REVIEW_R2_CLEAN_PASS
```
- Full pg suite `run_pg17_all.sh`: `TOTAL pass=44 fail=1`; the one FAIL is the known `r35_creation_idempotency_pg17.sql`
  (`column "active" does not exist`, needs the PG17 givemitz_r35_qa database, D11). R63/R65/R66/R67, round 1 and round 2 repros PASS.
- `python3 backend/operations/r34_verify_release.py` → `VERIFIED SOURCE ONLY: 46 baseline migrations, 40 ordered candidates, 3 manual
  operator files.` (R63 sha256 now `0bbe62293cfc930c01e187daf7f450f58717faae5f54aaa3e8e0efe9349e9866`).
- `npx tsc -b` clean; `npx vitest run --maxWorkers=3` 60 files / 568 tests (567 + the stale test, fixed and rerun green);
  `node --test tests/*.test.mjs` 688/688 (incl. p2-review-round2); `npm run build`, `build:public`, `build:staging` exit 0, CSP OK,
  font check OK; `git checkout -- dist-public` + untracked build output removed (no Polin committed).

## Owner questions (not decided here)
1. Should a teacher's undo also take the report out of approved-report counts (needs a sanctioned way to reverse an approved
   submission), or is "points compensated, report stays approved" acceptable?
2. Public city board: hide raw value / participants for units below `min_participants` (k-anonymity for small units)?
3. City membership on campaign transfer: drop it (or ask the new owner to re-consent)? Lock metric / normalisation / window after
   the first unit consents?
4. Class-code claim: keep trust-based (teacher re-issues a card on a wrong claim), or require the personal card for younger grades?
5. Bingo logo font: still without a documented licence while shipped in dist-public (HANDOFF §36, OWNER_STEPS §15).
