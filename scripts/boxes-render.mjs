// Truthful preview of the box opening (ws-boxes2). Dev tool only: never imported by app code.
// Renders the REAL stage code (src/features/boxes/stage.ts, bundled with rolldown) on @napi-rs/canvas (Skia: real gradients,
// strokes, text, blend modes), drives it through the same phases the opener uses, and writes PNG sheets or MP4 clips (ffmpeg).
// The sound track comes from the REAL sound.ts, rendered offline by scripts/lib/mini-webaudio.mjs.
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
import { MiniAudioContext } from './lib/mini-webaudio.mjs'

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
function text(g, s, x, y, size, weight = 700, color = '#fff', align = 'center', alpha = 1) { g.globalAlpha = alpha; g.font = `${weight} ${size}px Heebo`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); g.globalAlpha = 1 }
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
    const gr = g.createLinearGradient(0, by, 0, by + 54); gr.addColorStop(0, '#ffe08a'); gr.addColorStop(1, '#ffb627')
    g.shadowColor = 'rgba(255,182,39,0.45)'; g.shadowBlur = 24; pill(g, bx, by, bw, 54, gr); g.shadowBlur = 0
    text(g, ph === 'charging' ? 'נפתחת…' : 'לפתוח את הקופסה', W / 2, by + 28, 18, 800, '#2a1600')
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
      else if (a === 'windup') { st.windup(); S?.sfx.riserStop() }
      else if (a === 'burst') { st.burst(tier); S?.sfx.burst(tier); ph = 'opening' }
      else if (a.startsWith('reveal')) { idx = +a.slice(6); ph = 'reveal'; if (st.reveal) st.reveal(items[idx]); else st.pop(items[idx].kind === 'points' || items[idx].kind === 'prize'); S?.sfx.reveal(idx, M.itemWeight(items[idx]), items.length); countFrom = items[idx].kind === 'points' ? sec + 0.35 : -1 }
      else if (a === 'summary') { ph = 'summary'; st.summary?.(items); S?.sfx.fanfare(tier) }
    }
    if (S && countFrom >= 0 && sec >= countFrom && sec < countFrom + 0.65 && i % Math.round(fps / 16) === 0) S.sfx.tick()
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
    const audio = new MiniAudioContext(48000); globalThis.AudioContext = function () { return audio }
    const tmp = mkdtempSync(join(tmpdir(), 'gm-clip-')), wav = join(tmp, 'a.wav'), raw = join(tmp, 'v.mp4')
    const W = 360, H = 640, dpr = 2
    const f = ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', raw])
    const r = await runClip(M, S, d, { W, H, dpr, fps, audio, onFrame: async (img) => { await writeFrame(f.p, img.data()) } })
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

