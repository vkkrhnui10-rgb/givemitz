# p2-brand (ws-brand)

## Shared-file edits
- none of the listed shared files. Touched outside my own new files: vite.config.ts (plugin + inline limit, font swap removed),
  package.json / package-lock.json (devDependency subset-font ^2.10.0), .gitignore, src/styles/fonts.css (rewritten),
  src/styles/fonts-public.css (deleted), src/styles/system.css (appended block), scripts/check-font-licence.mjs (rewritten),
  scripts/check-contrast.mjs (default list), src/components/app/billing.css (removed .bill__link), and class swaps in the
  phase-2 screens listed in backend/unified/evidence/unified/p2_brand.md. tests: design-system (fonts block), ws-participant-ui (.pv → .pa-pv).

## Release plan
- no SQL, no candidate, no release-plan line.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| brand fonts in every build | scripts/brand-fonts.ts, fonts.css | n/a | all screens | vite plugin | brand-fonts, design-system | Polin files | owner adds Polin | p2_brand.md | see branch |
| phase-2 brand pass | system.css + screens | n/a | 13 screens | n/a | brand-lint | browser screenshots not possible here | box manager chrome (features/boxes) | p2_brand.md | see branch |

## Owner questions
- Polin: add the 10 files to src/assets/fonts/polin/ (names in the report). Trial licence: buy the web licence before going live.
- Bingo: no licence text is in the repo (name table says "Commercial License", haksenstudio.com/license). Shipping it is the owner's decision.
