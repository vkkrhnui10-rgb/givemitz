# p2-boxes3 (game-style backdrop + box characters; client only)

## Shared-file edits
None. Touched only `src/features/boxes/{stage,designs}.ts`, new `src/features/boxes/{backdrop,emblem}.ts`, `tests/boxes-motion.test.tsx`.
No change to `scripts/boxes-render.mjs` (the v3 clips are rendered by the same tool as v2).

## Release-plan lines
None (no SQL, no candidate).

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence | commit |
|---|---|---|---|---|---|---|---|---|---|
| Opener backdrop (pattern, parallax, spotlight, vignette) | src/features/boxes/backdrop.ts | none | opener + owner preview canvas (not shelf thumbnails) | same lazy BoxCanvas chunk | boxes-motion "character and backdrop" (static under dt 0, skipped on thumbnails) | none | real-phone fps | p2_boxes3.md | see branch |
| Box characters (8 emblems with faces, mood per phase, bigger ornaments, anticipation wiggle) | src/features/boxes/{emblem,designs,stage}.ts | none | opener, shelf, owner preview | same chunk | boxes-motion (emblem per design, mood: squint at knock/wind-up, joy when open, no blink on a still frame) | none | owner taste check | p2_boxes3.md, boxes-preview-v3/*.mp4 | see branch |

## Owner questions
1. Faces on all eight boxes, or keep some (gold, brand) face-less and only ornamented?
2. Hanukkah: the little flame with a face on top of the dreidel is a character, not a ritual object; OK, or prefer a plain flame?
