# P2 ws-brand: brand fonts in every build + phase-2 screens on the design system

Branch `claude/ws-brand` (base claude/integration @ 7a59138). Client only, no SQL. Owner's decision (Dec 2026):
"כל מה שאתה עושה שיתחבר לפרונט המדהים שלנו. תחזיר את הפונט פולין ובינגו" — overrides the earlier Heebo-only rule.

## 1. Fonts

Where the original front (baseline 506d1d1) used each face: `git grep -i bingo 506d1d1 -- src` →
`.logo__word` (ui.css), `.db__logo` (dashboard), `.st__logo` (start), `.aud__mark`, `.final__mark`, `.ftr__mark`,
`.seal__g`, `.hero__g` (home), the wizard's "g" glyph. All of them read `var(--font-logo)` today, so restoring
`--font-logo: 'Bingo'` restores every usage; tests/design-system.test.ts pins each of them. Polin: `--font-sans`,
`--font-num` (`Polin Condensed`), `--font-features: "ss01"` (fonts.css of 506d1d1).

Pipeline (scripts/brand-fonts.ts, vite plugin `brand-fonts`, first in the plugin list, every build + dev):
- Bingo-Regular.otf (in repo, 55.9 KB) → `bingo-logo.<hash>.woff2` **8.1 KB**, unicode-range U+20-7E, font-display swap,
  `<link rel="preload" as="font" type="font/woff2" crossorigin>` injected in index.html and in /for/* pages (relative href rewritten).
  Missing file = build error.
- Polin: `src/assets/fonts/polin/Polin-<Weight>.(woff2|otf|ttf|woff)` → two WOFF2 subsets per weight (Hebrew
  U+590-5FF,200C-2010,20AA,25CC,FB1D-FB4F; Latin U+0-FF + punctuation, €, ™, arrows), all OpenType features kept (ss01).
  Missing → `[plugin brand-fonts] Polin files missing: add them to src/assets/fonts/polin/ ...` and text stays on Heebo.
- Fonts are never inlined as data: URLs (assetsInlineLimit function), so CSP `font-src 'self'` holds.
- fonts-public.css and the build-time swap are removed; .gitignore keeps `src/assets/fonts/polin/` (trial) and adds `src/assets/fonts/.generated/`.

check-font-licence.mjs now: REQUIRES a Bingo WOFF2 + an `@font-face` for Bingo; allows Heebo, Outfit, Bingo, Polin
subsets and studio-fonts/* that have a licence file; FAILS on any other family (file or @font-face) and on a raw
(unsubset) Bingo/Polin file; prints font bytes per build.

### Real output (this environment, no Polin files present)
```
npm run build
[plugin brand-fonts] Polin files missing: add them to src/assets/fonts/polin/ (Polin-Regular.otf etc.). This build falls back to Heebo for text; the logo uses Bingo.
[plugin brand-fonts] brand fonts: Bingo logo 8.1 KB; Polin missing (Heebo fallback); total 8.1 KB
  font bytes: Bingo 8.1 KB · Polin 0 (files missing, Heebo fallback) · Heebo 92.6 KB · studio 855.5 KB · total 956.2 KB
  OK: Bingo logo face present; only allowed families
npm run build:public
  font bytes: Bingo 8.1 KB · Polin 0 (files missing, Heebo fallback) · Heebo 92.6 KB · studio 0.0 KB · total 100.7 KB
  OK: Bingo logo face present; only allowed families
npm run build:staging
  font bytes: Bingo 8.1 KB · Polin 0 (files missing, Heebo fallback) · Heebo 92.6 KB · studio 855.5 KB · total 956.2 KB
  OK: Bingo logo face present; only allowed families
```
(studio = the flyer studio's 17 OFL files in public/studio-fonts, fetched only inside the studio; build:public has no publicDir.)

### Polin path tested with stand-in files (NOT Polin; OFL Heebo/Rubik copied as Polin-Regular.woff2 / Polin-CondensedBold.woff2, then deleted)
```
[plugin brand-fonts] Polin: 8 of 10 weights missing in src/assets/fonts/polin/ (...); the browser synthesises those weights.
[plugin brand-fonts] brand fonts: Bingo logo 8.1 KB; Polin 4 files 89.9 KB; total 97.9 KB
  font bytes: Bingo 8.1 KB · Polin 89.9 KB · Heebo 92.6 KB · studio 855.5 KB · total 1046.1 KB
  OK: Bingo logo face present, Polin subsets present; only allowed families
css: --font-sans:"Polin", "Heebo Variable", ...;--font-num:"Polin Condensed", "Polin", ...;--font-features:"ss01"
```
Dev server: `/src/styles/fonts.css` serves the Bingo @font-face; index.html gets the preload; the same warning prints.

## 2. Screens (before → after). No browser is installed here (no Chromium; installing one needs approval), so this is
## a code review against the original front, not screenshots. Phone-first rules checked by scripts/responsive-audit.py.

Shared patterns added to src/styles/system.css (from the dashboard/wizard): `.ui-page-head` (= .dsh__title type),
`.ui-link`, `.ui-chips/.ui-chip`, `.ui-tile`, `.ui-facts`, `.ui-h3`, `.ui-fine`, `.ui-inset`; icons in `.ui-card__title`
now sit inline (base.css made them block, so every insights card title broke the line).

| Screen | Before | After |
|---|---|---|
| Generator #/new | h1 34px on its own; tabs/chips/links/icons each with own CSS, `#fff`, radii 12–20px, inputs outlined with `--line` (fails 3:1), red `#a3122a`, `#8a5a00`, `#1c3f99` | ui-page-head with eyebrow; ui-chip tabs/examples/follow-ups, ui-tile library cards with tilted emoji tile, ui-link, ui-icon-btn, ui-card; inputs = ui-input look (`--line-input`, ring); issues as a coral-soft block; Skel/Empty for "my templates" |
| Pack / Duplicate | same as above | ui-page-head, ui-chips, ui-card; certificate on --sun-soft; WhatsApp preview keeps its chat colours as named vars |
| Insights / automations / org | card titles: icon on its own line; weekday toggles ink circles; links sky | titles inline (`:has(> svg)`), weekdays = ui-chip, links = ui-link |
| MyArea + advanced tasks + proof sheet | `--surface-2` (undefined) with `#f4f6f8`, `#475467`, `#667085` (another palette), radii 12–16px, `.pv` clashing with the wizard phone preview | spark-soft level card with tilted icon tile, paper fact tiles with --font-num numbers, sun badges for earned achievements, dashed locked rows; `.pa-pv` photo viewer; proof "why" on sky-soft |
| Box teaser on the campaign page | white row + `#fff` text button on every template: on Luxury/Night the row text is light on white | template tokens (--sf, --tx, --accent, --on-accent, --tpl-r, --card-sh); accent tile and accent button |
| Staff boxes / box stats / suggested automations | purple focus `#7c4dff`, `#15803d`, `#b42318`, `rgba(0,0,0,.04)` | ui-chip participants, ui-link, ui-facts, ui-table, ui-h3, tokens only |
| MCP inbox (dashboard) + #/connect/claude | its own card (`--surface` fallback #fff, r 14px), `#7c4dff` focus, `#1d4ed8` | ui-card with ui-card__title, drafts as paper insets with a sky edge; connect page = ui-page-head + ui-card, tick/cross in soft circles, Empty state for no grants |
| Teacher #/teach, claim, school panel | h1 at `--fs-h2` (34–58px, marketing size); link in sky | ui-page-head (26–38px), ui-link, task picker on spark-ink selection, code in --font-num |
| Reward shop participant + owner | category pills ink; back link sky; quick-add raw buttons | ui-chip (teal selection), ui-link back, quick-add ui-chip (dashed suggestion kept) |
| Purchases | h1 30px loose | ui-page-head, amounts in --font-num, checkbox 44px target |
| Admin console | `font-weight: 600` literals, 1fr 1fr grid | weight tokens, minmax grids, 44px checks |
| /for/* audience pages | no brand mark; fixed 240/280px tracks | Bingo "g" mark in the hero (as on the home page), cards with --sh-1, min() tracks, 44px pills |
| Boxes manager chrome | not touched: it lives in src/features/boxes (another worker's area) | — |

## 3. Guards and checks
- tests/brand-lint.test.ts (8): no raw `<button>` without a shared ui- class in phase-2 TSX (3 domain controls allow-listed
  with reasons), page titles in .ui-page-head, no hex outside print/WhatsApp preview, no undefined-token fallbacks,
  weights/families/radii from the scales, shared patterns present.
- tests/brand-fonts.test.ts (6): Bingo subset + @font-face, Polin file list, check-font-licence pass/fail fixtures.
- tests/design-system.test.ts fonts block rewritten (5).
- scripts/check-contrast.mjs default list + glue, mcp, schools, admin, audience: `contrast: 143 rules checked, 27 skipped (not a solid colour), 0 below AA` (no context entry added).

Results: `npx tsc -b` clean · `npm test` 56 files / 527 tests passed · build / build:public / build:staging OK (above) ·
`node --test tests/*.test.mjs` (backend) 673/673 · `r34_verify_release.py` exit 0 (no candidate added) · pg17: not run, no SQL changed.
