# W5: Supabase advisors on staging (read only), 10.12.2026

Project `npzqmbtnmmdonupjpvlz` (givemitz-staging). The only calls made: `get_advisors` type `security` and type `performance`, observed_at 2026-12-10T23:26:59Z. Nothing was written to staging. Staging holds no data (earlier read: 0 users, 0 campaigns), so every "unused index" result below says nothing about real use.

## Security: 1 lint, INFO only (no WARN, no ERROR)

| Lint | Level | Count | Assessment |
|---|---|---|---|
| `rls_enabled_no_policy` (0008) | INFO | 55 tables | **Expected, by design.** Every public table has RLS on and no policy, so `anon` and `authenticated` can read or write nothing directly. All access goes through Edge Functions with the service role and `gm_*` RPCs that check the owner or the participant credential themselves. 55 = the 54 tables of the earlier acceptance read + `gm_personal_goals` (R48). |

Cross-check, local PG16 copy of the same schema (46 migrations + R3..R51, Supabase default privileges emulated by `tools/local_pg16_base.sql`, see `w5_load_and_explain.md`):
- `anon` / `authenticated` EXECUTE on public functions: **0 of 165**. Table grants to them: **0**. Tables without RLS: **0**.
- All 165 public functions pin `search_path` (48 are SECURITY DEFINER, 0 of them without a pinned path). This is why the `function_search_path_mutable` lint does not appear.
- `service_role` can execute every `gm_*` function except 3 trigger guards (`gm_r36_guard_*`), which nobody should call directly.
- Static: no `GRANT ... TO anon|authenticated|public` in any migration or candidate; 41+ explicit `REVOKE ALL ... FROM PUBLIC,anon,authenticated`.

Not run (not in the read-only scope): the `health` advisor type, Auth settings (leaked password protection, OTP expiry, MFA). Those are dashboard settings for the owner.

## Performance: 2 lints, INFO only

| Lint | Level | Count | Assessment |
|---|---|---|---|
| `unindexed_foreign_keys` (0001) | INFO | 73 | **Mostly expected.** About 30 are audit/actor columns (`updated_by`, `approved_by`, `requested_by`, `decided_by`, `actor_id`) pointing at `auth.users`. They matter only when a user row is deleted (Postgres then scans the child table). Rare, and done by the platform, not per request. The ledger FKs (`score_ledger`/`impact_ledger`/`reward_ledger` → `participant_profiles`, `campaigns`, composite provenance) matter only on DELETE of a profile or a campaign. No code path deletes those rows (profiles are archived, campaigns cancelled; the only DELETE found is of draft `missions`). **No action needed now.** If account deletion (GDPR erase) is added later, add `(profile_id)` indexes on the three ledgers first. |
| `unused_index` (0005) | INFO | 15 | **Not meaningful on an empty project.** In the local load run several of these are used on hot paths: `idx_submissions_pending`, `gm_submissions_recurrence_active_idx`, `gm_submissions_mission_profile_day`, `idx_profiles_campaign` (seen in the EXPLAIN plans in `w5_load_and_explain.md`). Others serve tiny tables now and need to be there when there are many campaigns (`idx_campaigns_org`, `idx_missions_campaign`, `idx_runs_campaign`). **Keep all.** Re-check after a few weeks of real traffic. |

Fix proposals from the load test (new indexes / query rewrites) are in `w5_load_and_explain.md` and `requests/ws-perf.md`. None of them came from an advisor.
