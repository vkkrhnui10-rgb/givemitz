# Requests from ws-fix-app (fix round after W6 review: D5, D6, D7, D8)

Files outside my ownership list that the fixes need. None of them were edited in this branch except where noted.

## R1 (D5) — pass the owner reward-shop calls through the routed live entry

Why: the dashboard owner shop screen (src/pages/dashboard/parts/RewardShop.tsx) finds the owner calls with
`ownerShopOf(modulesFor(c))`. The live adapter's modules object (`createLiveModules`) and the demo store have them,
but the routed live build wraps the adapter in `routedModules()`, which only forwards the ModulesApi methods. Until
this is applied, a live campaign whose server reports `capabilities.reward_shop` shows the shop status with
"ניהול הפריטים וההזמנות עוד לא מחובר בגרסה הזאת" (safe, nothing fake).

`src/api/routedModules.ts`:
```diff
-import type { ModulesApi } from './modules'
+import type { ModulesApi } from './modules'
+import { ownerShopOf, type OwnerShopApi } from './ownerShop'
 import { readQuizDone } from './moduleKeys'
 import { UnavailableError } from './contracts'

-export function routedModules(ready: Promise<{ modules?: ModulesApi }>, local: () => Storage = () => localStorage): ModulesApi {
+export function routedModules(ready: Promise<{ modules?: ModulesApi }>, local: () => Storage = () => localStorage): ModulesApi & OwnerShopApi {
   const m = async () => { const x = (await ready).modules; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
+  const shop = async () => { const x = ownerShopOf(await m()); if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
   return {
     ...
     shopBuy: async (c, p, i) => { const x = await m(); if (!x.shopBuy) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x.shopBuy(c, p, i) },
+    shopCatalog: async (c) => (await shop()).shopCatalog(c),
+    shopToggle: async (c, on, v) => (await shop()).shopToggle(c, on, v),
+    shopSaveItem: async (c, i) => (await shop()).shopSaveItem(c, i),
+    shopOrders: async (c, a) => (await shop()).shopOrders(c, a),
+    shopResolve: async (c, o, s) => (await shop()).shopResolve(c, o, s),
   }
 }
```
(`ownerShopOf` is in the new file src/api/ownerShop.ts, which has no live imports, so the routed entry stays light.)
If `GiveMitzApi.modules` in contracts.ts is typed `ModulesApi`, the extra methods are fine (structural typing);
optionally type it `ModulesApi & Partial<OwnerShopApi>`.

Optional tidy-up (not needed for behaviour): move `OwnerShopApi` into `ModulesApi` in src/api/modules.ts as optional
methods, the same way `shopView?`/`shopBuy?` are.

Test after applying: tests/reward-shop-owner.test.tsx (already green without it; add one case that
`ownerShopOf(routedModules(Promise.resolve({ modules: createLiveModules(...) })))` is not null).
