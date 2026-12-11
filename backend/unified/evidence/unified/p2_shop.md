# p2 — ws-shop: reward shop (participant, owner, demo, R65 categories)

Branch `claude/ws-shop` (base `claude/integration` @ 42870aa). Nothing deployed, no cloud call, no secret. Local
disposable PG16 only (`/tmp/pg16-shop`, port 54393, stopped at the end).

## What was built
- **Participant shop** (`src/features/shop/ParticipantShop.tsx`, `ShopArt.tsx`, `shopLogic.ts`, `shop.css`):
  campaign-page entry card (`ShopEntry`, points to spend, prizes waiting); the shop sheet (`ShopSheet` / `ShopBody`):
  wallet header (points to spend vs the ranking score, "spending never lowers ranking", deficit note after a negative
  correction), category filter, prize gallery (uploaded picture or an original drawn illustration per category),
  "נשארו N" / "נשאר אחרון!" / "נגמר", price, affordability bar + "חסרות לך N נקודות", per-participant cap text,
  confirm step (price, balance now / after), success step (light burst; still under prefers-reduced-motion; focus
  moves to the result heading; aria-live line), "ההזמנות שלי" (ממתין למסירה / נמסר / בוטל), loading / empty / error /
  closed / not-available states.
- **No double order**: the live adapter keeps one request id per (profile, item, version) on the device until the
  answer; "לנסות שוב" after a lost answer is the same request (server replays). New: once the server's own order list
  shows that request id, the device key is settled (`settleShopRequests`). A refused buy (campaign-api answers every
  refusal with INVALID_INPUT) is explained from a fresh view (sold out / price changed / cap / not enough / closed).
- **Personal area**: slot `pending-prizes` (ws-participant slot API; replaces the old live-only `PrizesWaiting`):
  prizes waiting for hand-over + the shop opened inline (MyArea is already a dialog).
- **Demo** (`src/api/demoShop.ts`): labelled store for owner and participant: 6 sample prizes (one sold out),
  3 sample orders with made-up names, a labelled starting balance of 150 points; same rules as the server (versions,
  stock vs reserved, cap, request-id replay, INVALID_INPUT on refusal, buying only while the campaign runs). Fixed a
  race: concurrent first reads seeded twice with different ids.
