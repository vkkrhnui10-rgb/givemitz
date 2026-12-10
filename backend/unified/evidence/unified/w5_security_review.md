# W5: security review of the Edge Functions, 10.12.2026

Branch `claude/ws-perf` (from `claude/integration` @5fc4a5c). Static read of every function under
`backend/unified/supabase/functions/` plus the SQL privilege state on a local PG16 copy (46 migrations + R3..R51).
Nothing was deployed and staging was not contacted except the read-only advisors call (`w5_advisors.md`).
No browser and no live HTTP test: findings come from code reading, unit tests and the local DB.

Severity: **High** = exploitable now or private data exposed; **Medium** = real risk or availability problem
under normal use; **Low** = hardening; **Info** = checked, no problem.

## Summary
- No High finding. No secret, service key or SQL text reaches a browser. No `gm_*` RPC is executable by
  `anon`/`authenticated` (0 of 165 functions, 0 table grants, RLS on every table).
- Public snapshot: field allowlist all the way down. The one change needed for tonight's owner decision
  (proof_mode) is done in `snapshot-publisher` (enum only), with a test.
- 2 Medium: concurrent approvals deadlock in SQL (availability, see `w5_load_and_explain.md`), and a legacy
  upload route in `campaign-api` that bypasses the image re-encode (photo metadata, e.g. GPS, stays public).
- Fixes for `campaign-api`/SQL are in `requests/ws-perf.md` as exact diffs (owned by worker 1).

## Findings

| # | Sev | Where (file:line) | Finding | Status |
|---|---|---|---|---|
| S1 | Medium | SQL `gm_approve_batch` / `gm_s42_review_allowed` / trigger `gm_stamp_ledger_group` | Each approval locks the participant row `FOR UPDATE`, in the order the client sent the ids. Two reviewers approving overlapping reports of one campaign deadlock; `gm_approve_batch` catches the deadlock per item and returns `RETRY`, each costing `deadlock_timeout` (1 s). Measured: 4 reviewers on one campaign, 20 reports each: **4.1–4.2 s per batch, 5 RETRY**; with one fixed lock order: **0.07–0.18 s, 0 RETRY**. | Request R-SQL-1 (worker 1, new candidate) |
| S2 | Medium | `campaign-api/index.ts:623-636` (`admin-media-upload-url`) | Second public upload path: signed upload of raw bytes into a public Supabase bucket. Bucket limits type/size (migration s41:591-592), but bytes are never re-encoded, so EXIF/GPS of a phone photo (often of minors) is published, and the bytes need not be an image. The app uses `campaign-media` (canonical PNG, metadata dropped). Also breaks "one path". | Request R-API-2: off unless `GIVEMITZ_LEGACY_STORAGE_UPLOAD_ENABLED=true` (test s38 line 39 must set it) |
| S3 | Low | `campaign-api/index.ts:185-189` | `content-length` is checked, but then `req.text()` buffers the whole body; a chunked request without `content-length` is read completely before the 16 KB check. All other functions stream with a cap. | Request R-API-1 (bounded reader) |
| S4 | Low | `campaign-api/index.ts:972-975`, `:964` | `approve-submission` sends any string (`safe(...,80)`) to SQL (DB rejects it, 400). Batch dedupe is case-sensitive. | Request R-API-4 |
| S5 | Low | `campaign-api/index.ts:450-459` | `participant-progress` returns the SQL jsonb verbatim. Every other participant route has a field allowlist; a future SQL field would reach the browser unreviewed. | Request R-API-3 (allowlist: score, entries, impact, approved, pending, goal_enabled, goal) |
| S6 | Low | `campaign-api/index.ts:854-870` | Deprecated `admin-pending-submissions` still live: direct service-role table read with aliases (owner only). Unused by the app (it uses `admin-submission-queue`). | Request R-API-5: off unless `GIVEMITZ_LEGACY_PENDING_READ_ENABLED=true` |
| S7 | Low | `campaign-api` participant routes, `recover-profile` (`:247`), `campaign-proof` upload | No per-IP rate limit at the edge. Origin allow-list is not authentication (non-browser clients can send any Origin). Secrets are 256-bit, so guessing is not feasible; the risk is DB load on the Free tier from a flood. DB-side limits exist for reports (50/15 min, 300/day per profile), proofs (20/day/profile, 1000/day/campaign), enrollment (Turnstile). `recover-profile` has none. | Open: Cloudflare rate-limit rule in front of `/functions/v1/*` (owner dashboard, see report) |
| S8 | Low | `campaign-api` `/c` SEO route → `campaign-seo/index.ts:11` (before fix) | Each `/c/<slug>` request (including random slugs, 404 `no-store`) made an outbound fetch of the SPA shell. | **Fixed** (W5): shell cached 5 min per isolate, 5 s timeout, `redirect:'error'`, 200 KB cap |
| S9 | Info | `campaign-api` `list-my-campaigns`, `get-admin-campaign`, `admin-get/set-modules`, `admin-mission-catalog`, `admin-campaign-analytics`, queue; `campaign-workspace` team-*, control-*, coach, owner-prices; `grow-make-billing` payment-status; `studio-editor` | Owner/staff-scoped routes pass SQL jsonb through without a field allowlist. Not public, and SQL checks ownership, but new SQL fields flow to the owner's browser unreviewed. | Accept for launch; add allowlists when touched |
| S10 | Info | `campaign-api/index.ts:134-145` | Authenticated `campaign-api` routes do not require a verified email (only `activate-free` does); `campaign-workspace`, `campaign-media`, `campaign-proof`, `studio-editor`, `grow-make-billing` do. Drafts before verification may be intended. | Open question for the owner (product) |
| S11 | Info | `campaign-workspace` team-update/team-invite/team-* cursors | Role, permissions, email and cursor values are passed to SQL unvalidated at the edge; SQL validates and errors map to 400 (`22023`/`22P02`). Body capped at 16 KB. | Accept |
| S12 | Info | static site | No CSP yet. W5 added `_headers` (nosniff, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, immutable `/assets/*`). A CSP needs a real-browser pass (Turnstile, Supabase, R2, two inline scripts that need hashes). | Recommendation |

