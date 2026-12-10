#!/usr/bin/env python3
"""Mechanical token swap for a CSS file (colour literals -> tokens, radius px -> radius scale).
Usage: python3 scripts/tokenize-css.py <file.css> ... ; then REVIEW the diff (git diff -U0) before committing.
Template palettes (.tpl-*) and mask-image lines are left alone. Values that change by a few px/units are listed in
backend/unified/evidence/unified/w4_tokens.md."""
import re, sys, glob
files = sys.argv[1:]
def radius_tok(px):
    v = float(px)
    if v <= 5: return 'var(--r-2xs)'
    if v <= 7: return 'var(--r-btn)'
    if v <= 9: return 'var(--r-xs)'
    if v <= 11: return 'var(--r-sm)'
    if v <= 14: return 'var(--r-md)'
    if v <= 19: return 'var(--r)'
    if v <= 27: return 'var(--r-lg)'
    if v <= 32: return 'var(--r-xl)'
    if v >= 99: return 'var(--r-pill)'
    return None  # device frames (34-54px) keep their exact geometry
HEX = {
 '#cfd5dd':'var(--line-dash)','#c6cbd5':'var(--line-dash)','#d7dbe2':'var(--line-dash)',
 '#c0263a':'var(--danger-ink)','#b3243a':'var(--danger-ink)','#b42036':'var(--danger-ink)',
 '#7d1424':'var(--danger-deep)','#f3c3ca':'var(--danger-line)',
 '#7a5600':'var(--sun-ink)','#5b4a12':'var(--sun-ink)','#1d4fd1':'var(--sky-ink)','#173a91':'var(--sky-deep)','#075c4d':'var(--ok-deep)',
 '#25d366':'var(--wa)','#0d2b18':'var(--on-wa)','#16b89d':'var(--spark)','#ffc933':'var(--sun)',
 '#4fd8bf':'var(--spark-bright)','#3fe0c3':'var(--spark-bright)','#0a8570':'var(--spark-deep)','#0c8d77':'var(--spark-deep)',
 '#1f2632':'var(--ink-deep)','#3a4352':'var(--ink-2)','#dde3ea':'var(--line)','#c3c8d2':'var(--muted-2)','#b5bbc7':'var(--muted)',
 '#b83510':'var(--danger-ink)','#fffdf8':'var(--white)',
}
def rgba(m):
    r,g,b,a = [x.strip() for x in m.group(1).split(',')]
    key=(r,g,b)
    if key==('52','62','78'): return f'rgb(var(--ink-rgb) / {a})'
    if key in (('31','37','48'),('31','38','50'),('36','44','58'),('26','33','46')): return f'rgb(var(--ink-deep-rgb) / {a})'
    if key==('255','255','255'): return f'rgb(var(--white-rgb) / {a})'
    return m.group(0)
stats={}
for f in files:
    out=[]
    for line in open(f).read().split('\n'):
        orig=line
        if re.match(r'\s*\.tpl(-\w+)?\s*\{', line) or 'mask-image' in line:
            out.append(line); continue   # template palettes are content themes; masks are alpha-only
        line=re.sub(r'rgba\(\s*([0-9]+\s*,\s*[0-9]+\s*,\s*[0-9]+\s*,\s*[0-9.]+)\s*\)', rgba, line)
        for h,t in HEX.items(): line=re.sub(re.escape(h)+r'\b', t, line, flags=re.I)
        line=re.sub(r'var\(--brand-btn-hover,\s*#12a68d\)','var(--brand-btn-hover)',line)
        line=re.sub(r'var\(--line-2,\s*#eef1f5\)','var(--line-2)',line)
        # #1f2530: text -> --on-color, surfaces -> --ink-deep
        line=re.sub(r'(?<![-\w])color:\s*#1f2530\b','color: var(--on-color)',line,flags=re.I)
        line=re.sub(r'#1f2530\b','var(--ink-deep)',line,flags=re.I)
        line=re.sub(r'#fff(fff)?\b(?![0-9a-f])','var(--white)',line,flags=re.I)
        def rad(m):
            vals=m.group(2).strip()
            parts=vals.split()
            newp=[]
            for p in parts:
                mm=re.fullmatch(r'([0-9.]+)px',p)
                if mm and float(mm.group(1))>0:
                    t=radius_tok(mm.group(1)); newp.append(t if t else p)
                else: newp.append(p)
            return m.group(1)+' '.join(newp)
        line=re.sub(r'(border-radius:\s*)([^;}]+)', rad, line)
        if line!=orig: stats[f]=stats.get(f,0)+1
        out.append(line)
    open(f,'w').write('\n'.join(out))
for k,v in stats.items(): print(v,k)
