# API layer

Screens import only `api` from `src/api`. Mode is a deployment fact (`src/config/live.ts`):

- **demo** (no live config): `demoAdapter.ts`. Everything is flagged `demo: true` and lives in this browser.
- **live**: `live/boot.ts` loads on demand → `live/liveAdapter.ts` on top of the vendored R37 runtime
  (`src/vendor/gm`, synced by `scripts/sync-integration.mjs`, never edited by hand).
  The example campaign `demo` stays on the demo adapter and is marked; every other campaign is live, no fallback.

Errors are typed (`contracts.ts`): `UncertainError` (a write may have landed: retry explicitly with the same id),
`NetworkError`, `ForbiddenError`, `RejectedError(code)`, `UnavailableError(code)` (not connected/accepted: never success).
`lib/errors.ts` turns them into Hebrew.

Screen → adapter → server action: see `docs/LIVE_INTEGRATION_HE.md`.
