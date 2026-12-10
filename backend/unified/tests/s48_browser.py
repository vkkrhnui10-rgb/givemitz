from pathlib import Path
from playwright.sync_api import sync_playwright
from fontTools.ttLib import TTFont
from io import BytesIO
import hashlib, json, sys, tempfile, subprocess, importlib.util
root=Path(__file__).resolve().parents[1]
# Use system fonts only for ephemeral QA; never package their bytes.
fonts=[]
for family in ('Arimo','Tinos'):
    fpath=subprocess.check_output(['fc-match',family+':style=Bold','-f','%{file}']).decode()
    buf=BytesIO()
    with TTFont(fpath) as f:
        assert all(i in f.getBestCmap() for i in [*range(0x5D0,0x5EB),*range(48,58)])
        f.flavor='woff2';f.save(buf)
    fonts.append(buf.getvalue())
# Test operator-side registration validator against ephemeral font bytes.
modspec=importlib.util.spec_from_file_location('prepare_font',root/'tools/prepare_studio_font.py');m=importlib.util.module_from_spec(modspec);modspec.loader.exec_module(m)
with tempfile.TemporaryDirectory() as temp:
    f=Path(temp)/'qa.woff2';lic=Path(temp)/'license.txt';f.write_bytes(fonts[0]);lic.write_text('Synthetic QA license record, not legal permission to distribute.')
    assert m.prepare(f,lic,'QA','qa',True)['control_payload']['spec']['sha256']==hashlib.sha256(fonts[0]).hexdigest()
    try:m.prepare(f,lic,'QA','qa',False);raise AssertionError('unapproved')
    except ValueError:pass
html=(root/'studio/editor_standalone.html').read_text()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':1050},accept_downloads=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.evaluate("""()=>{const m=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v))}});if(!crypto.randomUUID)crypto.randomUUID=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}""");page.set_content(html);page.wait_for_function("document.querySelectorAll('#themeGallery button').length===8 && document.getElementById('canvas').width===1080");page.locator('[data-theme=torah]').click();page.locator('#bg').fill('#123456');page.locator('#bg').dispatch_event('change');page.locator('#brandSave').click();page.wait_for_function("document.getElementById('status').textContent==='ערכת המיתוג נשמרה'");page.locator('#theme').select_option('night');page.locator('#brandApply').click();assert page.locator('#theme').input_value()=='torah';assert page.locator('#bg').input_value()=='#123456';page.locator('#kind').select_option('countdown');page.wait_for_function("document.getElementById('status').textContent==='הנתונים עודכנו'");assert page.locator('#theme').input_value()=='torah';assert page.locator('#bg').input_value()=='#123456';page.set_content(html);page.wait_for_function("document.getElementById('brandStatus').textContent.includes('גרסה 1')");assert page.locator('#bg').input_value()=='#123456';page.locator('#brandReset').click();page.wait_for_function("document.getElementById('status').textContent==='ערכת המיתוג אופסה'");assert page.locator('#bg').input_value()=='#123456';assert not errors,errors
    page.locator('#theme').select_option('youth');page.locator('#sheet').scroll_into_view_if_needed();page.screenshot(path=str(root/'evidence/s48_editor_desktop.png'),full_page=True)
    page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(root/'evidence/s48_editor_mobile.png'),full_page=True);page.close()
    # Test actual WOFF2 loading under HTTPS with intercepted network; no external service calls.
    q=b.new_page();q.on('pageerror',lambda e:errors.append(str(e)));scripts=[]
    import re
    for path in ['studio/render.mjs','supabase/functions/campaign-workspace/core.mjs','studio/editor-model.mjs','studio/editor-render.mjs','studio/font-registry.mjs']:
        s=(root/path).read_text();s=re.sub(r'^import .*?;\s*$','',s,flags=re.M).replace('export ','');scripts.append(s)
    script='\n'.join(scripts)+'''\nwindow.run=async(theme,type,format,font)=>{const a=draft({org_kind:'youth',name:'סיירת מעשים טובים',status:'LIVE',ends_at:new Date(Date.now()+4*3600000).toISOString(),impact:{'פרקי תהילים':21300,'מעשים טובים':311},today_impact:{'פרקי תהילים':4000,'מעשים טובים':50},goal:25000,goal_unit:'פרקי תהילים'},type);const d=makeDocument(a,{theme,format});const c=document.querySelector('canvas');const blob=await renderEditor(c,d,factsFor(a),{font,numberFont:font});return {size:blob.size,w:c.width,h:c.height,type:blob.type};};window.load=loadLicensedFont;'''
    # Network navigation is disabled in this environment. Use a transport double and
    # compute the actual SHA-256 in Python; Chromium itself parses and paints the WOFF2.
    import base64
    q.expose_function('qaDigest',lambda values:list(hashlib.sha256(bytes(values)).digest()))
    q.evaluate("""(data)=>{window.fetch=async(url)=>{const i=Number(String(url).match(/font([01])\\.woff2$/)?.[1]);if(!Number.isInteger(i))throw Error('unexpected font request');return new Response(Uint8Array.from(atob(data[i]),x=>x.charCodeAt(0)))};Object.defineProperty(crypto,'subtle',{value:{digest:async(name,bytes)=>{if(name!=='SHA-256')throw Error('unexpected digest');return Uint8Array.from(await window.qaDigest(Array.from(new Uint8Array(bytes)))).buffer}}})}""",[base64.b64encode(x).decode() for x in fonts])
    q.set_content('<!doctype html><canvas></canvas><script>'+script+'</script>');loaded=[]
    for i,font in enumerate(fonts):
        asset={'kind':'font','spec':{'path':f'/studio-fonts/font{i}.woff2','sha256':hashlib.sha256(font).hexdigest(),'family':f'qa{i}','license':'QA only','redistribution_approved':True}}
        family=q.evaluate('(a)=>window.load(a,"https://studio.test")',asset);assert q.evaluate('(f)=>Array.from(document.fonts).some(x=>x.family===f && x.status===\"loaded\")',family);loaded.append(family)
        bad=json.loads(json.dumps(asset));bad['spec']['sha256']='0'*64;assert q.evaluate('async(a)=>{try{await window.load(a,"https://studio.test");return false}catch{return true}}',bad)
    count=0
    for theme in ('youth','torah','community','school','premium','bright','minimal','night'):
        for typ in ('teaser','launch','encourage','daily-summary','achievement','countdown','goal','thanks'):
            for fmt,height in [('square',1080),('portrait',1350),('story',1920)]:
                r=q.evaluate('(a)=>window.run(...a)',[theme,typ,fmt,loaded[0 if theme in ('youth','school','bright','minimal') else 1]]);assert r['type']=='image/png' and r['w']==1080 and r['h']==height and r['size']>10000,r;count+=1
    for theme,typ in [('youth','achievement'),('torah','countdown'),('premium','goal'),('minimal','daily-summary')]:
        q.evaluate('(a)=>window.run(...a)',[theme,typ,'square',loaded[0 if theme=='youth' else 1]]);q.locator('canvas').screenshot(path=str(root/f'evidence/s48_{theme}_{typ}.png'))
    assert not errors,errors;b.close();print(f'S48 PASS: brand save/apply/inheritance/reset and reload (storage double), mobile width, 2 actual WOFF2 loads (transport/digest bridge), 2 wrong-hash rejections, {count} PNG exports.')
