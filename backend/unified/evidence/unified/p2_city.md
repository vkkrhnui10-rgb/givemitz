# P2 city campaigns ("מבצע עירוני") — evidence (worker "city", R67)

Branch `claude/ws-city` (base `claude/integration` @ 7a59138). Local disposable PG16 cluster only (`/tmp/pg16-city`, port 54395,
stopped at the end). No cloud, no staging, no deploy, no secrets.

## What was run, with the real output lines

| Check | Command | Result |
|---|---|---|
| R67 DB QA | `psql -d <copy of gm_tpl incl. R67> -f tests/r67_city_campaigns_pg17.sql` | `R67_DB_QA_PASS` |
| Whole pg17 suite | `PGSOCK=/tmp/pg16-city/sock PGPORT=54395 backend/unified/tools/w1b_r55/run_pg17_all.sh` (after `local_pg16_harness.sh` rebuilt gm/gm_tpl with every migration + candidates R3…R67) | `TOTAL pass=43 fail=1` — the one FAIL is `r35_creation_idempotency_pg17.sql`, whose own preflight refuses anything that is not a PG17 database named `givemitz_r35_qa*` (pre-existing, unrelated: `ERROR: column "active" does not exist` in its preflight on PG16). `r63 … R63_DB_QA_PASS`, `r66 … R66_DB_QA_PASS`, `r67 … R67_DB_QA_PASS` |
| Edge/static tests | `cd backend/unified && node --test tests/*.test.mjs` | `# pass 685` `# fail 0` (new: `tests/r67-city.test.mjs`, 12 tests) |
| Web tests | `npm test` | `Test Files 55 passed (55)` `Tests 522 passed (522)` (new: `tests/city.test.tsx`, 11 tests; 3 shared tests updated for the 3 new library templates and the new insights sub-tab) |
| Types | `npx tsc -b` | clean |
| Builds | `npm run build` / `build:public` / `build:staging` | all rc=0; `OK: no Polin / Bingo font file`; CSP OK |
| Release verifier | `python3 backend/operations/r34_verify_release.py` | `FAIL: CANDIDATE_SET_OR_ORDER` — expected: R67 is not in the release plan yet (line for the integrator in requests/p2-city.md) |

## R67 pg17 test covers
capability; create/update validation (markup, phone digits, bad window, city_goal without goal, impact without unit); invites
(hash only, kind per mode, stranger refused); two-step consent (preview of an unknown / used token says nothing; consent `true` +
exact version required; only the campaign OWNER; replay; one-use → active, shared code → requested → city approves/declines;
a campaign is in one city at most; audit rows on both sides); **aggregates = direct recount** (per unit: approved reports,
participants and points equal `submissions` / `gm_r58_run_totals` of the same unit); an archived participant leaves every count;
window change recounts (start after every event → 0, back → counts return); normalisation (per participant with minimum:
B with 3 < 4 participants shown, not ranked; A 4/6 = 0.67; C 15/10 = 1.50 ranked first; per capita = points / declared 40);
mode cannot change after units joined; **isolation** (city owner gets 42501 from `gm_r58_analytics`, `gm_r58_participants`,
`gm_r63_admin` for every unit; no staff row; no alias, profile id, campaign id or class name in `get`/`export`); snapshot
(draft never claimed; publish queues badges; payload unit keys are exactly key/name/kind/participants/value/score/rank/population,
no alias anywhere; lease required; ack once; 90 s throttle even with new deltas; due again after the throttle; second claim
blocked by the lease); leave (counters + deltas deleted, badge withdrawn, later approvals write no delta, board drops the unit,
audited) and removal by the city; end (invites revoked, requests declined, invite unusable); city_goal never ranks; message cap
and phone-number refusal; function/table privileges (nothing for anon/authenticated; service_role only on the 5 entry points).

## Scale (tools/r67/explain_city_150.sql; full output: p2_city_explain_150.txt)
Fixture: 180 campaigns of 180 owners (150 in the city, 30 outside), 18,000 participations, 3,600 approvals through the real
`gm_submit` + `gm_approve` path, 150 units joined through the real invite + consent flow.

```
 fixture |       180 |   150 |          18000 |        3600 |    3600
 first fold (5 recounts) |         5          <- bounded: at most 5 unit recounts per fold
 counters vs direct |   150 |   150           <- every unit exact after the recounts
 deltas waiting |   500                        <- 250 new approvals in members = 500 insert-only rows; 0 for the 30 outsiders
 fold                        duration: 8.589 ms   (DELETE…RETURNING of 500 deltas + one UPDATE of 50 counters: 7.5 ms)
 gm_r67_board (150 units)    Execution Time: 5.315 ms
 one unit recount            duration: 0.692 ms (run-scoped: idx_runs_campaign, idx_profiles_campaign, gm_participations_recent_idx, gm_score_recent_idx)
 claim                       duration: 2.207 ms
 after steady fold |   150 |   150            <- still exact after incremental folding
 payload bytes |        35547                 <- whole board JSON for 150 units (public object is smaller; cap 125,000)
```
The probe every canonical write pays (a campaign OUTSIDE any city):
```
Index Scan using gm_r67_members_campaign_open on gm_r67_members m (actual time=0.055..0.055 rows=0 loops=1)
  Index Cond: (campaign_id = $0)    Filter: (status = 'active'::text)
Seq Scan on gm_r67_cities c (never executed)
Execution Time: 0.211 ms
```
No statement reads `campaigns`, `score_ledger`, `submissions` or `participations` beyond one unit's own run-scoped indexes, and
no statement scans the platform. The delta log holds only not-yet-folded rows of member campaigns (emptied by every fold).

## Design notes (for review)
* One scoring engine: R67 writes no points; it only reads the ledgers into its own aggregate counters (`gm_r67_counters`).
* Exactness: a recount deletes the deltas it covers in the SAME statement (one snapshot), under the counter row lock taken in
  campaign order; a join race window (a write in flight while the consent commits) is healed by the periodic recount
  (every unit at least every 30 minutes, 5 per fold).
* Public object: `cities/<slug>.json` (60 s cache while running) + `city-badges/<campaign id>.json`, written by the existing
  scheduled `snapshot-publisher` after the campaign wave, only when `GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1` (off: the response and
  the existing tests are unchanged). Field-level allowlist in `_shared/city.mjs::curatedCitySnapshot`.
* Client: the public board and the badge are CDN reads only (board polled every 90–120 s, visibility aware; badge cached
  10 minutes per campaign per tab, a 404 included).
