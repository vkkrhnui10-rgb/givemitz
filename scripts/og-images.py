#!/usr/bin/env python3
"""
ws-commerce, package 3: original social images (1200x630 PNG) for the audience landing pages.
Reads slug / ogTitle / ogLine / accent from src/content/audiences.ts and draws each card with Heebo (SIL OFL 1.1, the
project's licensed font, from node_modules/@fontsource-variable/heebo). No photos, no third-party artwork: shapes and
text only. Output: src/assets/og/<slug>.png and home.png (copied to /og/ by scripts/marketing-pages.ts at build time).
Needs: Pillow with raqm (Hebrew shaping), fontTools + brotli (to read the woff2 font). Run: python3 scripts/og-images.py
"""
import io
import re
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont, features

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src/content/audiences.ts'
OUT = ROOT / 'src/assets/og'
FONTS = ROOT / 'node_modules/@fontsource-variable/heebo/files'
W, H = 1200, 630
INK, INK2, WHITE, PAPER = (52, 62, 78), (60, 71, 88), (255, 255, 255), (245, 247, 249)
ACCENT = {'spark': (22, 184, 157), 'sun': (255, 201, 51), 'sky': (47, 107, 255), 'coral': (255, 90, 110)}


_merged = {}


def font(size: int, weight: int) -> ImageFont.FreeTypeFont:
    """Heebo at one weight, Hebrew + Latin subsets merged into one static font (so punctuation and digits render)."""
    if weight not in _merged:
        import tempfile
        from fontTools.merge import Merger
        from fontTools.varLib import instancer
        tmp = Path(tempfile.mkdtemp(prefix='og-font-'))
        parts = []
        for subset in ('hebrew', 'latin'):
            f = TTFont(FONTS / f'heebo-{subset}-wght-normal.woff2')
            f.flavor = None
            f = instancer.instantiateVariableFont(f, {'wght': weight})
            path = tmp / f'{subset}.ttf'
            f.save(path)
            parts.append(str(path))
        merged = Merger().merge(parts)
        buf = io.BytesIO()
        merged.save(buf)
        _merged[weight] = buf.getvalue()
    return ImageFont.truetype(io.BytesIO(_merged[weight]), size, layout_engine=ImageFont.Layout.RAQM)


def pages():
    src = SRC.read_text(encoding='utf8')
    for m in re.finditer(r"slug: '([a-z-]+)'.*?ogTitle: '([^']+)', ogLine: '([^']+)'.*?accent: '([a-z]+)'", src, re.S):
        yield m.group(1), m.group(2), m.group(3), m.group(4)


def card(title: str, line: str, accent: str) -> Image.Image:
    a = ACCENT[accent]
    im = Image.new('RGB', (W, H), INK)
    d = ImageDraw.Draw(im)
    # Original geometry: a soft arc and a progress track, the product's "together toward one goal" idea.
    d.ellipse((-260, 330, 520, 1110), fill=INK2)
    d.ellipse((W - 210, -150, W + 150, 210), fill=a)
    d.rounded_rectangle((90, 470, 1110, 500), radius=15, fill=INK2)
    d.rounded_rectangle((90, 470, 90 + int(1020 * 0.62), 500), radius=15, fill=a)
    for i, x in enumerate((90 + int(1020 * 0.62) - 15,)):
        d.ellipse((x - 4, 462, x + 26, 508), fill=WHITE)
    hb_big, hb_mid, hb_small = font(82, 800), font(46, 600), font(30, 500)
    latin = font(40, 800)
    right = W - 90
    d.text((right, 150), title, font=hb_big, fill=WHITE, anchor='ra', direction='rtl', language='he')
    d.text((right, 270), line, font=hb_mid, fill=a, anchor='ra', direction='rtl', language='he')
    d.text((right, 535), 'קמפיינים של מעשים טובים, לימוד וחסד', font=hb_small, fill=PAPER, anchor='ra', direction='rtl', language='he')
    d.text((90, 80), 'GiveMitz', font=latin, fill=WHITE, anchor='la')
    return im


def main():
    if not features.check('raqm'):
        sys.exit('Pillow without raqm cannot shape Hebrew; install libraqm first.')
    OUT.mkdir(parents=True, exist_ok=True)
    n = 0
    for slug, title, line, accent in pages():
        im = card(title, line, accent).quantize(colors=96, method=Image.Quantize.MEDIANCUT)
        im.save(OUT / f'{slug}.png', optimize=True)
        n += 1
        print(f'{slug}.png', (OUT / f'{slug}.png').stat().st_size, 'bytes')
    if n == 0:
        sys.exit('no audience pages found in src/content/audiences.ts')
    # The home page (part 12): the product's own tagline, as in the description of index.html.
    im = card('לא מגייסים כסף.', 'עושים טוב.', 'spark').quantize(colors=96, method=Image.Quantize.MEDIANCUT)
    im.save(OUT / 'home.png', optimize=True)
    print('home.png', (OUT / 'home.png').stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