- **Owner** (`src/pages/dashboard/parts/RewardShop.tsx`): open/close, preview as participant (inline, buying off,
  sample balance labelled), catalog cards (thumbnail, price, category, hidden, sold out, stock bar, cap), quick
  hide/show, quick starts for an empty shop, form with category (only when the server stores it) and picture upload
  (only where public media is accepted; demo: downscaled data URL), tabs "פרסים / למסירה / היסטוריה", deliveries
  oldest first with "נמסר" and cancel (second click, says the points return; server's own cancel path), history
  filter, CSV of all orders (BOM, formula injection neutralised, all pages up to 2,000 orders).
- **R65** `backend/unified/supabase/candidates/r65_shop_candidate.sql`: `gm_r30_items.category` (closed list
  treat|game|book|gear|experience|gift, CHECK), `gm_r30_catalog` returns it, `gm_r30_owner` save-item stores it
  (omitted keeps, null clears, else 22023) and catalog/toggle answer `categories:true`. md5 drift guard on both
  redefined functions + column-absent guard; verify block (constraint, function bodies, grants, table not exposed).
  `_shared/reward-shop.mjs` (+ vendored copy, MANIFEST line): optional `category` in `itemInput` (so in items of
  every view) and `categories` flag in `ownerCatalog`. Without R65 the flag is absent and the UI shows no category.
- **Gating**: participant entry only when the server's public switch is on AND the adapter has the participant calls
  (live), or the demo store is open (demo). No "בקרוב" and no working control without the server. Owner screen gate
  unchanged (capabilities.reward_shop + accepted 'reward-shop'). Picture upload only with accepted 'public-media'.

## Commands run and real output
```
$ npx tsc -b                                   → (no output) TSC_OK
$ npx vitest run                               → Test Files  50 passed (50) / Tests  482 passed (482)
$ npm run build / build:public / build:staging → build=0 / build:public=0 / build:staging=0 (font licence + CSP checks OK)
$ cd backend/unified && node --test tests/*.test.mjs → # tests 647 / # pass 647 / # fail 0
$ python3 backend/operations/r34_verify_release.py → FAIL: CANDIDATE_SET_OR_ORDER   (expected: R65 not listed yet)
  without R65 in the tree                       → VERIFIED SOURCE ONLY: 46 baseline migrations, 36 ordered candidates …
  scratch copy with the plan line + ORDER …,62,65 → VERIFIED SOURCE ONLY: 46 baseline migrations, 37 ordered candidates, 3 manual operator files. NO SQL EXECUTED.
$ local_pg16_harness.sh (all migrations + candidates incl. R65) → rebuilt
$ r65_shop_pg17.sql on a copy                   → R65_DB_QA_PASS
$ run_pg17_all.sh                               → TOTAL pass=39 fail=1
   PASS tests/r31_reward_shop_pg17.sql (own)  PASS tests/r65_shop_pg17.sql (own) :: R65_DB_QA_PASS
   FAIL tests/r35_creation_idempotency_pg17.sql: pre-existing, independent of R65 (its preflight refuses anything but a
        PG17 database named givemitz_r35_qa on 127.0.0.1; same failure on a build without R65)
$ R65 applied twice                             → R65 drift: gm_r30_items.category already exists (nothing changed)
$ R65 on a copy whose gm_r30_catalog differs    → R65 drift: gm_r30_catalog changed since R30/R31; column count after = 0
```
pg test covers: categories flag on catalog/toggle, create with/without category, omitted keeps (and keeps the R31 cap),
unknown / numeric / markup key refused with nothing changed, table CHECK, foreign owner refused, participant view
returns active items with category, buy + replay unchanged, category edit bumps the version (old version cannot be
bought), null clears, ranking sum unchanged, grants.

## Web tests (vitest, jsdom; axe-core with contrast off)
`tests/shop-participant.test.tsx` (12), `tests/shop-owner.test.tsx` (7), updated `tests/reward-shop-owner.test.tsx`,
`tests/modules-ui.test.tsx`, `tests/modules-core.test.ts`; `backend/unified/tests/r65-shop.test.mjs` (4).
Live (fake transport, real adapter + vendored validators): wallet vs ranking; "חסרות לך 20 נקודות" + progressbar;
sold out; cap reached; category filter; my orders; lost answer → "לא בטוח" → "לנסות שוב" sends the SAME request id →
replayed; refused buy explained ("מישהו הקדים אותך", price changed, closed, gone) and confirm disabled; device key
settled from the server's order list; deficit text; closed shop; module locked → plain state + retry. Demo: labelled
bonus, full buy flow with celebration, focus on the result heading, orders, cap after 2; reduced motion = still;
offline buy is "not sure" and retry is one order; INVALID_INPUT on insufficient points; slot lists waiting prizes and
opens the shop inline (no second dialog). Owner: 6 sample prizes with categories/art, sold-out badge, hide/show,
preview (all buttons off), category + picture saved and removed, deliveries fulfil/cancel (second click, refund text),
history filter, CSV content; R30/R31 server → no category select, no upload; R65 + media → category and picture
reference sent, untouched fields not sent; live adapter request shapes. axe: no serious/critical on the shop sheet
(live and demo), the owner screen and the preview.

## Not done / not checked
- **No real browser**: Playwright is installed but its Chromium download is blocked here (`playwright install
  chromium` → Download failure), so the screens were NOT looked at at 360–414 px or desktop, and colour contrast was
  not measured. Layout was reasoned from the CSS (2 columns from 316 px content width; single-column wallet and confirm
  under 640 px). A visual pass is the first follow-up.
- R65 not run on PG17 (PG16 local cluster). Edge functions not run in Deno (validator change tested in Node only).
- Live picture upload uses the existing campaign-media route (kind cover, re-encoded PNG); not exercised against R2.
- R57 duplication copies items without their category (it calls gm_r30_owner without the key).
