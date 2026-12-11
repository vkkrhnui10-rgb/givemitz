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

## R2 (D6) — let the report hook run the photo upload first, with the report's own id

Why: the campaign-proof upload must use the SAME request id as the report's client_request_id (DB trigger
`gm_proof_attach` attaches by run/profile/request, and refuses a REQUIRED task without it). The id is created inside
`useParticipant().report`. The photo sheet (src/components/campaign/ProofSheet.tsx) is shown only when the hook
reports `proofReady: true`, so until this is applied no photo control appears even if 'private-proof' is set.

`src/features/participant/useParticipant.ts`:
```diff
-  const report = async (taskId: string) => {
+  /** `o.id`: a fixed report id (a retry after an unsure photo upload reuses it). `o.before`: runs first with that id
+   *  (the private photo upload); if it throws, nothing is queued and the error goes back to the caller. */
+  const report = async (taskId: string, o?: { id?: string; before?: (reportId: string) => Promise<void> }) => {
     if (!c || !active) return null
     if (live && !findProfile(cid, active.id)) return null
     const task = c.tasks.find((t) => t.id === taskId)!
-    const r: Report = { id: crypto.randomUUID(), campaignId: c.id, ...
+    const r: Report = { id: o?.id ?? crypto.randomUUID(), campaignId: c.id, ...
+    if (o?.before) await o.before(r.id)
     setOutbox((o) => [...o, r])
 ...
-  return { profiles: store.profiles, active, createProfile, switchTo, restore, forget, report, retry: flush, mine, approved, waiting, refresh, live }
+  return { profiles: store.profiles, active, createProfile, switchTo, restore, forget, report, retry: flush, mine, approved, waiting, refresh, live, proofReady: live }
```
(rename the inner `o` of `setOutbox((o) => …)` if it shadows.) After applying, CampaignPage can drop its
`me.report as unknown as ReportWithOpts` cast.

## R3 (D6) — write proof_mode from the owner task editor

Why: the owner control (Tasks.tsx, "תמונה בדיווח") sets `Task.proof`, but `missionSpec` in liveAdapter.ts does not
send it. gm_save_mission_s39 (private_proof candidate, applied on staging per FINAL_ACCEPTANCE #16) accepts
`proof_mode` in the spec and requires MANUAL verify for OPTIONAL/REQUIRED. Integrator: also confirm the
campaign-workspace mission-save route passes `proof_mode` through (I did not change any Edge function).

`src/api/live/liveAdapter.ts`, `missionSpec`:
```diff
-    const base = { verify_mode: auto && t.approval === 'auto' ? 'AUTO_TRUSTED' : 'MANUAL', ...
+    const proof = cfg.accepted?.privateProof && t.proof ? t.proof : undefined
+    const base = { verify_mode: auto && t.approval === 'auto' && (!proof || proof === 'none') ? 'AUTO_TRUSTED' : 'MANUAL', ...,
+      ...(proof ? { proof_mode: proof.toUpperCase() } : {}) }
```

## R4 (D6) — release / deploy order (owner approval needed, NOT done)

`private-proof` in VITE_GM_ACCEPTED only after: campaign-proof deployed to staging with its storage config
(owner's step, secrets), R2 + R3 applied, and one end-to-end upload → report → owner sees it accepted on staging.
Release-plan entry suggestion (backend/operations/r34_release_plan.json): frontend gate token `private-proof`,
depends on Edge `campaign-proof`. Proof review in the dashboard (owner reads a proof via the `read` action) is NOT
built in this round: owners approve photo reports without seeing the photo until it is.

## R5 (D8) — Bingo in src/styles/fonts.css (not my file)

start.css and start/glyphs.tsx now use `var(--font-logo)` (no Bingo name; check-font-licence warning gone).
`src/styles/fonts.css` (the non-public build's font layer) still declares `--font-logo: 'Bingo', …` and an
`@font-face` for Bingo-Regular.otf. Production/public builds use fonts-public.css (no Bingo) and the checker passes,
but if that layer ships anywhere, change line 15 to `--font-logo: 'Heebo Variable', system-ui, sans-serif;` and drop
the @font-face (owner decision on a licensed logo font is still open).
