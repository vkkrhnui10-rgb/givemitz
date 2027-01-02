#!/usr/bin/env node
// Draws the backgrounds and the letters of the link pictures (functions/og/c) into public/og-card/, and the site's own picture.
// Run by hand after a design change, in the repository root, with Playwright's Chromium: PLAYWRIGHT=<module dir> CHROME=<binary> node scripts/share-cards.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
const { chromium } = await import(`${process.env.PLAYWRIGHT}/index.mjs`)
const dir = 'src/assets/fonts/.generated/', file = (p) => `data:font/woff2;base64,${readFileSync(dir + readdirSync(dir).filter((f) => f.startsWith(p)).pop()).toString('base64')}`
const faces = `@font-face{font-family:B;src:url(${file('bingo-logo')})}@font-face{font-family:N;src:url(data:font/woff2;base64,${readFileSync('public/studio-fonts/Polin-Black.woff2').toString('base64')})}` + [['black', 900], ['bold', 700]].map(([n, w]) => `@font-face{font-family:P;font-weight:${w};src:url(${file(`polin-${n}-hebrew`)});unicode-range:U+0590-05FF}@font-face{font-family:P;font-weight:${w};src:url(${file(`polin-${n}-latin`)});unicode-range:U+0-24F,U+2000-20FF}`).join('')
const heart = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z"/></svg>'
const flags = (cs) => `<svg class="top" viewBox="0 0 1200 90"><path d="M0 8Q600 70 1200 8" fill="none" stroke="#1f2530" stroke-width="4"/>${Array.from({ length: 15 }, (_, i) => { const x = 30 + i * 79, t = (x + 17) / 1200, y = 8 + 124 * t * (1 - t); return `<path d="M${x} ${y}h40l-20 42z" fill="${cs[i % cs.length]}" stroke="#1f2530" stroke-width="3"/>` }).join('')}</svg>`
const arcs = (c) => `<svg class="all" viewBox="0 0 1200 630"><circle cx="0" cy="630" r="170" fill="${c}"/><circle cx="1200" cy="0" r="150" fill="${c}"/></svg>`
const T = {
  branch: { bg: '#2c3544', fg: '#ffffff', hi: '#16b89d', on: '#10202a', deco: arcs('#384457') },
  happy: { bg: '#ffc933', fg: '#1f2530', hi: '#1f2530', on: '#ffffff', deco: flags(['#ff5a5f', '#ffffff', '#2fb89f', '#4c7dff']) },
  night: { bg: '#101a48', fg: '#ffe08a', hi: '#f5b730', on: '#1a1400', deco: `<svg class="all" viewBox="0 0 1200 630"><circle cx="1090" cy="90" r="46" fill="#ffe9ad"/>${[[90, 70], [210, 130], [330, 50], [860, 60], [960, 130], [60, 150]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#fff"/>`).join('')}<path d="M0 630v-80h90v-40h80v60h90v-30h60v90zM1200 630v-100h-80v40h-70v-60h-90v70h-60v50z" fill="#080e2c"/></svg>` },
  luxury: { bg: '#17181c', fg: '#f6e9c4', hi: '#d9b765', on: '#16181d', deco: '<svg class="all" viewBox="0 0 1200 630"><rect x="24" y="24" width="1152" height="582" fill="none" stroke="#d9b765" stroke-width="3"/><rect x="36" y="36" width="1128" height="558" fill="none" stroke="#6d5c35" stroke-width="2"/></svg>' },
  garden: { bg: '#24504a', fg: '#fbf8ee', hi: '#f4ad4e', on: '#20382f', deco: '<svg class="all" viewBox="0 0 1200 630"><circle cx="150" cy="150" r="0"/><path d="M0 630v-110q210-70 420 20t780-20v110z" fill="#1b3f39"/><path d="M0 630v-60q300-60 620 10t580-20v70z" fill="#16342f"/></svg>' },
  goodday: { bg: '#b3125f', fg: '#ffffff', hi: '#ffd23f', on: '#4a0a2b', deco: '<svg class="all" viewBox="0 0 1200 630"><g fill="none" stroke="#c9357b" stroke-width="5"><circle cx="0" cy="0" r="90"/><circle cx="0" cy="0" r="145"/><circle cx="1200" cy="630" r="90"/><circle cx="1200" cy="630" r="145"/></g></svg>' },
  blank: { bg: '#ffffff', fg: '#1f2530', hi: '#16b89d', on: '#10202a', deco: arcs('#eef2f5') },
}
const html = (t, { mid = '', foot }) => `<style>${faces}*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:${t.bg};color:${t.fg};font-family:P;direction:rtl;position:relative;overflow:hidden;text-align:center}.all,.top{position:absolute;inset:0;width:1200px}.l{position:absolute;top:84px;left:0;right:0;direction:ltr;font:400 66px/1 B;}.l i{position:relative;font-style:normal}.l svg{position:absolute;left:25%;top:42%;width:.27em;color:${t.bg === '#ffc933' ? '#ff5a5f' : '#16b89d'}}.l b{font-weight:400;color:${t.bg === '#ffc933' ? '#ff5a5f' : '#16b89d'}}.f{position:absolute;bottom:72px;left:0;right:0;display:flex;justify-content:center}.f span{padding:14px 44px 17px;border-radius:99px;background:${t.hi};color:${t.on};font-weight:700;font-size:42px;line-height:1.15}.m{position:absolute;top:168px;height:284px;left:60px;right:60px;display:grid;place-content:center;font-weight:900;font-size:92px;line-height:1.12}.m em{font-style:normal;color:${t.hi}}</style>${t.deco}<div class="l"><i>g${heart}</i>ivemitz<b>.</b></div><div class="m">${mid}</div><div class="f"><span>${foot}</span></div>`
const b = await chromium.launch({ executablePath: process.env.CHROME }), p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 / 3 })
const shot = async (h) => { await p.setContent(h); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(150); return p.screenshot() }
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
for (const [k, t] of Object.entries(T)) {
  const img = (await shot(html(t, { foot: 'מצטרפים ועושים טוב' }))).toString('base64')
  const px = Buffer.from(await p.evaluate(async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = document.createElement('canvas'); c.width = 800; c.height = 420; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, 800, 420).data; let o = ''; for (let n = 0; n < d.length; n += 32768) o += String.fromCharCode(...d.subarray(n, n + 32768)); return btoa(o) }, img), 'base64')
  // palette: 0 = the ground, then the most common colours, 240..255 = from the ground to the letters' colour
  const count = new Map(); for (let i = 0; i < px.length; i += 4) { const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2]; count.set(c, (count.get(c) ?? 0) + 1) }
  const ground = rgb(t.bg), ink = rgb(t.fg), g0 = (ground[0] << 16) | (ground[1] << 8) | ground[2]
  const pal = [g0, ...[...count].filter(([c]) => c !== g0).sort((x, y) => y[1] - x[1]).slice(0, 238).map(([c]) => c)], near = new Map(pal.map((c, i) => [c, i]))
  const find = (c) => { if (near.has(c)) return near.get(c); let w = 0, d = 1e9; pal.forEach((q, i) => { const e = ((q >> 16) - (c >> 16)) ** 2 + (((q >> 8) & 255) - ((c >> 8) & 255)) ** 2 + ((q & 255) - (c & 255)) ** 2; if (e < d) { d = e; w = i } }); near.set(c, w); return w }
  const out = Buffer.alloc(768 + 420 * 801); pal.forEach((c, i) => out.writeUIntBE(c, i * 3, 3))
  for (let i = 0; i < 16; i++) for (let j = 0; j < 3; j++) out[(240 + i) * 3 + j] = Math.round(ground[j] + ((ink[j] - ground[j]) * i) / 15)
  for (let y = 0; y < 420; y++) for (let x = 0; x < 800; x++) { const i = (y * 800 + x) * 4; out[768 + y * 801 + 1 + x] = find((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]) }
  writeFileSync(`public/og-card/${k}.bin`, deflateSync(out, { level: 9 }))
}
const CHARS = 'אבגדהוזחטיךכלםמןנסעףפץצקרשתABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?\'"()[]&/+-%#@*_₪'
const fonts = []
await p.setContent(`<style>${faces}</style><p style="font:20px N">אa</p>`); await p.evaluate(() => document.fonts.ready)
for (const size of [100, 80, 62, 48]) {
  const r = await p.evaluate(async ({ size, CHARS }) => {
    const pad = 4, h = Math.round(size * 1.3), c = document.createElement('canvas'), glyphs = {}, all = []
    const g = c.getContext('2d', { willReadFrequently: true }); await document.fonts.load(`${size}px N`, 'אa')
    for (const ch of CHARS) {
      g.font = `${size}px N`; const a = Math.round(g.measureText(ch).width), w = a + pad * 2; c.width = w; c.height = h
      g.font = `${size}px N`; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.fillText(ch, pad, Math.round(size * 0.94))
      const d = g.getImageData(0, 0, w, h).data; glyphs[ch] = { a, w, o: all.length }; for (let i = 3; i < d.length; i += 4) all.push(Math.round(d[i] / 17))
    }
    g.font = `${size}px N`
    return { f: { size, pad, h, line: Math.round(size * 1.16), space: Math.round(g.measureText(' ').width), glyphs }, all }
  }, { size, CHARS })
  fonts.push(r.f); writeFileSync(`public/og-card/letters-${size}.bin`, deflateSync(Buffer.from(r.all), { level: 9 }))
}
writeFileSync('public/og-card/letters.json', JSON.stringify(fonts))
const big = await b.newPage({ viewport: { width: 1200, height: 630 } })
await big.setContent(html(T.branch, { mid: 'לא מגייסים כסף.<em>עושים טוב.</em>', foot: 'קמפיינים של מעשים טובים' }))
await big.evaluate(() => document.fonts.ready); await big.waitForTimeout(200)
writeFileSync('src/assets/og/home.png', await big.screenshot())
await b.close()
