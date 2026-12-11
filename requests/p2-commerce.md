# ws-commerce (worker F): requests for the integrator and the owner

Branch `claude/ws-commerce`. Evidence: `backend/unified/evidence/unified/p2_commerce_journeys_admin_marketing.md`.

## Release plan (integrator adds; I did not edit it)
- `backend/operations/r34_release_plan.json` → append to `candidates`:
  `{"path": "unified/supabase/candidates/r60_commerce_admin_candidate.sql", "sha256": "ea79c99e0ed15ccbb6a118515b50c769a93d347cd13d15af730e00162524661e"}`
- `backend/operations/r34_verify_release.py` → `ORDER` gets `60` after `55`. (Checked on a scratch copy: `VERIFIED SOURCE ONLY ... 30 ordered candidates`.)
- Test: `backend/unified/tests/r60_commerce_admin_pg17.sql` (prints `R60_DB_QA_PASS`).

## Shared-file edits (all additive, marked `ws-commerce`)
| File | Edit |
|---|---|
| `src/api/contracts.ts` | appended block: `GiveMitzApi { commerce?: CommerceApi; admin?: AdminApi }` (interface merge) + `export type * from './commerceTypes'` |
| `src/api/index.ts` | import `routedCommerce` + one line `...routedCommerce(ready, cfg)` |
| `src/api/live/liveAdapter.ts` | import + 2 lines (`commerce`, `admin`) before `billing` |
| `src/api/demoAdapter.ts` | lazy import of `demoCommerce`; `commerce`/`admin` proxies; demo `quote` reads the demo coupon; demo `checkout` records the demo order (history) |
| `src/App.tsx` | 2 lazy imports + 2 route lines (`purchases`, `audience`) |
| `src/lib/router.ts` | routes `purchases`, `audience` (`#/for/<slug>`), slug regex, `/for/<slug>/` path → hash in `initialHash` |
Also touched, not on the shared list but possibly touched by others: `src/config/live.ts` (accepted tokens `commerce`, `admin-console`), `src/lib/errors.ts` (ws-commerce block of codes), `vite.config.ts` (`marketingPages` plugin + `loadEnv` for the origin), `backend/unified/supabase/functions/_shared/seo-core.mjs` (`robotsTxt` adds `/sitemap-pages.xml`), `grow-make-billing/index.ts` + `tests/s40-grow-make-billing.test.mjs` (payment-exception path; one test renamed, one added), `src/config/plans.ts` (prices from `priceCatalog.ts`, `VITE_PRICE_*` removed), `src/components/app/Billing.tsx` + `billing.css` (coupon box, quote reload, demo quotes), `PayReturnPage.tsx`, `CampaignsPage.tsx`, `home/Pricing.tsx`, `launch/PricingPage.tsx`, `control/ControlPage.tsx`.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Purchase history + paid-not-activated recovery | `api/live/commerce.ts`, `pages/account/PurchasesPage.tsx` | R60 `gm_r60_owner_commerce purchases` via `commerce-api` | `#/purchases` | accepted token `commerce` + `GIVEMITZ_R60_COMMERCE_ENABLED` | pg17 R60, node r60-commerce, vitest commerce-journeys | R60 not applied, commerce-api not deployed | browser pass | evidence file | e120eee |
| Abandoned payment (cancel after 15 min, change plan) | same | `cancel-pending` | purchases card | same | pg17, node journey, vitest | same | Grow link validity (owner) | same | e120eee |
| Failed payment / return | PayReturnPage + purchases | existing status | PENDING screen links to purchases, continue paying | billing token | node journey (FAILED/REFUNDED never verify) | billing closed | sandbox e2e | same | e120eee |
| Duplicate payment detection / late payment of cancelled order | `grow-make-billing` + R60 | `gm_r60_record_payment_exception` | admin → purchases | Make retry rules (below) | pg17, s40, node journey | redeploy grow-make-billing | refund done in Grow | same | 9a916f3 |
| Upgrade / extension / late activation | existing R50/R51 | unchanged (one engine) | purchases deadlines | billing token | node journey, pg17 (A2 path) | billing closed | sandbox e2e | same | 9a916f3 |
| Service / refund request | commerce client + AskModal | `service-request(s)` | purchases | commerce token | pg17, node, vitest | refund policy text (owner) | — | same | e120eee |
| Coupons | CouponBox, admin Offers | coupon tables + `coupon-apply` (writes `gm_campaign_discounts`) | purchase window | commerce + admin tokens | pg17 (price path 18675), node, vitest | — | — | same | e120eee |
| Organisation plans | CouponBox + admin customer detail | `gm_r60_org_agreements`, `org-plan`, `org-claim` | purchase window, purchases, admin | same | pg17 | — | — | same | e120eee |
| One price source | `config/priceCatalog.ts`, `usePublicPrices` | `gm_r60_public_prices` | home/pricing/billing | commerce token (else catalog mirror) | vitest (seed equality) | — | — | same | e120eee |
| Admin console (customers, purchases, exceptions, support, incidents, anomalies, coupons, agreements, entitlements, prices, load, jobs, capabilities, audit) | `pages/control/admin/*`, `api/live/commerce.ts` | `gm_r60_admin` via `platform-admin` (aal2, recent MFA, audit) | `#/control` tabs | token `admin-console` + `GIVEMITZ_R60_ADMIN_ENABLED` | pg17, node r60-admin, vitest admin-console, a11y | R60 + platform-admin not deployed | browser pass | same | afd7718 |
| Audience landing pages (10) | `content/audiences.ts`, `pages/launch/AudiencePage.tsx`, `scripts/marketing-pages.ts`, `scripts/og-images.py` | — (static) | `/for/<slug>/`, `#/for/<slug>` | `VITE_GM_PUBLIC_ORIGIN` for index/canonical | vitest audience-pages, a11y, route budget | domain + hosting | copy review, browser pass | same | 5fe8b83 |

