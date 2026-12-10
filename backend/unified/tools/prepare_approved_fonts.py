"""Build local WOFF2 hosting assets and Control payloads from a pinned Google Fonts checkout.
Run on the deployment machine, not at runtime. No uploads or database writes.
"""
import argparse, hashlib, io, json, re, subprocess, tempfile
from pathlib import Path
from fontTools.ttLib import TTFont
FAMILIES = [('Gveret Levin','gveretlevin'),('Secular One','secularone'),('Noto Serif Hebrew','notoserifhebrew'),('Suez One','suezone'),('Assistant','assistant'),('Heebo','heebo')]

def sha(data): return hashlib.sha256(data).hexdigest()
def git(repo,*args): return subprocess.check_output(['git','-C',str(repo),*args])
def read(repo,revision,path): return git(repo,'show',f'{revision}:{path}')
def prepare(name,slug,ttf,license_bytes):
    text=license_bytes.decode('utf-8-sig')
    if 'SIL OPEN FONT LICENSE Version 1.1' not in text or 'Copyright' not in text: raise ValueError('OFL_REQUIRED:'+slug)
    with TTFont(io.BytesIO(ttf)) as font:
        internal=font['name'].getDebugName(1) or ''
        # Google Fonts metadata is checked separately; prohibit mismatched family data.
        if not (internal==name or internal.startswith(name+' ')): raise ValueError('FAMILY_MISMATCH:'+internal)
        cmap=font.getBestCmap() or {}
        missing=[chr(c) for c in [*range(0x5d0,0x5eb),*range(48,58),32,33,44,46,58,63] if c not in cmap or cmap[c]=='.notdef']
        if missing: raise ValueError('MISSING_GLYPHS:'+slug+':'+''.join(missing))
        axes={a.axisTag:[a.minValue,a.maxValue] for a in font['fvar'].axes} if 'fvar' in font else {}
        # Convert the full font; no glyph modification or subsetting.
        font.flavor='woff2';out=io.BytesIO();font.save(out);data=out.getvalue()
    if not data.startswith(b'wOF2') or len(data)>2_000_000: raise ValueError('FONT_SIZE:'+slug)
    with TTFont(io.BytesIO(data)) as f:
        if not set(range(0x5d0,0x5eb)).issubset(f.getBestCmap()): raise ValueError('WOFF2_ROUNDTRIP')
    digest=sha(data);file=f'{slug}-{digest[:20]}.woff2';path='/studio-fonts/'+file
    return data,{'name':name,'family':slug,'path':path,'source_sha256':sha(ttf),'license_sha256':sha(license_bytes),'bytes':len(data),'axes':axes,'control_payload':{'action':'control-asset-save','kind':'font','name':name,'active':True,'spec':{'path':path,'sha256':digest,'family':slug,'license':'OFL-1.1; license SHA256 '+sha(license_bytes),'redistribution_approved':True}}}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--repo',type=Path,required=True);p.add_argument('--revision',required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--approve',action='store_true');a=p.parse_args()
    if not a.approve or not re.fullmatch('[0-9a-f]{40}',a.revision):p.error('Explicit --approve and a full commit SHA required')
    if a.out.exists():p.error('Output must not already exist')
    if git(a.repo,'rev-parse',a.revision+'^{commit}').decode().strip()!=a.revision:p.error('Revision mismatch')
    a.out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=a.out.parent) as temp:
        root=Path(temp)/'output';assets=root/'studio-fonts';assets.mkdir(parents=True);records=[]
        for name,slug in FAMILIES:
            prefix='ofl/'+slug+'/'
            meta=read(a.repo,a.revision,prefix+'METADATA.pb').decode()
            if not re.search(r'^name:\s*"'+re.escape(name)+r'"\s*$',meta,re.M) or not re.search(r'^license:\s*"OFL"\s*$',meta,re.M):raise ValueError('METADATA_MISMATCH:'+slug)
            match=re.search(r'filename:\s*"([^"/\\]+\.ttf)"',meta)
            if not match:raise ValueError('FONT_FILENAME:'+slug)
            filename=match.group(1);license_bytes=read(a.repo,a.revision,prefix+'OFL.txt');data,record=prepare(name,slug,read(a.repo,a.revision,prefix+filename),license_bytes)
            record['source_path']=prefix+filename;record['source_revision']=a.revision
            (assets/Path(record['path']).name).write_bytes(data);(assets/(slug+'-OFL.txt')).write_bytes(license_bytes);records.append(record)
        (root/'control-fonts.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');root.rename(a.out)
    print(json.dumps({'fonts':len(records),'total_bytes':sum(r['bytes'] for r in records),'revision':a.revision,'status':'LOCAL_ONLY'},ensure_ascii=False))
if __name__=='__main__':main()
