"""Generate Control registration metadata from an operator-owned licensed WOFF2.
Does not fetch, copy, or distribute font binaries; operator hosts them separately.
"""
import argparse, hashlib, json, re, sys
from pathlib import Path
from fontTools.ttLib import TTFont

def prepare(font: Path, license_file: Path, name: str, family: str, approved: bool):
    if not approved:
        raise ValueError('Explicit web-embedding / redistribution approval required')
    if not 1 <= len(name.strip()) <= 100 or not re.fullmatch(r'[A-Za-z0-9_-]{1,60}', family):
        raise ValueError('Invalid family/name')
    data = font.read_bytes()
    if not data.startswith(b'wOF2') or not 48 <= len(data) <= 2_000_000:
        raise ValueError('Expected WOFF2 up to 2MB')
    if not license_file.is_file() or not 30 <= license_file.stat().st_size <= 200_000:
        raise ValueError('License file required')
    license_text = license_file.read_text(encoding='utf-8-sig').strip()
    if len(license_text) < 30:
        raise ValueError('License file required')
    with TTFont(font, lazy=False) as f:
        cmap = f.getBestCmap() or {}
        missing = [chr(c) for c in (*range(0x5D0, 0x5EB), *range(48,58)) if c not in cmap or cmap[c] == '.notdef']
        if missing:
            raise ValueError('Missing Hebrew/digit glyphs: '+''.join(missing))
        names = f['name'].getDebugName(1) or ''
        if not names:
            raise ValueError('Font family missing')
    sha = hashlib.sha256(data).hexdigest()
    lsha = hashlib.sha256(license_file.read_bytes()).hexdigest()
    host_name = f'{family}-{sha[:20]}.woff2'
    return {'host_path':f'/studio-fonts/{host_name}', 'font_internal_family':names,
            'license_file_sha256':lsha, 'control_payload':{'action':'control-asset-save','kind':'font','name':name.strip(),'active':True,'spec':{'path':f'/studio-fonts/{host_name}','sha256':sha,'family':family,'license':f'Operator-approved license SHA256 {lsha}','redistribution_approved':True}}}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('font',type=Path);p.add_argument('license',type=Path);p.add_argument('--name',required=True);p.add_argument('--family',required=True);p.add_argument('--approve-redistribution',action='store_true');a=p.parse_args()
    try:print(json.dumps(prepare(a.font,a.license,a.name,a.family,a.approve_redistribution),ensure_ascii=False,indent=2))
    except Exception as e:print(str(e),file=sys.stderr);sys.exit(2)
if __name__=='__main__':main()
