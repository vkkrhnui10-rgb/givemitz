from pathlib import Path
from playwright.sync_api import sync_playwright
import re, json
root=Path(__file__).resolve().parents[1]
core=(root/'supabase/functions/campaign-workspace/core.mjs').read_text().replace('export ','')
render=(root/'studio/render.mjs').read_text().replace('export ','')
html='<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><canvas id="flyer"></canvas><script>'+core+'\n'+render+'\nwindow.run=async function(type,theme,format){const d=draft({org_kind:"youth",name:"סיירת עם כלביא",status:"LIVE",ends_at:new Date(Date.now()+4*3600000).toISOString(),impact:{"פרקי תהילים":21300,"מעשים טובים":311},today_impact:{"פרקי תהילים":4000,"מעשים טובים":50},goal:25000,goal_unit:"פרקי תהילים"},type);const canvas=document.getElementById("flyer");const b=await renderFlyer(canvas,d,{theme,font:"Noto Sans Hebrew",numberFont:"Noto Sans Hebrew",format});return {bytes:b.size,type:b.type,w:canvas.width,h:canvas.height,data:canvas.toDataURL("image/png").slice(0,32)}};</script>'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1120,'height':1120}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html)
 n=0
 for theme in ['youth','torah','community','school','premium','bright','minimal','night']:
  for kind in ['teaser','launch','encourage','daily-summary','achievement','countdown','goal','thanks']:
   for fmt in ['square','story']:
    d=page.evaluate('([kind,theme,fmt])=>window.run(kind,theme,fmt)',[kind,theme,fmt]);assert d['type']=='image/png' and d['w']==1080 and d['h']==(1080 if fmt=='square' else 1920) and d['bytes']>10000 and d['data'].startswith('data:image/png;base64,');n+=1
 for kind,theme in [('achievement','youth'),('goal','torah'),('countdown','premium')]:
  page.evaluate('([kind,theme])=>window.run(kind,theme,"square")',[kind,theme]);page.locator('canvas').screenshot(path=str(root/'evidence'/f's45_{kind}.png'))
 assert not errors,errors;browser.close();print(f'Chromium: {n}/128 PNG renders passed; 0 page errors. Local installed fonts only; licensed remote WOFF2 not tested.')
