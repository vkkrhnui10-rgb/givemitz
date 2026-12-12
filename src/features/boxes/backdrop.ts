/**
 * Full-screen backdrop of the box stage (ws-boxes3): a deep gradient in the box's colours, two layers of an original GiveMitz
 * icon pattern (hearts, sparkles, stars and the brand "g" with its heart), softly blurred and very low in contrast, drifting
 * slowly with parallax (the near layer larger, softer and faster, and it follows the camera push-in more), a spotlight behind
 * the box and a vignette. Tiles and gradients are drawn once offscreen (gradients at half resolution); a frame costs two
 * pattern fills and three drawImage calls. The clock only advances with dt, so a still frame (reduced motion) stays still.
 */
import { css, lite, mix, type RGB } from './geo'
import { offscreen, type Img } from './fx'

type G = CanvasRenderingContext2D
export const heart = (g: G, s: number) => { g.beginPath(); g.moveTo(0, s * 0.85); g.bezierCurveTo(-s * 1.35, -s * 0.05, -s * 0.62, -s * 1.15, 0, -s * 0.38); g.bezierCurveTo(s * 0.62, -s * 1.15, s * 1.35, -s * 0.05, 0, s * 0.85); g.closePath() }
export const star = (g: G, s: number, n = 5, k = 0.45) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? s * k : s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r) } g.closePath() }
/** The brand "g": a round bowl with a small heart inside and a curled tail. */
function gmark(g: G, s: number) {
  g.lineWidth = s * 0.34; g.lineCap = 'round'
  g.beginPath(); g.arc(0, -s * 0.2, s * 0.6, 0, Math.PI * 2); g.moveTo(s * 0.6, -s * 0.7); g.lineTo(s * 0.6, s * 0.5); g.arc(0, s * 0.5, s * 0.6, 0, Math.PI * 0.9); g.stroke()
  g.translate(0, -s * 0.16); heart(g, s * 0.3); g.fill()
}
const ICONS = [(g: G, s: number) => { heart(g, s); g.fill() }, (g: G, s: number) => { star(g, s * 1.1, 4, 0.3); g.fill() }, gmark, (g: G, s: number) => { star(g, s); g.fill() }]

const cache = new Map<string, Img | null>()
const memo = (k: string, w: number, h: number, draw: (g: G) => void) => {
  if (!cache.has(k)) { const o = offscreen(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); if (o) draw(o.g); cache.set(k, o?.cv ?? null) }
  return cache.get(k)!
}
/** One seamless tile: a staggered grid of icons, each softly blurred (a shadow cast from off the tile, so it works everywhere). */
const tile = (c: RGB, T: number, size: number, blur: number, seed: number) => memo(`t${c}${T}${seed}`, T, T, (g) => {
  let s = seed
  const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  g.fillStyle = g.strokeStyle = g.shadowColor = css(c); g.shadowBlur = blur; g.shadowOffsetX = 4 * T
  for (let i = 0; i < 9; i++) {
    const x = ((i % 3) + ((i / 3) | 0) % 2 * 0.5 + 0.25 + (R() - 0.5) * 0.2) * T / 3, y = (((i / 3) | 0) + 0.5) * T / 3, sz = size * (0.8 + R() * 0.4), rt = (R() - 0.5) * 0.7
    for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) {
      if (Math.abs(x + dx - T / 2) > T / 2 + sz * 2 || Math.abs(y + dy - T / 2) > T / 2 + sz * 2) continue
      g.setTransform(1, 0, 0, 1, x + dx - 4 * T, y + dy); g.rotate(rt); ICONS[(i + seed) % 4](g, sz)
    }
  }
})

export class Backdrop {
  clock = 0
  /** strength of the icon pattern (1 = the classic boxes; the hero room keeps it quieter) */
  patternAlpha = 1
  /**
   * Paints the whole canvas (CSS px space). (fx, fy) is the box, R its size; `k` how strong the spotlight is (0..1+),
   * `zoom` the camera push-in (the layers follow it by depth).
   */
  draw(g: G, w: number, h: number, dt: number, bg: [string, string], tint: RGB, light: RGB, fx: number, fy: number, R: number, k: number, zoom: number, low: boolean) {
    this.clock += dt / 60
    const base = memo(`b${bg}${w | 0}x${h | 0}`, w / 2, h / 2, (q) => {
      const r = q.createRadialGradient(w / 4, h * 0.21, 0, w / 4, h * 0.21, Math.max(w, h) * 0.42)
      r.addColorStop(0, bg[0]); r.addColorStop(0.6, bg[1]); r.addColorStop(1, '#040208')
      q.fillStyle = r; q.fillRect(0, 0, w, h)
    })
    if (base) g.drawImage(base, 0, 0, w, h)
    else { g.fillStyle = bg[1]; g.fillRect(0, 0, w, h) }
    const col = lite(mix(tint, light, 0.25), 0.3)
    const layers: [number, number, number, number, number, number, number][] = [[150, 11, 2, 0.1, 5, 9, 0.25], [250, 22, 5, 0.12, 11, 18, 0.6]]
    for (const [T, size, blur, a, vx, vy, par] of low ? layers.slice(1) : layers) {
      const tl = tile(col, T, size, blur, T)
      const p = tl && g.createPattern?.(tl, 'repeat')
      if (!p) continue
      const z = 1 + (zoom - 1) * par * 4, ox = (this.clock * vx) % T, oy = (this.clock * vy) % T
      g.save(); g.globalAlpha = a * this.patternAlpha
      g.translate(fx, fy); g.scale(z, z); g.translate(-fx + ox - T, -fy - oy)
      g.fillStyle = p; g.fillRect(-T, -T, w / z + T * 3, h / z + T * 3)
      g.restore()
    }
    // the spotlight behind the box: a wide soft pool and a brighter core, in the box's light
    const spot = memo('s' + light, 128, 128, (q) => {
      const r = q.createRadialGradient(64, 64, 0, 64, 64, 64)
      r.addColorStop(0, css(lite(light, 0.25), 0.9)); r.addColorStop(0.3, css(light, 0.45)); r.addColorStop(0.65, css(light, 0.12)); r.addColorStop(1, css(light, 0))
      q.fillStyle = r; q.fillRect(0, 0, 128, 128)
    })
    if (spot) {
      g.globalCompositeOperation = 'lighter'
      const S = R * (2.9 + 0.5 * k)
      k = Math.min(1, k)
      g.globalAlpha = 0.5 + 0.1 * k; g.drawImage(spot, fx - S, fy - S * 0.92, S * 2, S * 2)
      g.globalAlpha = 0.3 + 0.1 * k; g.drawImage(spot, fx - S * 0.5, fy - S * 0.5, S, S)
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
    }
    const vig = memo(`v${w | 0}x${h | 0}`, w / 2, h / 2, (q) => {
      const r = q.createRadialGradient(w / 4, h * 0.24, Math.min(w, h) * 0.2, w / 4, h * 0.24, Math.max(w, h) * 0.5)
      r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, 'rgba(2,0,8,0.72)')
      q.fillStyle = r; q.fillRect(0, 0, w, h)
    })
    if (vig) g.drawImage(vig, 0, 0, w, h)
  }
}
