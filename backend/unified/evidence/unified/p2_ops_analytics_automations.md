# P2 worker D "ops": R58 analytics, automations, organization, transfer — evidence (2026-12-11)

Branch `claude/ws-ops` (from `claude/integration` @ d09c352). Local disposable PG16 cluster `/tmp/pg16-ops:54353` only.
No staging, no Supabase cloud, no deploy, no cron job created, no message sent anywhere.

## 1. What the previous review found, verified on this branch
- `src/api/live/liveAdapter.ts` `reports.list` = the PENDING queue, pages of 50, at most 4 pages (200 rows).
- `src/pages/dashboard/tabs/Charts.tsx` `WeekChart` and `KindDonut` counted from that list (+ fixed DEMO_WEEK / DEMO_KINDS
  numbers for the example). So in live the week chart showed only pending reports of the newest 200, and "approved" was always 0.
- `People.tsx` CSV export = the participants list (live: 10 pages x 100 = at most 1,000 participants).
Fixed: both charts now read `useAnalytics(c)` (one shared read per campaign): R58 `ops-analytics` (server aggregate) when
accepted, else the existing server aggregate `admin-campaign-analytics` (marked partial), demo = the full local store.
The People CSV pages every participant from the server (`ops-participants`, 500 a page) and falls back to the old list only
when the server has no R58. `tests/ops.test.tsx` "overview charts read the analytics aggregate" and "live ops adapter" prove
the queue is never read for numbers.

## 2. Server candidate R58 (`backend/unified/supabase/candidates/r58_automations_analytics_candidate.sql`)
Redefines NO existing function (drift guard = presence/absence of objects). New: 7 tables (RLS on, no API-role grants),
1 index on submissions, 4 AFTER triggers, 30 `gm_r58_*` functions (service_role only; internal ones not even that).

### pg17 test (`backend/unified/tests/r58_automations_analytics_pg17.sql`, BEGIN ... ROLLBACK)
```
$ psql ... -d r58t -At -f tests/r58_automations_analytics_pg17.sql
R58_DB_QA_PASS
```
Covers: totals / by-day / by-hour / tasks / groups / retention / goal / trend == direct SQL counts; the Jerusalem midnight
boundary (23:59:59 local = day D, 00:00:00 local = D+1); guide sees only their group in every section and cannot widen it
with group_id; stranger and guide refused; rule validation (bonus only per participant, no links, no send action, past time);
manager limits (no bonus rules); joined/task/level -> bonus through `gm_adjust_score` (audit `score.corrected`), exactly
once (second tick, re-process = noop, duplicate key = unique_violation); level also from manual adjustments; box stub =
skipped BOX_MODULE_ABSENT; end-of-campaign item moves when the run is extended; weekly rule at 21:00 Jerusalem and its
next occurrence; double hour through R49, a second one at the same time = skipped CONFLICT (never retried), and a report
on the daily-challenge task inside the double hour is x2 once (amount 6, base 3), not x4; WhatsApp draft filled, `{קישור}`
left for the device; special event exactly once per request id (banner through `gm_set_campaign_story`, one audit);
goal watch fires once and finishes; ranking-change watch fires on a real overtake; injected outage -> failed, retried,
final after 3 attempts, visible to the platform operator with SQLSTATE/message, owner sees the code only;
pause cancels due items; archive hides; DST-safe weekly times; org overview totals == analytics totals; shared goal;
foreign campaign refused in a goal; transfer: free campaign refused, wrong confirmation refused, stranger refused, wrong
e-mail refused, accept moves ownership, 3 audit rows, second accept refused; no anon/authenticated grants; no net/http.

### Full pg17 suite on a template with R3..R58
```
$ PGSOCK=/tmp/pg16-ops PGPORT=54353 backend/unified/tools/w1b_r55/run_pg17_all.sh
 FAIL tests/r35_creation_idempotency_pg17.sql (own) :: ... ERROR:  column "active" does not exist
 PASS tests/r55_scale_locks_indexes_pg17.sql (own) :: R55_DB_QA_PASS
 PASS tests/r58_automations_analytics_pg17.sql (own) :: R58_DB_QA_PASS
 TOTAL pass=32 fail=1 (campaigns left in the last copy after rollback: 0)
```
r35 is the known preflight refusal (local stub `cron.job` has no `active`; documented in FINAL_ACCEPTANCE §D11), unchanged by R58.

