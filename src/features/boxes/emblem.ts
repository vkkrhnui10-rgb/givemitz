/**
 * The characters of the eight boxes (ws-boxes3): one original emblem per design with a friendly face. Drawn in a 100 x 100
 * space centred on 0 and mapped by the stage onto the box's surface (or facing the camera). The mood comes from the stage:
 * eyes blink and glance while idle, squeeze shut in the wind-up, turn into happy arcs once open.
 */
import { heart, star } from './backdrop'

export interface Mood { blink: number; joy: number; squint: number; look: number; t: number }
export type Emb = (g: CanvasRenderingContext2D, m: Mood) => void
type G = CanvasRenderingContext2D
const INK = '#1d1830'

function fillStroke(g: G, fill: string | CanvasGradient, w = 6) { g.fillStyle = fill; g.fill(); g.lineJoin = 'round'; g.lineWidth = w; g.strokeStyle = INK; g.stroke() }
function grad(g: G, r: number, a: string, b: string) { const q = g.createLinearGradient(0, -r, 0, r); q.addColorStop(0, a); q.addColorStop(1, b); return q }
/** Two eyes (y, spacing, size) and an optional smile under them; pink cheeks. */
function face(g: G, m: Mood, y = -4, sp = 15, r = 8, smile = 9, cheeks = true) {
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = INK
  for (const s of [-1, 1]) {
    g.save(); g.translate(s * sp + m.look * r * 0.3, y)
    if (m.joy > 0.5) { g.lineWidth = r * 0.55; g.beginPath(); g.arc(0, r * 0.45, r * 0.75, Math.PI * 1.15, Math.PI * 1.85); g.stroke() }
    else if (m.squint > 0.5) { g.lineWidth = r * 0.5; g.beginPath(); g.moveTo(s * r * 0.7, -r * 0.6); g.lineTo(-s * r * 0.5, 0); g.lineTo(s * r * 0.7, r * 0.6); g.stroke() }
    else {
      g.scale(1, Math.max(0.12, 1 - m.blink)); g.beginPath(); g.ellipse(0, 0, r * 0.78, r * 1.05, 0, 0, Math.PI * 2); g.fill()
      g.fillStyle = '#fff'; g.beginPath(); g.arc(-r * 0.22, -r * 0.42, r * 0.3, 0, Math.PI * 2); g.fill()
    }
    g.restore()
  }
  if (cheeks) { g.fillStyle = 'rgba(255,110,140,0.55)'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * (sp + r * 1.1), y + r * 1.3, r * 0.7, r * 0.42, 0, 0, Math.PI * 2); g.fill() } }
  if (smile) {
    const o = m.joy > 0.5 || m.squint > 0.5
    g.lineWidth = r * 0.5; g.beginPath(); g.arc(0, y + r * 0.9, smile * (o ? 0.8 : 0.6), Math.PI * 0.15, Math.PI * 0.85); if (o) { g.closePath(); g.fillStyle = '#7a2038'; g.fill() } g.stroke()
  }
}
const medal = (g: G, r: number, a: string, b: string) => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); fillStroke(g, grad(g, r, a, b)); g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, r - 8, Math.PI * 1.1, Math.PI * 1.6); g.stroke() }

export const EMBLEMS: Record<string, Emb> = {
  // a gold heart over the ribbon knot
  gift: (g, m) => { g.translate(0, 4); heart(g, 46); fillStroke(g, grad(g, 40, '#fff0a8', '#f0a21e'), 7); face(g, m, -6, 14, 7, 7) },
  // the lock plate: eyes over the keyhole (the keyhole is its mouth)
  treasure: (g, m) => {
    g.beginPath(); g.roundRect?.(-40, -44, 80, 88, 18); fillStroke(g, grad(g, 44, '#ffe38a', '#c8860f'), 7)
    g.fillStyle = '#8a5a08'; for (const [x, y] of [[-30, -34], [30, -34], [-30, 34], [30, 34]]) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill() }
    face(g, m, -14, 14, 7, 0, false)
    g.fillStyle = '#2a1604'; g.beginPath(); g.arc(0, 10, 8, 0, Math.PI * 2); g.moveTo(-5, 14); g.lineTo(5, 14); g.lineTo(8, 32); g.lineTo(-8, 32); g.fill()
  },
  // a crowned ruby coin
  gold: (g, m) => {
    g.beginPath(); g.moveTo(-26, -30); g.lineTo(-30, -52); g.lineTo(-13, -40); g.lineTo(0, -56); g.lineTo(13, -40); g.lineTo(30, -52); g.lineTo(26, -30); fillStroke(g, '#ffd24a', 5)
    medal(g, 40, '#ff8aa6', '#b81848'); face(g, m, -2, 14, 7, 8)
  },
  // a round "handle with love" stamp
  parcel: (g, m) => { medal(g, 40, '#fffaf0', '#f0dcc0'); g.strokeStyle = '#e84a5f'; g.lineWidth = 4; g.setLineDash?.([6, 5]); g.beginPath(); g.arc(0, 0, 32, 0, Math.PI * 2); g.stroke(); g.setLineDash?.([]); face(g, m, -4, 13, 6.5, 8) },
  // the star in the dome gets a face
  trophy: (g, m) => face(g, m, -2, 15, 8, 8, false),
  // a little flame on top of the dreidel, flickering
  hanukkah: (g, m) => {
    const f = 1 + Math.sin(m.t * 11) * 0.05 + Math.sin(m.t * 17) * 0.03
    g.scale(1 / f, f); g.beginPath(); g.moveTo(0, -50); g.bezierCurveTo(30, -18, 36, 14, 0, 40); g.bezierCurveTo(-36, 14, -30, -18, 0, -50)
    const q = g.createRadialGradient(0, 18, 2, 0, 8, 46); q.addColorStop(0, '#fffbe0'); q.addColorStop(0.45, '#ffd25a'); q.addColorStop(1, '#ff7a2a'); fillStroke(g, q, 6)
    face(g, m, 12, 10, 5.5, 6, false)
  },
  // a party star badge
  festive: (g, m) => { star(g, 50, 5, 0.56); fillStroke(g, grad(g, 50, '#fff1a0', '#ffb21e'), 7); face(g, m, 2, 12, 6.5, 7) },
  // the drawer smiles: eyes over a handle shaped like a smile
  brand: (g, m) => {
    face(g, m, -14, 22, 9, 0, true)
    g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 17; g.beginPath(); g.arc(0, 2, 26, Math.PI * 0.2, Math.PI * 0.8); g.stroke()
    g.strokeStyle = '#ffd166'; g.lineWidth = 9; g.stroke()
  },
}
