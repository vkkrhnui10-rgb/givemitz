# Design consistency: deviations, fixes, evidence (claude/ws-consistency)

Contract: `docs/DESIGN_CONTRACT.md`. Gate: `node scripts/check-design-tokens.mjs` (in `npm test` via `tests/design-tokens.test.ts`),
exceptions in `scripts/design-tokens-allow.json`. Browser: headless Chromium (@sparticuz/chromium + puppeteer-core, outside the
repo), demo build (`npm run build:public`) of ca75595 (before) and of this branch (after), served on localhost.
Screenshots: 390×844 (phone, touch) and 1440×900, viewport only. `before/`, `after/`, `reference/` (home + dashboard Overview).
Sheet for the owner: `comparison-sheet.jpg` (19 rows: reference | before | after at 390), also in 3 parts.

## Hard-coded values (owner's raw count `grep -o '#hex'` / `radius: …px`, before → after)
| file | hex | px radii | what is left and why |
|---|---|---|---|
| studio/editor.css | 42 → 42 | 49 → 49 | studio thread owns it this round; exact list in `requests/p2-consistency-studio.md` |
| features/boxes/boxes.css | 83 → 83 | 0 | boxsound worker owns it; its 4 token requests added to tokens.css (`--box-*`) |
| campaign/campaign-page.css | 183 → 137 | 31 → 22 | all 137 / 22 inside `.tpl-*` campaign themes or `calc(var(--tpl-r) …)` (allowed) |
| dashboard/dashboard.css | 55 → 0 | 11 → 0 | |
| start/start.css | 48 → 3 | 7 → 0 | 3 = wizard thumbnail of the luxury theme (allowlisted, theme palette) |
| components/app/app.css | 58 → 56 | 1 → 0 | 56 = the `.tpl-*` theme definitions themselves (allowed) |
| campaign/group-page.css | 28 → 0 | 1 → 0 | |
| features/city/city.css | 20 → 0 | 2 → 0 | navy board/TV → GiveMitz slate (`--ink-deep`) |
| screen/screen.css | 17 → 2 | 1 → 0 | 2 = night theme on the big screen (`.scr.tpl-night`) |
| studio/studio.css | 12 → 12 | 16 → 16 | studio thread (fix list) |
| branches/branches.css, shirt.css, launch.css, ops.css, shop.css, schools.css, generator.css, control.css, modules.css, double-hour.css | 27 → 0 | 31 → 2 | 2 = `calc(var(--tpl-r, …) + 4px)`: derived from the campaign theme radius (allowed) |
| home/hero.css, demo.css | 10 → 10 | 2 → 2 | home is the reference and stays pixel-identical: drawn phone mockup (allowlisted) |
Gate count (themes excluded): 496 → 0 failing; 183 allowlisted in 7 files (boxes 52, studio 120, home 7, start 3; listed in the allowlist).

## Per screen (390 / 1440)
| screen | deviation from the contract | fix | status |
|---|---|---|---|
| studio, editor | own 36 px toolbar buttons, 49 px radii, own colours, mono font, raw self-styled buttons; axe: heading-order (studio), button-name on phone save (editor) | not touched (studio thread active); exact list in `requests/p2-consistency-studio.md` | listed |
| boxes | own close button and palette (52 hex) | not touched (boxsound owns it); its token requests added | listed |
| city hub / manage / join | own width (980/720 in city.css), back link with/without arrow | `.ui-page` frame, `<BackLink>` | fixed |
| city board + city TV | navy world (`#0d1535`, `#f3f5ff`, `#3be28b`, `#9fd3ff`) | slate `--ink-deep`, `--white`, `--spark`, `--sky-soft` | fixed |
| shop (owner) | aria-labels did not contain the visible text (label-content-name-mismatch) | "עריכה: …", "הסתרה: …" | fixed |
| shop / participant (campaign page) | locked badges at 55 % opacity failed contrast; board, ticker, final call outside landmarks | readable label, dim icon; named sections | fixed |
| modules | ok (kit) | tokens only | fixed |
| checkout (פרסום וחבילה) | address field widened the phone page by 8 px (320–414) | `.st2__slug { min-width: 0 }` | fixed |
| pay | no way back | `<BackLink>` in the AppBar | fixed |
| generator, pack, duplicate | own width/gap, plain ghost button as back | `.ui-page`, `<BackLink>` | fixed |
| schools (teacher, claim) | own width 760, "חזרה" without arrow | `.ui-page` (claim: narrow), `<BackLink>` | fixed |
| big screen (campaign TV) | navy default background outside any theme | `--ink-deep` (night theme keeps its navy) | fixed |
| account (purchases) | own width 820 | `.ui-page` | fixed |
| control | English title "Control", own width and title size | "לוח בקרה" in `.ui-page-head`, `.ui-page` | fixed |
| dashboard (all tabs) | `<main role="tabpanel">` removed the main landmark → axe region/landmark errors | real `<main>` around the content | fixed (no visual change) |
| home | account links outside landmarks on phones | `<nav aria-label="חשבון">` | fixed (no visual change) |

## Reference screens unchanged
`reference/pixel-diff.txt`: home + Overview, both builds, animations off, clock frozen, full page. Overview: only the demo
URL line differs (server port 4801 vs 4802). Home: only the live demo inside the drawn phone (timer-driven events, countdown
seconds, `reference/pixel-diff-home-live-demo.jpg`); the same kind of difference appears comparing the old build with itself.

## QA (`qa-320-1440-axe.jsonl`)
Every screen at 320, 360, 390, 414 (phone, touch) and 768, 1024, 1280, 1440: page not wider than the viewport, no clipped or
off-screen text; axe-core 4.x (WCAG rules, all impacts) at 390 and 1440. Result: 39 of 42 runs fully clean; the 3 runs with
findings are studio (390, 1440) and editor (390) (listed for the studio thread). Home and Overview clean.

## Checks (this tree)
`npx tsc -b` → 0 · `npm test` → 60 files / 562 tests passed (`tests/boxes-hero.test.tsx` once timed out under load while
two browsers ran, passes alone and in the full rerun) · `npm run build`, `build:public`, `build:staging` → OK (font gate, CSP) ·
`backend/unified: node --test tests/*.test.mjs` → pass 685 fail 0 · `node scripts/check-contrast.mjs` → 144 rules, 0 below AA ·
`node scripts/check-design-tokens.mjs` → OK, 0 violations (183 allowlisted in 7 files) · `python3 backend/operations/r34_verify_release.py` → rc 0 (no candidate).
