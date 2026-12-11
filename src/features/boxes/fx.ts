/**
 * Pre-rendered sprites and material textures for the box stage (ws-boxes2). Everything is drawn once into small offscreen
 * canvases and reused with drawImage (no per-frame gradients for particles). Returns null where no canvas exists (tests).
 */
import type { RGB, Tex } from './geo'

export type Img = CanvasImageSource
type Off = { cv: Img; g: CanvasRenderingContext2D }
export function offscreen(w: number, h: number): Off | null {
  try {
    const O = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas }).OffscreenCanvas
    if (O) { const cv = new O(w, h); const g = cv.getContext('2d') as unknown as CanvasRenderingContext2D | null; if (g) return { cv, g } }
    if (typeof document !== 'undefined') { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); if (g) return { cv, g } }
  } catch { /* no canvas */ }
  return null
}
const cache = new Map<string, Img | null>()
function memo(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): Img | null {
  if (cache.has(key)) return cache.get(key)!
  const o = offscreen(w, h)
  if (o) draw(o.g)
  cache.set(key, o?.cv ?? null)
  return o?.cv ?? null
}
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
// a small seeded noise so textures look the same on every device
function rnd(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }

/** A soft glow: white-hot core, coloured body, long smooth falloff (used additively). */
export const glow = (c: RGB) => memo('g' + c, 128, 128, (g) => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.1, rgba(c, 0.95)); r.addColorStop(0.32, rgba(c, 0.42)); r.addColorStop(0.62, rgba(c, 0.12)); r.addColorStop(1, rgba(c, 0))
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
})
/** A soft ring (shockwave): a white-hot line inside a coloured band. */
export const ring = (c: RGB) => memo('ring' + c, 128, 128, (g) => {
  const r = g.createRadialGradient(64, 64, 34, 64, 64, 64)
  r.addColorStop(0, rgba(c, 0)); r.addColorStop(0.5, rgba(c, 0.18)); r.addColorStop(0.76, rgba(c, 0.85)); r.addColorStop(0.82, 'rgba(255,255,255,1)'); r.addColorStop(0.9, rgba(c, 0.5)); r.addColorStop(1, rgba(c, 0))
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
})
/** A four-point twinkle with a halo. */
export const twinkle = (c: RGB) => memo('t' + c, 64, 64, (g) => {
  const h = g.createRadialGradient(32, 32, 0, 32, 32, 20); h.addColorStop(0, rgba(c, 0.7)); h.addColorStop(1, rgba(c, 0))
  g.fillStyle = h; g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#fff'; g.translate(32, 32)
  for (let k = 0; k < 2; k++) {
    const L = k ? 18 : 31, W = k ? 2.2 : 3.4
    g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -W, L, 0); g.quadraticCurveTo(0, W, -L, 0); g.fill()
    g.beginPath(); g.moveTo(0, -L); g.quadraticCurveTo(W, 0, 0, L); g.quadraticCurveTo(-W, 0, 0, -L); g.fill()
    g.rotate(Math.PI / 4)
  }
})
/**
 * Volumetric god rays: tapered beams with soft sides (each beam is built from feathered layers), uneven lengths, a hot centre
 * and a long radial falloff. Two wheels counter-rotate at runtime.
 */
export const rays = (c: RGB, n: number, seed: number) => memo(`r${c}/${n}/${seed}`, 256, 256, (g) => {
  const R = rnd(seed)
  g.translate(128, 128); g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (R() - 0.5) * 0.25, len = 128 * (0.62 + R() * 0.38), w = (Math.PI / n) * (0.28 + R() * 0.34)
    for (let k = 0; k < 5; k++) {
      const ww = w * (1 - k * 0.18)
      const lg = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len)
      lg.addColorStop(0, rgba(c, 0.16)); lg.addColorStop(0.35, rgba(c, 0.1)); lg.addColorStop(1, rgba(c, 0))
      g.fillStyle = lg; g.beginPath(); g.moveTo(Math.cos(a) * 6, Math.sin(a) * 6); g.arc(0, 0, len, a - ww, a + ww); g.closePath(); g.fill()
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in'
  const m = g.createRadialGradient(128, 128, 4, 128, 128, 128); m.addColorStop(0, 'rgba(0,0,0,0.25)'); m.addColorStop(0.12, 'rgba(0,0,0,1)'); m.addColorStop(0.5, 'rgba(0,0,0,0.6)'); m.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = m; g.fillRect(0, 0, 256, 256)
})

