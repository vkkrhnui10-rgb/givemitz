# p2 herobox: the owner's chest as the box (ws-herobox), 2026-12-11

Client-only. No server, no candidate, no release-plan line.

## Asset prep (`scripts/boxes-hero-prep.py`, Python 3 + Pillow + numpy)
Source: the owner's image `givemitz-box-owner.png` (1254x1254 RGBA). Layers: body (+ painted velvet interior and silver back rim
under the lid, + the empty lock socket), lid (2 px overlap), lock gem (area under it filled on the lid), bow (bounce copy).
```
rebuild max diff 159.0, mean 0.144; logo plate max diff 0.0      <- the logo plate is pixel-exact (asserted)
webp totals (bytes): {640: 113610, 1024: 225728}                  <- default set 640: 111 KB (limit 250 KB)
```
The non-zero rebuild diff is only around the lock gem (soft edge over the filled band); everything else is the owner's pixels.
Full-size layers for the owner: /mnt/project-files/givemitz/boxes/layers/hero-{body,lid,gem,bow}.png

## Renders (`node scripts/boxes-render.mjs hero --video|--frames|--thumb`, the app's own hero.ts on @napi-rs/canvas)
```
loop check: frame 0 vs frame 360: max channel diff 0, mean 0.0000    <- idle loop is exact (period 6 s)
audio peak 0.40
wrote .../boxes-hero/hero-open.mp4 (16.2 s, tier 5) and hero-idle-loop.mp4
hero-open.mp4: h264 720x1280 60/1, 971 frames + aac; hero-idle-loop.mp4: h264 720x1280 60/1, 360 frames, 6.000 s
encoded loop: first vs last frame mean 1.95 (one frame of motion); first vs frame 360 of the open video mean 1.36 (codec noise)
```
Frames were reviewed by eye in three iterations (underside of the lid drawn only once it is behind the box, lit from below;
softer squash in the charge; fewer additive sparks at the burst so its centre does not go white; softer light column).
The page layer in the video (title, buttons, cards list) is an approximation drawn by the script; the canvas is the app's renderer.

## Checks (once, at the end)
```
npx tsc -b                        -> exit 0
npm test                          -> Test Files 58 passed (58), Tests 553 passed (553)   (tests/boxes-hero.test.tsx: 10 new)
npm run build / build:public / build:staging -> CSP OK, font check OK (dist-public restored to HEAD, not committed)
cd backend/unified && node --test tests/*.test.mjs -> pass 685, fail 0
python3 backend/operations/r34_verify_release.py -> exit 0 (no new candidate)
node scripts/boxes-render.mjs smoke -> 8 classic designs ok (classic renderer kept)
```
