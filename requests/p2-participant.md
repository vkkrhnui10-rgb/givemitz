# P2 worker E (participant) — requests for the integrator

Branch `claude/ws-participant` (from `claude/integration` @ d09c352). Evidence: `backend/unified/evidence/unified/p2_participant_gamification_proof_pwa.md`.

## Release-plan line (add to `backend/operations/r34_release_plan.json`, after R55)
```json
{ "path": "unified/supabase/candidates/r59_participant_proof_candidate.sql", "sha256": "f1cd08296461e1a2e76215c3160f69f1c97041717ebce1f7d104ad9e9d5a7312" }
```
Test: `backend/unified/tests/r59_participant_proof_pg17.sql` → `R59_DB_QA_PASS`. R59 redefines no existing function; it adds a
BEFORE INSERT trigger on `submissions` (fires after `gm_mission_schedule_before_insert`, alphabetical). Other candidates that
add BEFORE INSERT triggers on `submissions` should be checked for ordering only.

## Shared-file edits (all small, additive, marked `ws-participant`)
- `src/api/contracts.ts`: import type `ParticipantKitApi`; optional `participantKit?` on GiveMitzApi; `hasProof?` on StaffQueueRow.
- `src/api/index.ts`: import `routedParticipantKit`; one line `participantKit: routedParticipantKit(ready, …)`.
- `src/api/live/liveAdapter.ts`: `proofMode` in acceptedFeatures (F1); `participantKit` (create + property); `hasProof` from
  `has_proof` in reports.list and team.queue.
- `src/api/demoAdapter.ts`: import; submit = idempotent by id + R59 refusals + required photo + `hasProof`; decide → delete-on-reject
  (demo); features list/set backfill a feature added later; `'streak'` in DEFAULT_FEATURES.
- `src/api/live/mappers.ts`: `streak: 'streaks'` in MODULE_OF and ALL_FEATURES.
- `src/domain/app.ts`: FeatureId `'streak'`; `Report.hasProof?`.
- `src/config/live.ts`: accepted token `mission-rules` → `missionRules`.
- `backend/unified/supabase/functions/campaign-api/index.ts`: one import + two action blocks (`participant-missions`, `admin-mission-rules`).
- `backend/unified/integration/feature-policy.mjs` + `src/vendor/gm/integration/feature-policy.mjs` (byte-identical) +
  `src/vendor/gm/MANIFEST.sha256`: `proofMode` gate (F1 option b).
- Also touched (not on the shared list): `CampaignPage.tsx` (tags/locks/MyArea/notes/daily-surprise rotation), `Features.tsx`,
  `Tasks.tsx`, `StaffPage.tsx`, `ProofSheet.tsx`, `api/live/proof.ts`, `useParticipant.ts`, `lib/errors.ts`, `main.tsx`
  (one `registerShell()`), `vite.config.ts` (one `pwa()` plugin), `campaign-proof/index.ts` + `core.mjs`,
  tests `live-adapter.test.ts`, `proof-flow.test.tsx`, `participant-report-opts.test.tsx` (expectations updated: F1 resolved,
  demo simulates the photo flow).
- `src/features/participant/slots.tsx`: `registerParticipantSlot('pending-boxes', Component)` for worker A (empty = nothing shown).

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Features truth (bonus, surprise lock, streak, double hour card) | Features.tsx, OwnerCards.tsx | existing modules + admin-adjust-score + R49 | yes | demo + live | ws-participant-ui (3) | — | scheduled windows (R33) card is worker D's | evidence §Client | 613a30c |
| Multi-step / unlocked-by / group / shared tasks | participantKit*, OwnerCards, RuleTag, MyArea | R59 + campaign-api | owner editor + participant tags/locks | demo full; live behind `mission-rules` | pg17 R59, node r59, kit + UI tests | R59 apply + campaign-api redeploy + token | group page / public snapshot do not show shared progress (credential view only) | R59 §, tests | 9f4c6f4…6e56bc4 |
| Group/shared completion notes (in-app) | notes.ts, useMissionRules | R59 reads | toast + list, opt-in | demo + live | kit test | — | no push (by spec) | — | 613a30c |
| Photo proof: compress, upload, retry, minors' text | imageCompress, proof.ts, ProofSheet | R3 + campaign-proof | yes | demo; live behind `private-proof` | kit + UI + proof-flow tests | campaign-proof deploy (owner) | real-camera check in a browser | — | e034109 |
| Photo review (owner/guide) | OwnerCards ProofViewer, Tasks, StaffPage | campaign-proof `read` (R3 scope) | yes | demo; live behind `private-proof` | UI test (demo) | deploy | — | — | 613a30c |
| Photo retention + delete-on-reject | R59, campaign-proof retention/policy, ProofPolicyCard | R59 | owner card | demo; live behind `private-proof` | pg17 + node | scheduler + secret (owner) | — | R59 § | 5277eec |
| F1 owner photo setting | feature-policy proofMode, liveAdapter | R3 | Tasks modal | live behind `private-proof` | node + live-adapter test | — | — | — | 5277eec |
| Personal area | MyArea.tsx | existing achievements/private-rank/history/shop | yes | demo + live | UI test | — | pending boxes = worker A slot | — | 613a30c |
| Offline queue replay (same id) | useParticipant.ts | existing idempotency | banner + history | demo + live | offline test (4) | — | — | — | e034109 |
| PWA (manifest, icons, SW app shell) | scripts/pwa-plugin.ts, pwa.ts | none | install in MyArea | all builds | kit test (SW + manifest) | — | real-device install check | — | e034109 |

## Owner questions / approvals (nothing done without a yes)
1. Deploy `campaign-proof` (with R2 private-bucket secrets) and set `GIVEMITZ_PRIVATE_PROOF_ENABLED=true`; then add `private-proof`
   to VITE_GM_ACCEPTED after one end-to-end upload → report → owner sees the photo on staging.
2. Retention sweep: set `GIVEMITZ_PROOF_RETENTION_KEY` (≥32 random chars) on campaign-proof and a daily scheduler POST with
   `x-proof-action: retention` + `x-retention-key`. Is 30 days after the campaign end the right number? (one constant in R59 + `PROOF_RETENTION_DAYS`).
3. Apply R59 on staging, redeploy `campaign-api`, then add `mission-rules` to VITE_GM_ACCEPTED.
4. Live photos travel as PNG (campaign-proof accepts only a canonical PNG, which is what strips metadata server-side). The
   spec said JPEG ~0.8: switching needs a JPEG validator/re-encoder in campaign-proof. Keep PNG?
5. Daily surprise: in live it is a raffle ticket and stays locked. Want a non-chance, no-points "kind act of the day" (as in the
   demo) on live? It needs a small server switch (new module key or a column), not built.
6. Group bonus (points to a whole group) does not exist on the server; only the personal audited correction. Build it?
