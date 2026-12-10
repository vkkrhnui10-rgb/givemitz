#!/usr/bin/env python3
"""Static responsive audit (320-1440px) of every CSS file. NO browser: this finds risky patterns, it does not prove
the absence of horizontal scroll or clipped text. Each finding is resolved against the @media block it sits in.

Checks:
  W  fixed width / min-width / flex-basis > 320px (or > 288px = 320 minus two 16px gutters) outside a min-width media
     query and without a max-width:100% / min() guard in the same rule
  N  white-space: nowrap on a rule that has no overflow/ellipsis handling (long Hebrew strings would push the page)
  G  grid-template-columns with bare `1fr` tracks in repeat(n>1) (min-content can overflow; minmax(0,1fr) is safe)
  A  absolutely/fixed positioned element wider than 320px or with a large negative inline offset
  V  width in vw > 100 or calc(100vw ...) (the vertical scrollbar makes 100vw wider than the page)
Usage: python3 scripts/responsive-audit.py [--md out.md]
"""
import re, sys, glob, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def strip_comments(s): return re.sub(r'/\*.*?\*/', '', s, flags=re.S)

def blocks(css):
    out = []
    def parse(txt, ctx=''):
        depth = 0; start = 0; sel_start = 0; sel = ''
        for j, c in enumerate(txt):
            if c == '{':
                if depth == 0: sel = txt[sel_start:j].strip(); start = j + 1
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    body = txt[start:j]
                    if sel.startswith('@media') or sel.startswith('@supports') or sel.startswith('@container'): parse(body, sel)
                    elif not sel.startswith('@'): out.append((sel, body, ctx))
                    sel_start = j + 1
    parse(strip_comments(css))
    return out

def decls(body):
    d = {}
    for part in body.split(';'):
        if ':' in part:
            k, v = part.split(':', 1); d[k.strip()] = v.strip()
    return d

def min_width_ctx(ctx):
    m = re.search(r'min-width:\s*(\d+)px', ctx)
    return int(m.group(1)) if m else 0

def px(v):
    m = re.fullmatch(r'(\d+(?:\.\d+)?)px', v.strip())
    return float(m.group(1)) if m else None

OWN = {
    'w4 (design)': [r'^src/styles/', r'^src/pages/home/', r'^src/components/ui/', r'^src/components/app/', r'^src/components/brand/'],
    'w3 (studio/marketing)': [r'^src/pages/dashboard/studio/', r'^src/pages/launch/', r'^src/pages/branches/'],
    'w2 (screen/modules)': [r'^src/pages/screen/', r'^src/components/campaign/'],
}
def owner(rel):
    for k, pats in OWN.items():
        if any(re.search(p, rel) for p in pats): return k
    return 'unassigned (pages: campaign/start/dashboard/misc/control)'

def audit():
    rows = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'src/**/*.css'), recursive=True)):
        rel = os.path.relpath(f, ROOT)
        for sel, body, ctx in blocks(open(f).read()):
            d = decls(body)
            mw = min_width_ctx(ctx)
            guarded = 'max-width' in d and re.search(r'100%|vw|min\(', d['max-width'] or '')
            for prop in ('width', 'min-width', 'flex-basis'):
                v = d.get(prop)
                if not v: continue
                n = px(v)
                if n and n > 288 and mw < n + 32 and not guarded:
                    rows.append(('W', rel, sel, ctx, f'{prop}: {v}'))
                if v and re.search(r'(\d{3,})vw', v) or (v and 'calc(100vw' in v.replace(' ', '')):
                    rows.append(('V', rel, sel, ctx, f'{prop}: {v}'))
            if d.get('white-space', '').startswith('nowrap'):
                handled = 'text-overflow' in d or d.get('overflow', '') in ('hidden', 'auto', 'clip') or d.get('overflow-x', '') in ('auto', 'hidden', 'scroll')
                if not handled:
                    rows.append(('N', rel, sel, ctx, 'white-space: nowrap'))
            gtc = d.get('grid-template-columns', '')
            for m in re.finditer(r'repeat\(\s*(\d+)\s*,\s*([^)]*)\)', gtc):
                if int(m.group(1)) > 1 and re.fullmatch(r'\s*1fr\s*', m.group(2)):
                    rows.append(('G', rel, sel, ctx, f'grid-template-columns: {gtc}'))
            if re.fullmatch(r'(\s*1fr\s+){1,}1fr\s*', gtc or 'x'):
                rows.append(('G', rel, sel, ctx, f'grid-template-columns: {gtc}'))
            if d.get('position') in ('absolute', 'fixed'):
                n = px(d.get('width', '') or '0px')
                if n and n > 320 and mw < n:
                    rows.append(('A', rel, sel, ctx, f"position:{d['position']}; width: {d['width']}"))
                for side in ('left', 'right', 'inset-inline-start', 'inset-inline-end'):
                    o = px((d.get(side) or '').lstrip('-')) if (d.get(side) or '').startswith('-') else None
                    if o and o > 40:
                        rows.append(('A', rel, sel, ctx, f'{side}: {d[side]}'))
    return rows

if __name__ == '__main__':
    rows = audit()
    md = ['| kind | owner | file | selector | media | declaration |', '|---|---|---|---|---|---|']
    for k, rel, sel, ctx, decl in rows:
        md.append(f'| {k} | {owner(rel)} | {rel} | `{sel[:60]}` | {ctx[:40]} | `{decl[:70]}` |')
    out = '\n'.join(md)
    if '--md' in sys.argv: open(sys.argv[sys.argv.index('--md') + 1], 'w').write(out + '\n')
    print(out)
    from collections import Counter
    print('\nSUMMARY', dict(Counter((r[0], owner(r[1])) for r in rows)), file=sys.stderr)
