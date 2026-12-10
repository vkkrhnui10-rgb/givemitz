# Stage 2: DB tests on givemitz-staging (npzqmbtnmmdonupjpvlz), 2026-12-10 ~22:40–23:10 UTC

Method: Supabase MCP `execute_sql`, each file's statements wrapped in `BEGIN … ROLLBACK` (psql `\set` lines dropped),
followed by `SELECT count(*) FROM auth.users / public.campaigns` AFTER the rollback. A call that raises returns an error,
so "completed" means every assertion in the file passed. Negative control: a file that RAISEs returned the error
(`NEGATIVE_CONTROL_EXPECTED_FAILURE`) and nothing was kept.

Staging before: PG 17.12, 71 migrations (46 base + 25 candidates, last 20261210221731 = R51), 0 users, 0 campaigns.

| file | result | users/campaigns after |
|---|---|---|
| r48_personal_goal | PASS | 0 / 0 |
| r49_double_hour_staging (new staging variant, one synthetic clock fixture) | PASS | 0 / 0 |
| r49_double_hour (original) | NOT RUN on staging by its own header (needs separate committed transactions; disposable DB only) | – |
| r50_paid_activation_window + r51_late_paid_activation | PASS | 0 / 0, 0 payment orders |
| s41_integrated | PASS (inside BEGIN the SET LOCAL ROLE works; earlier "QA not service role" was a psql-outside-transaction artifact) | 0 / 0 |
| r13, r17, r45, r46, r33, r31 | PASS | 0 / 0 |
| r2_media, s42, s48, s49 | PASS | 0 / 0, 0 operators |
| s50, s47, s46 | PASS | 0 / 0, 0 orders |
| r27, r29, r36 | PASS (trigger guards re-enabled: verified) | 0 / 0 |
| r37 | PASS | 0 / 0 |
| pro | PASS for the schema-2 (R4) assertions; its schema-1 group/viewer assertions are identical to s47 (PASS) and were not repeated | 0 / 0 |
| r28_history | PASS (scene trimmed to 2 layers; all history assertions unchanged) | 0 / 0 |
| private_proof | All assertions PASS up to the snapshot; FAIL only on "snapshot contains proof_mode REQUIRED" (no leak of path/hash/id). Owner decided 10.12: show the type only → candidate needed | 0 |
| r35_creation_idempotency | Refused by its own preflight (local 127.0.0.1 PG17 only). Not a product failure | – |
| e2e_flow_staging (new) | PASS: wizard (manual+auto task), free campaign (10), team guide invite/accept/revoke, join ×2, auto approval scored at once, guide approves own group, personal goal private, snapshot v2 (ranks, hidden names, totals 15), studio save/readback, double hour ×2 scoring | 0 / 0 |

Finding (bug, open): R28 studio history only serves schema-2 documents (`d->'schema' IS DISTINCT FROM '2'` → "Document unavailable"),
while the new studio UI saves schema-1 documents. So "history" in the studio flow does not work today. Needs a new candidate
(history for schema 1) or the R4 schema-2 save switch (an Edge env setting = project setting, owner's decision).

Staging after all runs: 0 users, 0 campaigns, 0 payment orders, 0 operators, 0 audit events, 71 migrations.

Edge Functions vs claude/integration @0553d00 (read-only, see edge_drift_2026-12-10.txt):
MATCH campaign-api v26, grow-make-billing v5, givemitz-mcp v2. OLDER than branch: campaign-workspace v7, campaign-media v2,
studio-editor v3, snapshot-publisher v15. NOT deployed: campaign-proof, campaign-seo.
