# Phase 2, integration round 1 (2026-12-11, 09:20–09:50 UTC)

Base claude/integration @ d09c352. Merged in candidate order, each with --no-ff:
- claude/ws-boxes @ edc3256 (R56 surprise boxes) → dabfb57
- claude/ws-generator @ 67e7378 (R57 generator, library, duplication)
- claude/ws-ops @ 7a117de (R58 analytics, automations, organization)
- claude/ws-participant @ fed4d98 (R59 advanced missions, photo proof, participant area, PWA)
- claude/ws-commerce @ 32b9c12 (R60 purchase journeys, platform admin, landing pages)

Conflicts: only additive registration lines in shared files (campaign-api/index.ts imports and dispatch lines, contracts.ts, api/index.ts,
live/liveAdapter.ts, demoAdapter.ts, config/live.ts tokens, App.tsx/router.ts routes, errors.ts, Features.tsx, vite.config.ts plugins,
CampaignPage.tsx). All kept from both sides; config/live.ts token lists merged item by item; vite plugins = [..., pwa(), ..., marketingPages(origin)];
CampaignPage keeps E's MyProgress (onArea) + MyArea and A's MyBoxesSlot after it.

Release plan: R56–R60 added with the sha256 of the merged files (= the workers' reported values); r34_verify_release ORDER extended.
`VERIFIED SOURCE ONLY: 46 baseline migrations, 34 ordered candidates`.

One test changed: tests/r39-auto-approval.test.mjs treated any mention of gm_save_mission_s39 in a later candidate as "touching" it.
R57 CALLS it (duplication through the canonical function). The check now refuses CREATE/ALTER/DROP FUNCTION of the two R39 functions only.

Checks on the merged head:
- tsc clean
- vitest 42 files, 413/413
- node --test 630/630 (after the r39 test fix; 629/630 before)
- npm run build, build:public, build:staging: OK, font check OK (no Polin/Bingo)
- Local PG16 (/tmp/pg16-p2int, port 54371), all 46 migrations + 34 candidates built cleanly; full pg17 suite 36/37 PASS incl.
  R56_DB_QA_PASS, R57_DB_QA_PASS, R58_DB_QA_PASS, R59_DB_QA_PASS, R60_DB_QA_PASS together. The 1 FAIL is r35 (its own PG17
  preflight; known D11, fails identically on d09c352). Campaigns left after rollback: 0.

Not done here: real browser / phone pass (no browser in this environment); nothing applied or deployed to staging (needs the owner's yes).
