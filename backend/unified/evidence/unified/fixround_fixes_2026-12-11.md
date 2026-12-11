# Fixes for the fix-round review — 2026-12-11 ~03:20 UTC

Review: fixround_review_2026-12-11.md (independent read-only reviewer, findings 1–7).

| # | Finding | Status | Proof |
|---|---|---|---|
| 1 High | Owner reward-shop calls went to campaign-api (only campaign-workspace serves shop-*), and skipped the client gate | **Fixed.** `LiveModulesDeps.workspace` → `scope.api.workspace` (runtime policy: workspace shop-* needs `rewardShop`). New accepted token `reward-shop` → `acceptedFeatures.rewardShop`. Owner screen hidden on live unless the build accepted it (`ownerShopFor`) | tests/reward-shop-owner.test.tsx: fake now fails any shop call on the campaign-api path; new test "hidden unless this build accepted reward-shop" |
| 2 High | With 'private-proof', saving a photo task is refused by the client policy (needs proof + reportRecovery) | **Open, known (F1 in requests/integrator-followups.md).** 'private-proof' is in no build, so nothing user-facing breaks today. Needs a design choice (a) or (b) before that token is turned on | proof-flow.test.tsx pins the refusal |
| 3 Low | Task editor offered "automatic" for a server photo task when the build cannot edit photo settings → server refuses | **Fixed** (`Tasks.tsx`: no auto choice for a photo task unless photo settings are editable) | tests/task-modal-proof.test.tsx (fails with the old line: checked by reverting it) |
| 4 Low | One 403 on history hides history for every design in the session | **Fixed** (`studio.ts historyError`: 403 → STUDIO_NOT_FOUND for that design; only the client gate and 409 DISABLED hide history) | studio-history.test.tsx: 403 → STUDIO_NOT_FOUND |
| 5 Low | History button shown when the server has it but the build did not accept 'studio-history' | **Fixed** (`historyFor` also needs the build's acceptance) | studio-history.test.tsx: new assert, build not accepted → null |
| 6 Low | Demo only: local history can fill browser storage before a design save | **Fixed** (`demoStudio.ts writeMakingRoom`: older history versions give way before a design save fails) | studio-history.test.tsx: quota test (fails with the old plain write: checked by reverting it) |
| 7 Low | Cancel succeeded but a failed catalog re-read showed an error toast | **Fixed** (`RewardShop.tsx`: re-read errors no longer reported as a failed cancel) | code change; covered by existing cancel test |

Checks after the fixes: tsc clean; vitest 30 files 244/244; node 573/573; build and build:staging OK (font licence OK); r34 verify exit 0.
Nothing deployed (all client code).
