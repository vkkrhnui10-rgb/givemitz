"""Mock E2E (no network, no real Supabase/Auth): an operator with a verified TOTP factor and an aal1 session
must pass the MFA step (challenge + verify) before the console loads; console calls then carry the aal2 token.
Wrong code stays on the gate. Proves UI ↔ contract only; real MFA/operator acceptance needs staging."""
import asyncio, base64, json, time
from playwright.async_api import async_playwright
UID='00000000-0000-4000-8000-000000000001'; SID='00000000-0000-4000-8000-000000000002'; F='00000000-0000-4000-8000-0000000000f1'; CH='00000000-0000-4000-8000-0000000000c1'
b64=lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
exp=int(time.time())+3600
def jwt(aal): return b64({'alg':'HS256','typ':'JWT'})+'.'+b64({'sub':UID,'session_id':SID,'exp':exp,'email':'op@example.com','aal':aal,'role':'authenticated','amr':[{'method':'password','timestamp':exp-100}]})+'.sig'
USER={'id':UID,'email':'op@example.com','email_confirmed_at':'2026-12-01T00:00:00Z','user_metadata':{'name':'מפעיל'},'aud':'authenticated','app_metadata':{},'factors':[{'id':F,'factor_type':'totp','status':'verified','friendly_name':'GiveMitz Control','created_at':'2026-12-01T00:00:00Z','updated_at':'2026-12-01T00:00:00Z'}]}
SESSION={'access_token':jwt('aal1'),'token_type':'bearer','expires_in':3600,'expires_at':exp,'refresh_token':'r','user':USER}
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox"]); out={}
    for w,h in [(390,844),(1440,900)]:
      ctx=await b.new_context(viewport={"width":w,"height":h})
      await ctx.add_init_script(f"localStorage.setItem('gm-live-auth', {json.dumps(json.dumps(SESSION))})")
      st={'verify_codes':[],'control_aal':[],'actions':[]}
      async def route(r):
        u=r.request.url; body=r.request.post_data_json if r.request.method=='POST' and r.request.post_data else None
        J=lambda d,s=200: r.fulfill(status=s,content_type='application/json',body=json.dumps(d))
        if u.endswith('/auth/v1/user'): return await J(USER)
        if f'/auth/v1/factors/{F}/challenge' in u: return await J({'id':CH,'type':'totp','expires_at':exp})
        if f'/auth/v1/factors/{F}/verify' in u:
          st['verify_codes'].append(body.get('code'))
          if body.get('code')!='123456': return await J({'code':'mfa_verification_failed','msg':'Invalid TOTP code entered'},422)
          return await J({'access_token':jwt('aal2'),'token_type':'bearer','expires_in':3600,'expires_at':exp,'refresh_token':'r2','user':USER})
        a=(body or {}).get('action'); st['actions'].append(a or u.split('.co')[-1][:50])
        if a and a.startswith('control-'):
          tok=(r.request.headers.get('authorization') or '').split(' ')[-1]
          try: st['control_aal'].append(json.loads(base64.urlsafe_b64decode(tok.split('.')[1]+'==').decode())['aal'])
          except Exception: st['control_aal'].append('?')
        if a=='control-overview': return await J({'campaigns':12,'active':3,'organizations':9,'verified_amount_agorot':74700,'pending_reports':5,'settings':{}})
        if a=='control-health': return await J({'snapshot_due':0,'snapshot_failures':1,'payment_pending':0,'verified_unapplied':0,'suspended_accounts':0,'complimentary_grants':2})
        CID='00000000-0000-4000-8000-000000000010'
        if a=='control-campaigns': return await J([{'id':CID,'name':'מלחמת השבטים','status':'FREE_ACTIVE','plan_code':'free','created_at':'2026-12-01T10:00:00Z'}])
        if a=='control-campaign': return await J({'id':CID,'name':'מלחמת השבטים','slug':'tribes','status':'FREE_ACTIVE','plan_code':'free','org_kind':'youth','run_id':None,'ends_at':'2026-12-05T10:00:00Z','deadline_at':None,'capacity':10,'pending':2,'staff':1,'paid_agorot':0,'ai_requests':0})
        if a=='control-discounts': return await J([{'campaign_id':CID,'code':'regular','basis_points':2000,'expires_at':'2027-01-01T00:00:00Z','version':1}])
        return await J({'error':'mock'},503)
      await ctx.route("**/*.supabase.co/**",route)
      pg=await ctx.new_page(); errs=[]; pg.on("pageerror",lambda e: errs.append(str(e)))
      await pg.goto("http://localhost:5197/#/control"); await pg.wait_for_timeout(1500)
      gate=await pg.get_by_text('אימות דו-שלבי').count()
      before_console=[x for x in st['actions'] if x and x.startswith('control-')]
      await pg.fill('.ctl__code','111111'); await pg.get_by_role('button',name='אימות').click(); await pg.wait_for_timeout(800)
      wrong_err=await pg.get_by_text('הקוד לא נכון').count()
      await pg.fill('.ctl__code','123456'); await pg.get_by_role('button',name='אימות').click(); await pg.wait_for_timeout(1500)
      await pg.screenshot(path=f'/tmp/shots/control_{w}.png', full_page=True)
      health_warning=await pg.get_by_text('עדכון אחד של דף ציבורי נכשל').count()>0
      tiles=await pg.locator('.ctl__tile b').all_inner_texts()
      await pg.get_by_role('tab',name='קמפיינים').click(); await pg.wait_for_timeout(600)
      await pg.get_by_role('button',name='פרטים').first.click(); await pg.wait_for_timeout(800)
      await pg.get_by_role('button',name='הענקת חבילה ללא תשלום').click(); await pg.wait_for_timeout(300)
      await pg.screenshot(path=f'/tmp/shots/control_campaign_{w}.png')
      detail={'discount_shown':await pg.get_by_text('חבילה רגילה: 20%').count()>0,'grant_form':await pg.get_by_text('ההענקה מפעילה את הקמפיין מיד').count()>0}
      out[w]={'gate_shown':gate>0,'control_calls_before_mfa':before_console,'wrong_code_error':wrong_err>0,'verify_codes':st['verify_codes'],
              'console':await pg.get_by_role('heading',name='Control').count()>0,'tiles':tiles,
              'control_aal':st['control_aal'],'detail':detail,'health_warning':health_warning,'errors':errs}
      await ctx.close()
    await b.close(); print(json.dumps(out,ensure_ascii=False,indent=1))
    ok=all(v['gate_shown'] and not v['control_calls_before_mfa'] and v['wrong_code_error'] and v['console'] and v['control_aal'] and set(v['control_aal'])=={'aal2'} and v['health_warning'] and v['detail']['discount_shown'] and v['detail']['grant_form'] and not v['errors'] for v in out.values())
    json.dump(out,open('/home/claude/gm/work/evidence/r41/live_control_mfa_mock.json','w'),ensure_ascii=False,indent=1)
    print('PASS' if ok else 'FAIL')
asyncio.run(m())
