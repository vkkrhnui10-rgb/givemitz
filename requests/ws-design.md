# Requests from ws-design (Worker 4) — for the integrator / file owners

None of these touch the integrator's shared TS files or the release plan. W4 made no server change: **no release-plan
entries**. Each item names the file, the exact change and why. After W4-R1, R4 and R5 are applied, remove the matching
entries from `KNOWN` in `tests/a11y-sweep.test.tsx` and from `PENDING` in `tests/design-system.test.ts`.

## W4-R1 — logo font through the token (licence; owners: start / campaign / dashboard pages)
Bingo is not shipped any more, but these still name it, so a visitor with Bingo installed would get it and the
wordmark differs between pages. Replace the literal with the token:
- `src/pages/start/start.css:3` `.st__logo { … font-family: 'Bingo', sans-serif; … }` → `font-family: var(--font-logo);`
- `src/pages/campaign/campaign-page.css:14` `.cp__brand { … font-family: 'Bingo', sans-serif; … }` → `font-family: var(--font-logo);`
- `src/pages/dashboard/dashboard.css:251` `.dsh__slogo { … font-family: 'Bingo', sans-serif; … }` → `font-family: var(--font-logo);`
- `src/pages/start/glyphs.tsx:7` `fontFamily="Bingo, sans-serif"` → `style={{ fontFamily: 'var(--font-logo)' }}` (an SVG presentation attribute cannot read a CSS variable).

## W4-R2 — branches page: shirt entrance + skip link (owner: worker 3, src/pages/branches/**)
`src/components/brand/ShirtEntrance.tsx` is the touch/keyboard version (tested in tests/shirt-entrance.test.tsx):
drag down anywhere, swipe sideways or tap opens; one keyboard stop on the strings + "דילוג"; Enter/Space/Escape open;
aria-modal dialog with focus trap; focus moves to `<main id="main">` afterwards; 44px skip target; reduced motion skips it.
```diff
--- a/src/pages/branches/BranchesPage.tsx
-import { ShirtEntrance } from './ShirtEntrance'
+import { ShirtEntrance } from '../../components/brand/ShirtEntrance'
+import { SkipLink } from '../../components/ui/a11y'
@@
       <ShirtEntrance />
-      <a href="#main" className="skip">דילוג לתוכן</a>
+      <SkipLink />
```
Then delete `src/pages/branches/ShirtEntrance.tsx` and `src/pages/branches/shirt.css`.
Why the skip link: `href="#main"` sets the hash to `#main`, which `parse()` in router.ts reads as the HOME route, so a
keyboard user pressing "דילוג לתוכן" on #/branches is sent to the home page. `SkipLink` focuses `<main>` instead.

## W4-R3 — launch pages skip link (owner: worker 3)
`src/pages/launch/LaunchShell.tsx:18`: same bug as R2 →
```diff
-      <a href="#main" className="skip">דילוג לתוכן</a>
+      <SkipLink />
```
with `import { SkipLink } from '../../components/ui/a11y'`.

## W4-R4 — aria-label on elements without a role (screen readers ignore it)
- `src/pages/campaign/CampaignPage.tsx:349` `<div className="pod" aria-label="שלושת המובילים">` → add `role="group"`.
- `src/pages/campaign/CampaignPage.tsx:97` `<div className="tick" aria-label="פעילות אחרונה">` → add `role="group"`.
- `src/pages/campaign/CampaignPage.tsx:257` `<Crown className="sb__crown" aria-label="במקום הראשון" />` → add `role="img"`.
- `src/pages/campaign/GroupPage.tsx:80` `<div className="gp__rank" aria-label="מיקום">` → add `role="group"`.
- `src/pages/start/StartPage.tsx:177` `<div className="wz__prog" aria-label={…}>` → `role="progressbar" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step}` (keep the label).
- `src/pages/screen/ScreenPage.tsx` `.scr__clock` `aria-label="זמן שנותר"` → add `role="timer"`.
- `src/pages/screen/ScreenPage.tsx:167` → `<LogoMark tone="light" className="scr__brand" />` (new in `src/components/ui/Logo.tsx`, role="img").

## W4-R5 — pricing page has no <h1> (owner: worker 3)
`src/pages/launch/PricingPage.tsx`: the page title should be the page's single `<h1>` (every other route has one).

## W4-R6 — contrast failures (computed, w4_contrast.md)
- `src/pages/dashboard/dashboard.css` `.dsh__bnav i`, `.dsh__snav i`, `.cal__d.is-today > span`: white on `--coral` = 3.03 → `color: var(--on-color)` (5.08).
- `src/pages/campaign/campaign-page.css` `.gs__pct.is-over`: white on #7cb518 = 2.48 → `color: var(--on-color)` (6.21).

## W4-R7 — smooth scroll ignores reduced motion
`src/pages/campaign/CampaignPage.tsx:434` and `src/pages/launch/LegalPage.tsx:142`:
`behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'`.

## W4-R8 — token swap in the remaining CSS (all owners)
`python3 scripts/tokenize-css.py <file.css>` then review `git diff -U0`. Dry-run line counts in
`backend/unified/evidence/unified/w4_tokens.md`. Pure value swaps except the snapped radii listed there.

## W4-R9 — responsive (needs a 320px browser check by the owners)
`grid-template-columns: 1fr 1fr` → `repeat(2, minmax(0, 1fr))` in campaign-page.css `.cp__minenums`, dashboard.css
`.ov__quick`, `.tk__appr .ui-seg` (repeat(3, …)), start.css `.st__grid`. Details: w4_responsive_audit.md.

## W4-R10 — repo hygiene (integrator)
- `dist-public/` is tracked in git from baseline commit 506d1d1 and is stale (old bundle). Builds rewrite it. Suggest
  `git rm -r --cached dist-public` + add to .gitignore, or refresh it deliberately with the public artifact.
- HANDOFF.md, "פונטים" line: builds are now licence-safe by default; only `npm run dev` loads Polin/Bingo, and
  `scripts/check-font-licence.mjs` runs after every build script.
