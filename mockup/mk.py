import asyncio
from playwright.async_api import async_playwright
CSS="""*{margin:0;box-sizing:border-box}body{width:2352px;height:1568px;overflow:hidden;position:relative}"""
# ---------- A: browser + phone ----------
A=f"""<!doctype html><meta charset=utf-8><style>{CSS}
body{{background:radial-gradient(1400px 900px at 55% 25%,#fff 0,#f4f5f6 55%,#e9ebed)}}
.fl{{position:absolute;left:0;right:0;bottom:0;height:420px;background:linear-gradient(#0000,#fff9 60%,#fff)}}
.br{{position:absolute;left:640px;top:318px;width:1430px;height:976px;border-radius:24px 24px 30px 30px;background:#fff;box-shadow:0 70px 90px -40px rgba(20,30,50,.30),0 10px 30px rgba(0,0,0,.10),0 0 0 1px #0001;overflow:hidden}}
.bar{{height:84px;display:flex;align-items:center;padding:0 44px;gap:14px;background:linear-gradient(#f4f4f5,#e8e8ea);border-bottom:1px solid #d2d2d6}}
.bar i{{width:25px;height:25px;border-radius:50%}}
.tb{{width:34px;height:26px;border:3px solid #666;border-radius:7px;margin-left:34px;position:relative}}.tb:after{{content:"";position:absolute;left:8px;top:0;bottom:0;border-left:3px solid #666}}
.ar{{font:600 34px system-ui;color:#666;margin-left:22px}}
.url{{margin:0 auto;width:520px;height:38px;border-radius:12px;background:#dededf;text-align:center;line-height:38px;color:#7a7a7e;font:20px system-ui;box-shadow:inset 0 1px 3px #0002}}
.pl{{font:300 44px system-ui;color:#666;margin-right:20px}}
.br img{{display:block;width:1430px;height:892px;object-fit:cover;object-position:top}}
.ph{{position:absolute;left:170px;top:610px;width:430px;height:870px;transform-style:preserve-3d;transform:perspective(2600px) rotateY(24deg) rotateX(4deg) rotateZ(-2deg) skewY(-1deg);transform-origin:right center}}
.ph .l{{position:absolute;inset:0;border-radius:72px;background:#9a9ca1}}
.ph .f{{position:absolute;inset:0;border-radius:72px;background:#e4e5e7;padding:12px;box-shadow:inset 0 0 0 3px #fff,inset 0 0 0 6px #c9cacd}}
.scr{{width:100%;height:100%;border-radius:62px;overflow:hidden;background:#000;border:8px solid #0c0c0e;position:relative}}
.scr img{{width:100%;height:100%;object-fit:cover;object-position:top;display:block}}
.nt{{position:absolute;top:0;left:50%;margin-left:-95px;width:190px;height:36px;background:#0c0c0e;border-radius:0 0 24px 24px;z-index:3}}
.sh{{position:absolute;left:60px;top:1450px;width:760px;height:110px;background:radial-gradient(closest-side,#0004,#0000);filter:blur(14px)}}
</style>
<div class=sh></div>
<div class=br><div class=bar><i style=background:#ff5f57></i><i style=background:#febc2e></i><i style=background:#28c840></i><div class=tb></div><div class=ar>‹</div><div class=ar style=margin-left:6px>›</div><div class=url>givemitz.app</div><div class=pl>+</div><div class=tb style=margin:0></div></div><img src=c-desktop-home.png></div>
<div class=ph id=ph><div class=f><div class=scr><div class=nt></div><img src=c-mobile-home.png></div></div></div>
<script>const ph=document.getElementById('ph');for(let i=14;i>=1;i--){{const d=document.createElement('div');d.className='l';d.style.transform='translateZ(-'+i*1.6+'px)';d.style.background='hsl(220 4% '+(52+i)+'%)';ph.prepend(d)}}</script>"""
# ---------- B: tilted phone field ----------
scr=["c-mobile-campaign","c-mobile-dash-overview","c-mobile-wizard","c-mobile-group","c-mobile-home","c-mobile-dash-tasks","c-mobile-campaigns","c-mobile-dash-people","c-mobile-campaign"]
cells=""
for i,s in enumerate(scr):
  r,c=divmod(i,3)
  cells+=f'<div class="p{" hero" if i==4 else ""}" style="left:{c*620}px;top:{r*1120}px"><div class=f><div class=scr><div class=nt></div><img src={s}.png></div></div></div>'
Bh=f"""<!doctype html><meta charset=utf-8><style>{CSS}
body{{background:linear-gradient(135deg,#dcd8d4,#cfcbc7)}}
.stage{{position:absolute;left:1176px;top:760px;width:0;height:0;perspective:3600px}}
.plane{{position:absolute;left:0;top:0;transform-style:preserve-3d;transform:rotateX(48deg) rotateZ(-36deg) translate(-860px,-1610px)}}
.p{{position:absolute;width:480px;height:980px;transform-style:preserve-3d}}
.p .f,.p .l{{position:absolute;inset:0;border-radius:80px}}
.p .f{{background:#f3f3f4;padding:12px;box-shadow:inset 0 0 0 3px #fff,inset 0 0 0 6px #d4d4d7;transform:translateZ(0)}}
.p .l{{background:#cfd0d3}}
.p.hero{{transform:translateZ(60px)}}.p.hero .gs{{display:block}}
.gs{{display:none;position:absolute;inset:0;border-radius:80px;background:#0006;filter:blur(40px);transform:translate(80px,60px) translateZ(-60px)}}
.p:not(.hero) .gs{{display:block;display:block;transform:translate(40px,30px) translateZ(-1px);background:#0004;filter:blur(30px)}}
.scr{{width:100%;height:100%;border-radius:68px;overflow:hidden;background:#000;border:9px solid #0c0c0e;position:relative}}
.scr img{{width:100%;height:100%;object-fit:cover;object-position:top;display:block}}
.nt{{position:absolute;top:0;left:50%;margin-left:-90px;width:180px;height:34px;background:#0c0c0e;border-radius:0 0 22px 22px;z-index:3}}
</style><div class=stage><div class=plane>{cells}</div></div>
<script>document.querySelectorAll('.p').forEach(p=>{{const g=document.createElement('div');g.className='gs';p.prepend(g);const h=p.classList.contains('hero');for(let i=12;i>=1;i--){{const d=document.createElement('div');d.className='l';d.style.transform='translateZ(-'+i*1.5+'px)';d.style.background='hsl(220 4% '+(70+i/2)+'%)';p.prepend(d)}}}})</script>"""
open("A.html","w").write(A);open("B.html","w").write(Bh)
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=["--no-sandbox","--allow-file-access-from-files"])
    pg=await b.new_page(viewport={"width":2352,"height":1568})
    for n in "AB":
      await pg.goto(f"file:///home/claude/campaign-platform/mockup/{n}.html");await pg.wait_for_timeout(1200);await pg.screenshot(path=f"mockup-{n}.png")
    await b.close()
asyncio.run(m())
