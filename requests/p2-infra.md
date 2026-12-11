# requests/p2-infra.md — worker "infra" (track G), phase 2

Branch `claude/ws-infra` (base claude/integration @ 7949733). Nothing deployed, no cloud call, no secret.

## Release plan (integrator adds; I did not edit r34_release_plan.json)
```json
{"path": "unified/supabase/candidates/r62_abuse_limits_candidate.sql", "sha256": "2f8275c205b081c93ecf8dbaf1877d75c28ab1c463ab68b717aace2e2277daaa"}
```
and `ORDER=(…,60,62)` in `backend/operations/r34_verify_release.py` (…,60,61,62 if an R61 lands). Checked on a scratch copy:
`VERIFIED SOURCE ONLY: 46 baseline migrations, 35 ordered candidates, 3 manual operator files.` On the branch itself
`r34_verify_release.py` says `FAIL: CANDIDATE_SET_OR_ORDER` (expected: R62 is not listed yet).
R62 needs only S46; it redefines no function. Its one ALTER (`gm_r58_analytics … SET plan_cache_mode=force_custom_plan`)
changes that function's `pg_get_functiondef` md5: a later candidate that guards gm_r58_analytics must take the md5 after R62.

## Shared-file edits (all small, marked ws-infra)
- `backend/unified/supabase/functions/campaign-api/index.ts`: import of `_shared/abuse-guard.mjs`; module-level guard (typeof-guarded so the test harnesses keep working); one check after the body is parsed (participant/public routes); one check before the ops routes for `ops-transfer` accept/decline.
- `backend/unified/supabase/functions/commerce-api/core.mjs` (+ `index.ts`): optional `guard` dependency; coupon-apply / service-request checked after sign-in.
- `backend/unified/supabase/functions/campaign-proof/index.ts`: guard before the upload's first DB/storage call.
- `src/api/contracts.ts`: appended `// ---- ws-infra ----` block (`RateLimitedError`, `retryAfterSeconds`).
- `src/api/live/liveAdapter.ts`: 429 → RateLimitedError in join/restore; `run('read')` uses `withReadRetry`; optional `readRetryDelays` dep.
- `src/api/live/{modules,boxes,participantKit,commerce}.ts`: 429 → RateLimitedError (one line each + import).
- `src/api/demoAdapter.ts`: `studio` and `generator` through `lazyApi` (demo only, same API). `src/api/boxes.ts`: demo store lazy.
- `src/App.tsx`: `<RouteBoundary>` around the routes. `src/pages/dashboard/DashboardPage.tsx`: 5 tabs lazy + Suspense.
- `src/lib/errors.ts`: RateLimitedError branch + `rateLimitedText`.
- `vite.config.ts`: `HEADERS` placeholder + `securityHeaders()` plugin (after marketingPages); `package.json`: header check in the 3 build scripts.
- Fixes in other workers' screens (a11y / recovery): `pages/dashboard/tabs/{Features,Settings}.tsx`, `pages/start/StartPage.tsx`, `pages/generator/GeneratorPage.tsx`, `features/ops/{ReportView.tsx,ops.css}`, `features/participant/participant.css`.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Abuse limits (per IP + per credential) | `_shared/abuse-guard.mjs`, 3 Edge fns | R62 | Hebrew 429 text with the wait | memory always; DB when R62 applied + secret present | r62 pg17, r62 node (10), infra-rate-limit (4) | R62 not applied; Edge not deployed | real-IP header on Supabase Edge to confirm | p2_infra_abuse_limits.md | 882f1d3, d32b18f |
| CSP + security headers | `scripts/security-headers.ts`, vite plugin, checker | — | — | `_headers` (Cloudflare Pages) | infra-security-headers (6) + every build | artifact host ignores `_headers` | real-browser pass | p2_infra_csp_headers.md | c322f93 |
| Network recovery | `live/retry.ts`, `RouteBoundary.tsx`, fixes | — | error screens, switch rollback | live + demo | infra-network-recovery (6) | — | — | p2_infra_network_recovery.md | ada6bbf |
| Performance | `lazyApi.ts`, lazy tabs, R62 ALTER, `screens_p2.sh`, `bundle-report.mjs` | R62 | — | — | full vitest, screens tool | — | Lighthouse in a browser | p2_infra_performance.md | d32b18f + last |
| Backup / restore | `tools/p2_infra/campaign_backup.py`, `backup_roundtrip.sh`, `docs/BACKUP_RESTORE_HE.md` | — | — | owner's machine | backup_roundtrip (PASS) | — | owner runs it | p2_infra_backup_restore.md | d32b18f |
| A11y sweep phase 2 | fixes + `scripts/check-contrast.mjs` | — | 4 fixes | — | infra-a11y-phase2 (20) | — | screen reader / 320 px visual | p2_infra_a11y.md | last |

## Owner settings (exact)
- Nothing new is required. Optional Edge secret `GIVEMITZ_RATE_LIMIT_SECRET` (≥32 random chars) to separate rate-limit keys from the recovery secret; without it the guard uses `GIVEMITZ_RECOVERY_DERIVATION_SECRET` under its own domain string.
- Optional Edge env: `GIVEMITZ_R62_RATE_LIMIT=off` (kill switch) or `memory`; `GIVEMITZ_CLIENT_IP_HEADER` if Supabase does not send `cf-connecting-ip`/`x-real-ip`.
- Tuning without deploy: `UPDATE gm_r62_rate_rules SET capacity=…, refill_per_min=… WHERE route=… AND kind=…` or `enabled=false`; watch `SELECT gm_r62_rate_stats()`.
- Turnstile (unchanged): build var `VITE_GM_TURNSTILE_SITE_KEY`, Edge secret `GIVEMITZ_TURNSTILE_SECRET`, the app hostnames in the Turnstile widget.
- Hosting: deploy `dist`/`dist-staging` on Cloudflare Pages so `_headers` applies; HSTS includeSubDomains/preload is a zone decision; optional WAF rate rule on `/functions/v1/*`.
- Backups: `docs/BACKUP_RESTORE_HE.md` (weekly pg_dump + per-campaign JSON).

## Open questions for the owner
1. Rate limits per network: 120 joins / minute burst, 60/min sustained (a whole school joining at once from one address is fine; a larger assembly may need a higher number). OK?
2. Is a 6-month HSTS on the app domain acceptable now (no includeSubDomains)?
