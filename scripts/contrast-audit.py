#!/usr/bin/env python3
"""Static WCAG contrast audit of the CSS (no browser available).

1. Token pairs: every text token on every surface token it is designed for (the design-system table).
2. Template palettes (.tpl-*): text/surface pairs of each campaign theme.
3. Rule pairs: every CSS rule that sets BOTH a text colour and a solid background in the same block.
   Values are resolved through :root tokens and the rule's own custom properties; translucent text is
   blended over the rule's background. Rules that set only one of the two are NOT checked (the other side is
   inherited and needs layout) — this is a limit of a static audit.
Thresholds: 4.5:1 normal text, 3:1 large text (>= 24px, or >= 18.66px at weight >= 700) per WCAG 1.4.3.
Usage: python3 scripts/contrast-audit.py [--md out.md]
"""
import re, sys, glob, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def hex_rgb(h):
    h = h.lstrip('#')
    if len(h) in (3, 4): h = ''.join(c * 2 for c in h[:3])
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def lum(rgb):
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)

def ratio(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)

def blend(fg, a, bg):
    return tuple(round(fg[i] * a + bg[i] * (1 - a)) for i in range(3))

def strip_comments(s):
    return re.sub(r'/\*.*?\*/', '', s, flags=re.S)

def blocks(css):
    """Yield (selector, body) for flat rules, descending into @media blocks."""
    css = strip_comments(css)
    i, n = 0, len(css)
    out = []
    def parse(txt, ctx=''):
        depth = 0; start = 0; sel_start = 0; j = 0
        while j < len(txt):
            c = txt[j]
            if c == '{':
                if depth == 0:
                    sel = txt[sel_start:j].strip(); start = j + 1
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    body = txt[start:j]
                    if sel.startswith('@media') or sel.startswith('@supports'):
                        parse(body, sel)
                    elif not sel.startswith('@'):
                        out.append((sel, body, ctx))
                    sel_start = j + 1
            j += 1
    parse(css)
    return out

def decls(body):
    d = {}
    for part in body.split(';'):
        if ':' in part:
            k, v = part.split(':', 1)
            d[k.strip()] = v.strip()
    return d

ROOTVARS = {}
for f in ['src/styles/tokens.css', 'src/styles/system.css']:
    for sel, body, ctx in blocks(open(os.path.join(ROOT, f)).read()):
        if sel == ':root':
            for k, v in decls(body).items():
                if k.startswith('--'): ROOTVARS[k] = v
# the build's font layer does not touch colours

def resolve(v, local, depth=0):
    """Return (rgb, alpha) or None for a CSS colour value."""
    if v is None or depth > 8: return None
    v = v.strip().replace('!important', '').strip()
    m = re.fullmatch(r'var\((--[\w-]+)(?:\s*,\s*(.+))?\)', v)
    if m:
        name, fb = m.group(1), m.group(2)
        val = local.get(name, ROOTVARS.get(name, fb))
        return resolve(val, local, depth + 1)
    # expand channel vars: rgb(var(--ink-rgb) / .3)
    v2 = re.sub(r'var\((--[\w-]+)\)', lambda mm: local.get(mm.group(1), ROOTVARS.get(mm.group(1), mm.group(0))), v)
    if re.fullmatch(r'#[0-9a-fA-F]{3,8}', v2): return (hex_rgb(v2), 1.0)
    m = re.fullmatch(r'rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+))?\s*\)', v2)
    if m: return ((int(m.group(1)), int(m.group(2)), int(m.group(3))), float(m.group(4)) if m.group(4) else 1.0)
    if v2 in ('white', '#fff'): return ((255, 255, 255), 1.0)
    if v2 == 'black': return ((0, 0, 0), 1.0)
    return None

def bg_of(d, local):
    for k in ('background-color', 'background'):
        if k in d:
            v = d[k]
            if 'gradient' in v or 'url(' in v: return None
            v = v.split()[0] if v.startswith('#') else v
            return resolve(v, local)
    return None

def large(d):
    fs = d.get('font-size', '')
    m = re.match(r'([\d.]+)px', fs)
    if not m: return None
    px = float(m.group(1))
    w = d.get('font-weight', '')
    bold = w in ('700', '800', '900', 'bold', 'var(--fw-head)')
    return px >= 24 or (px >= 18.66 and bold)

def hexs(rgb): return '#%02x%02x%02x' % rgb

