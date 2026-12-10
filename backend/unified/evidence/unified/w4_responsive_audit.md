# W4 — responsive audit 320–1440px (static), 2026-12-10

**No visual or pixel check was possible: there is no browser in this container.** This is a pattern audit of every CSS
file by `scripts/responsive-audit.py` (re-run: `python3 scripts/responsive-audit.py`). It finds risks; it cannot prove
the absence of horizontal scroll or clipped text. The 12-10 browser sweep (acceptance_2026-12-10/ui-sweep.json, 390/768/1440)
found no horizontal scroll; 320px was not part of it.

Kinds: W fixed width > 288px, N nowrap without overflow handling, G grid with bare `1fr`, A wide/offset absolute element,
V 100vw-based width.

## Fixed in w4 files
- Hero (home): at <= 360px the two no-wrap title lines ("מערכת"+tiles, "גיוס ההמונים") are 34–42px instead of a fixed
  42px floor (estimated ~280px at 42px bold in a 280px column); the 330px phone mockup scales to .8 (264px) instead
  of .9 (297px) so it fits the 280px column; the two hero CTAs may wrap their label onto two lines at <= 380px.
- System: at <= 380px `.ui-btn`, `.btn` and `.ui-badge` wrap a label that does not fit instead of spilling out (wider
  screens unchanged).
- Grids with bare `1fr` in home + shared CSS → `minmax(0, 1fr)` (no visual change when content fits).

## Remaining w4 findings, reviewed
- `.phone` 330px, `.cp__timer` 290px (home): contained (scaled + `overflow: clip` on the stage; `min-width: 0` at <= 720px).
- `.shirt__in` 100vw: inside a fixed overlay whose halves clip; no page scroll.
- nowrap on tabs/table headers sits inside `overflow-x: auto`; short fixed labels (logo, chips, prices) are a few words.

## All findings
| kind | owner | file | selector | media | declaration |
|---|---|---|---|---|---|
| N | w4 (design) | src/components/app/app.css | `.appbar__logo` |  | `white-space: nowrap` |
| N | w4 (design) | src/components/app/billing.css | `.bill__sum b` |  | `white-space: nowrap` |
| V | w4 (design) | src/components/brand/shirt-entrance.css | `.shirt__in` |  | `width: 100vw` |
| N | w4 (design) | src/components/ui/ui.css | `.btn` |  | `white-space: nowrap` |
| N | w4 (design) | src/components/ui/ui.css | `.demo-badge` |  | `white-space: nowrap` |
| V | w3 (studio/marketing) | src/pages/branches/shirt.css | `.sh__in` |  | `width: 100vw` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.tick__lbl` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.tick li` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.cp__fm small` |  | `white-space: nowrap` |
| G | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.cp__minenums` |  | `grid-template-columns: 1fr 1fr` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.cp__dockme` | @media (max-width: 640px) | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.sb__upd` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.sb__pts` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.gs__in small` |  | `white-space: nowrap` |
| V | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.pops` |  | `width: min(226px, calc(100vw - 24px))` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.cp__dockme` | @media (min-width: 641px) | `white-space: nowrap` |
| V | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/campaign-page.css | `.pops` | @media (max-width: 640px) | `width: min(152px, calc(100vw - 16px))` |
| W | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/group-page.css | `.gp__hero::after` |  | `width: 520px` |
| A | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/campaign/group-page.css | `.gp__hero::after` |  | `position:absolute; width: 520px` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.ov__fm small` |  | `white-space: nowrap` |
| G | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.ov__quick` |  | `grid-template-columns: 1fr 1fr` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.rp__when` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.rp__act` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.gr__n small` |  | `white-space: nowrap` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.st2__slug span` |  | `white-space: nowrap` |
| A | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.ov__hi::before` |  | `inset-inline-start: -60px` |
| G | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.tk__appr .ui-seg` | @media (max-width: 640px) | `grid-template-columns: repeat(3, 1fr)` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.tk__appr .ui-seg button` | @media (max-width: 640px) | `white-space: nowrap` |
| W | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.st2__phone iframe` |  | `width: 390px` |
| A | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/dashboard/dashboard.css | `.st2__phone iframe` |  | `position:absolute; width: 390px` |
| N | w4 (design) | src/pages/home/activities.css | `.act__vert` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/aud.css | `.aud__pill` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/ctaband.css | `.ctab__btns .btn` | @media (max-width: 960px) | `white-space: nowrap` |
| W | w4 (design) | src/pages/home/demo.css | `.cp__timer` |  | `min-width: 290px` |
| N | w4 (design) | src/pages/home/features.css | `.fv__bulk-btn` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/header.css | `.hdr__block` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/header.css | `.hdr__login` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/header.css | `.hdr__tblock` | @media (max-width: 1100px) | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/hero.css | `.hero__chip` |  | `white-space: nowrap` |
| W | w4 (design) | src/pages/home/hero.css | `.phone` |  | `width: 330px` |
| N | w4 (design) | src/pages/home/hero.css | `.hero__ctas .btn` | @media (max-width: 640px) | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/hero.css | `.hero__nw` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/showcase.css | `.scard__tags li` |  | `white-space: nowrap` |
| N | w4 (design) | src/pages/home/showcase.css | `.scard__facts--big b` |  | `white-space: nowrap` |
| W | w3 (studio/marketing) | src/pages/launch/launch.css | `.lptbl table` |  | `min-width: 620px` |
| N | w3 (studio/marketing) | src/pages/launch/launch.css | `.lptbl tbody th` |  | `white-space: nowrap` |
| N | w2 (screen/modules) | src/pages/screen/screen.css | `.scr__gn` |  | `white-space: nowrap` |
| N | w2 (screen/modules) | src/pages/screen/screen.css | `.scr__wall li` |  | `white-space: nowrap` |
| G | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/start/start.css | `.st__grid` |  | `grid-template-columns: 1fr 1fr` |
| N | unassigned (pages: campaign/start/dashboard/misc/control) | src/pages/start/start.css | `.st__link label span` |  | `white-space: nowrap` |
| N | w4 (design) | src/styles/system.css | `.ui-btn` |  | `white-space: nowrap` |
| N | w4 (design) | src/styles/system.css | `.ui-badge` |  | `white-space: nowrap` |
| N | w4 (design) | src/styles/system.css | `.ui-tab` |  | `white-space: nowrap` |
| N | w4 (design) | src/styles/system.css | `.ui-subtabs button` |  | `white-space: nowrap` |
| N | w4 (design) | src/styles/system.css | `.ui-table th` |  | `white-space: nowrap` |


## For other owners (request W4-R9)
`.lptbl table` min-width 620px, `.st2__phone iframe` 390px, `.gp__hero::after` 520px, `.ov__hi::before` are inside
`overflow: auto/hidden` parents (checked) — fine. Grids with bare `1fr` (campaign `.cp__minenums`, dashboard `.ov__quick`,
`.tk__appr .ui-seg`, start `.st__grid`) should become `minmax(0, 1fr)`; nowrap labels in campaign/dashboard/start/screen
need a 320px browser check.
