# W4 — design tokens (colour + radius), 2026-12-10

Consolidation, not a redesign: the Contreal-like slate + teal look is kept. One token set lives in
`src/styles/tokens.css`; `src/styles/system.css` no longer defines its own colours.

## Added tokens
| group | tokens |
|---|---|
| deep tones | `--ink-deep` #1f2530 (text on colour fills, device frames), `--on-color` (= ink-deep), `--spark-deep` #087260, `--spark-bright` #4fd8bf |
| status inks | `--sun-ink` #7a5600, `--sky-ink` #1d4fd1, `--sky-deep` #173a91, `--ok-deep` #075c4d, `--danger-ink` #c0263a, `--danger-deep` #7d1424, `--danger-line` #f3c3ca |
| lines | `--line-input` #8a93a0 (field/switch outline, 3:1), `--line-dash` #cfd5dd, `--focus` #4a84ff, `--muted-2` #838c9a (large text only) |
| brands | `--wa` #25d366, `--on-wa` #0d2b18 |
| channels | `--ink-rgb`, `--ink-deep-rgb`, `--white-rgb` → `rgb(var(--ink-rgb) / .3)`; `--scrim` |
| radius | `--r-2xs` 4, `--r-btn` 6, `--r-xs` 8, `--r-sm` 10, `--r-md` 12, `--r` 16, `--r-lg` 24, `--r-xl` 32, `--r-device` 40, `--r-pill`, `--r-round` |
| type | `--font-logo`, `--font-features` (see w4_font_audit.md) |

Existing token VALUES were not changed (other workers' files use them).

## Applied in (w4-owned files)
`src/styles/system.css`, `base.css`, all `src/pages/home/*.css`, `src/components/ui/ui.css`, `src/components/app/app.css`,
`src/components/app/billing.css`, new `src/components/brand/shirt-entrance.css`. Every `border-radius` in px in these
files now uses the scale, except phone-mockup frames (34–54px, illustration geometry). What remains as literal colour:
campaign template palettes (`.tpl-*` in app.css — each template IS a palette), the hero phone-bezel gradient
(illustration), `rgba(0,0,0,a)` shadows and mask gradients.

## Values that moved slightly when snapped to the scale (visual delta, not checked in a browser)
- radius 14px → 12 (header bottom corners, a few chips), 18px → 16, 20/22/26px → 24, 28px → 32, 9px → 8, 3/5px → 4.
- colours: #b42036/#b3243a → #c0263a (danger), #5b4a12 → `--sun-ink`, #b83510 ("live" pill) → `--danger-ink`,
  #d7dbe2/#c6cbd5 → `--line-dash`, #dde3ea → `--line`, #3a4352 → `--ink-2`, #fffdf8 (certificate canvas bg) → white,
  rgba(36,44,58,a) scrims → `--ink-deep` channel, modal scrim .55 → `--scrim` (.58).
- contrast-driven (see w4_contrast.md): text on teal → `--on-color`, final CTA teal → `--spark-deep`, inputs/switches
  outline → `--line-input`, focus ring → `--focus`.

## Other files (not w4)
`scripts/tokenize-css.py <file.css>` does the same mechanical swap; dry run on copies (not committed):
campaign-page.css 89 lines, dashboard.css 52, start.css 36, group-page.css 24, studio.css 17, screen.css 15,
branches.css 10, launch.css 6, campaign module css 3. Request W4-R8.

## Guard
`tests/design-system.test.ts`: every `var(--x)` without fallback in any CSS resolves to a definition (CSS or inline style).
