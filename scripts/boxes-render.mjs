// Truthful preview of the box opening (ws-boxes2). Dev tool only: never imported by app code.
// Renders the REAL stage code (src/features/boxes/stage.ts, bundled with rolldown) on @napi-rs/canvas (Skia: real gradients,
// strokes, text, blend modes), drives it through the same phases the opener uses, and writes PNG sheets or MP4 clips (ffmpeg).
// The sound track is the app's REAL sound files on the app's REAL cue plan (sfxPlan.ts), mixed offline by scripts/lib/sfx-mix.mjs.
// The page layer (title, buttons, the text card under the canvas card) is an approximation drawn here, labelled as such in the
// evidence; everything on the canvas layer is the app's own renderer.
//
// Usage:
//   node scripts/boxes-render.mjs sheet  --out file.png [--src path/to/stage.ts] [--legacy]
//   node scripts/boxes-render.mjs clips  --out dir [--fps 60] [--designs gift,treasure] [--reel]
//   node scripts/boxes-render.mjs smoke  (renders a few frames of every design; exits 1 on an empty frame or an exception)
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { rolldown } from 'rolldown'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { SfxMix, decodeSfx } from './lib/sfx-mix.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const cmd = args[0] ?? 'sheet'
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1] }
const flag = (k) => args.includes('--' + k)
const DESIGNS = ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand']
const TITLES = { gift: 'מתנה על הדרך', treasure: 'אוצר דרגת זהב', gold: 'קופסת הזהב', parcel: 'חבילה מהמארגנים', trophy: 'כיפת שיא', hanukkah: 'סביבון של אור', festive: 'תוף חגיגי', brand: 'מגירת הקמפיין' }
// sample reward sets (display only; on the app the server decides the content)
const SAMPLES = {
  gift: [{ kind: 'greeting', text: 'כל הכבוד על ההתמדה!' }, { kind: 'points', amount: 40 }, { kind: 'badge', name: 'מתמיד', icon: '🔥' }],
  treasure: [{ kind: 'points', amount: 120 }, { kind: 'badge', name: 'שומר האוצר', icon: '🗝️' }, { kind: 'prize', name: 'כדורגל חתום' }],
  gold: [{ kind: 'text', text: 'אור קטן דוחה הרבה חושך' }, { kind: 'points', amount: 200 }, { kind: 'code', label: 'שובר לגלידה', code: 'GM-7Q4K' }],
  parcel: [{ kind: 'content', title: 'סיפור לשבת', body: '…' }, { kind: 'points', amount: 20 }],
  trophy: [{ kind: 'badge', name: 'שיא אישי', icon: '🏆' }, { kind: 'points', amount: 60 }],
  hanukkah: [{ kind: 'greeting', text: 'חנוכה שמח!' }, { kind: 'unlock_mission', missionId: 'm1', title: 'להדליק נר עם המשפחה' }, { kind: 'points', amount: 80 }],
  festive: [{ kind: 'text', text: 'יום מיוחד!' }, { kind: 'points', amount: 30 }, { kind: 'code', label: 'כניסה לסדנה', code: 'FEST-22' }],
  brand: [{ kind: 'greeting', text: 'תודה שאתם איתנו' }, { kind: 'points', amount: 50 }, { kind: 'prize', name: 'חולצת הקמפיין' }],
}
const LOOK = { primary: [22, 184, 157], secondary: [138, 220, 206], accent: [255, 209, 102], initial: 'ג', logo: null }

// ---------- environment shims for the browser code ----------
let seed = 12345
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
Math.random = rand
globalThis.OffscreenCanvas = class { constructor(w, h) { return createCanvas(w, h) } }
globalThis.window = { devicePixelRatio: 2 }
try { Object.defineProperty(globalThis.navigator, 'hardwareConcurrency', { value: 8, configurable: true }) } catch { /* ignore */ }
const store = new Map([['gm:boxes:mute', '0']])
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
for (const f of ['hebrew', 'latin']) GlobalFonts.registerFromPath(join(ROOT, `node_modules/@fontsource-variable/heebo/files/heebo-${f}-wght-normal.woff2`), 'Heebo')
// the app's text face (Polin, gitignored trial files) when present; Heebo otherwise
const POLIN = join(ROOT, 'src/assets/fonts/polin')
let FACE = 'Heebo'
for (const w of ['Regular', 'Medium', 'Bold', 'Extrabold', 'Black']) { const f = join(POLIN, `Polin-${w}.woff2`); if (existsSync(f)) { GlobalFonts.registerFromPath(f, 'Polin'); FACE = 'Polin, Heebo' } }
if (existsSync('/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf')) GlobalFonts.registerFromPath('/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf', 'Noto Color Emoji')

async function bundle(entry) {
  const dir = mkdtempSync(join(tmpdir(), 'gm-boxes-'))
  const b = await rolldown({ input: resolve(entry), platform: 'node', logLevel: 'silent' })
  const file = join(dir, 'm.mjs')
  await b.write({ file, format: 'esm' })
  await b.close()
  const mod = await import(pathToFileURL(file).href)
  return mod
}

// ---------- a fake <canvas> for the stage, backed by a Skia canvas ----------
function stageCanvas(w, h, dpr) {
  const c = createCanvas(Math.round(w * dpr), Math.round(h * dpr))
  c.getBoundingClientRect = () => ({ width: w, height: h, x: 0, y: 0, top: 0, left: 0 })
  return c
}
const BG = {
  gift: ['#3d1f55', '#120a1e'], treasure: ['#3a240f', '#0c0704'], gold: ['#3a300b', '#0b0902'], parcel: ['#34281a', '#0d0905'],
  trophy: ['#15284a', '#050912'], hanukkah: ['#1b2152', '#070818'], festive: ['#4a1840', '#0e0510'], brand: ['#173f3b', '#06060a'],
}
function paintBg(g, W, H, bg) {
  const r = g.createRadialGradient(W / 2, H * 0.38, 0, W / 2, H * 0.38, Math.max(W, H) * 0.75)
  r.addColorStop(0, bg[0]); r.addColorStop(0.62, bg[1]); r.addColorStop(1, '#050308')
  g.fillStyle = r; g.fillRect(0, 0, W, H)
}

