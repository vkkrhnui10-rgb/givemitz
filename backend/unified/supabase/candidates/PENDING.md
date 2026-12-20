# Candidates waiting for the owner's "כן"

**Applied to staging (`npzqmbtnmmdonupjpvlz`) on 2026-12-15 after Hillel's "כן", in this order: R72, R76, R73, R74, R75.**
Checked after: 46 functions, none executable by anon/authenticated; 11 tables, all with RLS; realtime policies gm_r72_quiz_listen,
gm_r76_reactions_send, gm_r76_reactions_listen; R75 did not add an index (R29's gm_r29_claim_day covers it). Advisors: no new
security warning. Performance: the 3 realtime policies call auth.jwt() per row (auth_rls_initplan) and a few FKs have no index:
next candidate (R77) wraps them in (select auth.jwt()) and indexes the profile FKs. Not applied yet: production, R44, R70, R71.
`campaign-api` NOT deployed yet (needs its own "כן"). It now also carries the R73/R74/R75 routes (`_shared/campaign-extras.mjs`;
unit + real-SQL integration tests). Front end: add `extras` (and `quiz-live`) to `VITE_GM_ACCEPTED` only after that deploy.

Apply each on a disposable database first, then staging, one at a time. Never edit an applied migration.

| File | What | Needs | Tested |
|---|---|---|---|
| `r44_campaign_search_candidate.sql` | "show in Google" + choose the address | `campaign-seo` Edge function | see backend/unified/docs/R44_SEO_HE.md |
| `r70_box_draw_candidate.sql` | boxes: one prize by odds + raffle tickets | R56 | unit tests only (not on a database) |
| `r71_daily_catch_candidate.sql` | daily catch: first to tap a button / cut a fruit wins a box | R56 | not on a database |
| `r72_live_quiz_candidate.sql` | GiveMitz Live quizzes | core migrations only (incl. `gm_score_adjustments`, `gm_campaign_staff`) | **local Postgres 16 with all 45 migrations: applies cleanly, drift guard works, 21 integration checks + load runs** (`backend/unified/tests/integration/`) |
| `r73_tehillim_candidate.sql` | מבצע תהילים: a free chapter per person (no two people get the same one), read on the site or in a book with approval, whole books counted once | core only | **local Postgres 16: logic checks, 40 people claiming at the same moment got 40 different chapters, two people finishing a book at the same moment counted it once** (`candidates/tests/r73_r76_test.sql`) |
| `r74_daily_wheel_candidate.sql` | daily wheel: one spin per person per day, the server picks the slice, points through the one score engine | core + S34 | **local Postgres 16: second spin returns the same result and pays nothing, bad slices refused** |
| `r75_raffle_tickets_view_candidate.sql` | "you have X tickets, Y% chance" + the owner's table of everyone's tickets (read only) | S26 | **local Postgres 16** |
| `r76_live_quiz_extras_candidate.sql` | live quiz: Space reveals answers one at a time, host sound effects, emoji reactions topic (nothing stored) | R72 exactly (pinned by hash) | **local Postgres 16: 21 integration checks pass with and without R76; drift guard refuses a second run** |
| `r77_realtime_initplan_fk_candidate.sql` | performance only: the 3 quiz Realtime policies evaluate auth.jwt() once per statement instead of per row; 5 indexes for profile/run foreign keys of R72-R74 | R72, R73, R74, R76 | **local Postgres 16: applies, guard refuses a second run; same access as before (player cannot listen to reactions, screen cannot send, other run sees nothing)** |
| `r78_flexible_raffle_tickets_candidate.sql` | flexible raffle tickets: manager grants 1..100 tickets with a reason (append-only ledger, audited, idempotent, 1000 per person cap); tickets from any task (existing per-task setting) + daily + manager grants in the same final pool; participant and manager views by source | R37, R75 | **local Postgres 16, all candidates through R77 + R78: tests/r78_test.sql PASS** Applied on staging 2026-12-19 (MCP, BEGIN/COMMIT stripped). |
| `r79_raffle_review_candidate.sql` | one read of a campaign's raffle approval state (rules text + hash, R27 approval, R29 daily plan, R36 final plan, status, private progress) for the owner and for an active operator; service role only; read-only. campaign-workspace `raffle-review` and `control-raffle-review` (behind GIVEMITZ_ENABLE_RAFFLE_DRAWS), client token `raffle-draws`. | R27, R29, R36 | tests/r79_test.sql on local Postgres 16 after the full chain: PASS (also runs the real approvals end to end with the rules the dashboard writes, and the R37 FINAL_ENTRIES gate). **Applied on staging 2026-12-20** (MCP, BEGIN/COMMIT stripped): function present, service_role only, a real read on both staging campaigns OK. |
| `r80_staff_ticket_grants_candidate.sql` | **security fix + staff tickets.** gm_r78_grant accepted any active staff (guides, read-only viewers); now owner or co-manager only. New: owner switch (off by default) letting guides/teachers give 1..5 tickets to their own group, max 5 a day per student per giver, 30 a day per giver (campaign time zone), R78 1000 cap kept; teacher with bonus off excluded; same append-only ledger + audit. Routes admin-tickets-staff-state/-set, staff-tickets, staff-tickets-grant (campaign-api). **Apply before deploying campaign-api with the R78 grant route.** | R78, S43, R63 | tests/r80_test.sql on local Postgres 16 after the full chain: PASS (R78 and R79 tests re-run: PASS). **Applied on staging 2026-12-20** (MCP, BEGIN/COMMIT stripped): 6 functions, settings table, gm_r78_grant now checks owner/co-manager, no client-role access, no grants existed before the fix. |
| `r81_team_dashboard_run_candidate.sql` | **team dashboard returns run_id.** gm_s45_team_dashboard adds one key, `run_id` (the latest run its counts already use), so a guide/teacher screen can call run-scoped routes such as R80 staff-tickets. Additive, same scope check, guard = exact R55 body hash. | R55, S45 | tests/r81_test.sql on local Postgres 16 after the full chain: PASS (R80 re-run: PASS); a second apply is refused by the guard. **Applied on staging 2026-12-20** (MCP, BEGIN/COMMIT stripped): new key present, client roles still cannot execute, the owner view returns a run id. |

After R72: deploy `campaign-api`, add `quiz-live` to `VITE_GM_ACCEPTED`. Optional secrets in docs/LIVE_QUIZ.md §7.
R76 order: R72 first, then R76, then deploy `campaign-api` (the edge code works before R76 too: Space then opens the question at once and sound effects answer NOT_SUPPORTED).
R73/R74/R75 routes and the live client are built (live screens for tehillim and the wheel; tickets client ready).

## Snapshot scheduler on staging (2026-12-15)
No pg_cron: the R17 installer refuses because `net` (owned by supabase_admin) is granted to anon/authenticated and postgres cannot revoke it.
Instead a free Cloudflare Worker `givemitz-snapshot-clock` (Cron `* * * * *`, secret `JOB_SECRET`) POSTs to `snapshot-publisher` with header `x-givemitz-job-secret`.
The same secret lives in Supabase Edge secret `GIVEMITZ_SNAPSHOT_JOB_SECRET` (and Vault `givemitz_snapshot_job_secret`, unused by the Worker route). Verified: publisher answered 200, `snapshots-v2/mlchmt-hshbtym.json` exists, the public campaign page loads.
Not done: production. Nothing weakened; the R17 guard is untouched.
