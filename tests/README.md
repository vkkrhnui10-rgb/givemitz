# Tests
- `npx vitest run` — contract tests of the live adapter against the vendored R37 runtime with a mocked transport.
- `tests/e2e-live-*.mock.py` — Playwright journeys against a LIVE build with every network call mocked
  (build with `VITE_GM_SUPABASE_URL=https://mockproject00000000.supabase.co VITE_GM_PUBLISHABLE_KEY=sb_publishable_mock`
  [+ `VITE_GM_TURNSTILE_SITE_KEY=...` for the participant journey], serve with `vite preview`; ports in the scripts).
None of these is database, Edge, provider or staging acceptance.
- `tests/acceptance/ui-sweep.mjs` and `tests/acceptance/lighthouse.mjs` — local UI acceptance sweep (axe, overflow, RTL, live-vs-demo
  separation, outage/unknown-slug states at 390/768/1440) and local Lighthouse. Need puppeteer + lighthouse via NODE_PATH; see
  `backend/unified/evidence/acceptance_2026-12-10/README_HE.md`. Also not staging acceptance.
