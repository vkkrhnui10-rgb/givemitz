# p2-boxes2 (international-grade box opening; client only)

## Shared-file edits
None. Touched only `src/features/boxes/*` (stage.ts rewritten; new geo.ts, designs.ts, fx.ts, reveal.ts; BoxCanvas, BoxOpener,
BoxesManager preview, sound.ts, boxes.css), `tests/boxes*.test.tsx`, new `scripts/boxes-render.mjs` + `scripts/lib/*` (dev tool),
`package.json`/`package-lock.json` (devDependency `@napi-rs/canvas`).

## Release-plan lines
None (no SQL, no candidate).

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Box opening art + VFX + reward cards | src/features/boxes/{stage,geo,designs,fx}.ts | none (displays R56 open result) | opener full-screen stage, shelf, owner preview | same lazy chunks (opener 28.19 KB gz) | boxes-motion + boxes (20), napi smoke | none | real-phone fps | p2_boxes2.md, p2_boxes2/*.mp4 | see branch |
| Box sound pass | src/features/boxes/sound.ts | none | mute toggle (default off) | — | sound test (limiter chain, default off) | owner default question | device listening | p2_boxes2.md §3 | see branch |
| Truthful preview tool | scripts/boxes-render.mjs, scripts/lib/* | — | — | devDependency only | smoke test | — | — | /mnt/project-files/givemitz/boxes-preview/ | see branch |

## Owner questions
1. Sound default: OFF until the participant turns it on (the motion reference) — or ON as worker A first shipped?
2. Happy with the stylised 2.5D "toy" look (outlines, bevels, glossy) for all eight boxes, or should some be calmer/flatter?
3. Hanukkah: the dreidel chest lights 3 / 6 / 8 candles with the three knocks and all eight at the burst. Keep, or light one candle per real Hanukkah night?
