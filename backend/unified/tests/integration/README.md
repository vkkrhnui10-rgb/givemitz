# R72 integration and load checks (disposable Postgres only)

These scripts run the REAL campaign-api live-quiz routes (`_shared/live-quiz.mjs`) against the REAL R72 SQL.
Never point them at staging or production: they insert users, campaigns and participants.

1. A throwaway Postgres 16 with Supabase-like stubs (roles anon/authenticated/service_role, schemas auth/realtime/net/cron)
   and every file in `supabase/migrations/` applied in order, then `supabase/candidates/r72_live_quiz_candidate.sql`.
2. `npm i pg` in a scratch folder, then:
   - `node r72-live-quiz.pg.mjs` — 21 functional and security checks (version conflicts, idempotent taps, one answer per question,
     late answers, kick, void, pause, awards once, practice runs, realtime push per change, cross-campaign access).
   - `node r72-live-quiz.load.mjs 500 1` / `1000 1` / `300 3` — players join and answer at the same instant; prints p50/p95/p99.

Results of the last run (2026-12-14, 2-core sandbox, local socket, pool of 40; no network, no Edge runtime) are in docs/LIVE_QUIZ.md.
