# P2 ws-commerce: purchase journeys, platform admin console, audience landing pages (2026-12-11)

Branch `claude/ws-commerce` (from `claude/integration` @ d09c352). Local only: no deploy, no cloud call, no provider call,
no money. Checkout stays CLOSED (needs `VITE_GM_ACCEPTED=billing` + sandbox mode + owner yes).

## What ran (real output lines)

| Check | Command | Result |
|---|---|---|
| Types | `npx tsc -b` | no output (clean) |
| Web tests | `npm test` | `Test Files 34 passed (34)` · `Tests 278 passed (278)` (base: 244) |
| Edge/node tests | `cd backend/unified && node --test tests/*.test.mjs` | `# tests 589` `# pass 589` `# fail 0` (base: 573) |
| R60 node only | `node --test tests/r60-commerce.test.mjs tests/r60-admin.test.mjs tests/s40-grow-make-billing.test.mjs` | `# pass 36` `# fail 0` |
| Builds | `npm run build` / `build:public` / `build:staging` | rc=0 ×3, font licence check passed; 10 landing pages written in each (`dist*/for/<slug>/index.html`) |
| R60 pg17 | `psql -d <copy of gm_tpl> -f tests/r60_commerce_admin_pg17.sql` | `NOTICE:  R60_DB_QA_PASS` |
| Full pg17 suite | `local_pg16_harness.sh` then `run_pg17_all.sh` (PG16 cluster /tmp/pg16-commerce:54355, all migrations + R3…R55 + R60) | `TOTAL pass=32 fail=1 (campaigns left in the last copy after rollback: 0)`; the one FAIL is `r35_creation_idempotency_pg17.sql :: column "active" does not exist`, which fails identically on the base (d09c352, no R60) because its preflight only accepts a `givemitz_r35_qa` PG17 database. Not caused by R60. |
| Release verify | `python3 backend/operations/r34_verify_release.py` | `FAIL: CANDIDATE_SET_OR_ORDER` (expected: R60 is not in the plan yet). On a scratch copy with the R60 line added and `60` appended to `ORDER`: `VERIFIED SOURCE ONLY: 46 baseline migrations, 30 ordered candidates, 3 manual operator files. NO SQL EXECUTED.` |
| Bundle per route | `node scripts/route-budget.mjs dist` (gzip -9) | entry 108.8 KB (JS 98.8 + CSS 10.0; entry JS vs base with `gzip -9`: 99,368 → 100,623 bytes, +1.2 KB: R60 error texts and the lazy commerce proxies; demo commerce is a separate chunk), audience page 8.2 KB, purchases 5.3 KB, control 14.8 KB, pricing 2.6 KB, home 19.6 KB, all within budget |
| Accessibility (jsdom) | `tests/commerce-a11y.test.tsx` (axe wcag2a/aa, 2.1, 2.2 AA; contrast off) | 4/4 routes: 0 serious/critical, one h1 each |

Not done: no real-browser pass (Playwright's browser download is blocked here: `connect ECONNREFUSED 127.0.0.1:1`),
so phone 360–414 px / desktop rendering, focus visibility and colour contrast of the new screens were checked only by
CSS review and jsdom. No Lighthouse run (no browser): the route budget above is the offline stand-in.

## Package 1: purchase journeys (Grow + Make)
- Server (R60, `candidates/r60_commerce_admin_candidate.sql`, redefines nothing; md5 guards on checkout, receipt,
  redemption, operator gate and S46 control): purchase history, abandon an unpaid order after 15 min, service/refund
  requests (idempotent, policy version stored, 5 open / 10 per day), coupons and organisation agreements that only write a
  `gm_campaign_discounts` row (the one price path the S46 checkout already reads), provider payment exceptions.
- `grow-make-billing`: a signed provider payment the ledger refuses (cancelled order paid late, second transaction,
  wrong amount/link, unknown order) is recorded once in `gm_r60_payment_exceptions` and answered
  `409 PAYMENT_EXCEPTION_RECORDED`; nothing is activated. Without R60 the old refusal stands.
- New Edge `commerce-api` (core.mjs tested in node): `public-prices`, `purchases`, `cancel-pending`, `service-request(s)`,
  `coupon-apply`, `org-plan`, `org-claim`. Closed unless `GIVEMITZ_R60_COMMERCE_ENABLED=true`.
- Journeys proven against a fake provider (node, real handlers, HMAC-signed recorded fixtures in
  `tests/fixtures/r60-grow-make/`): choose plan → hosted page → signed PAID → verified, waiting for activation →
  owner activates; duplicate webhook idempotent; second transaction = duplicate payment recorded; FAILED/REFUNDED
  never verify; forged/stale/wrong-key signatures refused before SQL; failed buyer returns to the same page (one Make call);
  abandon → change plan → late payment recorded, not applied; upgrade (difference only, end unchanged); extension (+30 days
  on top); late activation counts from the window end (R51). Same rules proven on Postgres by the pg17 test.
- Client: `#/purchases` (history, continue paying, abandon, activate link with deadline and late window, service request
  with the refund policy marked "טיוטה, ממתין לאישור הבעלים"), coupon + organisation agreement in the purchase window,
  PayReturnPage links to purchases, one price source (`src/config/priceCatalog.ts` = S46 seed, test-enforced; public pages
  read the server catalog when connected; `VITE_PRICE_*` overrides removed).

## Package 2: platform admin console
- New Edge `platform-admin`: verified e-mail, first-party token, not suspended, `aal2`, SQL operator gate; every write
  (`exception-resolve`, `support-update`, `incident-save`, `coupon-save`, `agreement-save`, `price-save`) also needs a
  TOTP check from the last 10 minutes (`amr`), else `403 REAUTH_REQUIRED`; writes audited in `gm_operator_audit`.
  Capabilities of the environment are booleans; secrets only "configured or not".
- Console tabs: service status + incidents, customers/organisations (masked e-mail in lists; full e-mail only in the
  audited detail), purchases + payment exceptions, support requests (reply shown to the owner), usage anomalies,
  coupons / agreements / special entitlements / prices, load + failed jobs (pg_cron read or reported unreadable/absent),
  capabilities, audit log. Participants only as counts. Re-auth modal retries the same action once.

## Package 3: audience landing pages
- 10 pages, `/for/<slug>/` (static head per page) and `#/for/<slug>`: youth-branches, branch-managers, counselors,
  school-principals, social-education, yeshivot, nonprofits, communities, national-organizations, families.
- Only real capabilities; tests enforce: no figures except the free plan facts (10, 72), no quotes/testimonials,
  raffles mentioned only to say there are none.
- Per page: title ≤ 60, description ≤ 155, canonical, OG/Twitter, JSON-LD (WebPage, FAQPage, Organization,
  BreadcrumbList). Without `VITE_GM_PUBLIC_ORIGIN` the pages are `noindex` with no canonical or image (staging stays out of search).
- Original OG images 1200×630 (`scripts/og-images.py`, Heebo OFL, shapes and text only), ~10 KB each.
- `sitemap-pages.xml` (when the origin is known); `robotsTxt` (seo-core) now lists it next to `/sitemap.xml`.
