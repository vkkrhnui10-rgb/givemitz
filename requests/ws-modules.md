# Requests from ws-modules (Worker 2) — for the integrator

Branch `claude/ws-modules`. W2 made **no server change**: **no release-plan entries**, no candidate, no Edge change.
Everything below wires the R52–R54 module UI (already on this branch, in W2's own files) into the shared files.
Until it lands, every live module control stays hidden / "בקרוב" (the capability gate fails closed), and the demo
works through `src/api/demoModules.ts`.

## How to apply (validated)
```
git apply requests/ws-modules.shared.diff          # W2-R1..R6 below, exactly this diff
cp requests/ws-modules-wiring.test.ts tests/modules-wiring.test.ts
npx tsc -b && npm test                              # validated on this branch: 24 files, 191 tests green, npm run build OK
```
The diff was applied on top of this branch head, checked (tsc, full vitest, build), captured, and reverted.
`git apply --check` passes on the branch head.

## W2-R1 — `src/domain/app.ts`: `Campaign.modules`
One optional field, typed in W2's new `src/domain/modules.ts` (`CampaignModules`: `caps`, `dailyChallengeOn`,
`rewardShop`, `dailyChallenge`). Absent = the server reports none of the R54 fields.

## W2-R2 — `src/api/live/mappers.ts`: map the R54 fields
`campaignFromAdmin` spreads `adminModuleFields(rec)` (owner `capabilities`, `daily_challenge_enabled`,
`reward_shop_enabled`); `fromSnapshotV2` spreads `publicModuleFields(c)` (public `campaign.daily_challenge`,
`campaign.reward_shop`). Both parsers live in W2's `src/api/live/modules.ts`, tested in `tests/modules-core.test.ts`
(malformed → dropped, `raffles`/`wheel` forced false, multiplier must be exactly 2).

## W2-R3 — `src/lib/errors.ts`: Hebrew texts for the module codes
`INVALID_FLASH_WINDOW`, `INVALID_QUIZ`, `VERSION_CONFLICT`, `CONFLICT`, `QUIZ_LOCKED`, `INVALID_INPUT`, `RATE_LIMITED`
(REJECTED) and `MODULE_NOT_CONNECTED` (UNAVAILABLE). Same wording as `moduleErrorText` in
`src/components/campaign/modules.tsx`. Until then `tests/error-codes.test.ts` checks the module files through
`moduleErrorText` (W2 extended that test; it still holds every other file to `errorText` alone).

## W2-R4 — `src/api/contracts.ts`: `GiveMitzApi.modules?: ModulesApi`
`ModulesApi` is defined in W2's `src/api/modules.ts` (owner: daily challenge switch, flash window, quiz key
read/save/clear; participant: quiz answer, own result, reward-shop view/buy). Optional, so the demo adapter needs no change
(`modulesFor(c)` sends demo campaigns to `demoModules`).

## W2-R5 — `src/api/live/liveAdapter.ts`: `modules: createLiveModules({...})`
Owner calls go through the same `run(kind, …)` + `scopeFor(id).api.campaign(action, body)` (adds campaign_id, same
error mapping); `missionVersion` reads `ownerCache` (loads it when missing); every module write calls
`ownerCache.delete(id)` so the next task save uses the bumped mission version (no VERSION_CONFLICT after a flash/quiz
change). Participant calls use the existing `transport` and the stored credential (`creds.findProfile`).

## W2-R6 — `src/api/index.ts` (routed live build): `modules: routedModules(ready)`
W2's `src/api/routedModules.ts` waits for the lazily loaded adapter; `quizAnswered` is synchronous (device storage only).
Not in the shared list, but not W2's file either, so it is here.

