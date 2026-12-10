from pathlib import Path
from playwright.sync_api import sync_playwright
import json
import io
from PIL import Image
root=Path(__file__).resolve().parents[1]
html=root/'studio/editor_standalone.html'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':1000},accept_downloads=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.evaluate("""()=>{const m=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v))}});if(!crypto.randomUUID)crypto.randomUUID=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}""");page.set_content(html.read_text());page.wait_for_function("document.getElementById('canvas').width===1080");page.wait_for_timeout(300);assert not errors,errors
 page.locator('#input-headline').fill('ביחד עושים שינוי');page.locator('#input-headline').focus();assert page.locator('#selection').get_attribute('data-name')=='כותרת ראשית';page.locator('#input-headline').blur();assert page.locator('#input-headline').input_value()=='ביחד עושים שינוי';page.locator('#theme').select_option('premium');assert page.locator('#input-headline').input_value()=='ביחד עושים שינוי'
 page.locator('#size').fill('80');page.locator('#size').blur();assert page.locator('#size').input_value()=='80';page.locator('#undo').click();assert page.locator('#size').input_value()=='90';page.locator('#redo').click();assert page.locator('#size').input_value()=='80'
 # drag headline with mouse; then keyboard nudge
 r=page.locator('#sheet').bounding_box();page.mouse.move(r['x']+r['width']*.5,r['y']+r['height']*.25);page.mouse.down();page.mouse.move(r['x']+r['width']*.55,r['y']+r['height']*.31,steps=7);page.mouse.up();assert float(page.locator('#y').input_value())>28
 page.locator('#sheet').press('ArrowDown'); y=page.locator('#y').input_value();page.locator('#save').click();page.wait_for_function("document.getElementById('status').textContent==='הטיוטה נשמרה'");old=page.locator('#draftList').input_value();assert old
 page.locator('#duplicate').click();page.wait_for_function("document.getElementById('status').textContent==='הטיוטה שוכפלה'");assert page.locator('#draftList').input_value()!=old
 page.set_content(html.read_text());page.wait_for_function("document.querySelectorAll('#draftList option').length===3");page.locator('#draftList').select_option(old);page.locator('#load').click();page.wait_for_function("document.getElementById('status').textContent.includes('נטענה')");assert page.locator('#input-headline').input_value()=='ביחד עושים שינוי';assert page.locator('#y').input_value()==y
 for fmt,h in [('square',1080),('portrait',1350),('story',1920)]:
  page.locator('#format').select_option(fmt);page.wait_for_function(f"document.getElementById('canvas').height==={h}");with_download=None
  with page.expect_download() as di:page.locator('#download').click()
  path=Path(di.value.path());raw=path.read_bytes();assert raw[:8]==b'\x89PNG\r\n\x1a\n';assert int.from_bytes(raw[16:20],'big')==1080 and int.from_bytes(raw[20:24],'big')==h
 img=io.BytesIO();Image.new('RGB',(40,40),(255,100,10)).save(img,format='PNG');page.locator('#logoFile').set_input_files({'name':'qa.png','mimeType':'image/png','buffer':img.getvalue()});page.wait_for_function("document.getElementById('selectedName').textContent==='לוגו'");page.locator('#save').click();page.wait_for_function("document.getElementById('status').textContent==='הטיוטה נשמרה'");assert page.evaluate("JSON.parse(localStorage.getItem('givemitz-studio-s47:demo')).some(x=>x.document.logo?.startsWith('data:image/webp;base64,'))");page.locator('#removeLogo').click();page.locator('#format').select_option('square');page.locator('#theme').select_option('youth');page.locator('#input-headline').focus();page.screenshot(path=str(root/'evidence/s47_editor_desktop.png'),full_page=True)
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(150);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');page.screenshot(path=str(root/'evidence/s47_editor_mobile.png'),full_page=True)
 assert not errors,errors;b.close();print('S47 browser PASS: field highlight, theme preserves text, resize, undo/redo, drag, keyboard, save/duplicate/reinitialization (storage test double), image import and persistence, 3 PNG formats, mobile width. No page errors.')
