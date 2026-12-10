# W4 — automated accessibility (jsdom + axe-core 4.14.1), 2026-12-10

**What this is:** `tests/a11y-sweep.test.tsx` renders the real `App` on 14 routes on the demo adapter in jsdom and runs
axe with tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa. It fails on any serious/critical violation, on `aria-prohibited-attr` (which jsdom
reports as "needs review" but does not depend on layout), and on a page without exactly one `<h1>`.
Known findings in files owned by other workers are listed in the test's `KNOWN` table with the request that fixes them
(`requests/ws-design.md`); anything new fails the test.

**What jsdom cannot check:** colour contrast (no layout; see `w4_contrast.md`), whether the visible label matches the
accessible name (`label-content-name-mismatch` needs rendered text: it shows as "incomplete" below), focus visibility,
reflow at 320px, motion. **No browser and no screen reader were used.** Screen-reader behaviour is reasoned from markup only.

Run: `A11Y_OUT=backend/unified/evidence/unified/w4_axe_results.json npx vitest run tests/a11y-sweep.test.tsx` → 14/14 pass. Raw: `w4_axe_results.json`.

| route | h1 count | violations (wcag2a/aa, 2.1, 2.2) | incomplete (needs a browser / review) |
|---|---|---|---|
| home | 1 | 0 | label-content-name-mismatch x1 |
| campaign | 1 | 0 | aria-prohibited-attr x2, label-content-name-mismatch x1 |
| group | 1 | 0 | aria-prohibited-attr x1, label-content-name-mismatch x1 |
| screen | 1 | 0 | aria-prohibited-attr x2 |
| start | 1 | 0 | aria-prohibited-attr x1, label-content-name-mismatch x1 |
| branches | 1 | 0 | label-content-name-mismatch x1 |
| login | 1 | 0 | label-content-name-mismatch x1 |
| help | 1 | 0 | label-content-name-mismatch x1 |
| campaigns | 1 | 0 | label-content-name-mismatch x1 |
| dashboard | 1 | 0 | label-content-name-mismatch x1 |
| pricing | 0 | 0 | label-content-name-mismatch x1 |
| schools | 1 | 0 | label-content-name-mismatch x1 |
| accessibility | 1 | 0 | label-content-name-mismatch x1 |
| notfound | 1 | 0 | - |

## Reading the incomplete column
- `label-content-name-mismatch` on logo links: visible text is the wordmark "givemitz." (drawn, `aria-hidden`), the name is
  "GiveMitz — דף הבית" / "GiveMitz, לדף הבית". The name starts with the visible word, so a browser should pass it; the
  2026-12-10 browser sweep (acceptance_2026-12-10/ui-sweep.json) did not flag the logo. Not verified in a browser here.
- `aria-prohibited-attr`: `aria-label` on a plain `div`/`span` (CampaignPage `.pod` `.tick`, GroupPage `.gp__rank`,
  ScreenPage `.scr__clock` + brand span, StartPage `.wz__prog`). Screen readers ignore those labels. Requests W4-R4.
- Pricing page (`#/pricing`) has no `<h1>`. Request W4-R5.

## Keyboard / dialogs (tests/a11y-keyboard.test.tsx, tests/shirt-entrance.test.tsx — all pass)
- Skip link: `SkipLink` (src/components/ui/a11y.tsx) focuses `<main>` without changing the hash. The old
  `<a href="#main">` on `#/branches` and the launch pages changed the hash to `#main`, which the router parses as the
  HOME page — a keyboard user pressing "דילוג לתוכן" was sent away. Fixed on the home page; W4-R2/R3 for the others.
- Home mobile menu: Escape closes it and returns focus to the menu button.
- Tour (dashboard intro): focus starts on "הבא", Tab stays inside, Escape closes, focus returns to the opener; step
  counter is a polite live region.
- Modal (`kit.tsx`): already had Escape, Tab wrap, focus restore (unchanged).
- Shirt entrance: modal dialog with focus on the strings, one tab stop for the strings + "דילוג", Enter/Space/Escape open,
  focus moves to `<main>` afterwards.
- Error toasts: `role="alert"` and 7s on screen (was 3.2s, polite only).

## Reduced motion
- `src/styles/base.css` has a global `prefers-reduced-motion: reduce` rule that sets every animation and transition to
  .001ms and one iteration, and turns smooth scrolling off; guarded by `tests/design-system.test.ts`.
- JS motion that checks the setting: reveal (`useReveal`), count-ups and feed (`liveFeel`), simulation
  (`useCampaignSimulation`), shirt entrance (not shown at all). Confetti is hidden.
- Not covered: two JS `scrollIntoView({behavior:'smooth'})` calls (CampaignPage:434, LegalPage:142). Request W4-R7.