// ---------- the page layer (approximation of the HTML over the canvas; see the evidence note) ----------
function pill(g, x, y, w, h, fill, stroke) { g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke() } }
function text(g, s, x, y, size, weight = 700, color = '#fff', align = 'center', alpha = 1) { g.globalAlpha = alpha; g.font = `${weight} ${size}px ${FACE}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.direction = /[\u0590-\u05ff]/.test(s) ? 'rtl' : 'ltr'; g.fillText(s, x, y); g.globalAlpha = 1; g.direction = 'inherit' }
function revealLine(r) {
  switch (r.kind) {
    case 'points': return [`+${r.amount}`, 'נקודות נוספו לך']
    case 'prize': return [r.name, 'פרס אמיתי! המארגנים ימסרו לך אותו.']
    case 'code': return [r.label, `קוד: ${r.code}`]
    case 'badge': return [r.name, 'תג חדש באוסף שלך']
    case 'unlock_mission': return ['נפתחה לך משימת בונוס', r.title]
    case 'content': return [r.title, 'תוכן מיוחד בשבילך']
    default: return [r.text, '']
  }
}
const ICON = { points: '✦', prize: '🎁', code: '🎟️', badge: '🏅', greeting: '💌', text: '✨', content: '📜', unlock_mission: '🗝️' }
function pageLayer(g, W, H, ph, design, items, idx, tierName, alpha = 1) {
  g.save(); g.globalAlpha = alpha
  // top bar: close (right in RTL), sound, skip
  pill(g, W - 54, 12, 44, 44, 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.2)'); text(g, '✕', W - 32, 34, 18, 400)
  pill(g, 10, 12, 44, 44, 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.2)'); text(g, '🔊', 32, 35, 16, 400, '#fff', 'center')
  if (ph === 'charging' || ph === 'opening' || ph === 'reveal') { pill(g, 62, 12, 64, 44, 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0.35)'); text(g, 'דלג', 94, 34, 15, 700) }
  if (ph !== 'reveal') text(g, TITLES[design], W / 2, 82, 26, 800)
  if (ph === 'ready' || ph === 'charging') text(g, ph === 'charging' ? 'עוד נקישה… ועוד אחת…' : 'קופסת הפתעה מחכה לך', W / 2, 112, 15, 500, '#fff', 'center', 0.8)
  if (ph === 'ready' || ph === 'charging') {
    const bw = 230, bx = (W - bw) / 2, by = H - 104
    const gr = g.createLinearGradient(0, by, 0, by + 54); gr.addColorStop(0, '#4fd8bf'); gr.addColorStop(1, '#16b89d')
    g.shadowColor = 'rgba(22,184,157,0.45)'; g.shadowBlur = 24; pill(g, bx, by, bw, 54, gr); g.shadowBlur = 0
    text(g, ph === 'charging' ? 'נפתחת…' : 'לפתוח את הקופסה', W / 2, by + 28, 18, 800, '#06302a')
    text(g, ph === 'charging' ? 'כל הקשה מקרבת את הפתיחה' : 'אפשר להקיש על הקופסה, או להחזיק עליה', W / 2, by + 74, 13, 500, '#fff', 'center', 0.65)
  }
  if (ph === 'reveal' && items[idx]) {
    const [a, b] = revealLine(items[idx]), y = H - 150
    pill(g, 20, y, W - 40, 64, 'rgba(255,255,255,0.1)'); g.beginPath(); g.roundRect(20, y, W - 40, 64, 16); g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke()
    text(g, a.length > 30 ? a.slice(0, 29) + '…' : a, W - 36, y + (b ? 22 : 32), 16, 800, '#fff', 'right'); if (b) text(g, b.length > 38 ? b.slice(0, 37) + '…' : b, W - 36, y + 44, 13, 500, '#fff', 'right', 0.8)
    const left = items.length - idx - 1
    text(g, left > 0 ? `נשארו ${left}` : 'זה האחרון', W - 40, H - 56, 14, 600, '#fff', 'right', 0.8)
    pill(g, 24, H - 78, 120, 44, '#ffffff'); text(g, left > 0 ? 'הבא' : 'לכל מה שבקופסה', 84, H - 56, 14, 800, '#1b1030')
  }
  if (ph === 'summary') {
    pill(g, W / 2 - 60, 312, 120, 30, 'rgba(255,209,102,0.2)'); text(g, tierName, W / 2, 327, 14, 800, '#ffe7a6')
    items.forEach((r, i) => {
      const y = 352 + i * 62
      g.beginPath(); g.roundRect(20, y, W - 40, 54, 14); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke()
      const [a] = revealLine(r); text(g, ICON[r.kind] ?? '✦', W - 48, y + 28, 20, 400); text(g, a.length > 26 ? a.slice(0, 25) + '…' : a, W - 72, y + 28, 15, 700, '#fff', 'right')
    })
    pill(g, W / 2 - 80, H - 70, 160, 48, '#ffffff'); text(g, 'יופי, תודה!', W / 2, H - 46, 16, 800, '#1b1030')
  }
  g.restore()
}
// the box's place in the page per phase (mirrors boxes.css: the stage slot grows to fill the free space)
const SLOT = { ready: { x: 10, y: 124, w: 340, h: 400 }, charging: { x: 10, y: 124, w: 340, h: 400 }, opening: { x: 10, y: 124, w: 340, h: 400 }, reveal: { x: 10, y: 62, w: 340, h: 420 }, summary: { x: 10, y: 96, w: 340, h: 210 } }

// ---------- one scripted opening ----------
function timeline(items, tier) {
  const ev = [], at = (t, a) => ev.push([t, a])
  at(0, 'enter'); at(1.25, 'hint')
  at(1.35, 'tap1'); at(1.8, 'tap2'); at(2.25, 'tap3')
  if (tier >= 4) at(2.55, 'upgrade')
  at(2.75, 'windup'); at(3.05, 'burst')
  let t = 3.65
  items.forEach((_, i) => { if (i === items.length - 1 && items.length > 1 && tier >= 4) t += 0.35; at(t, 'reveal' + i); t += 0.85 })
  at(t + 0.05, 'summary')
  return { ev, end: t + 1.4 }
}

async function runClip(M, S, design, o) {
  const { W = 360, H = 640, dpr = 2, fps = 60, onFrame, audio, legacy = false, end: forceEnd } = o
  seed = 1000 + DESIGNS.indexOf(design) * 77
  globalThis.window.devicePixelRatio = dpr
  const items = M.orderForReveal ? M.orderForReveal(SAMPLES[design]) : SAMPLES[design]
  const tier = M.tierOf(items)
  const cv = legacy ? stageCanvas(340, 306, dpr) : stageCanvas(W, H, dpr)
  const st = legacy ? new M.Stage(cv, design, LOOK) : new M.Stage(cv, design, LOOK, { full: true })
  const out = createCanvas(W * dpr, H * dpr), g = out.getContext('2d')
  let ph = 'ready', idx = 0
  const { ev, end } = timeline(items, tier)
  const total = forceEnd ?? end
  const n = Math.round(total * fps)
  let e = 0, level = 0, countFrom = -1
  if (audio && S) { S.resetAudio?.() }
  const t0 = 1000
  for (let i = 0; i < n; i++) {
    const sec = i / fps, now = t0 + sec * 1000
    if (audio) audio.time = sec
    while (e < ev.length && ev[e][0] <= sec + 1e-9) {
      const a = ev[e++][1]
      st.tNow = now
      if (a === 'enter') st.enter()
      else if (a === 'hint') st.hint = true
      else if (a.startsWith('tap')) { level = +a.slice(3); ph = 'charging'; st.tap(level); S?.sfx.knock(level - 1); S?.sfx.riser(level) }
      else if (a === 'upgrade') { st.upgrade(tier); S?.sfx.upgrade() }
      else if (a === 'windup') { st.windup(); S?.sfx.release() }
      else if (a === 'burst') { st.burst(tier); S?.sfx.burst(tier); ph = 'opening' }
      else if (a.startsWith('reveal')) { idx = +a.slice(6); ph = 'reveal'; if (st.reveal) st.reveal(items[idx]); else st.pop(items[idx].kind === 'points' || items[idx].kind === 'prize'); S?.sfx.reveal(idx, M.itemWeight(items[idx]), items.length); countFrom = items[idx].kind === 'points' ? sec + 0.35 : -1 }
      else if (a === 'summary') { ph = 'summary'; st.summary?.(items); S?.sfx.fanfare(tier) }
    }
    if (S && countFrom >= 0 && sec >= countFrom && sec < countFrom + 0.65 && i % Math.round(fps / 16) === 0) S.sfx.tick((sec - countFrom) / 0.65)
    if (!legacy) st.setSlot(SLOT[ph])
    st.frame(now, 60 / fps)
    if (onFrame) {
      g.setTransform(1, 0, 0, 1, 0, 0); paintBg(g, W * dpr, H * dpr, BG[design])
      if (legacy) { const sl = SLOT.ready; g.drawImage(cv, sl.x * dpr, sl.y * dpr) } else g.drawImage(cv, 0, 0)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      pageLayer(g, W, H, ph, design, items, idx, `${M.TIERS[tier].icon} ${M.TIERS[tier].name}`)
      await onFrame(out, i, sec, ph)
    }
  }
  return { items, tier, frames: n, end: total }
}

function ffmpeg(argv) {
  const p = spawn('/usr/bin/ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...argv], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((res, rej) => p.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))))
  return { p, done }
}
async function writeFrame(p, buf) { if (!p.stdin.write(buf)) await new Promise((r) => p.stdin.once('drain', r)) }

let bufs = null
const BUFS = () => (bufs ??= decodeSfx(join(ROOT, 'src/assets/boxes/sfx'), ['idle', 'tap', 'charge', 'release', 'burst', 'rise', 'reveal1', 'reveal2', 'reveal3', 'sparkle', 'summary', 'tick', 'sig-coins', 'sig-bells', 'sig-ice', 'sig-pop', 'gift-bounce', 'gift-ribbon', 'gift-pop']))
async function load(src) {
  const M = { ...(await bundle(src ?? join(ROOT, 'src/features/boxes/stage.ts'))) }
  let S = null
  try { const op = await bundle(join(ROOT, 'scripts/lib/opener-entry.ts')); Object.assign(M, { orderForReveal: op.orderForReveal }); S = op } catch (e) { if (!flag('legacy')) console.warn('sound/opener bundle failed:', e.message) }
  return { M, S }
}

if (cmd === 'smoke') {
  const { M } = await load()
  let bad = 0
  for (const d of DESIGNS) {
    try {
      let lit = 0
      await runClip(M, null, d, { W: 200, H: 360, dpr: 1, fps: 20, end: 6.5, onFrame: async (img, i) => {
        if (i % 20 !== 0) return
        const px = img.getContext('2d').getImageData(0, 0, img.width, img.height).data
        let diff = 0; for (let k = 0; k < px.length; k += 4 * 7) if (px[k] > 60 || px[k + 1] > 60 || px[k + 2] > 60) diff++
        if (diff > 50) lit++
      } })
      console.log(`${d}: ok, ${lit} lit samples`)
      if (!lit) bad++
    } catch (e) { console.error(`${d}: FAILED`, e); bad++ }
  }
  process.exit(bad ? 1 : 0)
}

if (cmd === 'sheet') {
  const legacy = flag('legacy')
  const { M } = await load(opt('src'))
  const cols = legacy ? [['idle', 1.0], ['knock 3', 2.45], ['burst', 3.15], ['opened', 4.4]] : [['idle', 1.0], ['knock 3', 2.45], ['burst', 3.15], ['reveal', 4.3], ['summary', 99]]
  const W = 360, H = 640, sc = 0.5, cw = W * sc, chh = H * sc, pad = 8, top = 34, left = 0
  const sheet = createCanvas(left + cols.length * (cw + pad) + pad, top + DESIGNS.length * (chh + pad) + pad), g = sheet.getContext('2d')
  g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height)
  cols.forEach(([n], c) => text(g, n, left + pad + c * (cw + pad) + cw / 2, 18, 14, 700, '#ddd'))
  for (const [r, d] of DESIGNS.entries()) {
    const shots = cols.map(([, t]) => t)
    await runClip(M, null, d, { legacy, dpr: 1, fps: 60, onFrame: async (img, i, sec, ph) => {
      const last = shots[shots.length - 1] === 99
      for (const [c, t] of shots.entries()) {
        const hit = t === 99 ? false : Math.abs(sec - t) < 0.5 / 60
        if (hit) g.drawImage(img, 0, 0, W, H, left + pad + c * (cw + pad), top + pad + r * (chh + pad), cw, chh)
      }
      if (last && ph === 'summary') g.drawImage(img, 0, 0, W, H, left + pad + (cols.length - 1) * (cw + pad), top + pad + r * (chh + pad), cw, chh)
    } })
  }
  const out = opt('out', 'boxes-sheet.png'); mkdirSync(dirname(resolve(out)), { recursive: true })
  writeFileSync(out, sheet.toBuffer('image/png')); console.log('wrote', out)
}

if (cmd === 'clips') {
  const dir = resolve(opt('out', 'boxes-preview')); mkdirSync(dir, { recursive: true })
  const fps = +opt('fps', 60), designs = (opt('designs', DESIGNS.join(','))).split(',')
  const { M, S } = await load()
  const files = []
  for (const d of designs) {
    const audio = new SfxMix(S, BUFS()); const SS = { sfx: audio.sfx }
    const tmp = mkdtempSync(join(tmpdir(), 'gm-clip-')), wav = join(tmp, 'a.wav'), raw = join(tmp, 'v.mp4')
    const W = 360, H = 640, dpr = 2
    const f = ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', raw])
    const r = await runClip(M, SS, d, { W, H, dpr, fps, audio, onFrame: async (img) => { await writeFrame(f.p, img.data()) } })
    f.p.stdin.end(); await f.done
    writeFileSync(wav, audio.renderWav(r.end)); console.log('  audio peak', audio.peak.toFixed(2)); if (process.env.KEEPWAV) writeFileSync(process.env.KEEPWAV, readFileSync(wav))
    const file = join(dir, `box-${String(DESIGNS.indexOf(d) + 1).padStart(2, '0')}-${d}.mp4`)
    await ffmpeg(['-i', raw, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', file]).done
    rmSync(tmp, { recursive: true, force: true })
    files.push(file); console.log('wrote', file, `(${r.end.toFixed(1)} s, tier ${r.tier})`)
  }
  if (flag('reel') && files.length > 1) {
    // showreel: about 5 s of every design (from the first knock to the second card), cut together with short fades
    const seg = 5, ins = files.flatMap((f) => ['-ss', '1.1', '-t', String(seg), '-i', f])
    const fl = files.map((_, i) => `[${i}:v]fade=t=in:st=0:d=0.15,fade=t=out:st=${seg - 0.2}:d=0.2[v${i}];[${i}:a]afade=t=in:st=0:d=0.05,afade=t=out:st=${seg - 0.2}:d=0.2[a${i}]`).join(';')
    const cat = files.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${files.length}:v=1:a=1[v][a]`
    const reel = join(dir, 'boxes-showreel.mp4')
    await ffmpeg([...ins, '-filter_complex', fl + ';' + cat, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', reel]).done
    console.log('wrote', reel)
  }
}

if (cmd === 'frame') {
  // one full-resolution frame: --design gift --at 2.4 --out file.png
  const { M } = await load()
  const d = opt('design', 'gift'), at = +opt('at', 1), out = opt('out', '/tmp/frame.png')
  await runClip(M, null, d, { fps: 60, end: at + 0.02, onFrame: async (img, i, sec) => { if (Math.abs(sec - at) < 0.5 / 60) writeFileSync(out, img.toBuffer('image/png')) } })
  console.log('wrote', out)
}

// ---------- the hero box (ws-herobox, ws-boxsound): the owner's chest image, layered (src/features/boxes/hero.ts) ----------
// node scripts/boxes-render.mjs hero --frames 0.5,2.6,6.3 --out /tmp/hero   (PNG frames of the owner video timeline)
// node scripts/boxes-render.mjs hero --video --out /mnt/.../boxes-hero      (hero-open-v2.mp4 with sound + hero-idle-loop-v2.mp4)
// three rewards as a sample (display only); in the app the server's content is drawn the same way
const HERO_SAMPLE = [{ kind: 'points', amount: 20 }, { kind: 'badge', name: 'צעד ראשון', icon: '🌱' }, { kind: 'prize', name: 'חולצת הקמפיין' }]
const TAP_AT = 1.6 // a short idle, then the tap
function heroTimeline(items, tier, M) {
  const ev = [], at = (t, a) => ev.push([t, a])
  const HM = M.HERO_MOTION
  // the opener's flow with the hero timing: the first tap knocks, two more knocks come by themselves (no pressure to tap)
  at(TAP_AT, 'tap1'); at(TAP_AT + HM.autoStep / 1000, 'tap2'); at(TAP_AT + (2 * HM.autoStep) / 1000, 'tap3')
  if (tier >= 4) at(TAP_AT + 0.5, 'upgrade')
  const wu = TAP_AT + (2 * HM.autoStep + HM.minStep) / 1000
  at(wu, 'windup'); const bu = wu + HM.windup / 1000; at(bu, 'burst')
  let t = bu + (HM.burst + (tier >= 5 ? HM.finalPause : 0)) / 1000
  // in the app the participant taps "הבא"; the video waits about two seconds on each reward
  items.forEach((r, i) => { if (i === items.length - 1 && items.length > 1 && tier >= 4) t += HM.finalPause / 1000; at(t, 'reveal' + i); t += r.kind === 'points' ? 2.2 : 2.0 })
  at(t, 'summary')
  return { ev, end: t + 3.2 }
}
const HERO_SLOT = { ready: { x: 10, y: 124, w: 340, h: 380 }, charging: { x: 10, y: 124, w: 340, h: 380 }, opening: { x: 10, y: 124, w: 340, h: 380 }, reveal: { x: 10, y: 62, w: 340, h: 420 }, summary: { x: 10, y: 96, w: 340, h: 200 } }
async function runHero(M, S, o) {
  const { W = 360, H = 640, dpr = 2, fps = 60, onFrame, audio, end: forceEnd, items: given, idleOnly, design = 'gift' } = o
  const vt = M.heroVariant(design, LOOK)
  seed = 4242
  globalThis.window.devicePixelRatio = dpr
  const items = M.orderForReveal(given ?? HERO_SAMPLE), tier = M.tierOf(items)
  const cv = stageCanvas(W, H, dpr)
  const st = new M.HeroStage(cv, { full: true, design, look: LOOK })
  const out = createCanvas(W * dpr, H * dpr), g = out.getContext('2d')
  let ph = 'ready', idx = 0, level = 0, countFrom = -1
  const { ev, end } = idleOnly ? { ev: [], end: M.HERO_PERIOD } : heroTimeline(items, tier, M)
  const total = forceEnd ?? end, n = Math.round(total * fps)
  let e = 0
  for (let i = 0; i < n; i++) {
    const sec = i / fps, now = 1000 + sec * 1000
    if (audio) audio.time = sec
    while (e < ev.length && ev[e][0] <= sec + 1e-9) {
      const a = ev[e++][1]
      st.tNow = now
      if (a.startsWith('tap')) { level = +a.slice(3); ph = 'charging'; st.tap(level); S?.sfx.knock(level - 1); S?.sfx.riser(level) }
      else if (a === 'upgrade') { st.upgrade(tier); S?.sfx.upgrade() }
      else if (a === 'windup') { st.windup(); S?.sfx.release() }
      else if (a === 'burst') { st.burst(tier); S?.sfx.burst(tier, vt.sig); ph = 'opening' }
      else if (a.startsWith('reveal')) { idx = +a.slice(6); ph = 'reveal'; st.reveal(items[idx]); S?.sfx.reveal(idx, M.itemWeight(items[idx]), items.length); countFrom = items[idx].kind === 'points' ? sec + 0.35 : -1 }
      else if (a === 'summary') { ph = 'summary'; st.summary(items); S?.sfx.fanfare(tier) }
    }
    if (S && countFrom >= 0 && sec >= countFrom && sec < countFrom + 0.65 && i % Math.round(fps / 16) === 0) S.sfx.tick((sec - countFrom) / 0.65)
    st.setSlot(HERO_SLOT[ph])
    st.frame(now, i === 0 ? 1 : 60 / fps)
    if (onFrame) {
      g.setTransform(1, 0, 0, 1, 0, 0); paintBg(g, W * dpr, H * dpr, vt.room); g.drawImage(cv, 0, 0)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      heroPage(g, W, H, ph, items, idx, `${M.TIERS[tier].icon} ${M.TIERS[tier].name}`, sec)
      await onFrame(out, i, sec, ph, st)
    }
  }
  return { items, tier, frames: n, end: total }
}
/** The page over the hero canvas: an approximation of the opener's HTML (boxes.css + the kit's Btn/IconBtn), labelled as such. */
const T = { white: '#ffffff', ink: '#343e4e', inkDeep: '#1f2530', muted: '#5f6878', line: '#e1e5eb', spark: '#16b89d', sparkInk: '#087260', sparkSoft: '#e2f6f1' }
function rrect(g, x, y, w, h, r, fill, stroke, lw = 1) { g.beginPath(); g.roundRect(x, y, w, h, r); if (fill) { g.fillStyle = fill; g.fill() } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke() } }
function iconBtn(g, cx, cy, kind) {
  g.beginPath(); g.arc(cx, cy, 21, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.24)'; g.lineWidth = 1; g.stroke()
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round'
  if (kind === 'x') { g.beginPath(); g.moveTo(cx - 6, cy - 6); g.lineTo(cx + 6, cy + 6); g.moveTo(cx + 6, cy - 6); g.lineTo(cx - 6, cy + 6); g.stroke() }
  else { g.beginPath(); g.moveTo(cx - 8, cy - 3); g.lineTo(cx - 4, cy - 3); g.lineTo(cx + 1, cy - 8); g.lineTo(cx + 1, cy + 8); g.lineTo(cx - 4, cy + 3); g.lineTo(cx - 8, cy + 3); g.closePath(); g.stroke(); g.beginPath(); g.arc(cx + 3, cy, 4, -0.9, 0.9); g.stroke(); g.beginPath(); g.arc(cx + 3, cy, 8, -0.9, 0.9); g.stroke() }
}
function primaryBtn(g, cx, y, w, h, label, fs = 17) { g.save(); g.shadowColor = 'rgba(8,9,14,0.35)'; g.shadowBlur = 14; g.shadowOffsetY = 4; rrect(g, cx - w / 2, y, w, h, 10, T.spark); g.restore(); rrect(g, cx - w / 2, y + h - 3, w, 3, 0, 'rgba(0,0,0,0.08)'); text(g, label, cx, y + h / 2 + 1, fs, 600, T.inkDeep) }
function heroPage(g, W, H, ph, items, idx, tierName, sec) {
  g.save()
  iconBtn(g, W - 31, 33, 'x'); iconBtn(g, 31, 33, 'sound')
  if (ph === 'charging' || ph === 'opening' || ph === 'reveal') { rrect(g, 60, 13, 64, 40, 10, 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.3)', 1.5); text(g, 'דלג', 92, 34, 14.5, 600) }
  if (ph === 'ready' || ph === 'charging') {
    text(g, 'תיבת ההפתעה', W / 2, 84, 26, 700)
    text(g, ph === 'charging' ? 'משהו מתעורר בפנים…' : 'מחכה לך הפתעה', W / 2, 114, 15, 400, '#fff', 'center', 0.78)
    if (ph === 'ready') text(g, 'לחצו לפתיחת ההפתעה', W / 2, 522, 16, 600, '#fff', 'center', 0.92)
    primaryBtn(g, W / 2, H - 92, 240, 56, ph === 'charging' ? 'נפתחת…' : 'לפתוח את הקופסה')
  } else if (ph === 'opening') {
    text(g, 'תיבת ההפתעה', W / 2, 84, 26, 700)
  } else if (ph === 'reveal' && items[idx]) {
    const [a, b] = revealLine(items[idx]), y = H - 158, x = 24, w = W - 48
    g.save(); g.shadowColor = 'rgba(8,9,14,0.35)'; g.shadowBlur = 24; g.shadowOffsetY = 8; rrect(g, x, y, w, 70, 16, T.white); g.restore(); rrect(g, x, y, w, 70, 16, null, T.line)
    text(g, a.length > 30 ? a.slice(0, 29) + '…' : a, W / 2, y + (b ? 26 : 35), 17, 700, items[idx].kind === 'points' ? T.sparkInk : T.inkDeep)
    if (b) text(g, b.length > 38 ? b.slice(0, 37) + '…' : b, W / 2, y + 49, 13.5, 500, T.muted)
    const left = items.length - idx - 1
    text(g, left > 0 ? `נשארו ${left}` : 'זה האחרון', W - 48, H - 50, 14, 500, '#fff', 'right', 0.8)
    primaryBtn(g, 100, H - 74, 136, 48, left > 0 ? 'הבא' : 'לכל מה שבקופסה', 15.5)
  } else if (ph === 'summary') {
    text(g, 'תיבת ההפתעה', W / 2, 74, 24, 700)
    text(g, 'הנה מה שחיכה לך', W / 2, 100, 14.5, 400, '#fff', 'center', 0.78)
    rrect(g, W / 2 - 62, 304, 124, 30, 999, 'rgba(255,255,255,0.12)', 'rgba(79,216,191,0.55)'); text(g, tierName, W / 2, 320, 14, 600, '#fff')
    items.forEach((r, i) => {
      const y = 346 + i * 66, k = Math.min(1, Math.max(0, (sec - 0) * 1))
      g.save(); g.shadowColor = 'rgba(8,9,14,0.3)'; g.shadowBlur = 16; g.shadowOffsetY = 6; rrect(g, 24, y, W - 48, 58, 16, T.white); g.restore(); rrect(g, 24, y, W - 48, 58, 16, null, T.line)
      g.beginPath(); g.arc(W - 54, y + 29, 18, 0, Math.PI * 2); g.fillStyle = T.sparkSoft; g.fill()
      const [a] = revealLine(r); text(g, ICON[r.kind] ?? '✦', W - 54, y + 30, 17, 400, T.sparkInk); text(g, a.length > 26 ? a.slice(0, 25) + '…' : a, W - 84, y + 30, 15.5, 600, T.inkDeep, 'right')
      void k
    })
    primaryBtn(g, W / 2, H - 78, 200, 52, 'יופי, תודה!')
  }
  g.restore()
}

if (cmd === 'hero') {
  const { loadImage } = await import('@napi-rs/canvas')
  const M = { ...(await bundle(join(ROOT, 'src/features/boxes/hero.ts'))) }
  const st = await bundle(join(ROOT, 'src/features/boxes/stage.ts'))
  Object.assign(M, { tierOf: st.tierOf, itemWeight: st.itemWeight, TIERS: st.TIERS })
  const op = await bundle(join(ROOT, 'scripts/lib/opener-entry.ts')); M.orderForReveal = op.orderForReveal
  for (const size of [640, 1024]) {
    const l = {}
    for (const k of ['body', 'lid', 'gem', 'bow']) l[k] = await loadImage(readFileSync(join(ROOT, `src/assets/boxes/hero/${k}-${size}.png`)))
    M.setHeroLayers(size, l)
  }
  // the box types (ws-boxtypes): --design one type for the frames/video, or --types-sheet for all of them
  const design = opt('design', 'gift')
  for (const d of DESIGNS) for (const size of [640, 1024]) await M.prepareTint(M.heroVariant(d, LOOK), size, M.heroLayers(size))
  const dir = resolve(opt('out', '/tmp/hero')); mkdirSync(dir, { recursive: true })
  if (flag('types-sheet')) {
    // every type at three moments: waiting (1.3 s), the lid bursting open, the first reward rising (owner video timeline)
    const at = (opt('at', '1.3,6.45,7.4')).split(',').map(Number), W = 360, H = 640, k = 0.5
    const sheet = createCanvas(DESIGNS.length * W * 2 * k, at.length * H * 2 * k), sg = sheet.getContext('2d')
    for (const [c, d] of DESIGNS.entries()) {
      await runHero(M, null, { design: d, fps: 30, end: Math.max(...at) + 0.05, onFrame: async (img, i, sec) => {
        for (const [r, t] of at.entries()) if (Math.abs(sec - t) < 0.5 / 30) sg.drawImage(img, c * W * 2 * k, r * H * 2 * k, W * 2 * k, H * 2 * k)
      } })
    }
    writeFileSync(join(dir, 'types-sheet.png'), sheet.toBuffer('image/png')); console.log('wrote', join(dir, 'types-sheet.png'))
  }
  if (opt('frames')) {
    const at = opt('frames').split(',').map(Number), fps = 60
    const last = Math.max(...at)
    await runHero(M, null, { design, fps, end: last + 0.02, onFrame: async (img, i, sec) => { for (const t of at) if (Math.abs(sec - t) < 0.5 / fps) writeFileSync(join(dir, `hero-${t.toFixed(2)}.png`), img.toBuffer('image/png')) } })
    console.log('wrote frames to', dir)
  }
  if (flag('thumb')) {
    // shelf thumbnail (compact) and the owner's editor preview, idle at 1.3 s and 2.6 s
    const sheet = createCanvas(4 * 260, 260), sg = sheet.getContext('2d'); sg.fillStyle = '#f4f1fb'; sg.fillRect(0, 0, 1040, 260)
    let col = 0
    for (const [w, h, compact] of [[120, 120, true], [240, 220, false]]) for (const at of [1.3, 2.6]) {
      const cv = stageCanvas(w, h, 2), s = new M.HeroStage(cv, { compact })
      for (let i = 0; i < Math.round(at * 60); i++) s.frame(1000 + i * 16.7, 1)
      sg.drawImage(cv, col * 260 + (260 - w * 2 / (w > 130 ? 2 : 1)) / 2, 10, w * 2 / (w > 130 ? 2 : 1), h * 2 / (w > 130 ? 2 : 1)); col++
    }
    writeFileSync(join(dir, 'hero-thumbs.png'), sheet.toBuffer('image/png')); console.log('wrote', join(dir, 'hero-thumbs.png'))
  }
  if (flag('video')) {
    // 720 x 1280 at 60 fps (360 x 640 CSS px at dpr 2), the app's sound files on the app's cue plan
    const fps = 60, W = 360, H = 640, dpr = 2, P = M.HERO_PERIOD
    const mix = new SfxMix(op, BUFS())
    const tmp = mkdtempSync(join(tmpdir(), 'gm-hero-')), wav = join(tmp, 'a.wav'), raw = join(tmp, 'v.mp4'), loopRaw = join(tmp, 'loop.mp4')
    const enc = (file) => ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', file])
    const f = enc(raw)
    const r = await runHero(M, { sfx: mix.sfx }, { design, W, H, dpr, fps, audio: mix, onFrame: async (img) => { await writeFrame(f.p, img.data()) } })
    f.p.stdin.end(); await f.done
    writeFileSync(wav, mix.renderWav(r.end)); console.log('  audio peak', mix.peak.toFixed(3))
    const name = opt('name', 'hero-open-v2.mp4'), loopName = opt('loop-name', 'hero-idle-loop-v2.mp4')
    await ffmpeg(['-i', raw, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', join(dir, name)]).done
    // the seamless idle loop: frames 0 .. period-1 of the pure idle; frame `period` must equal frame 0
    const lf = enc(loopRaw)
    let first = null, loopEnd = null
    await runHero(M, null, { design, W, H, dpr, fps, idleOnly: true, end: P + 1 / fps, onFrame: async (img, i) => {
      const buf = img.data()
      if (i < P * fps) await writeFrame(lf.p, buf)
      if (i === 0) first = Buffer.from(buf)
      if (i === P * fps) loopEnd = Buffer.from(buf)
    } })
    lf.p.stdin.end(); await lf.done
    let maxd = 0, sum = 0
    for (let k = 0; k < first.length; k += 4) for (let c = 0; c < 3; c++) { const d = Math.abs(first[k + c] - loopEnd[k + c]); maxd = Math.max(maxd, d); sum += d }
    console.log(`loop check: frame 0 vs frame ${P * fps}: max channel diff ${maxd}, mean ${(sum / (first.length * 0.75)).toFixed(4)}`)
    await ffmpeg(['-i', loopRaw, '-c:v', 'copy', '-movflags', '+faststart', join(dir, loopName)]).done
    rmSync(tmp, { recursive: true, force: true })
    console.log('wrote', join(dir, name), `(${r.end.toFixed(1)} s, tier ${r.tier})`, 'and', loopName)
  }
}

// ---------- the gift box (ws-giftbox): the owner's gift images, layered (src/features/boxes/gift.ts) ----------
// node scripts/boxes-render.mjs gift --sheet --out DIR                 (every type: idle moments + the flow's moments)
// node scripts/boxes-render.mjs gift --video --design gift --out DIR [--only phone] [--no-idle]   (idle loop 5 s + the whole flow, phone 720x1280 and desktop 1280x720,
//                                                                       with sound; --alpha also writes the idle loop as transparent WebM)
// The flow video is the owner's flow (12 Dec): the box drops in, waits on its loop with the caption, the tap at TAP_AT_GIFT, more
// knocks by themselves (+0.23 / +0.46), the light circle at +0.60, the reward screen at +1.10, the first reward at +1.45, then
// the sample rewards one after another (in the app the participant taps "הבא") and the summary.
const TAP_AT_GIFT = 2.6
/** The app's gift timeline (BoxOpener.open with GIFT_MOTION), with "הבא" pressed after each card: the tier from the content (a
 *  tier 4+ box upgrades its glow mid-charge, as soon as the demo-speed answer is in), the burst (+ finalPause at tier 5), the
 *  rewards smallest first (+ finalPause before the last at tier 4+), a rare reward's 750 ms hold (its sound when it lands). */
function giftTimeline(M, items, tier) {
  const GM = M.GIFT_MOTION, ev = [[0, 'enter']], at = (t, a) => ev.push([t, a]), T0 = TAP_AT_GIFT
  at(T0, 'tap1'); at(T0 + GM.autoStep / 1000, 'tap2'); at(T0 + (2 * GM.autoStep) / 1000, 'tap3')
  if (tier >= 4) at(T0 + 0.1, 'upgrade')
  const wu = T0 + (2 * GM.autoStep + GM.minStep) / 1000; at(wu, 'windup')
  const bu = wu + GM.windup / 1000; at(bu, 'burst')
  let t = bu + (GM.burst + (tier >= 5 ? GM.finalPause : 0)) / 1000
  items.forEach((r, i) => {
    if (i > 0) t += M.BOX_MOTION.revealGap / 1000
    if (i === items.length - 1 && items.length > 1 && tier >= 4) t += GM.finalPause / 1000
    at(t, 'reveal' + i); if (M.isRare(r)) at(t + M.RARE_MS / 1000, 'rsnd' + i)
    t += M.isRare(r) ? 3.0 : r.kind === 'points' ? 2.2 : 2.0
  })
  at(t, 'summary')
  ev.sort((a, b) => a[0] - b[0])
  return { ev, end: t + 2.8 }
}
async function giftModule() {
  const { loadImage } = await import('@napi-rs/canvas')
  const M = { ...(await bundle(join(ROOT, 'src/features/boxes/gift.ts'))) }
  for (const name of Object.keys(M.GIFT)) for (const size of [640, 1024]) {
    const l = {}
    for (const k of ['body', 'lid', 'band', 'bow', 'heart']) l[k] = await loadImage(readFileSync(join(ROOT, `src/assets/boxes/gift/${name}/${k}-${size}.png`)))
    M.setGiftLayers(name, size, l)
    for (const k of M.REWARD_ART ?? []) { const f = join(ROOT, `src/assets/boxes/rewards/${k}.webp`); if (existsSync(f)) M.setRewardArt(k, await loadImage(readFileSync(f))) }
  }
  for (const d of DESIGNS) { const gl = M.giftLook(d, LOOK); for (const size of [640, 1024]) await M.prepareGiftTint(gl, size, M.giftLayers(gl.base, size)) }
  return M
}
/** The opener's words over the stage, as the app shows them: the caption while it waits, the reward line and "הבא", the summary line. */
function giftChrome(g, W, H, dpr, sl, ph, sec, items, idx, hold = 0) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const desk = W > H, y = desk ? H - 16 : Math.min(H - 40, sl.y + sl.h + 26)
  if (ph === 'ready' && sec > 1.2) text(g, 'לחצו לפתיחת ההפתעה', W / 2, y, desk ? 15 : 17, 700, '#fff', 'center', Math.min(1, (sec - 1.2) * 3) * (0.75 + 0.25 * Math.sin(sec * 4)))
  if (ph === 'reveal' && items[idx] && !(hold > 0)) {
    const rare = M_RARE(items[idx]), [a0] = revealLine(items[idx]), a = rare ? `פרס נדיר: ${a0}` : a0
    if (desk) { text(g, a, 85, H / 2 - 10, 16, 700); if (idx < items.length - 1) { pill(g, 45, H / 2 + 14, 80, 34, 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0.4)'); text(g, 'הבא', 85, H / 2 + 31, 15, 700) } }
    else { text(g, a, W / 2, y - 22, 17, 700); if (idx < items.length - 1) { pill(g, W / 2 - 50, y - 2, 100, 38, 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0.4)'); text(g, 'הבא', W / 2, y + 17, 16, 700) } }
  }
  if (ph === 'summary') text(g, `קיבלתם ${items.length} הפתעות`, desk ? 85 : W / 2, desk ? H / 2 : y, desk ? 16 : 18, 800)
  g.setTransform(1, 0, 0, 1, 0, 0)
}
/** the page card's words wait for a rare reward's canvas card to land (as .bx-rc.is-spot.is-rare does with --bx-hold) */
const M_RARE = (r) => r.kind === 'prize' || r.kind === 'code'
/** Runs one gift clip: idle only (seconds = period) or the whole flow (`items`: the rewards, any order); calls onFrame(canvas, i, sec). */
async function runGift(M, S, o) {
  const { W = 360, H = 640, dpr = 2, fps = 60, onFrame, audio, design = 'gift', opening = false, end, bg = true, slot } = o
  seed = 777
  globalThis.window.devicePixelRatio = dpr
  const vt = M.giftVariant(design, LOOK)
  const cv = stageCanvas(W, H, dpr)
  const st = new M.GiftStage(cv, { full: true, design, look: LOOK })
  st.setSlot(slot ?? { x: 0, y: H * 0.12, w: W, h: H * 0.76 })
  const out = createCanvas(W * dpr, H * dpr), g = out.getContext('2d')
  const items = M.orderForReveal(o.items ?? HERO_SAMPLE), tier = M.tierOf(items)
  const tl = opening ? giftTimeline(M, items, tier) : { ev: [], end: M.GIFT_PERIOD }
  const total = end ?? tl.end, n = Math.round(total * fps)
  const ev = tl.ev
  let e = 0, ph = 'ready', idx = 0, revAt = 0, countFrom = -1
  for (let i = 0; i < n; i++) {
    const sec = i / fps, now = 1000 + sec * 1000
    if (audio) audio.time = sec
    while (e < ev.length && ev[e][0] <= sec + 1e-9) {
      const a = ev[e++][1]; st.tNow = now
      if (a === 'enter') st.enter()
      else if (a.startsWith('tap')) { const L = +a.slice(3); ph = 'charging'; st.tap(L); S?.sfx.knock(L - 1); S?.sfx.riser(L) }
      else if (a === 'upgrade') { st.upgrade(tier); S?.sfx.upgrade() }
      else if (a === 'windup') { st.windup(); S?.sfx.release() }
      else if (a === 'burst') { ph = 'opening'; st.burst(tier); S?.sfx.burst(tier, vt.sig) }
      else if (a.startsWith('reveal')) {
        idx = +a.slice(6); ph = 'reveal'; revAt = sec; st.reveal(items[idx])
        if (M.isRare(items[idx])) S?.sfx.upgrade(); else S?.sfx.reveal(idx, M.itemWeight(items[idx]), items.length)
        countFrom = items[idx].kind === 'points' ? sec : -1 // the page card counts up at once, ticking (CountUp)
      }
      else if (a.startsWith('rsnd')) { S?.sfx.rare() }
      else if (a === 'summary') { ph = 'summary'; st.summary(items); S?.sfx.fanfare(tier) }
    }
    if (countFrom >= 0 && sec >= countFrom && sec < countFrom + M.BOX_MOTION.countUp / 1000 && i % Math.round(fps / 16) === 0) S?.sfx.tick((sec - countFrom) / (M.BOX_MOTION.countUp / 1000))
    st.frame(now, i === 0 ? 0 : 60 / fps)
    if (onFrame) {
      g.setTransform(1, 0, 0, 1, 0, 0)
      if (bg) paintBg(g, W * dpr, H * dpr, vt.room); else g.clearRect(0, 0, W * dpr, H * dpr)
      g.drawImage(cv, 0, 0)
      if (opening && bg) giftChrome(g, W, H, dpr, slot ?? { x: 0, y: H * 0.12, w: W, h: H * 0.76 }, ph, sec, items, idx, ph === 'reveal' && M_RARE(items[idx]) ? M.RARE_MS / 1000 - (sec - revAt) : 0)
      await onFrame(out, i, sec, st)
    }
  }
  return { end: total, frames: n }
}
if (cmd === 'gift') {
  const M = await giftModule()
  const op = await bundle(join(ROOT, 'scripts/lib/opener-entry.ts'))
  const dir = resolve(opt('out', '/tmp/gift')); mkdirSync(dir, { recursive: true })
  if (flag('sheet')) {
    const at = opt('at', '0.0,0.9,1.65,2.05,2.3,3.4|0.15,0.3,0.6,2.75,3.1,3.3,3.5,3.75,4.3,5.0').split('|').map((r) => r.split(',').map(Number))
    const W = +opt('w', 300), H = +opt('h', 400), k = 1
    const cols = at[0].length + at[1].length, types = (opt('designs', DESIGNS.join(','))).split(',')
    const sheet = createCanvas(cols * W * k, types.length * H * k), sg = sheet.getContext('2d')
    for (const [r, d] of types.entries()) {
      for (const [part, times] of at.entries()) {
        const last = Math.max(...times)
        await runGift(M, null, { design: d, W, H, dpr: 1, fps: 60, opening: part === 1, end: last + 0.02, onFrame: async (img, i, sec) => {
          for (const [c, t] of times.entries()) if (Math.abs(sec - t) < 0.5 / 60) sg.drawImage(img, (c + (part ? at[0].length : 0)) * W * k, r * H * k, W * k, H * k)
        } })
      }
    }
    writeFileSync(join(dir, 'gift-sheet.png'), sheet.toBuffer('image/png')); console.log('wrote', join(dir, 'gift-sheet.png'))
  }
  if (flag('video')) {
    const design = opt('design', 'gift'), fps = 60
    const only = opt('only', '')
    for (const [tag, W, H, dpr, slot] of [['phone', 360, 640, 2, null], ['desktop', 640, 360, 2, { x: 170, y: 24, w: 300, h: 320 }]].filter(([tg]) => !only || tg === only)) {
      const tmp = mkdtempSync(join(tmpdir(), 'gm-gift-'))
      const enc = (file, alpha) => ffmpeg(alpha
        ? ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '28', '-row-mt', '1', '-deadline', 'good', '-auto-alt-ref', '0', file]
        : ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', file])
      // idle loop (5 s): frame `period` must equal frame 0
      for (const alpha of flag('alpha') ? [false, true] : [false]) {
        if (!flag('no-idle')) {
        const raw = join(tmp, `idle${alpha ? '.webm' : '.mp4'}`), f = enc(raw, alpha)
        let first = null, last = null
        await runGift(M, null, { design, W, H, dpr, fps, bg: !alpha, slot, end: M.GIFT_PERIOD + 1 / fps, onFrame: async (img, i) => {
          const buf = img.data()
          if (i < M.GIFT_PERIOD * fps) await writeFrame(f.p, buf)
          if (i === 0) first = Buffer.from(buf); if (i === M.GIFT_PERIOD * fps) last = Buffer.from(buf)
        } })
        f.p.stdin.end(); await f.done
        let maxd = 0; for (let q = 0; q < first.length; q += 4) for (let c = 0; c < 3; c++) maxd = Math.max(maxd, Math.abs(first[q + c] - last[q + c]))
        console.log(`  ${tag} idle loop check: frame 0 vs frame ${M.GIFT_PERIOD * fps}: max channel diff ${maxd}`)
        const name = `gift-${design}-idle-${tag}${alpha ? '-alpha.webm' : '.mp4'}`
        await ffmpeg(['-i', raw, '-c:v', 'copy', ...(alpha ? [] : ['-movflags', '+faststart']), join(dir, name)]).done
        }
        // the opening (3 s), with the app's sounds on the app's cue plan
        const mix = new SfxMix(op, BUFS())
        const rawO = join(tmp, `open${alpha ? '.webm' : '.mp4'}`), fo = enc(rawO, alpha)
        const r = await runGift(M, alpha ? null : { sfx: mix.sfx }, { design, W, H, dpr, fps, bg: !alpha, slot, opening: true, audio: alpha ? null : mix, onFrame: async (img) => { await writeFrame(fo.p, img.data()) } })
        fo.p.stdin.end(); await fo.done
        const oname = `gift-${design}-flow-${tag}${alpha ? '-alpha.webm' : '.mp4'}`
        if (alpha) await ffmpeg(['-i', rawO, '-c:v', 'copy', join(dir, oname)]).done
        else {
          const wav = join(tmp, 'a.wav'); writeFileSync(wav, mix.renderWav(r.end + 0.6))
          await ffmpeg(['-i', rawO, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', join(dir, oname)]).done
          console.log(`  ${tag} audio peak`, mix.peak.toFixed(3))
        }
      }
      rmSync(tmp, { recursive: true, force: true })
    }
    console.log('wrote gift videos for', design, 'to', dir)
  }
  // the owner's video: one MP4 with sound, 720x1280, on the app's current flow (giftTimeline: the drop, the wait with its caption,
  // the taps, the light circle, the reward screen, the rewards one by one with a rare reward's entrance, the summary).
  // It is --video --only phone --no-idle with the rewards of your choice and one file name; the old --final timeline (box opening
  // in place, 1.5 s per card) no longer matches the app and is gone.
  // node scripts/boxes-render.mjs gift --final --design gold --out DIR [--rewards rare|sample] [--name file.mp4] [--stills 3.1,6.5]
  if (flag('final')) {
    const design = opt('design', 'gold'), fps = 60, W = 360, H = 640, dpr = 2
    const REWARDS = {
      rare: [{ kind: 'points', amount: 40 }, { kind: 'prize', name: 'חולצת הקמפיין' }, { kind: 'greeting', text: 'כל הכבוד על ההתמדה!' }],
      sample: HERO_SAMPLE,
    }
    const which = opt('rewards', 'rare')
    if (!REWARDS[which]) { console.error(`--rewards ${which}: unknown (rare | sample)`); process.exit(2) }
    const mix = new SfxMix(op, BUFS())
    const tmp = mkdtempSync(join(tmpdir(), 'gm-gift-final-')), raw = join(tmp, 'v.mp4')
    const f = ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', raw])
    const stills = (opt('stills', '') || '').split(',').filter(Boolean).map(Number)
    const r = await runGift(M, { sfx: mix.sfx }, { design, W, H, dpr, fps, opening: true, audio: mix, items: REWARDS[which], onFrame: async (img, i, sec) => {
      await writeFrame(f.p, img.data())
      for (const q of stills) if (Math.abs(sec - q) < 0.5 / fps) writeFileSync(join(dir, `final-${q.toFixed(2)}.png`), img.toBuffer('image/png'))
    } })
    f.p.stdin.end(); await f.done
    const wav = join(tmp, 'a.wav'); writeFileSync(wav, mix.renderWav(r.end + 0.6))
    const name = opt('name', `gift-${design}-final.mp4`)
    await ffmpeg(['-i', raw, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', join(dir, name)]).done
    rmSync(tmp, { recursive: true, force: true })
    const items = M.orderForReveal(REWARDS[which])
    console.log('wrote', join(dir, name), `${r.end.toFixed(2)} s, tier ${M.tierOf(items)}, rewards ${items.map((x) => x.kind + (M.isRare(x) ? ' (rare)' : '')).join(', ')}, audio peak ${mix.peak.toFixed(3)}`)
    console.log('timeline', JSON.stringify(giftTimeline(M, items, M.tierOf(items)).ev.map(([t, a]) => [+t.toFixed(3), a])))
  }
}
