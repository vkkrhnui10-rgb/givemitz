# p2-boxsound: requests and notes for the integrator

## Token requests (tokens.css is owned by another worker; I did not edit it)
Local fallbacks are in use meanwhile (`var(--box-room, #353251)` etc. in boxes.css; the same values in src/features/boxes/palette.ts).
| token | value | what it is |
|---|---|---|
| `--box-room` | `#353251` | the box room: `--ink-deep` warmed by the chest's violet (16 %) |
| `--box-night` | `#14161f` | the room's dark edge (`--ink-deep`, darker) |
| `--box-turq` | `#4ee8d4` | the turquoise of the owner's chest (lock crystal), for glows |
| `--box-violet` | `#a878ff` | the violet of the owner's chest (lacquer), for glows |

## Shared-file edits
None. (`src/components/ui/kit.tsx` and `tokens.css` untouched: the opener uses the kit's `Btn`/`IconBtn` as they are; a ref reaches
their <button> through React 19's ref-as-prop, see `withRef` in BoxOpener.tsx.)

## Release plan
No server change, no candidate, no release-plan line.

## Capability map
| capability | code | server | UI | integration | tests | blockers | remaining | evidence |
|---|---|---|---|---|---|---|---|---|
| box sounds (mastered files) | scripts/boxes-sfx.py, src/assets/boxes/sfx/*, sfxPlan.ts, sound.ts | none (client only) | opener, owner preview | lazy after a gesture, mute remembered, default off | tests/boxes-motion.test.tsx (sound block) | none | owner listening | backend/unified/evidence/unified/p2_boxsound_sfx.md |
| hero box look on tokens | palette.ts, hero.ts, boxes.css, BoxOpener.tsx | none | opener | kit Btn/IconBtn | tests/boxes-hero.test.tsx (one palette) | token names above | owner review of hero-open-v2.mp4 | same |

## Owner questions
- Sound still starts OFF (the earlier default). Keep, or turn it on by default after the first box?
- The lock gem still pops off and flies away at the burst (the previous worker's choice). Keep it, or let it just glow and stay?
