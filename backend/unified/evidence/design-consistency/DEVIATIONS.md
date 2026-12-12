# Design consistency: deviations, fixes, evidence (claude/ws-consistency)

Contract: `docs/DESIGN_CONTRACT.md`. Gate: `node scripts/check-design-tokens.mjs` (in `npm test` via `tests/design-tokens.test.ts`),
exceptions in `scripts/design-tokens-allow.json`. Browser: headless Chromium (@sparticuz/chromium + puppeteer-core, outside the
repo), demo build (`npm run build:public`) of ca75595 (before) and of this branch (after), served on localhost.
Screenshots: 390×844 (phone, touch) and 1440×900, viewport only. `before/`, `after/`, `reference/` (home + dashboard Overview).
Sheet for the owner: `comparison-sheet.jpg` (19 rows: reference | before | after at 390), also in 3 parts.

## Hard-coded values (owner's raw count `grep -o '#hex'` / `radius: …px`, before → after)
| file | hex | px radii | what is left and why |
|---|---|---|---|
| studio/editor.css | 42 → 0 | 49 → 0 | studio pass (claude/ws-studiofix): also 15 rgba → 0, 67 px font sizes → 18 (all left are samples: text-design art, add-text samples, stickers, font-picker and effect samples) |
| features/boxes/boxes.css | 83 → 83 | 0 | boxsound worker owns it; its 4 token requests added to tokens.css (`--box-*`) |
| campaign/campaign-page.css | 183 → 137 | 31 → 22 | all 137 / 22 inside `.tpl-*` campaign themes or `calc(var(--tpl-r) …)` (allowed) |
| dashboard/dashboard.css | 55 → 0 | 11 → 0 | |
| start/start.css | 48 → 3 | 7 → 0 | 3 = wizard thumbnail of the luxury theme (allowlisted, theme palette) |
| components/app/app.css | 58 → 56 | 1 → 0 | 56 = the `.tpl-*` theme definitions themselves (allowed) |
| campaign/group-page.css | 28 → 0 | 1 → 0 | |
| features/city/city.css | 20 → 0 | 2 → 0 | navy board/TV → GiveMitz slate (`--ink-deep`) |
| screen/screen.css | 17 → 2 | 1 → 0 | 2 = night theme on the big screen (`.scr.tpl-night`) |
| studio/studio.css | 12 → 0 | 16 → 0 | studio pass: 8 rgba → 0, 27 px font sizes → 4 (WhatsApp look-alike bubble text/time, emoji buttons) |
| branches/branches.css, shirt.css, launch.css, ops.css, shop.css, schools.css, generator.css, control.css, modules.css, double-hour.css | 27 → 0 | 31 → 2 | 2 = `calc(var(--tpl-r, …) + 4px)`: derived from the campaign theme radius (allowed) |
| home/hero.css, demo.css | 10 → 10 | 2 → 2 | home is the reference and stays pixel-identical: drawn phone mockup (allowlisted) |
Gate count (themes excluded): 496 → 0 failing; 183 allowlisted in 7 files (boxes 52, studio 120, home 7, start 3; listed in the allowlist).

## Per screen (390 / 1440)
| screen | deviation from the contract | fix | status |
|---|---|---|---|
| studio, editor | own 36 px toolbar buttons, 49 px radii, own colours, mono font, raw self-styled buttons; axe: heading-order (studio, message tab), button-name on the phone share button (editor), contrast of the WhatsApp time stamp (message tab) | see “Studio pass” below | fixed |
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

## Studio pass (claude/ws-studiofix, base claude/integration @ 84b03e1)
Fix list `requests/p2-consistency-studio.md`. Gate without the studio folder entry: 0 violations; only two narrow FlyerEditor
entries remain (font-picker rows = samples of the flyer font they pick; colour swatches = the colour they pick).
- Tokens: every colour, radius, shadow (`--sh-*`, translucent via `rgb(var(--ink-deep-rgb) / a)`), spacing (`--sp-*`, odd
  values snapped up: 6→8, 10→12, 14→16), UI text size (`--fs-xs/sm/body/h3`) and duration (`--dur*`) in editor.css and studio.css.
  WhatsApp preview uses `--wa-*`; colour wheel uses the brand colours; key caps `--font-mono`. Dead rules removed (sd-docs, sd-link…).
- Parts: context bar, zoom, steppers, message format bar → `<IconBtn>`/`<Btn>`; tip and fit pill → `<Btn>`; element tabs →
  `<SubTabs>`; segmented choices → `<Seg>` (weight/align keep `.ui-seg` markup for their preview/icons); AI chips → `.ui-chip`;
  layout/format/effect/shape/add-text/export-size grids → `.ui-tile`; campaign template row and version list → `.ui-opt`;
  type pickers → `.ui-seg` with radio semantics kept; switches → `<Toggle>`; "refresh" → `.ui-link`. Phone tool bar and
  computer rail keep their layout but use the dashboard bottom-nav look (muted idle, ink + teal pill when on).
- Flyer fonts appear only in the canvas, the font-picker rows and the add-text/text-design samples; the UI is `--font-sans`.
- Kept on purpose: top-bar variants (save = ghost, share = primary: share is the one main action and opens the export sheet,
  which is not WhatsApp-only, so `wa` would mislead); the certificate participant list keeps its compact dark-selected rows
  (tokens only; a 48 px list of up to hundreds of names).
- Not changed: tokens.css, components/ui, behaviour, API.
Evidence: `before/` and `after/` studio, studio-msg, studio-cert, editor, editor-sel (390 and 1440; before = 84b03e1),
`comparison-sheet-part4.jpg` (reference | before | after at 390), `qa-studio-320-1440-axe.jsonl`.
QA after: 5 screens × 320/360/390/414 and 768/1024/1280/1440: no overflow, no clipped text; axe at 390 and 1440: 0 findings
(before: heading-order on studio and message tab, button-name on the phone editor, color-contrast on the WhatsApp time).
