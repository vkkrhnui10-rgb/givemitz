// Usage: node --experimental-strip-types scripts/boxes-preview.mjs ./src/features/boxes/stage.ts 300 280 out.png  (no browser needed)
// Offline preview of the box stage: a tiny software 2D context (scanline polygon fill) -> PNG. Dev aid only.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
const W = +process.argv[3] || 360, H = +process.argv[4] || 330
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { Stage } = await import(pathToFileURL(resolve(process.argv[2])).href)

function parseColor(c) {
  if (typeof c !== 'string') return c && c.stops ? avgStops(c.stops) : [0, 0, 0, 1]
  let m = /^#([0-9a-f]{6})$/i.exec(c); if (m) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, 1] }
  m = /^rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p[3] ?? 1] }
  return [200, 200, 200, 1]
}
function avgStops(st) { const a = st.map((s) => parseColor(s.c)); const w = a.map((x) => x[3]); const sw = w.reduce((s, x) => s + x, 0) || 1; return [0, 1, 2].map((i) => a.reduce((s, x, k) => s + x[i] * w[k], 0) / sw).concat([sw / a.length * 0.8]) }
function mkCtx(w, h) {
  const buf = new Float32Array(w * h * 3).fill(0)
  for (let i = 0; i < w * h; i++) { const y = Math.floor(i / w); const t = y / h; buf[i * 3] = 40 - 25 * t; buf[i * 3 + 1] = 26 - 16 * t; buf[i * 3 + 2] = 70 - 50 * t }
  let M = [1, 0, 0, 1, 0, 0], stack = [], path = [], cur = null
  const ap = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
    setTransform(a, b, c, d, e, f) { M = [a, b, c, d, e, f] }, save() { stack.push({ M: [...M], ga: this.globalAlpha, gc: this.globalCompositeOperation, fs: this.fillStyle }) },
    restore() { const s = stack.pop(); if (s) { M = s.M; this.globalAlpha = s.ga; this.globalCompositeOperation = s.gc; this.fillStyle = s.fs } },
    translate(x, y) { M = [M[0], M[1], M[2], M[3], M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]] },
    scale(x, y) { M = [M[0] * x, M[1] * x, M[2] * y, M[3] * y, M[4], M[5]] },
    rotate(r) { const c = Math.cos(r), s = Math.sin(r); M = [M[0] * c + M[2] * s, M[1] * c + M[3] * s, -M[0] * s + M[2] * c, -M[1] * s + M[3] * c, M[4], M[5]] },
    clearRect() {}, beginPath() { path = []; cur = null }, moveTo(x, y) { cur = [ap(x, y)]; path.push(cur) }, lineTo(x, y) { if (!cur) { cur = []; path.push(cur) } cur.push(ap(x, y)) }, closePath() {},
    arc(x, y, r, a0, a1) { if (!cur) { cur = []; path.push(cur) } for (let i = 0; i <= 24; i++) { const t = a0 + (a1 - a0) * i / 24; cur.push(ap(x + Math.cos(t) * r, y + Math.sin(t) * r)) } },
    rect(x, y, w2, h2) { path.push([ap(x, y), ap(x + w2, y), ap(x + w2, y + h2), ap(x, y + h2)]) },
    fillRect(x, y, w2, h2) { this.beginPath(); this.rect(x, y, w2, h2); this.fill() },
    createLinearGradient() { return { stops: [], addColorStop(o, c) { this.stops.push({ o, c }) } } }, createRadialGradient() { return { stops: [], addColorStop(o, c) { this.stops.push({ o, c }) } } },
    stroke() {}, fillText() {}, measureText() { return { width: 10 } }, drawImage() {},
    fill() {
      const col = parseColor(this.fillStyle); const a = col[3] * this.globalAlpha, add = this.globalCompositeOperation === 'lighter'
      const S = 1 / 2 // canvas has dpr scale; we render at css px: divide by dpr later via M already including dpr
      for (const poly of path) {
        if (poly.length < 3) continue
        let y0 = Infinity, y1 = -Infinity; for (const p of poly) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]) }
        for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.ceil(y1)); y++) {
          const xs = []; const yc = y + 0.5
          for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; if ((p[1] <= yc) !== (q[1] <= yc)) xs.push(p[0] + (yc - p[1]) / (q[1] - p[1]) * (q[0] - p[0])) }
          xs.sort((u, v) => u - v)
          for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) {
            const i = (y * w + x) * 3
            for (let c = 0; c < 3; c++) buf[i + c] = add ? Math.min(255, buf[i + c] + col[c] * a) : buf[i + c] * (1 - a) + col[c] * a
          }
        }
      }
      void S
    },
  }
  return { ctx, buf }
}
function png(w, h, buf) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(buf[y * w * 3 + x]))) }
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
globalThis.window = { devicePixelRatio: 1 }
const designs = ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand']
const look = { primary: [22, 184, 157], secondary: [120, 220, 200], accent: [255, 209, 102], initial: 'ס', logo: null }
const tiles = []
for (const d of designs) for (const phase of ['closed', 'open']) {
  const { ctx, buf } = mkCtx(W, H)
  const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: W, height: H }), width: 0, height: 0 }
  const s = new Stage(canvas, d, look)
  let t = 1000
  s.frame(t, 1)
  if (phase === 'open') { s.burst(); for (let i = 0; i < 40; i++) { t += 16.7; s.frame(t, 1) } ; s.pts = [] ; s.frame(t, 1) }
  // redraw once more into the fresh buffer for a clean still
  const r = mkCtx(W, H); s.ctx = r.ctx; s.frame(t + 16, 1)
  tiles.push({ d, phase, buf: r.buf })
}
// contact sheet: 4 columns x 4 rows
const cols = 4, rows = Math.ceil(tiles.length / cols), out = new Float32Array(cols * W * rows * H * 3)
tiles.forEach((tile, k) => { const ox = (k % cols) * W, oy = Math.floor(k / cols) * H; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) out[((oy + y) * cols * W + ox + x) * 3 + c] = tile.buf[(y * W + x) * 3 + c] })
writeFileSync(process.argv[5] || '/tmp/boxrender/sheet.png', png(cols * W, rows * H, out))
console.log('ok', tiles.map((t) => t.d + ':' + t.phase).join(' '))
