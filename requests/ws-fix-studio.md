# ws-fix-studio → integrator requests (D1: studio version history)

Branch `claude/ws-fix-studio`. Everything below is outside my files. Until these land, the history panel is
**hidden in every live campaign** (fail closed) and works on the marked demo campaign in a demo-only build.
My code reads all of these defensively, so they can land in any order and nothing breaks before or after.

## R1. `src/api/contracts.ts` — StudioApi gets the history methods (types live in `src/domain/studio.ts`)

```diff
-import type { … , StudioFont, … } from '../domain/studio'
+import type { … , StudioFont, StudioHistoryApi, … } from '../domain/studio'
 …
-export interface StudioApi {
+export interface StudioApi extends StudioHistoryApi {
   /** Which flyer and message types the server allows right now (depends on the campaign phase). */
```
`StudioHistoryApi` = `history(campaignId, id): Promise<StudioRevisions>` and
`historyGet(campaignId, id, version): Promise<StudioRevisionDoc>`. `createLiveStudio` and `createDemoStudio`
already return `StudioApi & StudioHistoryApi`. After R1, `historyOf()` in the UI simply always finds them.

## R2. `src/api/index.ts` — the routed live api must forward them (today it drops them, so live builds never see history)

```diff
       fonts: async (cid) => (await pick(cid)).studio.fonts(cid),
+      history: async (cid, id) => (await pick(cid)).studio.history(cid, id),
+      historyGet: async (cid, id, v) => (await pick(cid)).studio.historyGet(cid, id, v),
       // A demo campaign saves everything locally; a live one only what this deployment accepted.
```
(Before R1 this needs a cast or `as StudioApi & StudioHistoryApi` on the `studio` object; after R1 it type-checks as is.)

## R3. `src/domain/modules.ts` + `src/api/live/modules.ts` — map `capabilities.studio_history_v1` (W1 contract §2)

```diff
 // src/domain/modules.ts
-export interface ModuleCaps { dailyChallenge: boolean; flashTasks: boolean; quiz: boolean; rewardShop: boolean; raffles: false; wheel: false }
+export interface ModuleCaps { dailyChallenge: boolean; flashTasks: boolean; quiz: boolean; rewardShop: boolean; raffles: false; wheel: false; /** studio-editor history (R53 + GIVEMITZ_R28_STUDIO_HISTORY_ENABLED) */ studioHistory?: boolean }

 // src/api/live/modules.ts, adminModuleFields
-    const caps: ModuleCaps = { dailyChallenge: x.daily_challenge === true, flashTasks: x.flash_tasks === true, quiz: x.quiz === true, rewardShop: x.reward_shop === true, raffles: false, wheel: false }
+    const caps: ModuleCaps = { dailyChallenge: x.daily_challenge === true, flashTasks: x.flash_tasks === true, quiz: x.quiz === true, rewardShop: x.reward_shop === true, raffles: false, wheel: false, studioHistory: x.studio_history_v1 === true }
```
Same commit must update `tests/modules-core.test.ts:27` (it `toEqual`s the caps object):
```diff
-    expect(m.caps).toEqual({ dailyChallenge: true, flashTasks: true, quiz: false, rewardShop: true, raffles: false, wheel: false })
+    expect(m.caps).toEqual({ dailyChallenge: true, flashTasks: true, quiz: false, rewardShop: true, raffles: false, wheel: false, studioHistory: false })
+    expect(adminModuleFields({ capabilities: { studio_history_v1: true } }).modules!.caps!.studioHistory).toBe(true)
```
Checked locally (applied R1+R2+R3 in a scratch tree, then reverted): `tsc -b` clean; studio, studio-history and
modules tests pass except that one `toEqual`, which the diff above fixes.

`src/pages/dashboard/studio/history.ts › historyFor(c)` reads `modulesOf(c)?.caps.studioHistory === true` (demo
campaign: always). Optional field, so existing `ModuleCaps` literals keep compiling. Suggested test line for
`tests/modules*.test.ts`: `adminModuleFields({capabilities:{studio_history_v1:true}}).modules.caps.studioHistory === true`,
and `false` when absent.

## R4. Client gate in the vendored runtime (decision for integrator / server worker)

`backend/unified/integration/feature-policy.mjs` (and its copy `src/vendor/gm/integration/feature-policy.mjs`)
still blocks `studioEditor('history-list'|'history-get')` unless BOTH `studioHistory` and `studioV2Save` are
accepted (pre-R53 rule: history used to be schema-2 only). The live adapter passes neither `studioHistory` nor (by
default) `studioV2Save`, so today every live history call stops in the client with `FEATURE_NOT_ACCEPTED` — my
adapter turns that into the calm "not available" state (covered by a test), nothing is sent.

To actually open history in live after R53 + `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`:
1. `src/config/live.ts`: `accepted.studioHistory = accepted.has('studio-history')` (same pattern as `studio-pro`), and
   `src/api/live/liveAdapter.ts:76`: `acceptedFeatures: { …, studioHistory: !!cfg.accepted?.studioHistory }`.
2. Recommended: in `feature-policy.mjs` (backend source + vendor copy, kept identical) drop the `studioV2Save`
   dependency **for the two studio-editor routes only**, matching R53/Edge (`studio-editor/index.ts` says history
   "no longer depends on the schema-2 save flag"):
   ```diff
   -c.studioHistory=c.studioHistory&&c.studioV2Save;
   +// R53: studio-editor history serves schema 1 and 2; the schema-2 pro host still checks saveEnabled itself.
   ```
   ```diff
   -  if(['history-list','history-get'].includes(action))return c.studioHistory===true&&c.studioV2Save===true;
   +  if(['history-list','history-get'].includes(action))return c.studioHistory===true;
   ```
   This changes two backend tests that assert the old dependency: `tests/r34-feature-policy.test.mjs` (studioHistory
   alone → false) and `tests/r28-history.test.mjs` (opts `{studioHistory:true}` → FEATURE_NOT_ACCEPTED on the raw
   client). `studio-pro-host.mjs` keeps `historyAllowed` = save && history, so the pro host is unchanged.
   Without step 2, history opens only in deployments that also accepted `studio-pro`.
3. Owner step after acceptance: add `studio-history` to `VITE_GM_ACCEPTED` (only once R53 is applied and the Edge
   flag is set on that project).

## R5. Release plan
No server change from me (no candidate, no Edge change). Nothing to add to `r34_release_plan.json`.

## Optional (not needed for green): error texts
I reused existing codes so `tests/error-codes.test.ts` stays green: aged-out version → `RejectedError('STUDIO_NOT_FOUND')`,
"no history here" → `UnavailableError('FEATURE_NOT_ACCEPTED')`. The panel never shows `errorText` for those (it has
its own calm Hebrew lines). If you prefer distinct codes, add `REVISION_GONE` / `HISTORY_UNAVAILABLE` texts to
`src/lib/errors.ts` first and I (or you) can switch the two `new …Error(...)` calls in `src/api/live/studio.ts`,
`src/api/demoStudio.ts` and `historyFailure()`.
