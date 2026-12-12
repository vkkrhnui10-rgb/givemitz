"""The gift box (ws-giftbox): splits each of the owner's gift-box images into animation layers + a manifest.

Layers: body (the box below the lid seam, with the box surface rebuilt where the ribbon and the heart cover it), lid (the
same above the seam; its outline behind the bow is the convex hull of what shows), band (the ribbon strips), bow (loops,
knot and tails) and heart (the turquoise heart and its frame). At rest the five layers give back the owner's image exactly.

    python3 scripts/boxes-gift-prep.py yellow:/path/gift-yellow.png silver:/path/gift-silver.png copper:/path/gift-copper.png

Writes src/assets/boxes/gift/<name>/<layer>-{640,1024}.{webp,png} and src/features/boxes/giftManifest.ts.
Manual hints per design live in HINTS (seam estimate, bow polygon, heart frame width, lid top, ribbon colour rule);
the seam is refined on the image (strongest edge near the estimate). Needs numpy, scipy, Pillow.
"""
import json, sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from scipy.spatial import ConvexHull

HINTS = {
    'yellow': dict(lidTop=385, seam=[(95, 705), (250, 722), (550, 757), (860, 762), (1000, 690), (1012, 686)], frame=40,
                   rib=lambda h, s, v: ((h > 315) | (h < 18)) & (s > 0.45) & (v > 0.25),
                   bow=[(150, 60), (1110, 60), (1110, 470), (900, 470), (840, 620), (700, 600), (640, 470), (600, 440), (470, 440), (400, 470), (360, 630), (250, 600), (150, 560)]),
    'silver': dict(lidTop=390, seam=[(75, 712), (230, 725), (560, 770), (830, 785), (1010, 690), (1025, 684)], frame=42,
                   rib=lambda h, s, v: (((h > 255) & (h < 320)) & (s > 0.35)) | (((h > 25) & (h < 55)) & (s > 0.55) & (v > 0.55)),
                   bow=[(150, 60), (1110, 60), (1110, 455), (900, 455), (870, 610), (720, 600), (630, 440), (420, 440), (360, 600), (230, 580), (150, 540)]),
    'copper': dict(lidTop=355, seam=[(60, 700), (220, 725), (550, 755), (850, 768), (1050, 690), (1065, 684)], frame=48,
                   rib=lambda h, s, v: ((h > 28) & (h < 62)) & (s > 0.45) & (v > 0.55),
                   bow=[(120, 40), (1130, 40), (1130, 430), (800, 430), (840, 600), (680, 610), (620, 430), (440, 430), (390, 590), (230, 580), (120, 540)]),
}


def hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    dd = np.maximum(d, 1e-6)
    h = np.where(r == mx, (g - b) / dd, np.where(g == mx, 2 + (b - r) / dd, 4 + (r - g) / dd))
    h = (h / 6) % 1 * 360
    return np.where(d > 1e-6, h, 0), s, mx


def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


def largest(m):
    lab, n = ndi.label(m)
    if n == 0: return m
    sz = ndi.sum(m, lab, range(1, n + 1))
    return lab == (1 + int(np.argmax(sz)))


def drop_small(m, k):
    lab, n = ndi.label(m)
    if n == 0: return m
    sz = ndi.sum(m, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool); keep[1:] = sz >= k
    return keep[lab]


def fill_small_holes(m, k):
    holes = ndi.binary_fill_holes(m) & ~m
    return m | drop_small(holes, 1) & ~drop_small(holes, k)


def poly_mask(shape, pts):
    im = Image.new('L', (shape[1], shape[0]), 0); ImageDraw.Draw(im).polygon([tuple(p) for p in pts], fill=255)
    return np.asarray(im) > 127


