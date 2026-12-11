# p2 boxes3: mobile-game look (backdrop + box characters), client only

Branch `claude/ws-boxes3` (base `claude/integration` @ 4d5541d). No SQL, no server change, no deploy, no cloud call.
Reference: owner's screenshot of a mobile-game box opening (motion/look only; nothing copied, all shapes original).

## What changed
- **Backdrop** (`src/features/boxes/backdrop.ts`, Canvas 2D, drawn by the stage on the opener and the owner preview, not on shelf
  thumbnails): deep radial gradient in the design's colours (cached at half resolution); two parallax layers of an original
  GiveMitz icon pattern (heart, 4-point sparkle, 5-point star, the brand "g" with a heart in its bowl), soft-blurred (shadow
  cast from off-tile, works on every browser), tinted to the design, alpha 0.10/0.12, cached as seamless tiles (150/250 px),
  drifting 5-9 / 11-18 px/s; the near layer follows the camera push-in more (depth). Spotlight in the box's light behind the box
  (wide pool + core, a bit stronger while charging) and a vignette (cached). Per frame: 3 drawImage + 2 pattern fills.
  Low quality: one pattern layer. The clock only advances with dt, so reduced motion / still frames are static.
- **Characters** (`src/features/boxes/emblem.ts`): one emblem with a friendly face per design, mapped onto the box surface
  (affine from the projected anchor and axes; fades as the surface turns away) or facing the camera: gift = gold heart,
  treasure = lock plate (the keyhole is its mouth), gold = crowned ruby coin, parcel = round stamp, trophy = the star in the
  dome, hanukkah = a little flame on top of the dreidel (flickers), festive = party star badge, brand = the drawer smiles
  (eyes over a smile-shaped handle; campaign sticker untouched). Mood from the stage: blinks every 3.4 s and glances while idle,
  hops every 2.6 s, pops and squeezes its eyes (><) at every knock and in the wind-up, happy arcs + open smile once open.
- **Box pass** (`stage.ts`, `designs.ts`): bigger and centred (slot 0.46 w / 0.42 h, was 0.41/0.38), turned more toward the
  viewer (yaw -0.40, was -0.62) and looked at from a bit higher (pitch -0.50, was -0.42); outline 1.5x thicker; top faces lighter;
  soft inner glow along the edges of big faces; less chalky metal (more saturated gold); bigger ornaments (gift and festive bows,
  parcel twine bow, gold gem, trophy finial + gem, a big carry handle on the treasure lid); festive lid pink instead of cream;
  anticipation: a quick side-to-side wiggle in the wind-up and a nervous one at full charge; a lid that flies off now shrinks away
  instead of turning see-through (no ghosted outlines). Burst, reveal cards, summary, sound unchanged.

## Iterations (looked at rendered frames each time)
1. First pass: emblems too small, spotlight too weak, flying lid showed ghosted wireframe outlines, brand face hidden behind the
   sleeve, gold casket chalky. 2. Emblems 1.3-1.4x, stronger spotlight, lid shrinks away, brand emblem drawn after the sleeve,
   metal less glossy/more saturated, top-face lightening off for metal. 3. Knock-3 frames washed out: spotlight no longer grows
   much with charge; festive lid pink.

## Preview (real renderer, @napi-rs/canvas; page layer approximated as in p2_boxes2.md)
720x1280 @ 60 fps, H.264 + AAC (sound unchanged, peak 0.39-0.44):
/mnt/project-files/givemitz/boxes-preview-v3/box-01-gift.mp4 … box-08-brand.mp4 (6.8-7.9 s each), boxes-showreel.mp4 (40 s).
Contact sheet v2 vs v3 (idle, knock 3, burst, reveal, summary for all 8): `p2_boxes3/p2_boxes3_before_after.jpg`.

## Bundle (vite build, gzip)
| chunk | before (4d5541d) | after |
|---|---|---|
| BoxCanvas | 19.74 KB | 22.24 KB |
| BoxOpener | 4.43 KB | 4.44 KB |
| boxes.css | 4.02 KB | 4.02 KB |
| **opener total** | **28.19 KB** | **30.70 KB** (≤ 32) |
| MyBoxesPanel | 2.61 KB | 2.61 KB |

## Checks (run once at the end, all green)
`npx tsc -b` OK · `npm test` 57 files / 543 tests passed (new: "character and backdrop (ws-boxes3)", 2 tests) ·
`npm run build`, `build:public`, `build:staging` exit 0 · `cd backend/unified && node --test tests/*.test.mjs` pass 685 fail 0 ·
`python3 backend/operations/r34_verify_release.py` exit 0 · `node scripts/boxes-render.mjs smoke` 8/8 ok, 7 lit samples each.
No SQL, so no pg17 run. dist-public left untouched (build output restored).

## Not done / open
- No real-device fps check. Added per frame: 2 full-screen pattern fills, 3 blits, an emblem, one clip+stroke per big face
  (inner glow, high quality only). The adaptive low-quality path drops one pattern layer and the inner glow.