TOKEN_PAIRS = [
    # (text token, surface token, use)
    ('--text', '--paper', 'body text on page'), ('--text', '--white', 'body text on cards'),
    ('--text-2', '--paper', 'secondary text'), ('--text-2', '--white', 'secondary text on cards'),
    ('--muted', '--paper', 'hints, captions'), ('--muted', '--white', 'hints on cards'), ('--muted', '--line-2', 'tab text on sub-tab rail'),
    ('--muted-2', '--paper', 'LARGE quiet numbers only'), ('--muted-2', '--white', 'LARGE quiet numbers only'),
    ('--ink', '--white', 'headings, ghost buttons'), ('--ink', '--paper', 'headings on page'),
    ('--white', '--ink', 'dark buttons, dark sections'), ('--muted-on-ink', '--ink', 'secondary text on dark'), ('--muted-on-ink', '--ink-2', 'secondary text on dark panels'),
    ('--on-color', '--spark', 'primary buttons'), ('--on-color', '--brand-btn-hover', 'primary button hover'),
    ('--on-color', '--sun', 'sun badges, demo badge'), ('--ink', '--sun', 'demo badge'), ('--on-color', '--coral', 'counter bubbles'),
    ('--spark-ink', '--white', 'teal text'), ('--spark-ink', '--spark-soft', 'teal badge'), ('--spark-ink', '--paper', 'teal text on page'),
    ('--white', '--spark-deep', 'final CTA card'),
    ('--sun-ink', '--sun-soft', 'warning badge, demo bar'), ('--sky-ink', '--sky-soft', 'info badge'), ('--sky-deep', '--sky-soft', 'info banner'),
    ('--ok-deep', '--spark-soft', 'success banner'), ('--danger-ink', '--white', 'errors, danger button'), ('--danger-ink', '--coral-soft', 'danger badge'),
    ('--danger-deep', '--coral-soft', 'danger banner'), ('--white', '--danger-deep', 'error toast'), ('--coral-ink', '--white', 'coral text'),
    ('--on-wa', '--wa', 'WhatsApp button'), ('--text', '--sun-soft', 'demo banner'), ('--white', '--sky', 'white on sky (avoid for text)'),
    ('--on-color', '--sky', 'dark on sky (avoid for small text)'),
]
NONTEXT_PAIRS = [  # WCAG 1.4.11: 3:1 for component boundaries and focus indicators
    ('--line-input', '--white', 'text field / switch outline'), ('--spark-ink', '--white', 'focused field outline'),
    ('--coral', '--white', 'invalid field outline'), ('--focus', '--white', 'focus ring on white'), ('--focus', '--paper', 'focus ring on page'),
    ('--focus', '--ink', 'focus ring on dark sections'), ('--focus', '--ink-deep', 'focus ring on deepest slate'),
    ('--focus', '--spark-soft', 'focus ring on teal tint'), ('--focus', '--sky-soft', 'focus ring on blue tint'),
    ('--white', '--spark-deep', 'focus ring inside the final CTA card'), ('--spark', '--ink', 'shirt-entrance focus on dark'), ('--line', '--white', 'card hairline (decorative, not required)'),
]

