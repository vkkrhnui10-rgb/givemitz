# R68: auth.users access from service_role paths (worker r68, 2026-12-12). Local only, nothing applied anywhere.

Trigger: staging run of R56–R67 tests (`staging_r56_r67_2026-12-12.md`): r57, r60 'customers' and p2_review_round1 fail with
`42501 permission denied for table users`; r66 fixture fails on Supabase (`auth.oauth_consents.id` has no default).

## Survey (fresh PG16 build, 46 baselines + R3…R67; public fingerprint `330 664618906aea59d5a0a4ace8e25bf5bf` = staging)
`pg_proc` where prosrc references auth.users / sessions / oauth_* / identities / refresh_tokens / mfa_* (no views or policies reference auth tables):

| function | security | verdict |
|---|---|---|
| gm_create_campaign_idempotent(uuid,uuid,jsonb) (R35) | INVOKER, granted service_role | **broken on Supabase**: campaign-api `create-campaign` calls it with the service-role client |
| gm_r57_template_save(...) (R57) (+ gm_r57_template_from_campaign through it) | INVOKER | **broken** (staging r57/p2_review_round1 FAIL) |
| gm_r60_admin(uuid,text,jsonb) 'customers' / 'customer' (R60) | INVOKER | **broken** (staging r60 FAIL) |
| gm_create_campaign, gm_s42_verified_email, gm_internal.mcp_session_ok, gm_r63_on_invite_consumed | DEFINER (postgres) | fine (r63 and r66 PASS on staging) |

R35 verdict: broken in production too. The staging e2e flow (e2e_flow_staging_pg17) never calls it: it creates the campaign with
`gm_create_campaign_s39` (no auth.users read), and r35's own test never ran anywhere (preflight, D11). Reproduced locally without R68
under the new grants: `SELECT gm_create_campaign_idempotent(...)` as service_role -> `ERROR: permission denied for table users`,
context `... OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_owner)`.

## Fix: candidates/r68_auth_users_access_candidate.sql
Helpers `gm_r68_auth_user_exists(uuid)` / `gm_r68_auth_user_email(uuid)`: SQL, STABLE, SECURITY DEFINER, search_path='', EXECUTE
service_role only. The 3 functions CREATE OR REPLACE with identical signatures, still INVOKER, ACL kept. Drift guard = R67 md5s.
Proof that only the auth reads changed: substituting the old reads back into the installed R68 definitions gives exactly the guard
md5s (0dd56243…, 1185f7be…, a76bc4e2…). Post-R68 public fingerprint: `332 4b0d3a97075346ae9d1b0776855ef380`.
No GRANT on auth.users anywhere.

## Harness (tools/local_pg16_harness.sh)
Removed `grant all on all tables in schema auth to service_role`; added `revoke all on all tables in schema auth from anon,
authenticated, service_role`; `auth.oauth_consents.id` no longer has a default (as on Supabase). r66 fixture now inserts
`id=gen_random_uuid()` (assertions unchanged); the old fixture form fails here with `null value in column "id"`.

## Proof (cluster /tmp/pg16-r68, port 54395, stopped afterwards)
Without R68 (file moved out, harness rebuilt), `run_pg17_all.sh`:
```
 FAIL tests/p2_review_round1_pg17.sql (own) :: psql:tests/p2_review_round1_pg17.sql:137: ERROR:  permission denied for table users
 FAIL tests/r35_creation_idempotency_pg17.sql (own) :: psql:tests/r35_creation_idempotency_pg17.sql:7: ERROR:  column "active" does not exist
 FAIL tests/r57_templates_duplication_pg17.sql (own) :: psql:tests/r57_templates_duplication_pg17.sql:176: ERROR:  permission denied for table users
 FAIL tests/r60_commerce_admin_pg17.sql (own) :: psql:tests/r60_commerce_admin_pg17.sql:202: ERROR:  permission denied for table users
 PASS tests/r66_mcp_tools_pg17.sql (own) :: R66_DB_QA_PASS
 FAIL tests/r68_auth_users_access_pg17.sql (own) :: psql:tests/r68_auth_users_access_pg17.sql:54: ERROR:  permission denied for table users
 TOTAL pass=41 fail=5 (campaigns left in the last copy after rollback: 0)
```
With R68:
```
 PASS tests/p2_review_round1_pg17.sql (own) :: P2_REVIEW_R1_CLEAN_PASS
 FAIL tests/r35_creation_idempotency_pg17.sql (own) :: psql:tests/r35_creation_idempotency_pg17.sql:7: ERROR:  column "active" does not exist
 PASS tests/r57_templates_duplication_pg17.sql (own) :: R57_DB_QA_PASS
 PASS tests/r60_commerce_admin_pg17.sql (own) ::   R60_DB_QA_PASS
 PASS tests/r66_mcp_tools_pg17.sql (own) :: R66_DB_QA_PASS
 PASS tests/r68_auth_users_access_pg17.sql (own) :: R68_DB_QA_PASS
 TOTAL pass=45 fail=1 (campaigns left in the last copy after rollback: 0)
```
r35 body with only its preflight lines skipped (diagnostic, file unchanged), on gm_tpl with R68: `R35_CREATION_IDEMPOTENCY_PG17_PASS`.
tests/r68_auth_users_access_pg17.sql: as service_role, R35 create + replay + ghost owner refused, R57 save/replay/from-campaign + ghost
refused, R60 customers (masked email, search by email prefix) and customer card (full email); direct SELECT on auth.users and
auth.sessions as service_role still 42501; anon/authenticated cannot call the helpers.

## Other checks
`node --test tests/*.test.mjs` 688/688 · `python3 backend/operations/r34_verify_release.py` -> 41 ordered candidates · `npx tsc -b` exit 0.
Release plan: `unified/supabase/candidates/r68_auth_users_access_candidate.sql` sha256 `b1fc4a01ce1698709b08d1ff4e52f2758a0a1d18958fb02ef760c03841a4aa84`.
