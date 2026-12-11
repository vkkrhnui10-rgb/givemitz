# p2 boxes2: international-grade box opening (client only)

Branch `claude/ws-boxes2` (base `claude/integration` @ 7a59138). No SQL, no server change, no deploy, no cloud call.

## 1. Truthful preview (the real renderer, not a software rasterizer)
- `scripts/boxes-render.mjs` (dev tool, never imported by app code) bundles the REAL `src/features/boxes/stage.ts` with rolldown and
  draws it on `@napi-rs/canvas` (Skia: real gradients, strokes, text, blend modes; devDependency, prebuilt binary fetched fine).
- Sound in the clips is the REAL `sound.ts`, rendered offline by `scripts/lib/mini-webaudio.mjs` (oscillators, gains, biquads,
  buffers, compressor with 6 ms lookahead, AudioParam ramps). Peak per clip 0.39–0.44 (limiter, no clipping).
- Honest limit: the page layer in the clips (title, buttons, the text card under the canvas card, summary list) is an approximation
  drawn by the tool to frame the canvas; everything on the canvas layer is the app's own code. The real phone check is still open.
- Commands: `node scripts/boxes-render.mjs clips --out <dir> --fps 60 --reel` · `... sheet --out x.png [--legacy --src old/stage.ts]` · `... smoke`.

Clips, 720x1280 @ 60 fps, H.264 + AAC (idle → 3 knocks → burst → one card per reward → summary):
```
/mnt/project-files/givemitz/boxes-preview/box-01-gift.mp4      7.6 s  tier 3 (להבה)
/mnt/project-files/givemitz/boxes-preview/box-02-treasure.mp4  7.9 s  tier 5 (מאור גדול, mid-charge upgrade)
/mnt/project-files/givemitz/boxes-preview/box-03-gold.mp4      7.9 s  tier 4 (כוכב, upgrade)
/mnt/project-files/givemitz/boxes-preview/box-04-parcel.mp4    6.8 s  tier 2
/mnt/project-files/givemitz/boxes-preview/box-05-trophy.mp4    6.8 s  tier 3
/mnt/project-files/givemitz/boxes-preview/box-06-hanukkah.mp4  7.6 s  tier 3 (candles light per knock)
/mnt/project-files/givemitz/boxes-preview/box-07-festive.mp4   7.6 s  tier 3
/mnt/project-files/givemitz/boxes-preview/box-08-brand.mp4     7.9 s  tier 4 (campaign colours + sticker)
/mnt/project-files/givemitz/boxes-preview/boxes-showreel.mp4   40.0 s (5 s of each, fades)
```
Downscaled copies (360x640 @ 30 fps, 4.4 MB total) in `backend/unified/evidence/unified/p2_boxes2/`.
Contact sheet, real renderer, before (7a59138) vs after: `p2_boxes2/p2_boxes2_before_after.png`.