def seam_dp(L, x0, x1, est, skip, band=45, lam=2.5):
    """Lowest-cost path (strong vertical luminance edge) near the estimate, |dy| <= 2 per column."""
    G = np.zeros_like(L); G[2:-2] = np.abs(L[4:] - L[:-4])
    xs = np.arange(x0, x1 + 1)
    ey = np.interp(xs, [p[0] for p in est], [p[1] for p in est])
    W = 2 * band + 1
    cost = np.zeros((len(xs), W)); back = np.zeros((len(xs), W), np.int32)
    for i, x in enumerate(xs):
        ys = np.clip(np.round(ey[i]).astype(int) + np.arange(-band, band + 1), 2, L.shape[0] - 3)
        c = np.zeros(W) if skip[x] else -G[ys, x]
        c = c + 0.002 * np.abs(np.arange(-band, band + 1))  # weak pull to the estimate
        if i == 0: cost[i] = c; continue
        # shift between columns: the estimate itself moves, compensate
        de = int(np.round(ey[i]) - np.round(ey[i - 1]))
        best = np.full(W, 1e9); arg = np.zeros(W, np.int32)
        for dy in range(-2, 3):
            src = np.arange(W) + de + dy  # index in previous column for same absolute y + dy
            ok = (src >= 0) & (src < W)
            val = np.full(W, 1e9); val[ok] = cost[i - 1][src[ok]] + lam * 0.01 * abs(dy)
            upd = val < best; best[upd] = val[upd]; arg[upd] = src[upd]
        cost[i] = best + c; back[i] = arg
    j = int(np.argmin(cost[-1])); path = np.zeros(len(xs))
    for i in range(len(xs) - 1, -1, -1):
        path[i] = np.round(ey[i]) - band + j
        j = back[i][j]
    return xs, path


def bridge_seam(xs, path, rib, heart, reach=30, pad=10, end=60):
    """Where a ribbon strip or the heart crosses the seam, the edge found there is the ribbon's, not the lid's (it made a
    notch in the lid at the band cut): the seam is a straight line across those columns, from the lid edge on either side
    (at the end of the box, the slope of the edge just before it)."""
    H = rib.shape[0]
    cover = np.zeros(len(xs), bool)
    for i, x in enumerate(xs):
        y = int(round(path[i])); a, b = max(0, y - reach), min(H, y + reach)
        cover[i] = rib[a:b, x].any() or heart[a:b, x].any()
    cover = ndi.binary_dilation(cover, np.ones(2 * pad + 1, bool))
    # a strip that ends just before the end of the box: the few columns after it follow the rounded corner, not the lid edge
    for k in range(1, ndi.label(cover)[1] + 1):
        idx = np.where(ndi.label(cover)[0] == k)[0]
        if len(xs) - 1 - idx[-1] < end: cover[idx[-1]:] = True
        if idx[0] < end: cover[:idx[0] + 1] = True
    out = path.copy(); lab, n = ndi.label(cover)
    for k in range(1, n + 1):
        idx = np.where(lab == k)[0]; i0, i1 = idx[0] - 1, idx[-1] + 1
        if i0 >= 0 and i1 < len(xs):
            out[idx] = np.interp(idx, [i0, i1], [path[i0], path[i1]])
        elif i0 >= 0:  # runs to the right end: continue the edge before it
            j = max(0, i0 - 40); sl = (path[i0] - path[j]) / max(1, i0 - j)
            out[idx] = path[i0] + sl * (idx - i0)
        elif i1 < len(xs):
            j = min(len(xs) - 1, i1 + 40); sl = (path[j] - path[i1]) / max(1, j - i1)
            out[idx] = path[i1] + sl * (idx - i1)
    return ndi.uniform_filter1d(out, 7)