## The diff (`requests/ws-modules.shared.diff`)
```diff
diff --git a/src/api/contracts.ts b/src/api/contracts.ts
index 3ff33af..a4f14cb 100644
--- a/src/api/contracts.ts
+++ b/src/api/contracts.ts
@@ -4,6 +4,7 @@
  * no screen imports storage, fetch or Supabase directly.
  */
 import type { Campaign, CampaignState, FeatureId, FeatureState, PlanId, Profile, Report, Snapshot, Task } from '../domain/app'
+import type { ModulesApi } from './modules'
 import type { FlyerDoc, FlyerDraft, FlyerType, MessageOpts, MessageType, StudioBrand, StudioDocMeta, StudioMessage, StudioOptions } from '../domain/studio'
 
 export interface Account { id: string; name: string; email: string; /** live: activation requires a verified email (server rule) */ emailVerified?: boolean }
@@ -131,6 +132,8 @@ export interface GiveMitzApi {
   }
   /** Flyer / WhatsApp message studio (studio-editor + campaign-workspace studio actions). Facts always come fresh from the server. */
   studio: StudioApi
+  /** R54 game modules (live). Demo campaigns use src/api/demoModules.ts through modulesFor(); absent = not connected. */
+  modules?: ModulesApi
   billing: {
     /** Hosted checkout. Never collects card data in this UI. */
     checkout(campaignId: string, plan: PlanId, opts?: CheckoutOptions): Promise<CheckoutResult>
diff --git a/src/api/index.ts b/src/api/index.ts
index b6485d9..e1123bf 100644
--- a/src/api/index.ts
+++ b/src/api/index.ts
@@ -7,6 +7,7 @@
 import { LIVE, type LiveConfig } from '../config/live'
 import { demoAdapter } from './demoAdapter'
 import type { GiveMitzApi } from './contracts'
+import { routedModules } from './routedModules'
 
 const DEMO_ID = 'demo'
 type Live = GiveMitzApi
@@ -100,6 +101,7 @@ function routed(cfg: LiveConfig): GiveMitzApi {
       remove: async (cid, id, v) => (await pick(cid)).studio.remove(cid, id, v),
       brand: async (cid) => (await pick(cid)).studio.brand(cid),
     },
+    modules: routedModules(ready),
     billing: {
       checkout: async (cid, plan, o) => (await pick(cid)).billing.checkout(cid, plan, o),
       quote: async (cid) => (await pick(cid)).billing.quote(cid),
diff --git a/src/api/live/liveAdapter.ts b/src/api/live/liveAdapter.ts
index 84cf15b..150c08a 100644
--- a/src/api/live/liveAdapter.ts
+++ b/src/api/live/liveAdapter.ts
@@ -20,6 +20,7 @@ import { campaignFromAdmin, canonical, doubleHourFrom, draftFromInput, featureMo
 import type { LiveSession, VerifiedSession } from './session'
 import { createLiveStudio } from './studio'
 import { createLiveBilling } from './billing'
+import { createLiveModules } from './modules'
 
 const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
 const KIND_ACTIVITY: Record<string, string> = { tehillim: 'tehillim', torah: 'study', 'good-deed': 'kindness', volunteer: 'volunteer', quiz: 'riddle', group: 'class', event: 'homework', custom: 'custom' }
@@ -106,6 +107,15 @@ export function createLiveAdapter(cfg: LiveConfig, deps: LiveDeps): GiveMitzApi
     ownerPrices: async (id) => (await scopeFor(id)).api.ownerPrices(),
   })
   const needUuid = (id: string) => { if (!UUID.test(id)) throw new RejectedError('INVALID_ID') }
+  // R54 modules: owner writes go through the same scoped runtime and error mapping; participant calls use the report transport.
+  const modules = createLiveModules({
+    owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)),
+    missionVersion: async (id, missionId) => { if (!ownerCache.has(id)) await loadOwner(id); return ownerCache.get(id)?.missionVersions.get(missionId) },
+    invalidate: (id) => { ownerCache.delete(id) },
+    transport: (body) => transport(body),
+    findProfile: (id, pid) => creds.findProfile(id, pid, local),
+    local,
+  })
 
   // One owner load per campaign at a time: parallel callers (dashboard + queue mapping) share it instead of re-reading.
   const ownerLoading = new Map<string, Promise<Campaign>>()
@@ -173,6 +183,7 @@ export function createLiveAdapter(cfg: LiveConfig, deps: LiveDeps): GiveMitzApi
   const api: GiveMitzApi & { notifySession(s: VerifiedSession | null): void; dispose(): void } = {
     mode: 'live',
     signUpFirst: true,
+    modules,
     capabilities: { enrollment: !!cfg.turnstileSiteKey, reporting: true, checkout: !!cfg.accepted?.billing, autoApproval: !!cfg.accepted?.autoApproval, featureToggles: true, media: !!cfg.accepted?.publicMedia, results: !!cfg.accepted?.results, team: true }, // keep in sync with liveCapabilities()
     notifySession(s) {
       const key = s ? `${s.userId}:${s.sessionId}` : null
diff --git a/src/api/live/mappers.ts b/src/api/live/mappers.ts
index 6fee8fb..5b0beff 100644
--- a/src/api/live/mappers.ts
+++ b/src/api/live/mappers.ts
@@ -6,6 +6,7 @@ import { normalizeLevels, type Level } from '../../domain/app'
 import type { Campaign, CampaignState, Competition, FeatureId, FeatureState, Group, OrgKind, PlanId, Snapshot, Task, TaskKind, TemplateId, Color } from '../../domain/app'
 import { TEMPLATES } from '../../domain/app'
 import type { CampaignInput } from '../contracts'
+import { adminModuleFields, publicModuleFields } from './modules'
 
 type J = Record<string, unknown>
 const str = (v: unknown) => (typeof v === 'string' ? v : '')
@@ -113,6 +114,7 @@ export function campaignFromAdmin(rec: J, missions: J[] = []): Campaign {
     serverVersion: typeof rec.version === 'number' ? rec.version : undefined,
     runId: str(e.run_id) || str(rec.run_id) || undefined,
     source: 'owner',
+    ...adminModuleFields(rec),
   }
 }
 
@@ -195,6 +197,7 @@ export function fromSnapshotV2(d: J): { campaign: Campaign; snapshot: Snapshot;
     coverUrl: str(c.cover_url) || undefined, logoUrl: str(c.logo_url) || undefined,
     createdAt: start, demo: false, source: 'public',
     ...storyFields(d.story),
+    ...publicModuleFields(c),
   }
   const snapshot: Snapshot = {
     campaignId: campaign.id,
diff --git a/src/domain/app.ts b/src/domain/app.ts
index f6fc28a..9707c05 100644
--- a/src/domain/app.ts
+++ b/src/domain/app.ts
@@ -1,3 +1,4 @@
+import type { CampaignModules } from './modules'
 /**
  * App data model (wizard, public campaign page, participant, dashboard).
  * Shapes are server-shaped: anything authoritative (approved points, entitlement,
@@ -94,6 +95,8 @@ export interface Campaign {
   runId?: string
   /** live only: the projection this object came from. 'public' never carries private fields. */
   source?: 'owner' | 'public'
+  /** R54 modules (capabilities, daily challenge, reward shop). Absent = the server reports none: controls stay hidden / "בקרוב". */
+  modules?: CampaignModules
 }
 
 export interface Profile { id: string; name: string; groupId?: string; color: Color; restoreCode: string }
diff --git a/src/lib/errors.ts b/src/lib/errors.ts
index 41ab745..0803c1b 100644
--- a/src/lib/errors.ts
+++ b/src/lib/errors.ts
@@ -42,6 +42,14 @@ const REJECTED: Record<string, string> = {
   STUDIO_NOT_FOUND: 'העיצוב לא נמצא. אולי הוא נמחק בחלון אחר.',
   STUDIO_DEMO_STORAGE_FULL: 'אין מקום בדפדפן לשמור עוד עיצובים בהדגמה. מחקו עיצוב ישן ונסו שוב.',
   REQUEST_TOO_LARGE: 'העיצוב כבד מדי לשמירה. נסו תמונת רקע או לוגו קטנים יותר.',
+  // R54 modules (same texts as moduleErrorText in src/components/campaign/modules.tsx)
+  INVALID_FLASH_WINDOW: 'חלון הזמן לא תקין: הסיום צריך להיות בעתיד, אחרי ההתחלה, ועד 7 ימים.',
+  INVALID_QUIZ: 'החידון לא תקין: 2 עד 6 תשובות שונות, עד 80 תווים, ותשובה נכונה אחת מסומנת.',
+  VERSION_CONFLICT: 'המשימה השתנתה בינתיים (אולי בחלון אחר). רעננו את הדף ונסו שוב.',
+  CONFLICT: 'כבר ענו על החידון הזה, ולכן אי אפשר לשנות אותו.',
+  QUIZ_LOCKED: 'כבר ענו על החידון הזה, ולכן אי אפשר לשנות אותו.',
+  INVALID_INPUT: 'הפרטים לא תקינים. בדקו ונסו שוב.',
+  RATE_LIMITED: 'יותר מדי בקשות ברגע. חכו רגע ונסו שוב.',
 }
 const UNAVAILABLE: Record<string, string> = {
   CHECKOUT_NOT_ACCEPTED: 'התשלום המקוון עוד לא פתוח. אפשר להתחיל במסלול החינמי, או לפנות אלינו לשדרוג.',
@@ -61,6 +69,7 @@ const UNAVAILABLE: Record<string, string> = {
   STUDIO_NEWER_FORMAT: 'העיצוב הזה נשמר בעורך הישן בפורמט חדש יותר, ואי אפשר לפתוח אותו כאן.',
   STUDIO_INVALID_ANSWER: 'קיבלנו מהשרת תשובה לא צפויה, ולכן לא הצגנו אותה. נסו שוב בעוד רגע.',
   STATE_CHANGE_NOT_SUPPORTED: 'סיום ידני של קמפיין עוד לא פתוח. הקמפיין יסתיים לבד בזמן שנקבע.',
+  MODULE_NOT_CONNECTED: 'האפשרות הזאת עוד לא פתוחה בשרת הזה.',
 }
 
 /** A report's reason: a stable server code becomes its Hebrew text; free text (an organiser's note) is kept. */
```

