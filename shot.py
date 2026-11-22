"""Screenshot helper: python3 shot.py URL OUT WIDTH HEIGHT [full] [scrollY]"""
import asyncio, sys
from playwright.async_api import async_playwright

url, out, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
full = len(sys.argv) > 5 and sys.argv[5] == "full"
scroll = int(sys.argv[6]) if len(sys.argv) > 6 else 0

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--no-sandbox"])
        mobile = w < 768
        ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        errs = []
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(url, wait_until="networkidle")
        await pg.evaluate("document.fonts.ready")
        # walk the page so reveal observers fire, then settle
        await pg.evaluate("""(async()=>{for(let y=0;y<document.documentElement.scrollHeight;y+=400){scrollTo(0,y);await new Promise(r=>setTimeout(r,70))}scrollTo(0,0)})()""")
        await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelectorAll('.rv').forEach(e=>e.classList.add('in'))")
        if scroll: await pg.evaluate(f"scrollTo(0,{scroll})")
        await pg.wait_for_timeout(3500)
        await pg.screenshot(path=out, full_page=full)
        sw = await pg.evaluate("[document.documentElement.scrollWidth, innerWidth]")
        print("errors:", errs, "scrollWidth/inner:", sw)
        await b.close()

asyncio.run(main())