def pushpull(img, known):
    """Smooth fill of unknown pixels (pull-push pyramid)."""
    levels = []
    c, w = img * known[..., None], known.astype(np.float64)
    while min(w.shape) > 4:
        levels.append((c, w))
        h2, w2 = (w.shape[0] + 1) // 2 * 2, (w.shape[1] + 1) // 2 * 2
        cp = np.zeros((h2, w2, c.shape[2])); cp[:c.shape[0], :c.shape[1]] = c
        wp = np.zeros((h2, w2)); wp[:w.shape[0], :w.shape[1]] = w
        c = cp.reshape(h2 // 2, 2, w2 // 2, 2, -1).sum((1, 3)); w = wp.reshape(h2 // 2, 2, w2 // 2, 2).sum((1, 3))
        nz = w > 0; c[nz] /= w[nz][:, None]; w = np.minimum(w, 1)
        c = c * w[..., None]
    col = np.where(w[..., None] > 0, c / np.maximum(w, 1e-9)[..., None], 0)
    for c0, w0 in reversed(levels):
        up = np.repeat(np.repeat(col, 2, 0), 2, 1)[:w0.shape[0], :w0.shape[1]]
        up = ndi.uniform_filter(up, size=(3, 3, 1))
        known0 = np.where(w0[..., None] > 0, c0 / np.maximum(w0, 1e-9)[..., None], 0)
        col = w0[..., None] * known0 + (1 - w0[..., None]) * up
    return col


def rowfill(img, known, region, maxgap):
    """Fill unknown pixels inside `region` row by row, linearly between the nearest known pixels on both sides."""
    out = img.copy(); done = known.copy()
    H, W = known.shape
    for y in range(H):
        need = region[y] & ~known[y]
        if not need.any(): continue
        kx = np.where(known[y] & region[y])[0]
        if len(kx) < 2: continue
        xs = np.where(need)[0]
        i = np.searchsorted(kx, xs)
        ok = (i > 0) & (i < len(kx))
        xs, i = xs[ok], i[ok]
        l, r = kx[i - 1], kx[i]
        okg = (r - l) <= maxgap
        xs, l, r = xs[okg], l[okg], r[okg]
        # sample a few pixels in from the edge so the boundary's anti-aliasing does not streak
        l2 = np.clip(l - 2, 0, W - 1); r2 = np.clip(r + 2, 0, W - 1)
        t = ((xs - l) / np.maximum(r - l, 1))[:, None]
        out[y, xs] = img[y, l2] * (1 - t) + img[y, r2] * t
        done[y, xs] = True
    return out, done


def main(name, src, outdir):
    H_ = HINTS[name]
    a = np.asarray(Image.open(src).convert('RGBA')).astype(np.float64) / 255
    rgb, al = a[..., :3], a[..., 3]
    sil = largest(al > 0.15)
    sil = ndi.binary_fill_holes(sil)
    al = al * ndi.binary_dilation(sil, disk(2))
    S = al > 0.5
    h, s, v = hsv(rgb)
    # heart: turquoise core + its frame
    turq = largest(((h > 155) & (h < 200) & (s > 0.3) & (v > 0.45)) & S)
    turq = ndi.binary_fill_holes(ndi.binary_closing(turq, disk(6)))
    heart = ndi.binary_fill_holes(ndi.binary_dilation(turq, disk(H_['frame']))) & S
    # ribbon
    rib = H_['rib'](h, s, v) & S & ~heart
    rib = ndi.binary_opening(rib, disk(2))
    rib = drop_small(rib, 1500)
    rib = ndi.binary_closing(rib, disk(4)) & S & ~heart
    rib = fill_small_holes(rib, 6000) & ~heart
    # seam between lid and body
    L = (rgb * [0.2126, 0.7152, 0.0722]).sum(-1) * al
    xs_any = np.where(S.any(0))[0]
    x0, x1 = int(xs_any.min()), int(xs_any.max())
    skip = np.zeros(a.shape[1], bool); hx = np.where(heart.any(0))[0]; skip[hx.min() - 6:hx.max() + 7] = True
    xs, path = seam_dp(L, x0, x1, H_['seam'], skip)
    path = ndi.uniform_filter1d(path, 9)
    path = bridge_seam(xs, path, rib, heart)
    seamY = np.full(a.shape[1], np.nan); seamY[xs] = path
    yy = np.arange(a.shape[0])[:, None]
    above = yy < seamY[None, :]
    above[:, :x0] = True; above[:, x1 + 1:] = True
    bowR = poly_mask(S.shape, H_['bow']) & above
    # the lid's own surface: the biggest non-ribbon region above the seam and below the lid's top edge
    lidcore = largest(S & above & ~rib & ~heart & (yy > H_['lidTop']))
    # the bow: its ribbon, the loops' insides and the highlights on it (anything in the bow region that is not lid)
    near = ndi.distance_transform_edt(~rib) < 26
    bow = (ndi.binary_fill_holes(rib & bowR) | (bowR & S & near)) & ~lidcore & ~heart & S
    bow = largest(bow) | drop_small(bow, 4000)
    band = rib & ~bow
    # lid silhouette: the visible lid plus its convex hull (behind the bow)
    lidvis = largest(S & above & ~bow & ~heart & (yy > H_['lidTop'] - 30))
    pts = np.argwhere(lidvis)[:, ::-1]
    hull = ConvexHull(pts); poly = pts[hull.vertices]
    lidsil = (poly_mask(S.shape, poly) & above) | lidvis
    bodysil = S & ~above
    # the ribbon and the heart cast soft shadows on the box: leave a margin around them out of the samples
    known = ~(ndi.binary_dilation(rib | bow, disk(18)) | ndi.binary_dilation(heart, disk(48)))
    def layer(region, sil_alpha):
        kn = known & region
        img, done = rowfill(rgb, kn, region, maxgap=380)
        pp = pushpull(img, done | kn)
        fill = np.where((done & ~kn)[..., None], img, pp)
        fill = np.where(kn[..., None], rgb, fill)
        # soften the filled part a little (no row streaks), keep the known pixels exact
        # a smooth surface where the ribbon was (no row streaks or panel edges), blended in over ~12 px from the known pixels
        sm = ndi.gaussian_filter(fill, (9, 9, 0))
        d = ndi.distance_transform_edt(~kn)
        w = np.clip(d / 12, 0, 1)[..., None]
        fill = np.where(kn[..., None], fill, fill * (1 - w) + sm * w)
        return np.concatenate([np.clip(fill, 0, 1), sil_alpha[..., None]], -1)
    soft = lambda m, r=1.0: np.clip(ndi.gaussian_filter(m.astype(np.float64), r), 0, 1)
    # lid alpha: real alpha where it is visible, the hull's soft edge where the bow hid it
    lidA = np.where(lidvis, al, soft(lidsil, 1.2)) * soft(above, 0.6)
    lidA = np.where(lidsil | lidvis, lidA, 0)
    bodyA = al * soft(~above, 0.6) * bodysil
    out = {
        'body': layer(bodysil, bodyA),
        'lid': layer(lidsil, lidA),
        'band': np.concatenate([rgb, (al * soft(band, 0.8))[..., None]], -1),
        'bow': np.concatenate([rgb, (al * soft(bow, 0.8))[..., None]], -1),
        'heart': np.concatenate([rgb, (al * soft(heart, 0.8))[..., None]], -1),
    }
    os.makedirs(outdir, exist_ok=True)
    N = a.shape[0]
    man = {'size': N, 'layers': {}}
    for k, im in out.items():
        A = im[..., 3] > 0.004
        ys, xs2 = np.where(A)
        bx0, bx1, by0, by1 = xs2.min(), xs2.max() + 1, ys.min(), ys.max() + 1
        crop = (im[by0:by1, bx0:bx1] * 255).round().astype(np.uint8)
        Image.fromarray(crop, 'RGBA').save(os.path.join(outdir, f'{k}.png'))
        man['layers'][k] = [round(bx0 / N, 5), round(by0 / N, 5), round((bx1 - bx0) / N, 5), round((by1 - by0) / N, 5)]
    # geometry for the renderer (0..1 of the image)
    ty, tx = np.argwhere(turq).mean(0)
    kn = np.argwhere(bow); top = kn[kn[:, 0] < kn[:, 0].min() + 400]
    man['heart'] = [round(tx / N, 4), round(ty / N, 4)]
    man['ground'] = round(np.where(S.any(1))[0].max() / N, 4)
    sx = np.arange(x0, x1 + 1, max(1, (x1 - x0) // 24))
    man['seam'] = [[round(x / N, 4), round(seamY[x] / N, 4)] for x in sx]
    # the band's knot (where the ribbon gathers): the bow's centre column at its lowest top-band pixels
    bc = np.argwhere(bow)
    man['knot'] = [round(np.median(bc[:, 1]) / N, 4), round(np.percentile(bc[:, 0], 55) / N, 4)]
    # the box's own colour (for the inside of the open box) and the ribbon's
    bm = out['body'][..., 3] > 0.9
    man['tone'] = [int(round(c)) for c in (out['body'][..., :3][bm].mean(0) * 255)]
    man['ribTone'] = [int(round(c)) for c in (rgb[band & S].mean(0) * 255)]
    man['bandTop'] = round(np.argwhere(band)[:, 0].min() / N, 4)
    man['bandBottom'] = round(np.argwhere(band)[:, 0].max() / N, 4)
    json.dump(man, open(os.path.join(outdir, 'manifest.json'), 'w'))
    # debug: masks over the image
    dbg = (rgb * 0.35 * 255).astype(np.uint8)
    col = np.zeros_like(dbg)
    col[bow] = [255, 80, 200]; col[band] = [255, 200, 0]; col[heart] = [0, 220, 255]
    col[lidsil & ~(rib | heart | bow)] = [80, 160, 255]; col[S & ~(rib | heart) & ~above] = [80, 255, 120]
    m = col.any(-1)
    dbg[m] = (dbg[m] * 0.4 + col[m] * 0.6).astype(np.uint8)
    for x in range(x0, x1 + 1):
        y = int(seamY[x]); dbg[max(0, y - 1):y + 2, x] = [255, 0, 0]
    Image.fromarray(dbg).resize((627, 627)).save(os.path.join(outdir, '_masks.png'))
    print(name, json.dumps({k: man[k] for k in ['heart', 'ground', 'knot', 'bandTop', 'bandBottom']}))


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def export(pairs):
    import tempfile
    man_all = {}
    for name, src in pairs:
        tmp = tempfile.mkdtemp(prefix='gm-gift-')
        main(name, src, tmp)
        man = json.load(open(os.path.join(tmp, 'manifest.json')))
        out = os.path.join(ROOT, 'src/assets/boxes/gift', name)
        os.makedirs(out, exist_ok=True)
        N = man['size']
        for k in man['layers']:
            im = Image.open(os.path.join(tmp, f'{k}.png'))
            for size in (640, 1024):
                f = size / N
                r = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.LANCZOS)
                r.save(os.path.join(out, f'{k}-{size}.webp'), 'WEBP', quality=88, method=6)
                r.save(os.path.join(out, f'{k}-{size}.png'), optimize=True)
        del man['size']
        man_all[name] = man
    ts = os.path.join(ROOT, 'src/features/boxes/giftManifest.ts')
    with open(ts, 'w') as f:
        f.write('// Generated by scripts/boxes-gift-prep.py from the owner\'s gift-box images. Do not edit by hand.\n')
        f.write('// All values are fractions of the square source image (x right, y down).\n')
        f.write('export const GIFT = ' + json.dumps(man_all) + ' as const\n')
        f.write('export type GiftName = keyof typeof GIFT\n')
    print('wrote', ts)


if __name__ == '__main__':
    if len(sys.argv) == 4 and ':' not in sys.argv[1]:
        main(sys.argv[1], sys.argv[2], sys.argv[3])
    else:
        export([a.split(':', 1) for a in sys.argv[1:]])
