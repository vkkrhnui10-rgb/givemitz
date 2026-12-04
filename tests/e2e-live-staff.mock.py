"""Mock E2E (no network, no real Supabase): a group guide opens the team view, sees server-scoped numbers,
approves one pending report through the same approval route as the owner. Proves UI ↔ contract only."""
import asyncio, base64, json, time
from playwright.async_api import async_playwright
CID='00000000-0000-4000-8000-000000000010'; UID='00000000-0000-4000-8000-000000000001'; SID='00000000-0000-4000-8000-000000000002'
SUB='00000000-0000-4000-8000-000000000050'; GID='00000000-0000-4000-8000-000000000020'
b64=lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
exp=int(time.time())+3600
JWT=b64({'alg':'HS256','typ':'JWT'})+'.'+b64({'sub':UID,'session_id':SID,'exp':exp,'email':'guide@example.com','aal':'aal1','role':'authenticated'})+'.sig'
SESSION={'access_token':JWT,'token_type':'bearer','expires_in':3600,'expires_at':exp,'refresh_token':'r','user':{'id':UID,'email':'guide@example.com','email_confirmed_at':'2026-12-01T00:00:00Z','user_metadata':{'name':'מדריכה'},'aud':'authenticated','app_metadata':{}}}
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox"]); out={}
    for w,h in [(390,844),(1440,900)]:
      ctx=await b.new_context(viewport={"width":w,"height":h})
      await ctx.add_init_script(f"localStorage.setItem('gm-live-auth', {json.dumps(json.dumps(SESSION))})")
      st={'approve':[],'queue':0,'actions':[]}
      async def route(r):
        body=r.request.post_data_json if r.request.method=='POST' else None; a=(body or {}).get('action'); st['actions'].append(a or r.request.url.split('.co')[-1][:40])
        J=lambda d,s=200: r.fulfill(status=s,content_type='application/json',body=json.dumps(d))
        if a=='team-dashboard': return await J({'id':CID,'name':'מלחמת השבטים','slug':'tribes','role':'guide','group_id':GID,'status':'ACTIVE','participants':7,'pending':1-len(st['approve']),'points':140,'impact':{},'permissions':['read','review']})
        if a=='team-queue': st['queue']+=1; return await J([] if st['approve'] else [{'id':SUB,'mission_title':'פרק תהילים','participant_alias':'נועה','group_id':GID,'quantity':2,'created_at':'2026-12-04T08:00:00Z'}])
        if a=='my-campaigns': return await J([{'id':CID,'name':'מלחמת השבטים','slug':'tribes','role':'guide','group_id':GID,'permissions':['read','review']}])
        if a in ('get-admin-campaign','admin-mission-catalog','admin-get-story'): return await J({'error':'Forbidden'},403)
        if a=='approve-submissions-batch': st['approve'].append(body['submission_ids']); return await J({'results':[{'submission_id':SUB,'result':'APPROVED'}]})
        return await J({'error':'mock'},503)
      await ctx.route("**/*.supabase.co/**",route)
      pg=await ctx.new_page(); errs=[]; pg.on("pageerror",lambda e: errs.append(str(e)))
      await pg.goto(f"http://localhost:5197/#/staff/{CID}"); await pg.wait_for_timeout(1800)
      before=await pg.locator('.sf__q li').count()
      await pg.screenshot(path=f'/tmp/shots/staff_{w}.png')
      await pg.get_by_role('button',name='אישור הדיווח של נועה').click(); await pg.wait_for_timeout(900)
      after=await pg.locator('.sf__q li').count()
      role_shown=await pg.get_by_text('מדריך/ה של קבוצה').count()>0; scoped=await pg.get_by_text('אתם רואים את הקבוצה שלכם בלבד').count()>0
      await pg.goto(f"http://localhost:5197/#/dashboard/{CID}"); await pg.wait_for_timeout(1500)
      redirect_offer=await pg.get_by_role('link',name='לתצוגת הצוות').count()>0
      out[w]={'owner_link_offers_team_view':redirect_offer,'queue_before':before,'queue_after':after,'approve_calls':st['approve'],'actions':[x for x in st['actions'] if x],'errors':errs,
              'role_shown':role_shown,'scoped_note':scoped}
      await ctx.close()
    await b.close(); print(json.dumps(out,ensure_ascii=False,indent=1))
    ok=all(v['owner_link_offers_team_view'] and v['queue_before']==1 and v['queue_after']==0 and v['approve_calls']==[[SUB]] and not v['errors'] and v['role_shown'] and v['scoped_note'] for v in out.values())
    json.dump(out,open('/home/claude/gm/work/evidence/r41/live_staff_view_mock.json','w'),ensure_ascii=False,indent=1)
    print('PASS' if ok else 'FAIL')
asyncio.run(m())
