# P2 infra · package 1: abuse limits (R62) — evidence

Branch claude/ws-infra. Local disposable PG16 16.x cluster (/tmp/pg16-infra, port 54383). NOT PG17, NOT staging. No cloud call, no deploy, no secret.

## What was built
- **DB (R62)** `supabase/candidates/r62_abuse_limits_candidate.sql` (sha256 `2f8275c205b081c93ecf8dbaf1877d75c28ab1c463ab68b717aace2e2277daaa`): `gm_r62_rate_rules` (19 rules, route × ip/cred, capacity + refill/min, `enabled` kill switch, CHECK: refills within 1 h), `gm_r62_rate_buckets` (UNLOGGED, key = 32-hex HMAC only, CHECK on the shape, no campaign/profile/user column), `gm_r62_rate_take(route, ip_key, cred_key)` (one INSERT..ON CONFLICT per key, a refused request consumes nothing, cred bucket untouched when the network bucket refuses, opportunistic bounded cleanup every 5 min), `gm_r62_rate_cleanup`, `gm_r62_rate_stats`. Service role only; RLS on; verify block. Redefines no function. Also (package 4) `ALTER FUNCTION gm_r58_analytics SET plan_cache_mode=force_custom_plan` (conditional on R58).
- **Edge** `functions/_shared/abuse-guard.mjs`: per-isolate memory bucket (salted SHA-256 keys, ≤5000 keys) + the DB call for writes. IP → HMAC-SHA256(secret, `givemitz:rl:v1:<kind>:<UTC day>:<value>`)[:32] (unlinkable across days; never stored raw). Secret: `GIVEMITZ_RATE_LIMIT_SECRET` or the existing `GIVEMITZ_RECOVERY_DERIVATION_SECRET` (domain-separated); none → memory only. Fail-open on DB errors; PGRST202 (R62 not applied) switches the DB layer off for 5 min. Env `GIVEMITZ_R62_RATE_LIMIT=off|memory`, `GIVEMITZ_CLIENT_IP_HEADER`.
- **Wiring**: campaign-api (join before Turnstile, recover, report/batch, quiz, box open, other participant writes; participant/public reads memory-only; ops-transfer accept/decline after auth), commerce-api (coupon-apply, service-request after auth), campaign-proof (upload before any DB/storage). 429 + `Retry-After` + `{code:'RATE_LIMITED'}` (Hebrew text from the existing table).
- **Client**: `RateLimitedError` (contracts.ts, ws-infra block) with `retryAfterSeconds`; join/restore/quiz/box/participant kit/commerce map 429 to it (join keeps its enrollment key; no longer "uncertain"); `rateLimitedText` in errors.ts: "יותר מדי ניסיונות בזמן קצר. שום דבר לא נשמר, ואפשר לנסות שוב בעוד 25 שניות / דקה / 10 דקות".

## Why this design (no paid service)
Supabase Free has no KV/Redis. Memory alone is per isolate (many, short-lived) → not a real limit; DB alone costs a round trip per request. Memory stops a flood that hits one isolate for free; one UNLOGGED upsert (0.27–0.43 ms, 6 shared buffers, see performance evidence) makes writes globally limited. Per-IP limits are generous (a class shares one NAT address); per-credential limits are tighter; the existing per-profile DB limits stay.

## Turnstile (unchanged, verified)
`verifyHuman` + siteverify URL unchanged; the guard runs before it (tests check the order); the widget script/iframe origin is in CSP script-src/frame-src/connect-src (test). Owner sets: `VITE_GM_TURNSTILE_SITE_KEY` at build, `GIVEMITZ_TURNSTILE_SECRET` as an Edge secret, the app hostname(s) in the Turnstile widget.

## Commands and real output
`psql -f tests/r62_abuse_limits_pg17.sql` (on a copy of gm_tpl incl. R62):
```
NOTICE:  R62 checks done
R62_DB_QA_PASS
ROLLBACK
```
Re-apply: `ERROR:  R62_VERSION_DRIFT: already applied`.
Full suite `tools/w1b_r55/run_pg17_all.sh`: `PASS tests/r62_abuse_limits_pg17.sql (own) :: R62_DB_QA_PASS` … `TOTAL pass=37 fail=1` (the 1 = r35_creation_idempotency, its own preflight needs PG17 + cron.job.active: D11, unchanged).

`node --test tests/r62-abuse-limits.test.mjs`:
```
ok 1 - route map: participant writes get a route and a credential, reads are memory-only, owner routes are not limited here
ok 2 - client address: platform headers in order, first x-forwarded-for hop, configurable header
ok 3 - memory layer: burst then 429 with a wait, refill, per network and per credential, bounded map
ok 4 - DB layer: one call with HMAC keys only (no address, no token), day-scoped, refusal becomes 429
ok 5 - DB layer fails open, and R62 missing switches it off for 5 minutes; no secret = memory only
ok 6 - campaign-api: a refused report is 429 + Retry-After + Hebrew text, before gm_submit; an allowed one goes on
ok 7 - campaign-api: enrollment is limited before Turnstile; owner routes are not; transfer accept is limited per account
ok 8 - commerce-api: coupon attempts and service requests take the guard after sign-in; other actions do not
ok 9 - campaign-proof: the upload takes the guard before any DB or storage call
ok 10 - R62 candidate: transactional, guarded, service-role only, UNLOGGED buckets, and the same numbers as the Edge table
# pass 10
# fail 0
```
vitest `tests/infra-rate-limit.test.ts`: 4/4 (Hebrew wait text, Retry-After parsing, join 429 → RateLimitedError + same enrollment key, restore 429).

## Not done / owner
- Not measured against a real Supabase Edge: which header carries the client IP there (default order cf-connecting-ip, x-real-ip, first x-forwarded-for). Owner check after deploy: one request, read `gm_r62_rate_stats()`; set `GIVEMITZ_CLIENT_IP_HEADER` if needed.
- Cloudflare WAF rate rule in front of `/functions/v1/*` (S7) remains a free extra layer the owner may add.
