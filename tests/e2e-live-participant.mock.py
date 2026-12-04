import asyncio, json, datetime as dt
from playwright.async_api import async_playwright
exec(open(__file__.replace('e2e-live-participant.mock.py','e2e-live-public.mock.py')).read().split('async def m():')[0])  # reuse snap fixture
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
        state['submits']+=1; ids=[x['client_request_id'] for x in body['reports']]; state['rids'].append(ids); import time; state.setdefault('t',[]).append((round(time.time()%1000,2),state['submits'],len(ids)))
        if state['submits']==1: return await r.fulfill(status=503,content_type='application/json',body='{"error":"busy"}')
        return await r.fulfill(status=200,content_type='application/json',body=json.dumps({'results':[{'client_request_id':i,'status':'accepted','submission_id':'00000000-0000-4000-8000-0000000000%02d'%(50+n)} for n,i in enumerate(ids)]}))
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
    made=await pg.get_by_text('העתקת הקוד').count()
    await pg.screenshot(path='/home/claude/campaign-platform/mockup/journey-joined.png')
    # close the "made" screen; the first report (chosen before joining) went out with the join and got a 503
    state['first_uncertain']=0
    for t in ['המשך','סגירה','לדווח','סיום','מעולה']:
      bt=pg.get_by_role('button',name=t)
      if await bt.count(): await bt.first.click(); await pg.wait_for_timeout(400); break
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    state['first_uncertain']=await pg.get_by_text('לא נשלחו').count()+await pg.get_by_text('לא בטוח שהדיווח נקלט').count()
    await pg.get_by_text('דיווח וצבירת נקודות').first.click(); await pg.wait_for_timeout(400)
    import time; state['marks']=[('report-click',round(time.time()%1000,2))]
    await pg.locator('[role=dialog] button').filter(has_text='מילה טובה').first.click(); await pg.wait_for_timeout(1500)
    unsure=await pg.get_by_text('לא בטוח שהדיווח נקלט').count(); state['before_retry']=state['submits']
    await pg.screenshot(path='/home/claude/campaign-platform/mockup/journey-uncertain.png')
    state['marks'].append(('retry-click',round(time.time()%1000,2)))
    if unsure: await pg.get_by_role('button',name='נסו שוב עכשיו').click(); await pg.wait_for_timeout(300); state['after_click']=state['submits']; await pg.wait_for_timeout(2500); state['after_wait']=state['submits']
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(800)
    unsent_after=await pg.get_by_text('עוד לא נשלחו').count()
    print(json.dumps({'first_report_marked_unsent':state['first_uncertain']>0,'unsent_banner_after_settle':unsent_after,'profile_made':made,'uncertain_shown':unsure,'enroll_calls':state['enroll'],'enroll_key_hex64':all(len(k)==64 for k in state['keys']),
      'submits':state['submits'],'calls':state['rids'],'first_id_retried_same':state['rids'][0][0] in state['rids'][1],'before':state.get('before_retry'),'click':state.get('after_click'),'wait':state.get('after_wait'),'errors':errs,'actions':[x for x in log if x]},ensure_ascii=False))
    await b.close()
asyncio.run(m())
