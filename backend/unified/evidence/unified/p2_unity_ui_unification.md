# p2-unity: one product look, Polin first, flows walked in a real browser (11.12.2026)

Branch `claude/ws-unity` (base `claude/integration` @ a033155). Client only, no server change, no candidate.

## Browser
Headless Chromium 158 from the npm package `@sparticuz/chromium` (binary inside the tarball) driven by `puppeteer-core`,
installed OUTSIDE the repo (`/home/claude/unity-browser`, no project dependency added). Demo build (`npm run build:public`)
served on localhost by a tiny static server. Viewports: phone 390x844 (isMobile, touch), desktop 1366x900, plus an
overflow-only pass at 360x760 over every screen and flow.

## Fonts
- `scripts/brand-fonts.ts`: the owner's 7 Polin files map onto every CSS weight: Hairline 50, Thin 100, 200→Thin,
  Light 300, Regular 400, Medium 500, 600→Bold, Bold 700, 800→Black, Black 900 (usWeightClass read with fontTools:
  Hairline 50, Thin 100). Alias faces reuse the same subset file (no extra bytes). `font-synthesis-weight: none` on body.
- `--font-sans` / `--font-num` start with `'Polin'` in tokens.css, fonts.css defaults and the generated layer.
- Built CSS, all three outputs: `--font-sans:"Polin", "Heebo Variable", …`; Polin @font-face weights 50,100,…,900 (2 subsets each).
- In the browser `getComputedStyle(body).fontFamily` = `Polin, "Heebo Variable", …` on all 29 screens; `document.fonts`
  shows the Polin faces loaded; glyphs match the landing page (ss01 alternates).

## Bugs found in the browser and fixed
1. Dashboard phone nav: 7 links in a 6-column grid, "הגדרות" wrapped onto a second row → 7 columns, fits at 360 px.
2. Participant shop sheet overflowed the phone (category chips widened the grid; wallet and cards cut off) → grid children
   min-width 0; shop restyled like the campaign page (wallet = the participant card's colour block, big white number,
   translucent fact pills; 24 px cards with shadow; price as the big number; chips row without scrollbar).
3. Reports tab (manager approves) made the page 504 px wide: an `.sr-only` label inside the scrolled table escaped the
   scroller → `.ui-scroll-x` (and other table scrollers) are containing blocks. On phones each report is now a card with
   approve / reject in reach (before: the action column sat off-screen).
4. Sheets opened inside the participant card (`.me`, entrance animation fill `both`) were trapped by its kept transform:
   "ההיסטוריה שלי" floated mid-screen with page content over its scrim → cp-rise fill `backwards`.
5. Every dialog focused its own close button on open (selector bug) → first real control on desktop, the dialog itself
   on touch screens (no keyboard popping up, no ring round the X).
6. Toasts covered the sheet's main button; live pops floated above open sheets → toasts move to the top while a dialog is
   open; pops and dock hidden under a dialog.
7. "My campaigns" overflowed to 407 px (action row of 7 buttons) → wraps. Start wizard 391–396 px (card slide-in) → clipped.
8. City board wordmark rendered "ivemitzg" (RTL, no LTR wrapper) → same wordmark component as every header.
9. Insights KPI cards had a 3 px coloured top border bent round the 24 px corners → a small colour dot.
10. Generator: automation suggestions ran title and reason together; after "בנו לי קמפיין" the result stayed below the
    fold → line layout fixed; the result scrolls to the top (focus kept for screen readers).
11. Campaign hero kept "אני נכנס/ת לתחרות" after joining → "דיווח על משימה" for a joined participant.
12. Campaign address could end with "-" when the 30-char cut fell on a separator → trimmed after the cut.

## Flows walked (screenshot sequences in `p2_unity/flows/`)
wizard (who → what → how → name → ready → dashboard) · generator (example → proposal → saved draft) · participant
(join → report needing approval → manager approves on phone → participant sees "אושר" in history) · shop (wallet →
confirm → "הפרס שמור לך" → my orders) · personal area (progress / tasks / more) · teacher (roster import from CSV →
task set to teacher marking → teacher marks a student / "כולם נכחו") · city (hub → public board → unit ranking).
Every step asserted: no page wider than the screen, every open sheet covers the full screen; 390 and 360 px, desktop.

## Checks (this tree)
npx tsc -b → 0 · npm test → 58 files / 550 tests passed · npm run build / build:public / build:staging → OK
(font gate: Bingo + Polin subsets, CSP OK) · backend node --test → pass 685 fail 0 · check-contrast → 143 rules,
0 below AA · r34_verify_release.py → rc 0 (no candidate added).

## Files
`p2_unity/before/` and `p2_unity/after/` (JPEG, 29 screens × phone/desktop), `p2_unity/contact/<screen>.jpg`
(before | after, phone + desktop), `p2_unity/flows/<flow>__phone|desk.jpg`. Copies for the owner:
`/mnt/project-files/givemitz/unity-screens/`.
`dist-public` in git is NOT rebuilt by this branch (a rebuild with the local trial Polin files would put Polin into git);
the integrator rebuilds the demo.
