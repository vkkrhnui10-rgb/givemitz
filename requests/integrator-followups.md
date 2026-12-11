# Integrator follow-ups (after applying requests/ws-fix-studio.md and requests/ws-fix-app.md)

Open items found or carried over while applying the requests on claude/integration. Nothing here is deployed.

## F1 (D6, from ws-fix-app R3) — a photo task cannot be saved from the app yet, even with 'private-proof' accepted

Checked the server path (code read only, no call):
- The app saves a task through `campaign-api` action `admin-save-draft-mission` (not campaign-workspace; there is no
  other mission-save route). `backend/unified/supabase/functions/campaign-api/index.ts` (around line 910) passes the
  whole `spec` to `gm_save_mission_s39(p_spec)`, so `proof_mode` reaches the RPC. The R3 private-proof candidate
  makes `gm_save_mission_s39` accept `proof_mode` (NONE / OPTIONAL / REQUIRED) and the table check requires MANUAL
  verify for OPTIONAL/REQUIRED. The Edge function refuses OPTIONAL/REQUIRED with 409 MODULE_LOCKED unless
  `GIVEMITZ_PRIVATE_PROOF_ENABLED=true` is set on that project (owner step, project config).
- The blocker is in the CLIENT: the vendored runtime's `feature-policy.mjs › routeAllowed` refuses
  `admin-save-draft-mission` with `proof_mode` other than NONE unless `capabilities.proof`, and `resolveCapabilities`
  sets `proof = proof && reportRecovery`. `src/api/live/liveAdapter.ts` passes neither `proof` nor `reportRecovery`
  in `acceptedFeatures`, so in a 'private-proof' build the save stops with `FEATURE_NOT_ACCEPTED` before any request
  (pinned by `tests/live-adapter.test.ts › proof_mode with private-proof accepted …`). `proof_mode: 'NONE'` goes out.
- Not fixed here on purpose: turning on `reportRecovery` switches the participant report queue to the durable
  session (`product-runtime.mjs`, openParticipant), i.e. a change to the one report/recovery path, and the app's D6
  photo flow uses its own campaign-proof client, not the runtime's proof queue. Decide one of:
  (a) accept `proof` + `reportRecovery` together and move the participant photo flow onto the runtime's durable
      queue (bigger change, needs review and tests), or
  (b) change `feature-policy.mjs` (backend source + vendored copy, keep byte-identical, update MANIFEST.sha256) so
      the owner mission-save check uses its own flag (e.g. `proofMode`, configurable, no reportRecovery dependency),
      and pass it from `cfg.accepted.privateProof`.
  Until then 'private-proof' must stay out of VITE_GM_ACCEPTED (it is out of every current build).
- Also not verified: that `missionSpec` forces MANUAL for a photo task on the wire (the code does, but the request
  never leaves the client today, so no test can observe it). The create path (`create-campaign` draft tasks) does
  not send proof_mode at all; a photo requirement can only be set by editing a task after creation.

## F2 (D6, ws-fix-app R4) — deploy order for 'private-proof' (owner approval needed, NOT done)

Copied from requests/ws-fix-app.md R4:

`private-proof` in VITE_GM_ACCEPTED only after: campaign-proof deployed to staging with its storage config
(owner's step, secrets), R2 + R3 applied, and one end-to-end upload → report → owner sees it accepted on staging.
Release-plan entry suggestion (backend/operations/r34_release_plan.json): frontend gate token `private-proof`,
depends on Edge `campaign-proof`. Proof review in the dashboard (owner reads a proof via the `read` action) is NOT
built in this round: owners approve photo reports without seeing the photo until it is.

Integrator note: R2 and R3 are now applied on claude/integration; F1 above must be resolved before the end-to-end
check can pass. The release-plan entry was NOT added (not part of this round's instructions).

## F3 (D1, ws-fix-studio R4 step 3) — owner step for studio history

Add `studio-history` to VITE_GM_ACCEPTED only once R53 is applied on that project and the Edge flag
`GIVEMITZ_R28_STUDIO_HISTORY_ENABLED` is set there. The client gate no longer needs `studio-pro` for the two
studio-editor history routes (feature-policy changed, backend + vendored copy identical).