## W2 fixes of W4's requests (done on this branch, in W2's files)
- R1: `campaign-page.css .cp__brand`, `dashboard.css .dsh__slogo` → `var(--font-logo)`; `tests/design-system.test.ts`
  PENDING now holds only `src/pages/start/start.css`.
- R4: `.tick`, `.pod` → `role="group"`; `sb__crown` → `role="img"`; `GroupPage .gp__rank` → `role="group"`;
  `ScreenPage .scr__clock` → `role="timer"`; brand → `<LogoMark tone="light" className="scr__brand" />`.
  `tests/a11y-sweep.test.tsx` KNOWN: campaign/group/screen entries removed (sweep green with zero allowance there).
- R6: dashboard `.dsh__bnav i`, `.dsh__snav i`, `.cal__d.is-today > span` and campaign `.gs__pct.is-over` →
  `color: var(--on-color)`.
- R7: CampaignPage smooth scroll → `auto` under prefers-reduced-motion.
- R9: `.cp__minenums`, `.ov__quick` → `repeat(2, minmax(0, 1fr))`; `.tk__appr .ui-seg` → `repeat(3, minmax(0, 1fr))`.
- NOT done (not W2's files): `src/pages/start/start.css` (`.st__grid` R9, `.st__logo` R1), `src/pages/start/glyphs.tsx`
  (R1), `StartPage .wz__prog` (R4). They belong to whoever owns `src/pages/start/**`.

## Notes for the integrator / W1
- Reward shop: participants get an entry + catalog/buy sheet only when the snapshot says `reward_shop === true` and the
  API is wired. There is **no owner UI** to manage the shop (catalog, `shop-toggle`, orders); the dashboard shows the
  status read-only. So in practice the shop stays closed until someone builds that screen (owner question #2).
- Proof: tasks with `proof_mode: REQUIRED` show only "דורש תמונה" (owner decision). There is **no photo upload UI** in the
  participant report flow, so such a report has no photo; what the server then does (refuse / keep pending) was not
  verified (owner question #3).
- Quiz tasks: the owner's approval toggle is hidden for them and bulk "all auto/all manual" skips them (the server
  grader needs verify_mode MANUAL).
