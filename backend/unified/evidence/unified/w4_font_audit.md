# W4 — font audit, 2026-12-10

## Rule
Polin (Hafontia) is a trial font and Bingo has no licence on record: neither may be in anything built or delivered.

## What changed
- `src/styles/fonts.css` is now the **dev-only** layer (`npm run dev`): Polin + Bingo `@font-face` (Polin files are
  gitignored and absent in this container, so dev falls back to Heebo), plus `--font-features: "ss01"` (Polin stylistic set 1).
- `src/styles/fonts-public.css` is the layer of **every** `vite build` (`build`, `build:public`, `build:staging`):
  Heebo Variable (SIL OFL 1.1, `@fontsource-variable/heebo`), `--font-features: normal`, `--font-logo` = Heebo.
  Before this change only `build:public` swapped the layer: `npm run build` and `build:staging` shipped
  `Bingo-Regular.otf` and ten Polin `@font-face` rules (see "before" below).
- One font API: `--font-sans`, `--font-num`, `--font-logo`, `--font-features` (tokens.css defaults are Heebo/normal).
  `body { font-feature-settings: var(--font-features) }`; form controls inherit it.
- `scripts/check-font-licence.mjs` runs after each build script in package.json and fails the build on a Polin/Bingo
  font file, `@font-face` or `url()`. It warns (does not fail) when a stylesheet still NAMES Bingo in a font-family
  stack: no file ships, but a copy installed on a visitor's machine would be used. Those names are in files owned by
  others (start.css, campaign-page.css, dashboard.css, start/glyphs.tsx) → request W4-R1.
- Dev server verified: `GET /src/styles/fonts.css` from `vite` serves `'Polin'` `@font-face` and `--font-features: "ss01"`.

## Fonts in each build (after)
```
dist: 5 font files -> heebo-hebrew-wght-normal.woff2, heebo-latin-ext-wght-normal.woff2, heebo-latin-wght-normal.woff2, heebo-math-wght-normal.woff2, heebo-symbols-wght-normal.woff2
  warn (name only, no file shipped) assets/DashboardPage-DHG-KHrw.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/StartPage-Bq3H6hkj.js: font-family `Bingo, sans-serif`,fontSize:`26`,fill:`currentColor`,childr
  warn (name only, no file shipped) assets/StartPage-DfuUYXox.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/index-D2-zZXsC.css: font-family Bingo,sans-serif
  OK: no Polin / Bingo font file, @font-face or url()
dist-public: 5 font files -> heebo-hebrew-wght-normal.woff2, heebo-latin-ext-wght-normal.woff2, heebo-latin-wght-normal.woff2, heebo-math-wght-normal.woff2, heebo-symbols-wght-normal.woff2
  warn (name only, no file shipped) assets/DashboardPage-DHG-KHrw.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/StartPage-DfuUYXox.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/StartPage-Jp20aUaQ.js: font-family `Bingo, sans-serif`,fontSize:`26`,fill:`currentColor`,childr
  warn (name only, no file shipped) assets/index-D2-zZXsC.css: font-family Bingo,sans-serif
  OK: no Polin / Bingo font file, @font-face or url()
dist-staging: 5 font files -> heebo-hebrew-wght-normal.woff2, heebo-latin-ext-wght-normal.woff2, heebo-latin-wght-normal.woff2, heebo-math-wght-normal.woff2, heebo-symbols-wght-normal.woff2
  warn (name only, no file shipped) assets/DashboardPage-DHG-KHrw.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/StartPage-CvxqEs0_.js: font-family `Bingo, sans-serif`,fontSize:`26`,fill:`currentColor`,childr
  warn (name only, no file shipped) assets/StartPage-DfuUYXox.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/index-D2-zZXsC.css: font-family Bingo,sans-serif
  OK: no Polin / Bingo font file, @font-face or url()
exit=0
```
Built CSS of `dist-public`: 5 `@font-face` rules, all `Heebo Variable`; `--font-features: normal`; `favicon.svg` present.
**Fallback rendering of Heebo was not checked visually** (no browser). Heebo covers Hebrew + Latin, and the wordmark
"givemitz." now renders in Heebo in every build (before: Bingo in dist/staging, generic sans in public).

## Before (old `npm run build`, output dist/)
```
dist: 6 font files -> Bingo-Regular.otf, heebo-hebrew-wght-normal.woff2, heebo-latin-ext-wght-normal.woff2, heebo-latin-wght-normal.woff2, heebo-math-wght-normal.woff2, heebo-symbols-wght-normal.woff2
  warn (name only, no file shipped) assets/DashboardPage-DHG-KHrw.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/StartPage-CEmA3NW1.js: font-family `Bingo, sans-serif`,fontSize:`26`,fill:`currentColor`,childr
  warn (name only, no file shipped) assets/StartPage-DfuUYXox.css: font-family Bingo,sans-serif
  warn (name only, no file shipped) assets/index-CX0CI9TF.css: font-family Polin
  warn (name only, no file shipped) assets/index-CX0CI9TF.css: font-family Polin Condensed
  warn (name only, no file shipped) assets/index-CX0CI9TF.css: font-family Bingo
  warn (name only, no file shipped) assets/index-CX0CI9TF.css: font-family Bingo,sans-serif
  BANNED font file assets/Bingo-Regular-B3g1gBiM.otf
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Extralight.otf)format("opentype");font-weight:200;font-
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Light.otf)format("opentype");font-weight:300;font-displ
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Regular.otf)format("opentype");font-weight:400;font-dis
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Medium.otf)format("opentype");font-weight:500;font-disp
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Semibold.otf)format("opentype");font-weight:600;font-di
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Bold.otf)format("opentype");font-weight:700;font-displa
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Extrabold.otf)format("opentype");font-weight:800;font-d
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin;src:url(../assets/fonts/polin/Polin-Black.otf)format("opentype");font-weight:900;font-displ
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin Condensed;src:url(../assets/fonts/polin/Polin-CondensedBold.otf)format("opentype");font-wei
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Polin Condensed;src:url(../assets/fonts/polin/Polin-CondensedBlack.otf)format("opentype");font-we
  BANNED assets/index-CX0CI9TF.css: @font-face{font-family:Bingo;src:url(./Bingo-Regular-B3g1gBiM.otf)format("opentype");font-weight:400;font-display:block}
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Extralight.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Light.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Regular.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Medium.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Semibold.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Bold.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Extrabold.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-Black.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-CondensedBold.otf)
  BANNED assets/index-CX0CI9TF.css: url(../assets/fonts/polin/Polin-CondensedBlack.otf)
  BANNED assets/index-CX0CI9TF.css: url(./Bingo-Regular-B3g1gBiM.otf)
```

## Open for the owner
- `src/assets/fonts/bingo/Bingo-Regular.otf` is committed to the repo (Polin is not; it is gitignored). No build ships it
  any more, but the file is in git history. Decide: buy a licence, or remove it from the repo.
- Polin ss01 only shows in dev with the trial files present. To ship Polin, a web licence is needed; then move its
  `@font-face` into fonts-public.css and set `--font-features: "ss01"` there.
