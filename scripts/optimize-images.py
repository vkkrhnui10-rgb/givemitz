#!/usr/bin/env python3
"""Make display-sized WebP copies of the bundled photos/logos (worker 5, perf).

The originals in src/assets/img stay the source of truth and are never modified.
For each entry below this writes `<name>.webp` next to the original, resized to the
largest size it is shown at (CSS size x2 for retina), and records the original's sha256
in src/assets/img/webp-manifest.json. vite.config.ts (plugin `preferWebp`) serves the
WebP only while the original's sha256 still matches the manifest, so if anyone replaces
an original, the build falls back to it (with a warning) instead of shipping a stale copy.

Run: python3 scripts/optimize-images.py   (needs Pillow with WebP support)
     python3 scripts/optimize-images.py --small-only   (only the small srcset copies)
"""
import hashlib
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent / 'src' / 'assets' / 'img'

# name -> (max width, max height, quality); None = keep that dimension
# Sizes come from the CSS that shows each image (see comments).
PLAN = {
    # home Showcase card cover, aspect 1600/710, card <= ~560 CSS px wide
    'ariel.jpg': (1120, None, 72),
    # Hero phone-card banner + Audiences cover (120px tall) + demo branch photo
    'ariel-photo.jpg': (1000, None, 66),
    # Orgs strip: img height 84px (64px on phones), width auto, max-width 180px
    'orgs/ariel.png': (None, 168, 85),
    'orgs/bnei-akiva.png': (None, 168, 85),
    'orgs/kiryat-malachi.png': (None, 168, 85),
    'orgs/shafir.png': (None, 168, 85),
    # Campaign page Good Day stamp, shown at 164x164 (source is only 225px)
    'good-day-logo.png': (None, None, 88),
}

# Small copies for places that show the photo small (phones, cards), used through srcset next to the copy above.
# name -> (file, max width, quality). Not tied to the manifest: the screens import these files directly.
SMALL = {
    # Hero phone-card banner (<= ~300 CSS px wide) and the Audiences cover (120px tall): 2x = 560
    'ariel-photo.jpg': ('ariel-photo-560.webp', 560, 64),
    # Showcase card on a phone (80% of the screen, <= ~340 CSS px): 2x = 680
    'ariel.jpg': ('ariel-680.webp', 680, 70),
}


def small() -> None:
    for rel, (name, mw, q) in SMALL.items():
        src = ROOT / rel
        im = Image.open(src).convert('RGB')
        w, h = im.size
        if w > mw:
            im = im.resize((mw, round(h * mw / w)), Image.LANCZOS)
        out = ROOT / name
        im.save(out, 'WEBP', quality=q, method=6)
        print(f'{rel:28} -> {name} {out.stat().st_size:>7} bytes  {im.size[0]}x{im.size[1]}')


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main() -> None:
    manifest = {}
    for rel, (mw, mh, q) in PLAN.items():
        src = ROOT / rel
        im = Image.open(src)
        im.load()
        has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
        im = im.convert('RGBA' if has_alpha else 'RGB')
        w, h = im.size
        scale = min((mw / w) if mw else 1, (mh / h) if mh else 1, 1)
        if scale < 1:
            im = im.resize((round(w * scale), round(h * scale)), Image.LANCZOS)
        out = src.with_suffix('.webp')
        im.save(out, 'WEBP', quality=q, method=6, alpha_quality=90)
        manifest[rel] = {
            'webp': out.relative_to(ROOT).as_posix(),
            'src_sha256': sha256(src),
            'src_bytes': src.stat().st_size,
            'webp_bytes': out.stat().st_size,
            'size': list(im.size),
        }
        print(f'{rel:28} {src.stat().st_size:>8} -> {out.stat().st_size:>7} bytes  {w}x{h} -> {im.size[0]}x{im.size[1]}')
    (ROOT / 'webp-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    import sys
    if '--small-only' not in sys.argv:
        main()
    small()
