"""The stills that stand in the opening screens until the live page is ready (src/assets/img/stage). Run again when the campaign page changes:
npm run dev -- --port 5199, then: CHROME_PATH=<chromium> python3 scripts/stage-stills.py"""
import asyncio, os
from io import BytesIO
from PIL import Image
from playwright.async_api import async_playwright

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../src/assets/img/stage')
SHOTS = [('branches', '/branches'), ('schools', '/schools'), ('remote', '/schools/remote'), ('city', '/for/municipalities'), ('day', '/for/good-deeds-day'), ('home', ''), ('fx', '/features')]
BOX = {'home': ('.phone .stg-live', ['home-ph']), 'fx': ('.fx-sec .stg-live', ['fx1-ph', 'fx2-ph'])}


async def save(el, out):
    im = Image.open(BytesIO(await el.screenshot())).convert('RGB')
    im.save(f'{OUT}/{out}.webp', quality=72, method=6)
    print(out, im.size, os.path.getsize(f'{OUT}/{out}.webp') // 1024, 'KB')


async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME_PATH'))
        for name, path in SHOTS:
            pg = await b.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=2, reduced_motion='reduce')
            await pg.add_init_script('window.__gmStills = 1')
            await pg.goto(f'http://localhost:5199/#{path}')
            await pg.wait_for_timeout(5500)
            await pg.add_style_tag(content='.stg-live>img,.stg-try{display:none!important}')
            sel, outs = BOX.get(name, (':is(.spl__pc,.sc-live--pc) .stg-live', [f'{name}-pc']))
            jobs = [(sel, outs)] + ([] if name in BOX else [(':is(.spl__ph,.sc-live--ph) .stg-live', [f'{name}-ph'])])
            if name == 'day':
                jobs.append(('.gd-ph .stg-live', ['gd-ph']))
            for s, o in jobs:
                # the phone stands in front of the computer: out of the way while the computer is taken
                await pg.evaluate("(pc) => document.querySelectorAll('.spl__ph,.sc-hero__p .dv-ph').forEach((e) => { e.style.visibility = pc ? 'hidden' : '' })", o[0].endswith('-pc'))
                for i, out in enumerate(o):
                    el = pg.locator(s).nth(i)
                    await el.scroll_into_view_if_needed()
                    await pg.wait_for_timeout(2500)
                    await save(el, out)
            await pg.close()
        await b.close()

asyncio.run(main())

# The blurred first look of every still, as text inside the code (src/pages/places/Stage.tsx).
import base64, glob, io, json, os
from PIL import Image
first = {}
for f in sorted(glob.glob('src/assets/img/stage/*.webp')):
    im = Image.open(f).convert('RGB'); im = im.resize((14, max(1, im.height * 14 // im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'WEBP', quality=40, method=6)
    first[os.path.basename(f)[:-5]] = 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()
json.dump(first, open('src/assets/img/stage/first.json', 'w'), indent=0)
