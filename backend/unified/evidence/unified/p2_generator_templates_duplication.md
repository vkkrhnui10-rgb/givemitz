# P2 worker B (generator): evidence, 2026-12-11

Branch `claude/ws-generator` (from `claude/integration` @ d09c352). Local only: disposable PG16 cluster
`/tmp/pg16-generator:54352` (PostgreSQL 16.15), jsdom, node. No staging, no Supabase cloud, no deploy, no secrets.

## Server: R57 candidate
- File: `backend/unified/supabase/candidates/r57_templates_duplication_candidate.sql`
  sha256 `29fa229d7f96a302c1c2efe43b0b5e92930476df282fb341941640a2bed6fcb6`
- Redefines no existing function. Drift guard: to_regclass / to_regprocedure / column checks for everything it calls
  (R30/R33/R35/R46/R48/R54/R3 objects, s39 create/save, story, modules, brand), "already applied" guard, verify block
  (RLS on, no anon/authenticated grants, service_role execute).
- Harness build with all candidates incl. R57: `PGSOCK=/tmp/pg16-generator PGPORT=54352 GM_DB=gm backend/unified/tools/local_pg16_harness.sh` → `rebuilt`
- Own test: `backend/unified/tests/r57_templates_duplication_pg17.sql` → `R57_DB_QA_PASS`
  Covers: plan owner-only + plain text + versions + double hours through R33 (applied in DRAFT, frozen once running);
  duplicate preview owner-only (stranger and staff manager refused); refusals (stranger, staff, `staff:true`,
  `participants:true` → 0A000, unknown component, past start, markup name); full duplicate with start +10 days:
  DRAFT, same org, no plan, NO participants/participations/submissions/score/impact/reward ledgers/runs/staff/invites/
  payment orders/shop orders/personal goals; no participant alias or staff e-mail anywhere in the copy (missions, groups,
  story, plan, audit metadata); points, verify mode, daily limit, special flag, quiz key copied; scheduled task re-based
  by 10 days at the same local 09:00; flash window and double hour re-based; groups, goal, theme, levels, rules, prizes,
  module overrides, daily challenge, personal goal, shop item, brand palette copied; plan copied without double_hours;
  audit `campaign.duplicated` (new) + `campaign.duplicated_to` (source); source untouched; idempotent receipt (same
  request + options = same campaign, replayed; same request + other options = 23505; no extra campaign); partial
  duplicate defaults (1 default task, no groups → competition personal, no levels/story/shop/bonus/brand, theme branch);
  templates: invalid blueprints refused (link, markup, e-mail, startDate, missing name, unknown key), create/replay/
  id reuse/version/stale version, stranger cannot read/update/delete/list, from-campaign = configuration only (5 tasks,
  3 groups, dayOffset 2, no PII, no slug), 50-per-owner limit, list without bodies, audit rows; grants.
- Full suite on the same cluster: `PGSOCK=/tmp/pg16-generator PGPORT=54352 backend/unified/tools/w1b_r55/run_pg17_all.sh`
  → `TOTAL pass=32 fail=1 (campaigns left in the last copy after rollback: 0)`.
  The one FAIL is `r35_creation_idempotency_pg17.sql` (`column "active" does not exist` at its preflight). It fails
  IDENTICALLY on a build WITHOUT R57 (checked: same error on a fresh template built with the R57 file moved out), so it is
  pre-existing and unrelated (the test also requires a `givemitz_r35_qa` database on PG17).

## Edge (campaign-api)
- New `_shared/campaign-generator.mjs` (router for 11 actions) and `_shared/generator-ai.mjs` (AI adapter, OFF).
  `campaign-api/index.ts`: one import + one prefix-gated line after `callerUser` (owner id from the verified token).
- `cd backend/unified && node --test tests/*.test.mjs` → `# tests 583` `# pass 583` `# fail 0` (10 new in `r57-generator.test.mjs`).

## Web app
- `npx tsc -b` → exit 0
- `npm test` → `Test Files  33 passed (33)` `Tests  319 passed (319)` (75 new: generator-parser 54, generator-schema 16, generator-ui 5)
- `npm run build`, `build:public`, `build:staging` → all built; font check `OK: no Polin / Bingo font file, @font-face or url()` ×3.
  (dist-public was rebuilt locally and then restored to HEAD; not committed.)
- `python3 backend/operations/r34_verify_release.py` → `FAIL: CANDIDATE_SET_OR_ORDER` (rc 2): EXPECTED, R57 is not in the
  release plan yet. With the R57 file moved out it prints `VERIFIED SOURCE ONLY: 46 baseline migrations, 29 ordered candidates` (rc 0).

## Not verified
- No real browser: the screens were checked in jsdom only (axe A/AA serious/critical clean on #/new, library, templates,
  #/pack, #/duplicate; focus moves to the result). Not looked at on a phone or at 320–1440 px.
- No live call to any Edge function or database outside the local cluster.
