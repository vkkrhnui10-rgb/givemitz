# p2-herobox (ws-herobox) — integrator notes

Branch `claude/ws-herobox` from claude/integration @ a033155. Client-only: no candidate, no release-plan line.

## Shared-file edits (small, additive)
- `src/api/demoBoxes.ts`: `// ---- ws-herobox ----` block at the end (DEMO_SAMPLE_BOX, demoSampleOpen, read-only) + two type imports.
- `src/pages/dashboard/tabs/Overview.tsx`: two imports + one demo-only card (`c.demo`) after `<Welcome>`.
- `src/pages/home/Hero.tsx` + `hero.css`: demo-build-only button (`!LIVE`) under the hero CTAs.
- `src/features/boxes/stage.ts`: `export` added to `cardText` and `emblem` (no other change).

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| hero chest renderer (default for all box types) | hero.ts, heroAssets.ts, renderer.ts, heroManifest.ts | none (design value unchanged) | opener, shelf, owner preview | BoxCanvas picks by `rendererFor` | tests/boxes-hero.test.tsx | none | owner sign-off on the look | p2_herobox_owner_chest.md | see branch |
| demo sample opening | DemoBox.tsx, demoEntry.tsx, demoBoxes.ts | none | home (demo build), dashboard overview (demo campaign) | lazy chunk | tests/boxes-hero.test.tsx | none | — | same | see branch |

## Owner questions
- Keep sound off by default (current, remembered toggle) or on by default for the box?
- The classic code-drawn designs stay selectable in code (`BOX_RENDERER`); remove them later?
- Should the box types (treasure, Hanukkah…) get their own tinted variants of the chest?