## Checked and passing (with where)

**CORS.** `campaign-api:176-183,93-106`, `campaign-workspace:42-46`, `campaign-media:7-11`, `campaign-proof:7-13`,
`studio-editor:7-8`, `grow-make-billing:37-39,59`: exact match against `GIVEMITZ_ALLOWED_ORIGINS`, no wildcard,
`Vary: Origin`, no `Access-Control-Allow-Credentials` (bearer tokens, not cookies), disallowed origin gets 403
without CORS headers. `givemitz-mcp:12`: own allow-list, no CORS headers at all. `snapshot-publisher`: no browser
(secret header, constant-time compare `:75-80,210`). `grow-make-billing` `verified-payment` (`:46-47`): refuses any
request that carries an Origin, HMAC-SHA256 via `crypto.subtle.verify` (constant time), 300 s timestamp window,
replay is idempotent in SQL. `campaign-seo`: public GET, no CORS needed.

**JWT / auth.** Every authenticated route calls `auth.getUser` (server-side verification), then checks
`sub`, `role=authenticated`, `aud=authenticated`, `exp`, `client_id==null` (no OAuth tokens on first-party
routes), and `gm_s46_actor_allowed` (suspension): `campaign-api:131-145`, `campaign-workspace:48-51`,
`campaign-media/core.mjs:31`, `campaign-proof/core.mjs:36`, `studio-editor:9-10`, `grow-make-billing:60-65`.
Operator `control-*` also needs `aal2` (MFA) `campaign-workspace:57`. MCP: OAuth issuer, audience = resource,
client allow-list, session id, nbf/exp (`givemitz-mcp/core.mjs:8`), off by default.

**Bounded input.** UUID regex on every id; sizes: `campaign-api` 16 KB (see S3), `campaign-workspace` 16 KB
stream, `grow-make-billing` 8 KB stream, `givemitz-mcp` 16 KB stream, `studio-editor` 2.45 MB stream,
`campaign-media` 512 KB/2 MB stream, `campaign-proof` 2 MB stream + PNG re-encode with dimension/pixel caps
and a bounded inflate (`campaign-proof/core.mjs:13-31`). Numbers bounded (`quantity<=5000`, batch <=20/50,
limits <=100, text lengths). Provider (AI) responses read with a 64 KB cap.

**Errors.** No SQL text, stack or hash in any response: `campaign-api` maps exact SQLSTATE/message pairs to a
fixed Hebrew message table (`:107-130`) and logs only the error name; other functions map codes to fixed text.

**RPC privileges (local PG16, R3..R51).** `has_function_privilege` for `anon`/`authenticated` on all 165 public
functions: 0. Table grants to them: 0. Tables without RLS: 0. SECURITY DEFINER without pinned `search_path`: 0.
Only `service_role` (the Edge Functions) executes `gm_*`. Staging advisors agree (`w5_advisors.md`).

**Public snapshot (private-data leakage).** `snapshot-publisher/index.ts:86-128` (V1) and `:131-172` (V2)
rebuild every object from an allowlist; nothing from SQL is copied raw.
- Aliases: only if the campaign allows names, using the *stricter* of the V1 and V2 reads; `initials` shows the
  first letter only; `hidden` removes names from feed and people (tests s38:40-41).
- Feed delayed at least 120 s; no profile ids; people list capped per group (5/8/20).
- No proofs (keys, hashes, bytes), no personal goals, no emails, tokens, payment rows, report answers.
- Media URLs must be this project's own bucket or the configured R2 origin under `campaigns/<id>/`.
- **Changed tonight:** V2 missions carry `proof_mode` (`NONE`/`OPTIONAL`/`REQUIRED`) only when SQL reports it,
  never any proof detail (owner decision 2). Test: `tests/w5-snapshot-proof-mode.test.mjs`.
  Note for worker 1: SQL `gm_public_snapshot_payload_v2` must add `proof_mode` to its missions (the
  `private_proof_pg17` test expects it); until then the field is simply absent.
- `campaign-api` `admin-overview` (`:753-781`) returns only totals and group sums. `public-get` (`:209-226`, raw
  `field_schema`/`proof_mode`) is off unless `GIVEMITZ_ALLOW_DYNAMIC_PUBLIC_READS=true`.

**SEO page.** `campaign-seo` escapes every value (`_shared/seo-core.mjs:10,27`), JSON-LD escapes `<`, unknown
slug is a real 404 with `noindex`.

## Not verified
- No live request against deployed functions (no HTTPS to staging from here; no deploy allowed).
- The deployed code on staging was not compared with the repo (see `edge_drift_2026-12-10.txt`).
- Supabase Auth settings (leaked-password check, MFA, OTP expiry) and Cloudflare rules: dashboard only.
