# Candidates waiting for the owner's "כן" (none of these is applied anywhere real)

Apply each on a disposable database first, then staging, one at a time. Never edit an applied migration.

| File | What | Needs | Tested |
|---|---|---|---|
| `r44_campaign_search_candidate.sql` | "show in Google" + choose the address | `campaign-seo` Edge function | see backend/unified/docs/R44_SEO_HE.md |
| `r70_box_draw_candidate.sql` | boxes: one prize by odds + raffle tickets | R56 | unit tests only (not on a database) |
| `r71_daily_catch_candidate.sql` | daily catch: first to tap a button / cut a fruit wins a box | R56 | not on a database |
| `r72_live_quiz_candidate.sql` | GiveMitz Live quizzes | core migrations only (incl. `gm_score_adjustments`, `gm_campaign_staff`) | **local Postgres 16 with all 45 migrations: applies cleanly, drift guard works, 21 integration checks + load runs** (`backend/unified/tests/integration/`) |

After R72: deploy `campaign-api`, add `quiz-live` to `VITE_GM_ACCEPTED`. Optional secrets in docs/LIVE_QUIZ.md §7.
