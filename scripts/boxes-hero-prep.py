#!/usr/bin/env python3
"""
Hero box asset prep (ws-herobox). Dev tool only (Python 3 + Pillow + numpy); its outputs are committed.

Splits the owner's own box image (a 1254x1254 RGBA chest with the GiveMitz logo plate) into layers so the lid can open:
  body  : everything below the lid seam, plus a painted interior (dark velvet with an inner glow and a silver back rim)
          in the area the closed lid hides, so there is no hole when the lid lifts
  lid   : the domed top above the seam (bow, ribbon and top gem included), 2 px of overlap into the body
  gem   : the diamond lock on the band (setting + crystal); the area under it is filled on the lid and on the body
  bow   : the bow loops, knot and tails (a copy for a separate bounce; the lid keeps its own bow pixels, so no hole)
The logo plate is never redrawn: the body keeps the owner's pixels exactly (checked: lid+gem over body == original).

Usage: python3 scripts/boxes-hero-prep.py SRC.png OUT_ASSET_DIR OWNER_LAYERS_DIR MANIFEST.ts
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT, OWNER, MANIFEST = sys.argv[1:5]
im = Image.open(SRC).convert('RGBA')
W, H = im.size
assert (W, H) == (1254, 1254), im.size
src = np.asarray(im).astype(np.float32)

# ---- the seam: bottom of the lid band (the dark shadow line between lid and body), measured column by column ----
SEAM = [(0, 646), (60, 646), (120, 650), (200, 650), (218, 648), (226, 634), (240, 630), (300, 626), (400, 628), (700, 630),
        (800, 632), (830, 640), (850, 656), (880, 662), (950, 666), (1000, 662), (1050, 642), (1100, 626), (1150, 610),
        (1190, 608), (1254, 606)]
sx = np.array([p[0] for p in SEAM], np.float32)
sy = np.array([p[1] for p in SEAM], np.float32)
cut = np.interp(np.arange(W), sx, sy)  # y of the seam per column
Y, X = np.mgrid[0:H, 0:W].astype(np.float32)

# ---- the lock gem: a diamond on the band (setting + crystal) ----
GEM = [(531, 516), (625, 609), (529, 707), (431, 609)]
def poly_mask(pts, grow=0.0, blur=0.0):
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    if grow > 0:
        m = m.filter(ImageFilter.MaxFilter(int(grow) * 2 + 1))
    if blur > 0:
        m = m.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(m).astype(np.float32) / 255.0

gem_a = poly_mask(GEM, grow=3, blur=0.6)
hole = poly_mask(GEM, grow=9) > 0.01
feather = poly_mask(GEM, grow=6, blur=3.0)  # 1 inside, fades out over the last few px of the hole

# fill under the gem on the LID: the ribbon strap above the band continues vertically; the band and the shadow line under it
# are horizontal, so they are interpolated across the hole row by row; blended into the owner's pixels at the edge
fill = src.copy()
x0, x1 = 418, 642
for y in range(500, 716):
    xs = np.where(hole[y])[0]
    if not len(xs):
        continue
    if y < 574:
        fill[y, xs] = src[498, xs]
    else:
        t = ((xs - x0) / (x1 - x0)).clip(0, 1)[:, None]
        fill[y, xs] = src[y, x0] * (1 - t) + src[y, x1] * t
shade = ((Y > 562) & (Y < 576) & hole)
fill[shade, :3] *= 0.86  # a soft shade where the strap meets the band
filled = src * (1 - feather[..., None]) + fill * feather[..., None]

# on the BODY the gem leaves its empty socket: a recessed diamond with a silver bevel and a faint light from inside
def shrink(pts, d):
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
    return [(cx + (x - cx) * (1 - d), cy + (y - cy) * (1 - d)) for x, y in pts]
outer = poly_mask(GEM, grow=1, blur=0.7)
innr = poly_mask(shrink(GEM, 0.12), blur=0.9)
gcx, gcy = 529.0, 611.0
rr_ = np.sqrt(((X - gcx) / 70) ** 2 + ((Y - gcy - 30) / 50) ** 2)
recess = np.array([20, 10, 48], np.float32) + np.exp(-rr_ * rr_ * 1.8)[..., None] * np.array([40, 120, 130], np.float32)
recess = recess * (0.6 + 0.4 * ((Y - 620) / 80).clip(0, 1))[..., None]
# bevel: lit from the upper left (the lower-left edge catches the light, the lower-right edge is in shade)
bevel = np.where((X < gcx)[..., None], np.array([214, 214, 228], np.float32), np.array([128, 126, 152], np.float32))
sock = bevel * (outer - innr).clip(0, 1)[..., None] + recess * innr[..., None]
sock_a = outer
socket = src.copy()
socket[..., :3] = filled[..., :3] * (1 - sock_a[..., None]) + sock

# ---- the interior the closed lid hides: dark velvet, an inner glow, a silver back rim ----
BACK = [(165, 570), (1192, 590)]  # back rim, left → right
def back_y(x):
    (ax, ay), (bx, by) = BACK
    return ay + (by - ay) * (x - ax) / (bx - ax)
inner_poly = [(46, 640)] + [(x, float(cut[x])) for x in range(46, 1196, 2)] + [(1196, 600), (1192, 590), (165, 570)]
inner = poly_mask(inner_poly) > 0.5
by = back_y(X)
depth = (cut[None, :] - by).clip(1, None)
v = ((Y - by) / depth).clip(0, 1)  # 0 at the back rim, 1 at the front edge
rng = np.random.default_rng(7)
noise = rng.normal(0, 1, (H, W)).astype(np.float32)
noise = np.asarray(Image.fromarray(((noise * 18 + 128).clip(0, 255)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))).astype(np.float32) / 255 - 0.5
top_c = np.array([18, 8, 42], np.float32)
low_c = np.array([62, 30, 128], np.float32)
col = top_c[None, None, :] * (1 - v[..., None]) + low_c[None, None, :] * v[..., None]
# inner glow from the middle of the floor (the light that waits inside), violet with a turquoise core
gx, gy = 610.0, 660.0
r = np.sqrt(((X - gx) / 430) ** 2 + ((Y - gy) / 70) ** 2)
glow_v = np.exp(-r * r * 2.2)[..., None]
r2 = np.sqrt(((X - gx) / 220) ** 2 + ((Y - gy) / 40) ** 2)
glow_t = np.exp(-r2 * r2 * 2.6)[..., None]
col = col + glow_v * np.array([90, 50, 170], np.float32) + glow_t * np.array([40, 150, 140], np.float32)
# the left inner wall is in shadow; ambient occlusion under the back rim
left = ((X - 46) / 140).clip(0, 1)[..., None]
col = col * (0.55 + 0.45 * left)
col = col * (0.55 + 0.45 * ((Y - by) / 10).clip(0, 1)[..., None])
col = col * (1 + noise[..., None] * 0.35)
# the silver back rim (a bevelled bar above the back line) and a thin turquoise light under it
rim_t = (by - Y)  # >0 above the back line
rim = (rim_t > -1) & (rim_t < 9) & (X > 160) & (X < 1196)
rk = (rim_t / 9).clip(0, 1)
rim_col = (np.array([236, 236, 246], np.float32)[None, None, :] * (1 - rk[..., None]) * 0.9 + np.array([120, 118, 150], np.float32)[None, None, :] * rk[..., None])
line = np.exp(-((Y - by - 3) / 1.6) ** 2)[..., None] * ((X > 175) & (X < 1185))[..., None]
col = col + line * np.array([60, 200, 190], np.float32) * 0.8
body = np.zeros_like(src)
inside = inner | rim
body[inside, :3] = np.where(rim[inside][:, None], rim_col[inside], col[inside]).clip(0, 255)
body[inside, 3] = 255
# the owner's pixels below the seam (logo plate untouched), over the painted interior
below = (Y > cut[None, :])
body[below] = filled[below]
sock_m = below & (outer > 0.01)
body[sock_m, :3] = socket[sock_m, :3]

# ---- the lid: the owner's pixels above the seam, 2 px of overlap, soft 1 px edge ----
lid_a = (cut[None, :] + 2.5 - Y).clip(0, 1)
lid = filled.copy()
lid[..., 3] = filled[..., 3] * lid_a

# ---- the gem layer ----
gem = src.copy()
gem[..., 3] = src[..., 3] * gem_a

# ---- the bow: purple ribbon pixels and their silver edges (loops, knot, tails), not the strap down the dome ----
rgb = src[..., :3] / 255
mx, mn = rgb.max(-1), rgb.min(-1)
sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
hue = np.zeros_like(mx)
d = np.maximum(mx - mn, 1e-6)
rr, gg, bb = rgb[..., 0], rgb[..., 1], rgb[..., 2]
hue = np.where(mx == rr, ((gg - bb) / d) % 6, np.where(mx == gg, (bb - rr) / d + 2, (rr - gg) / d + 4)) * 60
purple = (hue > 248) & (hue < 315) & (sat > 0.3) & (mx > 0.1)
region = (Y < 462) & (X > 245) & (X < 1012) & ~((X > 452) & (X < 662) & (Y > 352))
pm = Image.fromarray((purple & region).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(15))
near = np.asarray(pm) > 0
silver = (sat < 0.28) & (mx > 0.42)
knot = poly_mask([(603, 196), (688, 268), (603, 356), (520, 268)], grow=3) > 0.5
bm = ((purple | silver) & near & region) | knot
bmi = Image.fromarray(bm.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.9))
bow = src.copy()
bow[..., 3] = src[..., 3] * np.asarray(bmi).astype(np.float32) / 255

# ---- check: lid (and gem) over body rebuild the owner's image (logo plate pixel-exact) ----
def over(a, b):
    aa, ba = a[..., 3:] / 255, b[..., 3:] / 255
    oa = aa + ba * (1 - aa)
    oc = (a[..., :3] * aa + b[..., :3] * ba * (1 - aa)) / np.maximum(oa, 1e-6)
    return np.concatenate([oc, oa * 255], -1)
rebuilt = over(gem, over(lid, body))
diff = np.abs(rebuilt - src)[src[..., 3] > 250]
plate = src[740:960, 140:900]
plate_diff = float(np.abs(body[740:960, 140:900] - plate).max())
print(f'rebuild max diff {diff.max():.1f}, mean {diff.mean():.3f}; logo plate max diff {plate_diff:.1f}')
assert plate_diff == 0.0, 'the logo plate must be pixel-exact'

# ---- export: full-size PNG layers for the owner, cropped WebP + PNG at 640 and 1024 for the app, and a manifest ----
layers = {'body': body, 'lid': lid, 'gem': gem, 'bow': bow}
manifest = {'size': W, 'seam': [[round(x / W, 4), round(y / W, 4)] for x, y in SEAM], 'back': [[round(x / W, 4), round(y / W, 4)] for x, y in BACK],
            'hinge': [0.5, round(590 / W, 4)], 'gemCenter': [round(529 / W, 4), round(611 / W, 4)], 'knot': [round(603 / W, 4), round(276 / W, 4)],
            'ground': round(1238 / W, 4), 'layers': {}}
import os
os.makedirs(OUT, exist_ok=True)
os.makedirs(OWNER, exist_ok=True)
total = {640: 0, 1024: 0}
for name, arr in layers.items():
    img = Image.fromarray(arr.clip(0, 255).round().astype(np.uint8), 'RGBA')
    img.save(os.path.join(OWNER, f'hero-{name}.png'), optimize=True)
    l, t, r_, b_ = img.getchannel('A').point(lambda a: 255 if a > 2 else 0).getbbox()
    l, t = max(0, l - 2), max(0, t - 2)
    r_, b_ = min(W, r_ + 2), min(H, b_ + 2)
    manifest['layers'][name] = [round(l / W, 5), round(t / W, 5), round((r_ - l) / W, 5), round((b_ - t) / W, 5)]
    crop = img.crop((l, t, r_, b_))
    for size in (640, 1024):
        k = size / W
        sm = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
        p = os.path.join(OUT, f'{name}-{size}.webp')
        sm.save(p, 'WEBP', quality=86 if name != 'body' else 84, method=6, alpha_quality=90)
        q = os.path.join(OUT, f'{name}-{size}.png')
        sm.save(q, optimize=True)
        total[size] += os.path.getsize(p)
print('webp totals (bytes):', total)
with open(MANIFEST, 'w') as f:
    f.write('// Generated by scripts/boxes-hero-prep.py from the owner\'s box image. Do not edit by hand.\n')
    f.write('// All values are fractions of the source square (1254 px). layers: [x, y, w, h] of each cropped layer.\n')
    f.write('export const HERO = ' + json.dumps(manifest) + ' as const\n')
print('manifest', manifest['layers'])