/** Material textures (detail only; shading comes from the light). Drawn with multiply over the shaded face. */
export const texture = (k: Tex) => memo('x' + k, 128, 128, (g) => {
  const R = rnd(k.length * 977)
  if (k !== 'dots') { g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128) }
  if (k === 'wood') {
    // three planks with seams, long wavy grain and a few knots
    for (let p = 0; p < 3; p++) {
      const y0 = p * 42.7, tone = 228 - p * 6
      g.fillStyle = `rgb(${tone},${tone - 10},${tone - 22})`; g.fillRect(0, y0, 128, 42.7)
      g.strokeStyle = 'rgba(92,52,24,0.38)'; g.lineWidth = 1
      for (let l = 0; l < 9; l++) {
        const yy = y0 + 3 + l * 4.4 + R() * 2, ph = R() * 6
        g.beginPath(); for (let x = 0; x <= 128; x += 8) g.lineTo(x, yy + Math.sin(x * 0.05 + ph) * 1.6); g.stroke()
      }
      const kx = 20 + R() * 88, ky = y0 + 12 + R() * 18
      g.fillStyle = 'rgba(90,48,20,0.4)'; g.beginPath(); g.ellipse(kx, ky, 5, 2.4, 0, 0, Math.PI * 2); g.fill()
      g.fillStyle = 'rgba(60,30,12,0.75)'; g.fillRect(0, y0 + 41.2, 128, 1.6)
      g.fillStyle = 'rgba(255,240,210,0.5)'; g.fillRect(0, y0 + 0.5, 128, 1)
    }
  } else if (k === 'kraft') {
    g.fillStyle = 'rgb(246,238,226)'; g.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 380; i++) { g.fillStyle = `rgba(${120 + R() * 60},${80 + R() * 40},40,${0.08 + R() * 0.18})`; g.fillRect(R() * 128, R() * 128, 1 + R() * 3, 0.6 + R()) }
    g.strokeStyle = 'rgba(130,90,50,0.12)'; for (let i = 0; i < 14; i++) { g.beginPath(); g.moveTo(R() * 128, R() * 128); g.lineTo(R() * 128, R() * 128); g.stroke() }
  } else if (k === 'brushed') {
    for (let y = 0; y < 128; y++) { const v = 200 + R() * 55; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, 128, 1) }
    g.fillStyle = 'rgba(255,255,255,0.5)'; for (let i = 0; i < 40; i++) g.fillRect(R() * 128, R() * 128, 20 + R() * 60, 0.6)
  } else if (k === 'dots') {
    const cols = ['#ff6b9a', '#ffd166', '#38c4a0', '#7aa8ff', '#ffffff']
    for (let i = 0; i < 26; i++) { g.fillStyle = cols[i % 5]; g.save(); g.translate(R() * 128, R() * 128); g.rotate(R() * 6); g.fillRect(-4, -1.6, 8, 3.2); g.restore() }
    for (let i = 0; i < 16; i++) { g.fillStyle = cols[(i + 2) % 5]; g.beginPath(); g.arc(R() * 128, R() * 128, 2.4, 0, Math.PI * 2); g.fill() }
  } else if (k === 'satin') {
    for (let x = 0; x < 128; x++) { const v = 215 + 40 * Math.sin(x / 128 * Math.PI * 3) ** 2; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, 128) }
  }
})