## What the owner must configure (sandbox only; nothing here was done)
**Edge secrets (staging):** `GIVEMITZ_GROW_MAKE_MODE=sandbox`, `GIVEMITZ_GROW_MAKE_SIGNING_SECRET` (≥32 chars), `GIVEMITZ_MAKE_CHECKOUT_WEBHOOK` (Make webhook URL), `GIVEMITZ_MAKE_CHECKOUT_SECRET` (≥32 chars), `GIVEMITZ_MAKE_WEBHOOK_HOSTS` (Make webhook host), `GIVEMITZ_GROW_CHECKOUT_HOSTS` (Grow sandbox payment-page host), `GIVEMITZ_ALLOWED_ORIGINS`; new: `GIVEMITZ_R60_COMMERCE_ENABLED=true`, `GIVEMITZ_R60_ADMIN_ENABLED=true`, `GIVEMITZ_ENVIRONMENT=staging`.

**Make scenario 1 (checkout):** custom webhook; filter on `Authorization: Bearer <GIVEMITZ_MAKE_CHECKOUT_SECRET>`; data store keyed by `order_id` (a retry returns the same stored link, never a second link); Grow "create payment link" in sandbox with amount = `amount_agorot / 100` ILS, buyer name and phone, success and cancel return URL `<public origin>/#/pay/<order_id>`, the order id in the payment's reference field, and a short page validity (≤ 24 h recommended, limits late payments of abandoned orders); answer JSON `{order_id, link_id, checkout_url}`.

**Make scenario 2 (payment notification):** Grow notify/webhook → Make; Make must look the transaction up again in the Grow API (never trust the callback); send only paid ones as `{action:"verified-payment", environment:"sandbox", status:"PAID", order_id, link_id, transaction_id, amount_agorot (integer), currency:"ILS"}` POSTed without an Origin header, with `x-givemitz-timestamp` (unix seconds) and `x-givemitz-signature` = hex HMAC-SHA256(secret, `timestamp + "." + raw body`). Retry only on 503 (`retry-after: 3`); stop on 200; stop on `409 PAYMENT_EXCEPTION_RECORDED` (it is in the admin console for a refund); stop and alert on other 409/400/403.

**Grow sandbox dashboard:** sandbox API key (in Make's connection only), notify URL = scenario 2, Hebrew payment page, receipt settings; refunds are done in Grow, then marked in the console.

**Deploy (needs your yes):** apply R60; deploy `commerce-api` and `platform-admin` (same JWT setting as `campaign-workspace`: they verify the token themselves); redeploy `grow-make-billing` (exception path) and, when deployed, `campaign-seo` (robots); hosting must serve `/for/<slug>/index.html`, `/og/*.png`, `/sitemap-pages.xml`. Build tokens later: `VITE_GM_ACCEPTED` += `commerce`, `admin-console` (after acceptance), `billing` (after a full sandbox payment); `VITE_GM_PUBLIC_ORIGIN` for the landing pages to be indexed.

## Open questions for the owner
1. Refund/service policy: the text in `src/config/refundPolicy.ts` is a placeholder marked "טיוטה". What are the refund rules (before / after activation), and the approved wording?
2. Abandon rule: an unpaid order can be cancelled 15 minutes after it opened. OK? And what validity should the Grow payment page have?
3. Coupons: up to 90% off, once per campaign, 10 wrong codes per hour per account; a coupon or agreement discount stays on the campaign up to 60 days. OK?
4. In the admin customer detail the owner's full e-mail is shown (audited each view; lists show it masked). OK?
5. Landing pages: please review the Hebrew copy of the 10 pages; national organisations get a WhatsApp CTA instead of "start free". Prices with or without VAT (already an open marker on the legal page)?
