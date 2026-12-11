# P2 infra · package 6: accessibility sweep of the phase-2 screens — evidence

`tests/infra-a11y-phase2.test.tsx`: axe-core (wcag2a/aa, 2.1 A/AA, 2.2 AA; serious/critical fail) on 19 phase-2 routes on the demo adapter (dashboard features/tasks/people, insights data/automations/organization/report, settings publish/team, studio, generator, duplicate, purchases, ownership transfer, staff, audience page, terms, privacy, pay), plus: exactly one h1 per page, no positive tabindex (DOM order = tab order), RTL document. Static contrast check of the phase-2 stylesheets: `scripts/check-contrast.mjs` (80 rules with a solid colour pair; AA 4.5:1, large text and icons 3:1).

Found and fixed:
- dash-insights-report: two h1 (the report title). Now h2 in the dashboard; the downloaded file still gets h1 (`ReportView.tsx`, `ops.css`).
- generator: `.gn__ex` aria-label on a plain div (aria-prohibited-attr) → role="group".
- settings publish: `.gg__box` (Google preview) same → role="group".
- participant tag "done" (`.pa-tag.is-done`): teal text on the yellow tag, about 2.4:1 → spark-ink on spark-soft (AA).
- Checked by hand (background from a dark ancestor): box reveal number and the box preview button (light on #150e27/#3b2a64).

vitest:
```
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-features 4722ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-tasks 1357ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-people 1184ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-insights-data 3272ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-insights-auto 1591ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-insights-org 2357ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-insights-report 1239ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-settings-publish 1256ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-settings-team 1222ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > dash-studio 2822ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > generator 1074ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > duplicate 1469ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > purchases 1456ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > transfer 1038ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > staff 1041ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > audience 1149ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > terms 1141ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > privacy 696ms
✓ tests/infra-a11y-phase2.test.tsx > a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA) > pay 1026ms
✓ tests/infra-a11y-phase2.test.tsx > contrast of the phase-2 stylesheets (static, jsdom has no layout) > every rule with a solid text colour and background me
```
`node scripts/check-contrast.mjs`: `contrast: 80 rules checked, 20 skipped (not a solid colour), 0 below AA`.
Keyboard: switches are buttons with role=switch, the new error screen's actions are buttons/links, no positive tabindex anywhere in the swept routes.
Not done (no browser here): focus visibility and reflow at 320 px measured visually, screen-reader run.
