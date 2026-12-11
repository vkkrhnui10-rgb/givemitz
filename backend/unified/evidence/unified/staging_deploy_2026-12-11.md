# Staging deploy, 2026-12-11 (givemitz-staging, npzqmbtnmmdonupjpvlz only)

Branch claude/integration, HEAD 845ff30. Times are UTC. No other project was touched. No secrets, env vars or project settings were changed. Nothing was merged or committed.

## 1. Preflight (01:49:09)

- PG 17.12. auth.users 0, campaigns 0. 71 migrations; last was 20261210221731 r51_late_paid_activation_candidate.
- Guard md5 values (all as the candidates expect):
  - snapshot_v2 b23c9b7b0f7dc09a4ba38ea8282746de
  - r28_archive 6ba4e975548140f2d6bc5eeb03151483
  - r28_read 13ee37de62a3a1904f32084e9185c997
  - admin_record 8c7067ed878b033c1101be23b01e2c22
  - mission_catalog 66a67a5b616777a76fe33e03691fd68f
  - mission_schedule b8c4112da3f06343d20f5ca845b8f71a
  - r33_bonus 8220cbb4d04eadf7c3f897193cc5bc5f
  - approve a20ca0455d99e7ae37fa1d4bdfdb6901
  - reject b9678531c571ceae77a785e051c38662
  - set_modules 978e090d4de51b2bcf47a38879147449
  - approve_batch 862b74ec1cf10b733044cfd8ba87608f
  - team_dashboard c927db4f95410615f555ef2cf85c111c
  - snapshot_v1 5af6f2ed74af1408958efa62cb7bbbb5
- R28 check constraint was in the schema=2 form. r30, r33, r48 and r39 were present. R54 objects were absent.

## 2. Candidates

| File | sha256 (= r34_release_plan.json) | Result |
|---|---|---|
| r52_snapshot_proof_type_candidate.sql | 7989a1b1f4dad61cb4d957800e5ed3f71c7b31e70b683ac9131657c3b7e5a6b8 | APPLIED as 20261211015005. snapshot_v2 is now e26ec0aaae9bba76fe41e87852779151 (as expected). |
| r53_studio_history_schema1_candidate.sql | 98d5774159b1f1cac163eb82b5621c4e42f37f2b6ad4ca7aed725728b7884592 | NOT APPLIED. apply_migration timed out after 240 s: the Supabase server asked the user a question that got no answer, probably the confirmation for `ALTER TABLE ... DROP CONSTRAINT`. Checked again at 01:55:07: no change (72 migrations, r28 md5s unchanged, old constraint gm_r28_studio_history_document_check present). Not retried. |
| r54_game_modules_candidate.sql | 9fa3e4e1ce5fbae61d2d94a73f2cab57dea195f7f1908399739a6160a9be4c48 | NOT APPLIED (depends on R53). |
| r55_scale_locks_indexes_candidate.sql | d7de9d2ab966806cf8e6d5a407818f340a0794711286dc8e08b06200f7ffec88 | NOT APPLIED (depends on R53). |

Migrations now: 72, last 20261211015005 r52_snapshot_proof_type_candidate (list_migrations at about 02:23).

## 3. Edge functions (all verify_jwt=false; deployed only after vitest 209/209, node --test 569/569 and r34_verify_release "29 ordered candidates" passed)

Each deployment was read back with get_edge_function. The copies are in /home/claude/deployed-after/<slug>/.

