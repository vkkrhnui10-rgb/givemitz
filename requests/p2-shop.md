# requests/p2-shop.md — worker "shop", phase 2

Branch `claude/ws-shop` (base claude/integration @ 42870aa). Nothing deployed, no cloud call, no secret.
Evidence: `backend/unified/evidence/unified/p2_shop.md`.

## Release plan (integrator adds; I did not edit r34_release_plan.json)
```json
{"path": "unified/supabase/candidates/r65_shop_candidate.sql", "sha256": "7fa10347c432ed07cd55195fdeb5a0b5ab89e9f295bb870607b935c93c9690ce"}
```
and `ORDER=(…,60,61,62,65)` in `backend/operations/r34_verify_release.py`. Checked on a scratch copy: `VERIFIED SOURCE
ONLY: 46 baseline migrations, 37 ordered candidates, 3 manual operator files.` On the branch: `FAIL:
CANDIDATE_SET_OR_ORDER` (expected, R65 unlisted). R65 redefines `gm_r30_catalog` and `gm_r30_owner` (md5-guarded
against the R30/R31 bodies: eb19b210…, 2ef09d6b…); a later candidate that guards them must take the md5 after R65.
Edge: `_shared/reward-shop.mjs` changed (sha256 c78735e1…65d6) → campaign-workspace and campaign-api need a redeploy
for categories; without the redeploy the UI simply shows no category (flag absent).

## Shared-file edits (small, marked ws-shop)
- `src/api/live/modules.ts`: item/order/wallet mapping (category, stock, cap, deficit, itemId, imageRequestId,
  categories flag), save sends category / image_request_id only when given, `settleShopRequests`, optional
  `uploadImage` dep → `shopUploadImage`.
- `src/api/live/liveAdapter.ts`: one `uploadImage` dep (only with accepted public media; campaign-media, kind cover).
- `src/api/demoModules.ts`: inline demo shop replaced by `src/api/demoShop.ts` (owner + `shopView`/`shopBuy`).
- `src/vendor/gm/supabase/functions/_shared/reward-shop.mjs` + `MANIFEST.sha256` line (same bytes as backend copy).
- `src/features/participant/slots.tsx` (`'pending-prizes'` slot name) and `MyArea.tsx` (slot instead of the old
  live-only `PrizesWaiting`). `src/pages/campaign/CampaignPage.tsx` (import + `shopOffered` + `<ShopEntry>`).
- `src/components/campaign/modules.tsx` / `modules.css`: old participant `RewardShop` card and `.md-shop` CSS removed.
- `src/api/modules.ts`, `src/api/ownerShop.ts`: additive optional fields; new `src/api/shopCategories.ts`.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Participant shop (wallet, gallery, confirm, success, my orders) | features/shop/* | R30/R31 (+R65 optional) | ShopEntry, ShopSheet | live adapter + demo store | shop-participant (12) | R30/R31 live needs GIVEMITZ_R30_REWARD_SHOP_ENABLED | real-browser visual pass | p2_shop.md | 421d122, 47fa2a7, 3ead5b3 |
| No double order / lost answer | live/modules.ts settle + request ids | R30 request_id replay | "לנסות שוב" | live | shop-participant (3) | — | — | p2_shop.md | 421d122 |
| Prizes waiting in personal area | ParticipantShop `PendingPrizes` | R30 view | MyArea slot | ws-participant slot API | shop-participant (1) | — | — | p2_shop.md | 3ead5b3 |
| Demo shop (owner + participant) | api/demoShop.ts | — | labelled | demo build | shop-*, reward-shop-owner | — | — | p2_shop.md | 47fa2a7 |
| Owner catalog / deliveries / history / CSV / preview | parts/RewardShop.tsx | R30/R31 | modal tabs | campaign-workspace shop-* | shop-owner (7), reward-shop-owner (10) | accepted 'reward-shop' | — | p2_shop.md | 421d122 |
| Categories | R65 + _shared validator | R65 | select + filter + art | catalog `categories` flag | r65 pg (PASS), r65 node (4), shop-owner | R65 not applied; Edge redeploy | PG17 run | p2_shop.md | f24716f |
| Prize pictures | uploadImage dep, R31 image_request_id | R31 + campaign-media | upload in form | accepted 'public-media' | shop-owner (adapter, UI) | R2 / media not accepted | live R2 check | p2_shop.md | 421d122 |

## Open questions for the owner
1. Demo starting balance of 150 points (labelled) so the demo shop can be tried at once: keep, change, or 0?
2. Category list (מתוקים ופינוקים, משחקים, ספרים, ציוד, חוויות, מתנות): enough, or other categories?
3. Should duplicating a campaign (R57) also copy prize categories? It needs a small R57 change (not done).
