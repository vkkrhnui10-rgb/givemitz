import asyncio
from playwright.async_api import async_playwright
B="http://localhost:5195/"
P=[("home",""),("campaign","#/c/demo"),("group","#/c/demo/g/g1"),("wizard","#/start"),("campaigns","#/campaigns"),("dash-overview","#/dashboard/demo"),("dash-tasks","#/dashboard/demo/tasks"),("dash-people","#/dashboard/demo/people")]
RM="""()=>{document.querySelectorAll('*').forEach(e=>{const t=e.textContent||'';if(t.includes('יוסף מ.')&&t.length<80){let x=e;while(x.parentElement&&x.parentElement!==document.body&&getComputedStyle(x).position!=='fixed')x=x.parentElement;if(getComputedStyle(x).position==='fixed')x.remove()}})}"""
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox"])
    for dev,(w,h,s) in {"desktop":(1440,900,2),"mobile":(390,844,3)}.items():
      ctx=await b.new_context(viewport={"width":w,"height":h},device_scale_factor=s,is_mobile=dev=="mobile",has_touch=dev=="mobile");pg=await ctx.new_page()
      await pg.goto(B+'#/login',wait_until='networkidle');await pg.get_by_text('התחברות עם Google').click();await pg.wait_for_timeout(1200)
      for n,h_ in P:
        await pg.goto(B+h_);await pg.reload();await pg.wait_for_timeout(1800)
        await pg.evaluate("document.querySelectorAll('.rv').forEach(e=>e.classList.add('in'))")
        sk=pg.get_by_text('דילוג על הסיור')
        if await sk.count(): await sk.first.click()
        await pg.wait_for_timeout(2500);await pg.evaluate(RM);await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"c-{dev}-{n}.png");print(dev,n)
      await ctx.close()
    await b.close()
asyncio.run(m())
