#!/usr/bin/env python3
"""
Task 5, part 6: the screenshots of the role guides in the help center (src/pages/misc/guides.ts).

The PNGs come from e2e-stack/tests/90-guide-shots.spec.ts, which runs against the full local system in GitHub Actions
(GM_GUIDE_SHOTS=1). diag.mjs prints them into the job log (GM_PRINT_SHOTS=1); decode them into one folder, then:

    python3 scripts/guide-shots.py <folder with the PNGs>

Writes small WebP copies to src/assets/guides/<id>.webp and src/pages/misc/guideShots.ts (imports + sizes).
Phone shots are taken at 2x and kept at 2x of the size they are shown at (220 CSS px wide); computer shots at 1x.
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/assets/guides'
TS = ROOT / 'src/pages/misc/guideShots.ts'

# id -> (source png, crop box or None, output width, phone)
TABLE = {
    'manager-ready': ('manager-2-ready.png', (340, 70, 940, 800), 600, False),
    'manager-dashboard': ('manager-3-dashboard.png', None, 960, False),
    'manager-share': ('manager-4-share.png', (380, 15, 900, 785), 520, False),
    'guide-accept': ('guide-2-accept.png', (0, 520, 780, 1180), 440, True),
    'guide-screen': ('guide-3-screen.png', (0, 0, 780, 1200), 440, True),
    'teacher-marked': ('teacher-3-marked.png', (0, 0, 780, 1240), 440, True),
    'participant-class-code': ('participant-6-class-code.png', (0, 0, 780, 1250), 440, True),
    'host-lobby': ('host-2-lobby.png', None, 960, False),
    'host-question': ('host-4-question.png', None, 960, False),
    'host-screen': ('host-5-screen-question.png', None, 960, False),
    'participant-profile': ('participant-2-profile.png', (0, 600, 780, 1688), 440, True),
    'participant-code': ('participant-3-code.png', (0, 950, 780, 1688), 440, True),
    'participant-approved': ('participant-5-approved.png', (0, 460, 780, 1220), 440, True),
}


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    lines, total = [], 0
    for key, (name, box, width, phone) in TABLE.items():
        im = Image.open(src / name).convert('RGB')
        if box:
            im = im.crop(box)
        h = round(im.height * width / im.width)
        im = im.resize((width, h), Image.LANCZOS)
        out = OUT / f'{key}.webp'
        im.save(out, 'WEBP', quality=72, method=6)
        size = out.stat().st_size
        total += size
        print(f'{key}.webp {width}x{h} {size // 1024}KB')
        # shown size in CSS px: phones at half (2x pictures), computer screens as they are
        w, hh = (width // 2, h // 2) if phone else (width, h)
        var = 'i' + ''.join(p.capitalize() for p in key.split('-'))
        lines.append((var, key, w, hh, phone))
    head = ['/** Real screenshots for the role guides (written by scripts/guide-shots.py; do not edit by hand). */']
    imports = [f"import {v} from '../../assets/guides/{k}.webp'" for v, k, *_ in lines]
    body = ['', 'export type GuideShot = { src: string; w: number; h: number; phone: boolean }',
            'export const GUIDE_SHOTS: Record<string, GuideShot> = {']
    body += [f"  '{k}': {{ src: {v}, w: {w}, h: {hh}, phone: {'true' if p else 'false'} }}," for v, k, w, hh, p in lines]
    body.append('}')
    TS.write_text('\n'.join(head + imports + body) + '\n', encoding='utf8')
    print(f'total {total // 1024}KB, {len(lines)} pictures -> {TS.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
