# Studio and flyer editor: exact fix list for the studio thread (claude/ws-studio)

From the consistency pass (claude/ws-consistency). The studio files were not touched there, so these are for the
studio thread to apply on its branch. Contract: `docs/DESIGN_CONTRACT.md`. Gate: `node scripts/check-design-tokens.mjs`
(studio is allowlisted in `scripts/design-tokens-allow.json` only for this round: remove that entry when done, the gate
must stay green without it). All tokens below already exist in `src/styles/tokens.css` on claude/ws-consistency.

Baseline (gate count, `.tpl-*` excluded): editor.css 37 hex · 49 px radii · 1 font; studio.css 12 hex · 16 px radii;
FlyerEditor.tsx 1 inline font + 4 self-styled raw buttons. Owner's raw grep: editor.css 42 hex, 49 radii.

## 1. Colours (mechanical, pixel-identical where marked =)
| Literal | Replace with | Where |
|---|---|---|
| `#fff` (= ) | `var(--white)` | editor.css 7, 30, 39, 47, 55, 68, 91, 110, 117, 126, 133, 136, 149, 162, 173, 184, 197, 203, 211, 224, 234, 243, 250, 256, 257, 275, 278, 309, 334, 339; studio.css 40, 42, 73, 95, 116, 122, 129 |
| `#ff5a6e` `#ffc933` `#16b89d` `#2f6bff` (=) | `var(--coral)` `var(--sun)` `var(--spark)` `var(--sky)` | editor.css 117 (colour wheel); keep `#a8105a` there only if the wheel shows theme colours, else `var(--coral-ink)` |
| `#ff5a8a` | `var(--coral)` | editor.css 24 |
| `#c9d0da` | `var(--line-dash)` | editor.css 249 |
| `#000` inside `color-mix` | `var(--ink-deep)` | editor.css 322 (`#fff` in 323 → `var(--white)`) |
| `#efe7dd` `#d9fdd3` `#111b21` `#667781` | `var(--wa-chat)` `var(--wa-bubble)` `var(--wa-ink)` `var(--wa-meta)` | studio.css 59, 60, 61, 63, 100 (WhatsApp preview; same values as the generator's preview) |

## 2. Radii (snap to the scale: ≤5 `--r-2xs`, 6–7 `--r-btn`, 8–9 `--r-xs`, 10–11 `--r-sm`, 12–14 `--r-md`, 15–19 `--r`, 20–27 `--r-lg`, 28–32 `--r-xl`, 99/999 `--r-pill`)
editor.css 21, 23, 29, 36, 39, 42, 49, 60, 62 (`22px 22px 0 0` → `var(--r-lg) var(--r-lg) 0 0`), 69, 89, 97, 101, 110, 125, 131, 132, 136, 149, 154, 166, 178, 180, 182, 215, 217, 218, 220, 243, 246, 249, 264, 271, 274, 275, 278, 283, 287, 292, 296, 299, 300, 305, 309, 310, 319, 332, 334, 339;
studio.css 19, 34, 40, 59, 60 (`12px 0 12px 12px` → `var(--r-md) 0 var(--r-md) var(--r-md)`), 62, 70, 80, 81, 95, 109, 110, 112, 129, 135, 136.

## 3. Fonts
- editor.css 305 `.cv-keys dt`: `font-family: var(--font-mono)` (token added for this).
- FlyerEditor.tsx 1102/1104 (font picker rows show each flyer font): allowed as a font sample; add one allowlist entry
  `{ "path": "src/pages/dashboard/studio/FlyerEditor.tsx", "rules": ["font-family", "raw-button"], "match": "fontFamily", "reason": "font picker: each row is a sample of the flyer font it picks" }`. Everything else in the editor UI (bars, panels, sheets, names, buttons) stays `var(--font-sans)`; check `.cv-fonts span` keeps `--font-sans` (it does).

## 4. Buttons and parts (structure: "the editor may be full screen, but its bars and panels use the same parts")
- Top bar `.cv__top`: back / close = `<IconBtn label="סגירה">` (42 px round, as every sheet); save = `<Btn size="sm" variant="primary">`; share = `<Btn size="sm" variant="wa">`; undo/redo = `<IconBtn>`. Today they are custom 36 px buttons.
- Context bar `.cv__ctx button` (36 px, own border/radius) → `<Btn size="sm" variant="ghost">` / `<IconBtn>`; height 40 (`--h-sm`).
- Phone tool bar `.cv__bar > button` and desktop rail `.cv__rail button` → keep the layout (icon over label, it is the dashboard's phone nav pattern) but take colours from the dashboard bottom nav (`.dsh` phone nav: `--muted` idle, `--ink` + `--spark` mark when active) and radius `--r-md`.
- Panel tabs `.cv-etabs` → `<SubTabs>` (same pill group as the dashboard); chips `.cv-chips button` → `.ui-chip`; segmented `.cv-seg` → `<Seg>`; layout/format/fx/size grids (`.cv-grid3`, `.cv-formats`, `.cv-fx`, `.sd-exp__sizes`) → `.ui-tile`.
- Studio list buttons (`.sd-docs button`, `.sd-cert__list li button`, `.sd-hist__list button`, `.sd-auto__tpl`, `.sd-card__open`) → `.ui-opt` / `.ui-tile` rows; `.sd-auto__types` → `<Seg>`; `.sd-link` → `.ui-link`; `.sd-fmt > button` → `<IconBtn>`.
- Colour swatches (FlyerEditor.tsx 1363, 1366: `background: show(t.v)` / `col`) are allowed: the swatch IS the colour. Allowlist with `"match": "background"` and reason "colour swatch shows the colour it picks".
- Tip bubble `.cv__tip` button (`#fff`, 999px) → `<Btn size="sm" variant="ghost">` on the dark tip.
- Sheets on the phone (`.cv` sheets rising from the bottom) → same radius as `.ui-modal__box` on phones (`--r-lg` top corners) and the same close `<IconBtn>`.

## 5. Accessibility (axe, real browser, demo build)
- Editor top bar, phone 390: `button-name` (critical) on `.cv__top > .ui-btn--primary.ui-btn--sm` — the save button shows
  only an icon on phones; give it `aria-label="שמירה"` (or keep the text visible). Desktop 1440 is clean.
- Studio tab, 390 and 1440: `heading-order` (moderate) on `#sd-auto-h` — it is an h3 right under the page h1; make it an
  h2 (style unchanged via its class), or put the section under an h2.

## 6. Check after the fix
`node scripts/check-design-tokens.mjs` green with the studio allowlist entry removed (only the two narrow FlyerEditor
entries above), screenshots of studio + editor at 390 and 1440 next to the dashboard Overview, `npm test`, three builds.
