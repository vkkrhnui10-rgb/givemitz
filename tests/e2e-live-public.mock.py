import asyncio, json, datetime as dt
from playwright.async_api import async_playwright
now=dt.datetime.now(dt.timezone.utc)
iso=lambda d: d.isoformat().replace('+00:00','Z')
CID='00000000-0000-4000-8000-000000000010'
snap={"version":2,"slug":"good-day-2026","generated_at":iso(now-dt.timedelta(seconds=40)),
 "campaign":{"id":CID,"name":"יום המעשים הטובים","status":"RUNNING","theme_key":"goodday","description":"יום אחד, כמה שיותר מעשים טובים","starts_at":iso(now-dt.timedelta(hours=2)),"end_at":iso(now+dt.timedelta(hours=10)),"goal":5000,"goal_unit":"מעשים טובים","name_privacy":"initials"},
 "totals":{"participants":128,"points":2140,"approved_reports":402,"goal_impact":1260},
 "groups":[{"id":"00000000-0000-4000-8000-000000000020","name":"כיתה ד׳","color":"spark","points":980,"participants":40},{"id":"00000000-0000-4000-8000-000000000021","name":"כיתה ה׳","color":"sky","points":760,"participants":44},{"id":"00000000-0000-4000-8000-000000000022","name":"כיתה ו׳","color":"coral","points":400,"participants":44}],
 "missions":[{"id":"00000000-0000-4000-8000-000000000030","title":"מילה טובה או חיוך","task_kind":"good-deed","repeat_mode":"unlimited","verify_mode":"MANUAL","points_per_step":5},{"id":"00000000-0000-4000-8000-000000000031","title":"עזרה בבית","task_kind":"good-deed","repeat_mode":"daily","daily_limit":3,"verify_mode":"MANUAL"}],
 "feed":[{"mission":"עזרה בבית","points":10,"group_id":"00000000-0000-4000-8000-000000000020","minute":iso(now-dt.timedelta(minutes=4)),"name":"נ."}],
 "people":[],"modules":{"goal_progress":True,"group_leaderboard":True,"approved_activity_feed":True}}
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox"])
    calls=[]
    async def route(r):
      u=r.request.url; calls.append((r.request.method,u.split('.co')[-1][:80]))
      if 'snapshots-v2/good-day-2026.json' in u: return await r.fulfill(status=200,content_type='application/json',body=json.dumps(snap))
      if '/storage/v1/' in u: return await r.fulfill(status=404,body='')
      return await r.fulfill(status=503,content_type='application/json',body='{"error":"mock"}')
    out={}
    for w,h,name in [(390,844,'m'),(1440,900,'d')]:
      ctx=await b.new_context(viewport={"width":w,"height":h},device_scale_factor=2)
      await ctx.route("**/*.supabase.co/**",route); await ctx.route("https://challenges.cloudflare.com/**",lambda r: r.abort())
      pg=await ctx.new_page(); errs=[]; pg.on("pageerror",lambda e: errs.append(str(e)))
      await pg.goto("http://localhost:5196/#/c/good-day-2026"); await pg.wait_for_timeout(3000)
      await pg.screenshot(path=f"/home/claude/campaign-platform/mockup/live-{name}.png")
      out[name]={'h1':await pg.locator('h1').first.inner_text(),'errors':errs}
      if name=='m':
        await pg.get_by_text('דיווח וצבירת נקודות').first.click(); await pg.wait_for_timeout(500)
        await pg.locator('.ui-modal button, [role=dialog] button').filter(has_text='מילה טובה').first.click(); await pg.wait_for_timeout(700)
        await pg.screenshot(path="/home/claude/campaign-platform/mockup/live-join.png")
        out['join_banner']=await pg.get_by_text('ההצטרפות לקמפיין הזה עוד לא פתוחה').count()
        out['submit_disabled']=await pg.get_by_role('button',name='יצירת פרופיל').is_disabled()
      await pg.goto("http://localhost:5196/#/c/missing-campaign"); await pg.wait_for_timeout(2000)
      out[name+'_404']=await pg.locator('h1,h2').first.inner_text()
      await ctx.close()
    out['calls']=sorted(set(calls))
    print(json.dumps(out,ensure_ascii=False,indent=1))
    await b.close()
asyncio.run(m())
