-- W5 PROTOTYPE for the throwaway load DB only (tools/w5_load/bench_sequence.sh). NOT a candidate, never apply to staging.
-- The real change is requested from worker 1 in requests/ws-perf.md (new candidate with drift guard).
create index if not exists w5_score_profile on public.score_ledger(profile_id);