def main():
    rows_tok, rows_tpl, rows_rule = [], [], []
    for t, s, use in TOKEN_PAIRS:
        a, b = resolve(f'var({t})', {}), resolve(f'var({s})', {})
        r = ratio(a[0], b[0])
        rows_tok.append((t, hexs(a[0]), s, hexs(b[0]), r, use))
    rows_nt = []
    for t, s_, use in NONTEXT_PAIRS:
        a, b = resolve(f'var({t})', {}), resolve(f'var({s_})', {})
        rows_nt.append((t, hexs(a[0]), s_, hexs(b[0]), ratio(a[0], b[0]), use))
    # template palettes
    app = open(os.path.join(ROOT, 'src/components/app/app.css')).read()
    base_tpl = {}
    for sel, body, ctx in blocks(app):
        if sel == '.tpl': base_tpl = {k: v for k, v in decls(body).items() if k.startswith('--')}
    for sel, body, ctx in blocks(app):
        m = re.fullmatch(r'\.tpl-(\w+)', sel)
        if not m: continue
        local = dict(base_tpl); local.update({k: v for k, v in decls(body).items() if k.startswith('--')})
        for fg, bg, use in [('--hero-fg', '--hero-bg', 'hero title'), ('--hero-sub', '--hero-bg', 'hero subtitle'), ('--tx', '--pg', 'page text'), ('--tx2', '--pg', 'page secondary'), ('--tx', '--sf', 'card text'), ('--tx2', '--sf', 'card secondary'), ('--on-accent', '--accent', 'accent button')]:
            a, b = resolve(f'var({fg})', local), resolve(f'var({bg})', local)
            if not a or not b: continue
            col = blend(a[0], a[1], b[0]) if a[1] < 1 else a[0]
            rows_tpl.append((m.group(1), fg, hexs(col), bg, hexs(b[0]), ratio(col, b[0]), use))
    # rule pairs in every CSS file
    for f in sorted(glob.glob(os.path.join(ROOT, 'src/**/*.css'), recursive=True)):
        rel = os.path.relpath(f, ROOT)
        for sel, body, ctx in blocks(open(f).read()):
            d = decls(body)
            if 'color' not in d: continue
            local = {k: v for k, v in d.items() if k.startswith('--')}
            fg = resolve(d['color'], local)
            bg = bg_of(d, local)
            if not fg or not bg: continue
            if bg[1] < 1: bgc = blend(bg[0], bg[1], (255, 255, 255)); note = 'bg translucent, assumed over white'
            else: bgc = bg[0]; note = ''
            col = blend(fg[0], fg[1], bgc) if fg[1] < 1 else fg[0]
            r = ratio(col, bgc)
            lg = large(d)
            need = 3.0 if lg else 4.5
            rows_rule.append((rel, sel[:70], ctx[:30], hexs(col), hexs(bgc), r, need, note))
    return rows_tok, rows_tpl, rows_rule, rows_nt

if __name__ == '__main__':
    tok, tpl, rules, nt = main()
    md = []
    md.append('### Design-system token pairs\n')
    md.append('| text token | value | on surface | value | ratio | AA normal (4.5) | AA large (3.0) | used for |')
    md.append('|---|---|---|---|---|---|---|---|')
    for t, tv, s, sv, r, use in tok:
        md.append(f'| `{t}` | {tv} | `{s}` | {sv} | {r:.2f} | {"PASS" if r >= 4.5 else "fail"} | {"PASS" if r >= 3 else "fail"} | {use} |')
    md.append('\n### Non-text contrast (WCAG 1.4.11, needs 3:1)\n')
    md.append('| colour | value | against | value | ratio | 3:1 | used for |')
    md.append('|---|---|---|---|---|---|---|')
    for t, tv, s_, sv, r, use in nt:
        md.append(f'| `{t}` | {tv} | `{s_}` | {sv} | {r:.2f} | {"PASS" if r >= 3 else ("n/a" if "decorative" in use else "fail")} | {use} |')
    md.append('\n### Campaign template palettes (.tpl-*)\n')
    md.append('| template | text | value | surface | value | ratio | result | used for |')
    md.append('|---|---|---|---|---|---|---|---|')
    for name, fg, fv, bg, bv, r, use in tpl:
        need = 3.0 if use in ('hero title',) else 4.5
        md.append(f'| {name} | `{fg}` | {fv} | `{bg}` | {bv} | {r:.2f} | {"PASS" if r >= need else "FAIL"} (needs {need}) | {use} |')
    fails = [x for x in rules if x[5] < x[6]]
    md.append(f'\n### CSS rules that set both text colour and a solid background: {len(rules)} checked, {len(fails)} below threshold\n')
    md.append('| file | selector | text | bg | ratio | needs | note |')
    md.append('|---|---|---|---|---|---|---|')
    for rel, sel, ctx, fg, bg, r, need, note in sorted(fails, key=lambda x: (x[0], x[5])):
        md.append(f'| {rel} | `{sel}` {("(" + ctx + ")") if ctx else ""} | {fg} | {bg} | {r:.2f} | {need} | {note} |')
    out = '\n'.join(md)
    if '--md' in sys.argv:
        open(sys.argv[sys.argv.index('--md') + 1], 'w').write(out + '\n')
    print(out)
    tok_fail = [x for x in tok if x[4] < 4.5 and 'LARGE' not in x[5] and 'avoid' not in x[5]]
    print(f'\nSUMMARY token pairs below 4.5 (excluding large-only/avoid rows): {len(tok_fail)}; rule pairs below threshold: {len(fails)}', file=sys.stderr)