### Two ticks at the same time (`backend/unified/tools/r58/concurrent_ticks.sh`)
```
queued: 120
tick session 1: 50 done
tick session 2: 70 done
items done=120 due=0 other=0
runs=120 distinct items run=120 failed=0
bonus rows=120 profiles with more than one bonus=0
R58_CONCURRENT_TICKS_PASS
```
Both sessions worked in parallel (SKIP LOCKED), every item ran exactly once.

### EXPLAIN / flat cost (`backend/unified/tools/r58/explain.sh`, seed `seed_r58.sql`, full output `p2_ops/r58_explain_10_50_100.txt`)
Campaign 1 (120 participants, 478 reports) measured with 10, 50 and 100 campaigns on the platform:
```
== platform: 10 campaigns, 1200 participants, 4780 reports, 3340 ledger rows
avg ms over 20 calls: gm_r58_analytics=5.72 gm_r58_participants(page 50)=7.18 gm_r58_org_overview=2.05
== platform: 50 campaigns, 6000 participants, 23900 reports, 16700 ledger rows
avg ms over 20 calls: gm_r58_analytics=10.43 gm_r58_participants(page 50)=7.41 gm_r58_org_overview=2.16
== platform: 100 campaigns, 12000 participants, 47800 reports, 33400 ledger rows
avg ms over 20 calls: gm_r58_analytics=10.35 gm_r58_participants(page 50)=7.47 gm_r58_org_overview=1.90
  ->  Index Only Scan using gm_r58_submissions_run_stats_idx on submissions s (actual rows=478 loops=1)
              ->  Bitmap Index Scan on idx_profiles_campaign (actual rows=120 loops=1)
              ->  Bitmap Index Scan on score_ledger_run_id_group_id_idx (actual rows=334 loops=1)
                    ->  Bitmap Index Scan on gm_participations_recent_idx (actual rows=120 loops=1)
```
Same plans and row counts at every platform size (run/campaign-scoped index scans; the reports pass is index-only).
50 -> 100 campaigns: flat. The 10 -> 50 step is planner/cache warm-up on tiny tables, not per-row work (identical plans).
Breakdown at 50 campaigns (auto_explain): one-pass statement 2.8-3.6 ms, trend 1.1-1.3 ms, impact 0.7 ms, totals 1.3 ms.

### Write-path cost of the new index + inline triggers (no rules defined)
Seeding 20 campaigns x 120 participants (enroll + ~4.4 submits + approvals each), same template, with and without R58's
index and triggers: `off 9.84 s / on 10.93 s` (round 1), `off 10.36 s / on 10.00 s` (round 2): within noise.

## 3. Edge (`_shared/ops-routes.mjs`, registered in `campaign-api/index.ts` with an import + 3 lines)
```
$ cd backend/unified && node --test tests/*.test.mjs
# pass 584
# fail 0
```
New `tests/r58-ops.test.mjs` (11): candidate guard/transaction/no grants/no cron/no network/no redefinition; points only
via gm_adjust_score and R49; guide pinned to group; every route validates before the RPC; verified user id only;
MODULE_LOCKED when R58 is absent; transfer token returned once, only its sha256 reaches the DB; platform failures need
operator + aal2; campaign-api integration through the real index.ts (401 without a session).

## 4. Web app
```
$ npx tsc -b                      (clean)
$ npm test                        Test Files 31 passed (31) / Tests 262 passed (262)
$ npm run build / build:public / build:staging    built; OK: no Polin / Bingo font file
$ python3 backend/operations/r34_verify_release.py   FAIL: CANDIDATE_SET_OR_ORDER   (expected: R58 is not in the release plan yet)
```
New `tests/ops.test.tsx` (18): aggregates over 900 reports (not 200), Jerusalem day/hour boundary winter and summer,
guide scope, paging, recommendations, CSV BOM/quoting/formula protection, rule matrix, live adapter (accepted / server
without R58 = partial legacy aggregate / not accepted = no automations, no org), routed gating, overview chart from the
aggregate with an empty pending list, insights tab (KPIs, table view of a chart, pager), automations editor end to end in
the demo (special event -> WhatsApp draft with the link filled; `fetch` never called), live campaign without the center
shows "not connected" and no controls, axe (wcag2a/aa/21aa/22aa) no serious/critical issue on the data view and the editor.
Not done: no real-browser check at 360/414/1440 px (no browser in this environment).
