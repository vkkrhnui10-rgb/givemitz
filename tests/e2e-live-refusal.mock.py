import asyncio, json, datetime as dt
from playwright.async_api import async_playwright
exec(open(__file__.replace('e2e-live-refusal.mock.py','e2e-live-public.mock.py')).read().split('async def m():')[0])  # reuse snap fixture
PID='00000000-0000-4000-8000-000000000040'; RUN='00000000-0000-4000-8000-000000000011'
STUB="window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback('tok-'+Math.random()),50);return 'w1'},reset:(id)=>{},remove:()=>{}};"
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox"])
    ctx=await b.new_context(viewport={"width":390,"height":844},device_scale_factor=2)
    await ctx.add_init_script(STUB)
    log=[]; state={'submits':0,'enroll':0,'challenges':[],'keys':[],'rids':[]}
    async def route(r):
      u=r.request.url; body=r.request.post_data_json if r.request.method=='POST' else None
      a=(body or {}).get('action'); log.append(a or u.split('.co')[-1][:60])
      if 'snapshots-v2/good-day-2026.json' in u: return await r.fulfill(status=200,content_type='application/json',body=json.dumps(snap))
      if a=='public-get': return await r.fulfill(status=200,content_type='application/json',body=json.dumps({'campaign_id':CID,'run':{'id':RUN}}))
      if a=='enroll-participant':
        state['enroll']+=1; state['challenges'].append(body['challenge']); state['keys'].append(body['enrollment_key'])
        return await r.fulfill(status=201,content_type='application/json',body=json.dumps({'profile_id':PID,'device_token':'f'*64,'run_id':RUN,'recovery_key':PID+'.'+'9'*64,'replayed':False}))
      if a=='submit-report-batch':
        state['submits']+=1; ids=[x['client_request_id'] for x in body['reports']]; state['rids'].append(ids)
        return await r.fulfill(status=200,content_type='application/json',body=json.dumps({'results':[{'client_request_id':i,'status':'rejected','code':'DAILY_LIMIT_REACHED'} for i in ids]}))
      if a=='participant-report-history': return await r.fulfill(status=200,content_type='application/json',body=json.dumps({'reports':[],'next_cursor':None}))
      return await r.fulfill(status=503,content_type='application/json',body='{"error":"mock"}')
    await ctx.route("**/*.supabase.co/**",route)
    pg=await ctx.new_page(); errs=[]; pg.on("pageerror",lambda e: errs.append(str(e)))
    await pg.goto("http://localhost:5197/#/c/good-day-2026"); await pg.wait_for_timeout(2500)
    await pg.get_by_text('דיווח וצבירת נקודות').first.click(); await pg.wait_for_timeout(400)
    await pg.locator('[role=dialog] button').filter(has_text='מילה טובה').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('[role=dialog] input').first.fill('נועה')
    g=pg.locator('[role=dialog] [role=radio], [role=dialog] .cp__gpick button')
    if await g.count(): await g.first.click()
    await pg.wait_for_timeout(300)
    await pg.get_by_role('button',name='יצירת פרופיל').click(); await pg.wait_for_timeout(1200)
    # the task picked before joining is reported when the "profile ready" screen is closed
    for t in ['המשך','סגירה','מעולה']:
      bt=pg.get_by_role('button',name=t)
      if await bt.count(): await bt.first.click(); break
    try:
      await pg.get_by_text('הגעתם למכסה היומית').first.wait_for(timeout=6000); refusal_toast=1
    except Exception:
      refusal_toast=0; await pg.screenshot(path='/tmp/shots/refusal_debug.png')
    unsure=await pg.get_by_text('לא בטוח שהדיווח נקלט').count()+await pg.get_by_text('הדיווח נשלח').count()
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(500)
    banner=await pg.get_by_text('עוד לא נשלחו').count()
    out={'refusal_toast':refusal_toast>0,'uncertain_shown':unsure,'unsent_banner':banner,'submits':state['submits'],'errors':errs}
    print(json.dumps(out,ensure_ascii=False))
    print('PASS' if out['refusal_toast'] and not unsure and not banner and state['submits']==1 and not errs else 'FAIL')
    await b.close()
asyncio.run(m())