## 2. Art direction (Canvas 2D, no WebGL pass needed)
Stylised 2.5D "toy" look: bevelled geometry (chamfers + corner facets; bevelled cylinders), ink outline per part (drawn as one wide
stroke under the part's faces), 3-tone cel light with soft steps and a cool shadow tone, gradient falloff + bottom occlusion on
large faces, smooth (per-vertex-normal) shading on round parts, Blinn speculars, glossy streaks, rim light in the box's light colour,
fake environment reflection on metal, textures with multiply (wood planks/grain/knots, kraft fibres, brushed gold, satin), decals
(keyhole, shipping label with heart, gold Hebrew dreidel letters, campaign sticker with logo or initial), glass shell (fresnel edge,
crescent highlight, glint, refracted caustic), emissive interior (hot core → saturated body → dark rim) + light pouring out, a
two-layer contact shadow and a floor light pool. VFX: layered additive glow sprites, volumetric god rays (feathered tapered beams,
uneven lengths, two counter-rotating wheels), 4-point twinkles, confetti/paper with 2-axis 3D tumble and darker backs, motion-streak
sparks, embers, spinning coins, coloured shockwave rings, flash capped (≤0.6, ≤3/s, tinted, radial, never plain white), camera
push-in at the windup/burst, shake scaled by tier. Rewards rise from the box on a beam as glowing flip-in cards (vector emblem per
kind, Hebrew headline, count-up for points, shimmer sweep); the summary pops medallions in an arc over the open box.
Per-design construction: gift (satin bands, bow loops, notched tails), treasure (planks, iron bands, studs, gold lock), gold
(brushed octagon casket, ruby cabochons, brilliant-cut gem), parcel (kraft, split tape, twine and bow, label), trophy dome (glass
over a gold star), hanukkah (dreidel chest, 8 candles + shamash light one by one per knock, warm light), festive hat box (stripes,
gold band, bow), brand (sleeve + drawer in campaign colours with the logo sticker and accent straps).
Layout: the opener canvas now covers the whole screen behind the page (rays/particles never clipped); the box sits in the
`.bx-op__stage` slot and eases with it. Measured box width on a 360 px phone (gift idle): 62.4 % of screen width.

## 3. Sound (Web Audio, original)
Knock = sub thud + wooden knock + click + a rising anticipation swell per knock (higher each step); riser with opening filter;
burst "whoomp" (sine 150→36 Hz + lowpassed whoosh + airy band) + glitter shimmer (more pings per tier) + chord ≥ tier 3;
reward chime on a pentatonic ladder, higher and fuller with the reward's weight, the last one rings longest; tick; fanfare with a
shimmer tail ≥ tier 3. Master gain 0.75 → DynamicsCompressor limiter (−12 dB, 20:1, 3 ms). Mute remembered (`gm:boxes:mute`).
Default: OFF until the participant turns it on (motion reference; the code had no owner decision, the question was open in
requests/p2-glue.md). The sound button shows "🔇 צלילים" while off.

## 4. Kept
Server decides content (stage only displays what `open` returned); reduced motion (no loop, settle + static summary, CSS fade);
skip; keyboard + aria-live; DPR cap (2, shelf 1.5); pooled particles (180 / 48); sprite + texture caches; adaptive low quality
(halves particles, no shake, no textures); loop pauses when hidden or off-screen. Owner editor preview uses the same renderer and
now plays the cards and summary from the box's own rewards (codes not shown).

## Bundle (vite build, gzip)
| chunk | before (7a59138) | after |
|---|---|---|
| BoxCanvas (stage, geo, designs, fx, sound) | 11.81 KB | 19.74 KB |
| BoxOpener | 4.47 KB | 4.43 KB |
| boxes.css | 4.02 KB | 4.02 KB |
| **opener total** | **20.30 KB** | **28.19 KB** (≤ 30) |
| MyBoxesPanel (shelf, loaded before the opener) | 2.61 KB | 2.61 KB |
No WebGL pass was added.

## Checks run (all green)
- `npx tsc -b` OK · `npm test` 54 files / 514 tests passed · boxes tests 20 passed (incl. new: cards/summary/slot, sound default
  off + limiter chain, real-renderer smoke via @napi-rs/canvas).
- `node scripts/boxes-render.mjs smoke`: gift…brand `ok, 7 lit samples` each, no exception.
- `npm run build`, `build:public`, `build:staging`: OK (font licence + CSP checks pass).
- `cd backend/unified && node --test tests/*.test.mjs`: pass 673, fail 0.
- `python3 backend/operations/r34_verify_release.py`: exit 0 (no candidate added by this worker).
- No pg17 run needed: no SQL in this package.

## Not done / open
- No real-device fps measurement (no phone here). Per-frame cost grew (gradients per large face, outline pass, textures); the
  adaptive low-quality path is the fallback. Needs a mid Android check.
- The clips' page layer is an approximation (see §1).
