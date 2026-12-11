# Fix-round review: eb6d6d2..88725b4 (claude/integration)

Checks run, read-only: `npx vitest run` 240/240 pass, `npx tsc -b` clean, `node --test` in backend/unified 573/573 pass.
The two copies of feature-policy.mjs are byte-identical, and MANIFEST.sha256 matches (`sha256sum -c` is clean).
There are no service-role keys or secrets in src/ or dist-public/, and no Bingo or Polin font in dist-public.
Proof script: /home/claude/review-scratch/gates.test.mjs (passes; it shows that F1 and F2 happen).

## Findings

1. **High**: src/api/live/modules.ts:99 with liveAdapter.ts:112. The live owner reward-shop calls are sent to the wrong endpoint, and they skip the client gate.
   `shopOwner` sends `shop-*` through `d.owner`, which calls `scope.api.campaign()`, which posts to **campaign-api**. Only **campaign-workspace** serves `shop-catalog/toggle/save-item/orders/resolve` (campaign-workspace/index.ts:109). campaign-api answers 400 "Unsupported action".
   Scenario: the server reports `capabilities.reward_shop=true`. Features shows "ניהול החנות: פריטים והזמנות", and every catalog, toggle, save and resolve call fails with a generic error.
   The client also uses `createRewardShopOwner({enabled:true})` on method `campaign`, so the runtime rule `workspace shop-* → c.rewardShop` never applies. The runtime's own `campaign.rewardShop` owner client (product-runtime) is the gated, correct path. The tests mock `d.owner`, so they do not catch this.

2. **High**: src/api/live/liveAdapter.ts:76 with :180. With 'private-proof' accepted, the owner cannot save a photo task.
   `missionSpec` sends `proof_mode:'REQUIRED'|'OPTIONAL'`. Feature-policy refuses `admin-save-draft-mission` with a proof_mode other than NONE unless `c.proof`, and `c.proof` needs both `proof` and `reportRecovery` in acceptedFeatures. Line 76 passes neither.
   Scenario: build with VITE_GM_ACCEPTED=private-proof. In TaskModal the owner sets "חובה לצרף" and saves. The runtime throws FEATURE_NOT_ACCEPTED, and the save loop at :340 can leave other tasks partly saved.

3. **Low**: src/pages/dashboard/tabs/Tasks.tsx:131 with liveAdapter.ts:180-181. On a build without 'private-proof', a server task with proof can be set to auto approval, and the save is rejected.
   `t.proof` is mapped from the server whatever the build accepts (mappers.ts:55). When private-proof is not accepted, `proof` is undefined and the task goes out with `verify_mode:'AUTO_TRUSTED'` and no proof_mode.
   Scenario: auto-approval is accepted and private-proof is not. A task has proof_mode REQUIRED on the server. In TaskModal the owner picks "אוטומטי". The DB check (proof_mode='NONE' OR verify_mode='MANUAL') rejects the save. The list button and bulk "auto" are already guarded; only the modal is not.

4. **Low**: src/api/live/studio.ts:64 with StudioTab.tsx:201. Any 403 on history hides history for every design in the tab.
   Scenario: a design is deleted in another tab, then history-list returns 42501 → 403 → 'off'. `setHistOff(true)` then removes the history button from all the other designs for the session.

5. **Low**: src/pages/dashboard/studio/history.ts:29. The history button shows when the server reports `studio_history_v1` but this build did not accept 'studio-history'.
   `historyFor` checks only the server cap, not `LIVE.accepted.studioHistory`. Scenario: the button appears, the first click hits the runtime FEATURE_NOT_ACCEPTED, and the sheet shows "not available". It fails closed, but the feature is visible while its client gate is off.

6. **Low**: src/api/demoStudio.ts:30/110 (demo only). Saved history can take up the browser storage and make a later design save fail.
   `writeHist` trims history only when its own write fails, never to make room for designs. Scenario: a few designs with large image backgrounds, saved several times, fill the quota. The next `write()` throws STUDIO_DEMO_STORAGE_FULL. This contradicts the comment that "a save never fails for them".

7. **Low**: src/pages/dashboard/parts/RewardShop.tsx:111. A cancel that succeeded can be reported as an error.
   After `shopResolve` succeeds, an exception from `shopCatalog` reaches the catch and toasts an error even though the order was cancelled.

No other real bugs found in: the messages.mjs sanitiser (same behaviour as the old regex), the r28/r34 test changes, the harness roles, the demo/live separation of the proof flow (proofApiFor returns null for the demo), HistorySheet and ProofSheet layout at 320px (the modal becomes a bottom sheet and the footer buttons wrap).