// ---------- the hero box (ws-herobox): the owner's chest image, layered (src/features/boxes/hero.ts) ----------
// node scripts/boxes-render.mjs hero --frames 0.5,2.6,6.3 --out /tmp/hero   (PNG frames of the owner video timeline)
// node scripts/boxes-render.mjs hero --video --out /mnt/.../boxes-hero      (hero-open.mp4 with sound + hero-idle-loop.mp4)
// the demo store's sample (src/api/demoBoxes.ts DEMO_SAMPLE_BOX); in the app the server's content is drawn the same way
const HERO_SAMPLE = [{ kind: 'greeting', text: 'איזו התחלה, חברים! ממשיכים ככה.' }, { kind: 'points', amount: 20 }, { kind: 'badge', name: 'צעד ראשון', icon: '🌱' }, { kind: 'prize', name: 'חולצת הקמפיין' }]
const HERO_BG = ['#2e1670', '#0b0622']
function heroTimeline(items, tier, M) {
  const ev = [], at = (t, a) => ev.push([t, a])
  const P = M.HERO_PERIOD, HM = M.HERO_MOTION
  // the opener's flow with the hero timing: the first tap knocks, two more knocks come by themselves (no pressure to tap)
  // the tap lands one frame after the loop segment, so frame `period` is still pure idle (the loop check compares it with frame 0)
  const P1 = P + 1 / 60
  at(P1, 'tap1'); at(P1 + HM.autoStep / 1000, 'tap2'); at(P1 + (2 * HM.autoStep) / 1000, 'tap3')
  if (tier >= 4) at(P1 + 0.5, 'upgrade')
  const wu = P1 + (2 * HM.autoStep + HM.minStep) / 1000
  at(wu, 'windup'); const bu = wu + HM.windup / 1000; at(bu, 'burst')
  let t = bu + (HM.burst + (tier >= 5 ? HM.finalPause : 0)) / 1000
  items.forEach((r, i) => { if (i === items.length - 1 && items.length > 1 && tier >= 4) t += HM.finalPause / 1000; at(t, 'reveal' + i); t += r.kind === 'points' ? 1.5 : 1.25 })
  at(t, 'summary')
  return { ev, end: t + 2.2 }
}
const HERO_SLOT = { ready: { x: 10, y: 124, w: 340, h: 380 }, charging: { x: 10, y: 124, w: 340, h: 380 }, opening: { x: 10, y: 124, w: 340, h: 380 }, reveal: { x: 10, y: 62, w: 340, h: 420 }, summary: { x: 10, y: 96, w: 340, h: 210 } }
async function runHero(M, S, o) {
  const { W = 360, H = 640, dpr = 2, fps = 60, onFrame, audio, end: forceEnd, items: given } = o
  seed = 4242
  globalThis.window.devicePixelRatio = dpr
  const items = M.orderForReveal(given ?? HERO_SAMPLE), tier = M.tierOf(items)
  const cv = stageCanvas(W, H, dpr)
  const st = new M.HeroStage(cv, { full: true })
  const out = createCanvas(W * dpr, H * dpr), g = out.getContext('2d')
  let ph = 'ready', idx = 0, level = 0, countFrom = -1
  const { ev, end } = heroTimeline(items, tier, M)
  const total = forceEnd ?? end, n = Math.round(total * fps)
  if (audio && S) S.resetAudio?.()
  let e = 0
  for (let i = 0; i < n; i++) {
    const sec = i / fps, now = 1000 + sec * 1000
    if (audio) audio.time = sec
    while (e < ev.length && ev[e][0] <= sec + 1e-9) {
      const a = ev[e++][1]
      st.tNow = now
      if (a.startsWith('tap')) { level = +a.slice(3); ph = 'charging'; st.tap(level); S?.sfx.knock(level - 1); S?.sfx.riser(level) }
      else if (a === 'upgrade') { st.upgrade(tier); S?.sfx.upgrade() }
      else if (a === 'windup') { st.windup(); S?.sfx.riserStop() }
      else if (a === 'burst') { st.burst(tier); S?.sfx.burst(tier); ph = 'opening' }
      else if (a.startsWith('reveal')) { idx = +a.slice(6); ph = 'reveal'; st.reveal(items[idx]); S?.sfx.reveal(idx, M.itemWeight(items[idx]), items.length); countFrom = items[idx].kind === 'points' ? sec + 0.35 : -1 }
      else if (a === 'summary') { ph = 'summary'; st.summary(items); S?.sfx.fanfare(tier) }
    }
    if (S && countFrom >= 0 && sec >= countFrom && sec < countFrom + 0.65 && i % Math.round(fps / 16) === 0) S.sfx.tick()
    st.setSlot(HERO_SLOT[ph])
    st.frame(now, i === 0 ? 1 : 60 / fps)
    if (onFrame) {
      g.setTransform(1, 0, 0, 1, 0, 0); paintBg(g, W * dpr, H * dpr, HERO_BG); g.drawImage(cv, 0, 0)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      heroPage(g, W, H, ph, items, idx, `${M.TIERS[tier].icon} ${M.TIERS[tier].name}`)
      await onFrame(out, i, sec, ph, st)
    }
  }
  return { items, tier, frames: n, end: total }
}
/** The page over the hero canvas (approximation of the opener's HTML, labelled as such in the evidence). */
function heroPage(g, W, H, ph, items, idx, tierName) {
  TITLES.hero = 'תיבת ההפתעה'
  if (ph === 'ready' || ph === 'charging') {
    pageLayer(g, W, H, ph === 'charging' ? 'opening' : 'idle', 'hero', items, idx, tierName)
    text(g, ph === 'charging' ? 'משהו מתעורר בפנים…' : 'מחכה לך הפתעה', W / 2, 112, 15, 500, '#fff', 'center', 0.8)
    if (ph === 'ready') text(g, 'לחצו לפתיחת ההפתעה', W / 2, 520, 16, 700, '#e6fffb', 'center', 0.92)
    const bw = 230, bx = (W - bw) / 2, by = H - 96
    const gr = g.createLinearGradient(0, by, 0, by + 54); gr.addColorStop(0, '#7ef0de'); gr.addColorStop(1, '#3fcdb8')
    g.shadowColor = 'rgba(78,232,212,0.4)'; g.shadowBlur = 24; pill(g, bx, by, bw, 54, gr); g.shadowBlur = 0
    text(g, ph === 'charging' ? 'נפתחת…' : 'לפתוח את הקופסה', W / 2, by + 28, 18, 800, '#10062a')
    return
  }
  pageLayer(g, W, H, ph, 'hero', items, idx, tierName)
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
  const dir = resolve(opt('out', '/tmp/hero')); mkdirSync(dir, { recursive: true })
  if (opt('frames')) {
    const at = opt('frames').split(',').map(Number), fps = 60
    const last = Math.max(...at)
    await runHero(M, null, { fps, end: last + 0.02, onFrame: async (img, i, sec) => { for (const t of at) if (Math.abs(sec - t) < 0.5 / fps) writeFileSync(join(dir, `hero-${t.toFixed(2)}.png`), img.toBuffer('image/png')) } })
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
    const fps = 60, W = 360, H = 640, dpr = 2, P = M.HERO_PERIOD
    const audio = new MiniAudioContext(48000); globalThis.AudioContext = function () { return audio }
    const tmp = mkdtempSync(join(tmpdir(), 'gm-hero-')), wav = join(tmp, 'a.wav'), raw = join(tmp, 'v.mp4'), loopRaw = join(tmp, 'loop.mp4')
    const enc = (file) => ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W * dpr}x${H * dpr}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', file])
    const f = enc(raw), lf = enc(loopRaw)
    let first = null, loopEnd = null
    const r = await runHero(M, op, { W, H, dpr, fps, audio, onFrame: async (img, i) => {
      const buf = img.data()
      await writeFrame(f.p, buf)
      if (i < P * fps) await writeFrame(lf.p, buf) // the loop: frames 0 .. period-1; frame `period` must equal frame 0
      if (i === 0) first = Buffer.from(buf)
      if (i === P * fps) loopEnd = Buffer.from(buf)
    } })
    f.p.stdin.end(); lf.p.stdin.end(); await f.done; await lf.done
    let maxd = 0, sum = 0
    for (let k = 0; k < first.length; k += 4) for (let c = 0; c < 3; c++) { const d = Math.abs(first[k + c] - loopEnd[k + c]); maxd = Math.max(maxd, d); sum += d }
    console.log(`loop check: frame 0 vs frame ${P * fps}: max channel diff ${maxd}, mean ${(sum / (first.length * 0.75)).toFixed(4)}`)
    writeFileSync(wav, audio.renderWav(r.end)); console.log('  audio peak', audio.peak.toFixed(2))
    await ffmpeg(['-i', raw, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', join(dir, 'hero-open.mp4')]).done
    await ffmpeg(['-i', loopRaw, '-c:v', 'copy', '-movflags', '+faststart', join(dir, 'hero-idle-loop.mp4')]).done
    rmSync(tmp, { recursive: true, force: true })
    console.log('wrote', join(dir, 'hero-open.mp4'), `(${r.end.toFixed(1)} s, tier ${r.tier})`, 'and hero-idle-loop.mp4')
  }
}
