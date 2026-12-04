import asyncio
from playwright.async_api import async_playwright
B="http://localhost:5195/"
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox"])
    for dev,(w,h,s) in {"desktop":(1440,900,1),"mobile":(390,844,2)}.items():
      ctx=await b.new_context(viewport={"width":w,"height":h},device_scale_factor=s,is_mobile=dev=="mobile",has_touch=dev=="mobile");pg=await ctx.new_page()
      await pg.goto(B+'#/login',wait_until='networkidle');await pg.get_by_text('התחברות עם Google').click();await pg.wait_for_timeout(1000)
      await pg.goto(B+'#/c/demo');await pg.wait_for_timeout(1500)
      await pg.evaluate("""()=>{const k='givemitz:db:v1';const d=JSON.parse(localStorage.getItem(k));const w=o=>{if(o&&typeof o==='object'){if('template' in o){o.template='goodday';o.coverUrl=undefined;o.name='יום המעשים הטובים';o.description='יום אחד, כמה שיותר מעשים טובים. כל מעשה נספר!'}Object.values(o).forEach(w)}};w(d);localStorage.setItem(k,JSON.stringify(d))}""")
      await pg.goto(B+'#/c/demo');await pg.reload();await pg.wait_for_timeout(2500)
      await pg.evaluate("document.querySelectorAll('.rv').forEach(e=>e.classList.add('in'))")
      await pg.screenshot(path=f"mockup/gd-{dev}.png",full_page=(dev=="desktop"))
      await ctx.close()
    await b.close()
asyncio.run(m())