| Slug | Version | File | sha256 branch | sha256 read-back | |
|---|---|---|---|---|---|
| studio-editor | v3→v4 | index.ts | 1cabcbcb… | 1cabcbcb… | MATCH |
| snapshot-publisher | v15→v16 | index.ts | e705698b… | e705698b… | MATCH |
| campaign-media | v2→v3 (entry campaign-media/index.ts) | campaign-media/index.ts | e3fe16ec… | same | MATCH |
| | | campaign-media/core.mjs | 005d6e63… | same | MATCH |
| | | campaign-proof/core.mjs | a1609e3c… | same | MATCH |
| campaign-api | v26→v27 | campaign-api/index.ts | ce85c323… | same | MATCH |
| | | _shared/final-ticket-wallet.mjs | e90866f1… | same | MATCH |
| | | _shared/reward-shop.mjs | 5eb1c18c… | same | MATCH |
| campaign-workspace | v7→v8→v9 (entry campaign-workspace/index.ts, 10 files) | 9 files | | | MATCH |
| | | campaign-workspace/messages.mjs | c9f9a2b12c937669139d7232860ae664dead68cb720ec2c4ae41f56a97ddb1b3 | 513d97e136c29b1c659b57fd3c3507c68b72aac5c007dc5b098222699a764cc5 | MISMATCH (twice) |

- **messages.mjs mismatch.** In the safeText regex, the escapes `‪-‮⁦-⁩` arrive on the server as the literal bidi characters U+202A, U+202E, U+2066 and U+2069. This happened on both deploys, even when sent double-escaped, so the transport probably converts them. Inside a regex character class the meaning is the same, but the bytes differ. Proposed fix in the repo: build the class with `new RegExp(...)` from `String.fromCharCode(0x202a, …)`, so the source has no `\u202x` escapes and no literal bidi characters. Then redeploy.
- **Not redeployed** (already identical to the branch): grow-make-billing v5, givemitz-mcp v2.
- **Not deployed (pending):** campaign-proof, campaign-seo.
- **Deploying ahead of R53–R55 is fail-closed.** The R54 routes in campaign-api return MODULE_LOCKED on PGRST202. snapshot-publisher sends R52/R54 keys only when the SQL returns them. The studio-editor history route sits behind the GIVEMITZ_R28_STUDIO_HISTORY_ENABLED flag.

## 4. Tests on staging (each in BEGIN…ROLLBACK)

| Test | Result | users/campaigns after |
|---|---|---|
| r52_snapshot_proof_type | PASS | 0/0 |
| private_proof | PASS | 0/0 |
| e2e_flow_staging | FAIL at the studio history step: 42501 "Document unavailable" in gm_r28_studio_history_read (schema-1 history needs R53). Every earlier step passed. | 0/0 |
| r28_history | PASS | 0/0 |
| r31_reward_shop | PASS | 0/0 |
| r48_personal_goal | PASS | 0/0 |
| r50_paid_activation_window | PASS | 0/0 |
| r51_late_paid_activation | PASS | 0/0 |
| s41_integrated (includes: no gm_* function EXECUTE-able by anon/authenticated) | PASS | 0/0 |
| r49_double_hour_staging | NOT RUN. execute_sql timed out after 240 s: the server asked the user a question that got no answer (probably the confirmation for the UPDATE fixture inside the rolled-back transaction). It was not retried. | not verified after this call |
| r53_studio_history_schema1 | NOT RUN (candidate not applied; it would fail) | — |
| r54_modules | NOT RUN (candidate not applied) | — |
| r55_scale_locks_indexes | NOT RUN (candidate not applied) | — |

## 5. Final state

- Migrations: 72. Last: 20261211015005 r52_snapshot_proof_type_candidate.
- Last count read through SQL, after s41: auth.users 0, campaigns 0.
- Not verified: the final counts of payment_orders, gm_platform_operators and audit_events, and the counts after the r49 call. execute_sql was blocked after that call. Every test ran inside BEGIN…ROLLBACK.

## For the morning

1. Answer or approve the Supabase confirmation, then apply R53, R54 and R55 in that order, with guards. Then run e2e_flow_staging, r49, r53, r54 and r55.
2. Run the final counts query: users, campaigns, payment_orders, gm_platform_operators, audit_events.
3. Fix the `\u202x` escapes in campaign-workspace/messages.mjs, redeploy, and verify the sha256.
4. Deploy campaign-proof and campaign-seo (new functions) when approved.
