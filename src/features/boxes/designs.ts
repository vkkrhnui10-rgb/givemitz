/**
 * The eight GiveMitz box designs (ws-boxes2 art direction: a chunky 2.5D "toy" look with bevelled rims, real materials and
 * a warm light inside). Each design has its own construction, materials, opening and particles; all of it is original.
 */
import type { BoxDesign } from '../../api/boxes'
import { Mesh, dark, lite, mix, type Decal, type RGB, type V } from './geo'

export interface Part { pivot: V; rx: number; ry: number; rz: number; t: V; s: number; alpha: number }
export interface Look { primary: RGB; secondary: RGB; accent: RGB; initial: string; logo: HTMLImageElement | null }
export type PKind = 'confetti' | 'curl' | 'coin' | 'spark' | 'star' | 'paper' | 'bubble' | 'ember' | 'streamer' | 'mote' | 'heart' | 'glint'
export interface Emitter { emit(x: number, y: number, n: number, kind: PKind, o?: { spread?: number; speed?: number; back?: boolean; color?: string; up?: number }): void }
export interface DesignSpec {
  mesh: Mesh; parts: number; spin?: number
  /** outline colour (dark, tinted to the design) */
  ink: RGB
  /** the light of this box (glow, rays, beam) before a tier colours it */
  light: RGB
  /** backdrop (top, bottom) */
  bg: [string, string]
  colors: string[]
  open: (k: number, t: number, P: Part[]) => void
  idle: (t: number, P: Part[]) => void
  burst: (x: number, y: number, s: Emitter) => void
  /** lid spring [stiffness, damping] */
  lid: [number, number]
  mote: PKind; moteColor: string; candles?: boolean; hop?: boolean
  /** depth bias per part (negative draws later), for parts that nest inside each other */
  zb?: number[]
  /** the character emblem (ws-boxes3): on `part` at `at`, spanning ex (right) and ey (down) from its centre, facing `n`; `bill` faces the camera */
  em: { part: number; at: V; ex: V; ey: V; n: V; bill?: boolean; late?: boolean }
}

const C = {
  gold: [255, 196, 64] as RGB, goldDeep: [200, 128, 22] as RGB, wood: [168, 100, 52] as RGB, woodDark: [112, 62, 30] as RGB, iron: [70, 74, 92] as RGB,
  red: [236, 64, 84] as RGB, cream: [255, 244, 222] as RGB, kraft: [214, 164, 104] as RGB, twine: [246, 236, 212] as RGB, tape: [232, 196, 140] as RGB,
  royal: [44, 82, 196] as RGB, silver: [222, 228, 240] as RGB, glass: [214, 236, 255] as RGB, ink: [30, 26, 48] as RGB, mint: [52, 200, 166] as RGB,
  pink: [250, 110, 164] as RGB, gem: [70, 216, 236] as RGB, ruby: [236, 50, 96] as RGB, night: [36, 34, 64] as RGB,
}
const Y: V = [0, 1, 0], FRONT: V = [0, 0, -1]
const em = (part: number, at: V, rx: number, ry = rx, bill = false) => ({ part, at, ex: [rx, 0, 0] as V, ey: [0, -ry, 0] as V, n: FRONT, bill })

// ---------- decals (drawn in a 100 x 100 face space) ----------
const shipLabel: Decal = (g) => {
  g.save(); g.translate(58, 26); g.rotate(-0.06)
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(2, 3, 36, 26)
  g.fillStyle = '#fffaf0'; g.fillRect(0, 0, 36, 26)
  g.fillStyle = '#e84a5f'; g.beginPath(); g.moveTo(9, 13); g.bezierCurveTo(9, 8, 3, 8, 3, 12); g.bezierCurveTo(3, 15, 9, 19, 9, 21); g.bezierCurveTo(9, 19, 15, 15, 15, 12); g.bezierCurveTo(15, 8, 9, 8, 9, 13); g.fill()
  g.fillStyle = 'rgba(40,30,30,0.55)'; for (const y of [7, 12, 17]) g.fillRect(18, y, 14, 2.2)
  g.restore()
}
const letter = (ch: string): Decal => (g) => {
  g.fillStyle = 'rgba(255,214,102,0.25)'; g.beginPath(); g.arc(50, 52, 34, 0, Math.PI * 2); g.fill()
  g.font = '800 64px Heebo, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.lineWidth = 7; g.strokeStyle = 'rgba(20,24,70,0.85)'; g.strokeText(ch, 50, 56)
  g.fillStyle = '#ffd166'; g.fillText(ch, 50, 56)
}
const plate = (look: Look): Decal => (g) => {
  g.translate(0, 100); g.scale(1, -1)
  // a round campaign sticker: the logo when it has loaded, otherwise the campaign's first letter
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.arc(51, 54, 34, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(50, 50, 34, 0, Math.PI * 2); g.fill()
  g.strokeStyle = `rgb(${look.accent.join(',')})`; g.lineWidth = 4; g.beginPath(); g.arc(50, 50, 29, 0, Math.PI * 2); g.stroke()
  const img = look.logo
  if (img && img.complete && img.naturalWidth) { g.save(); g.beginPath(); g.arc(50, 50, 26, 0, Math.PI * 2); g.clip(); g.drawImage(img, 24, 24, 52, 52); g.restore() }
  else { g.fillStyle = `rgb(${dark(look.primary, 0.2).join(',')})`; g.font = '800 40px Heebo, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(look.initial, 50, 53) }
}

const none = () => {}
/** a lid that flies off fades out once it is clear of the box, so the reward card owns the space */
const away = (k: number) => 1 - Math.max(0, Math.min(1, (k - 0.55) / 0.4)) * 0.92

/** Builds one design. Every design has its own construction and opening, not only its own colour. */
export function buildDesign(d: BoxDesign, look: Look): DesignSpec {
  const m = new Mesh()
  switch (d) {
    case 'gift': {
      const body = look.primary, rib = C.gold, ribL = lite(rib, 0.15)
      m.box([0, -0.08, 0], 1.3, 0.96, 1.3, [body, body, dark(body, 0.3)], 0, 'paint', 0.07, { glowTop: [255, 226, 150] })
      for (const z of [-0.66, 0.66]) m.box([0, -0.08, z], 0.24, 0.92, 0.03, rib, 0, 'satin', 0.01, { tex: 'satin' })
      for (const x of [-0.66, 0.66]) m.box([x, -0.08, 0], 0.03, 0.92, 0.24, rib, 0, 'satin', 0.01, { tex: 'satin' })
      m.box([0, 0.5, 0], 1.44, 0.26, 1.44, [lite(body, 0.12), lite(body, 0.04), body], 1, 'paint', 0.06)
      m.box([0, 0.5, 0], 0.26, 0.28, 1.46, ribL, 1, 'satin', 0.02, { tex: 'satin' }); m.box([0, 0.5, 0], 1.46, 0.28, 0.26, ribL, 1, 'satin', 0.02, { tex: 'satin' })
      m.loop([0.03, 0.69, 0], 0.23, 0.19, 0.55, 0.3, ribL, 1); m.loop([-0.03, 0.69, 0], 0.23, 0.19, Math.PI - 0.55, -0.3, rib, 1)
      m.strip([0.06, 0.645, -0.04], [0.42, 0.645, -0.48], 0.15, Y, rib, 1, 'satin', true); m.strip([-0.06, 0.645, -0.04], [-0.36, 0.645, -0.52], 0.15, Y, ribL, 1, 'satin', true)
      m.box([0, 0.71, 0], 0.25, 0.18, 0.25, C.goldDeep, 1, 'satin', 0.06)
      return { mesh: m, parts: 2, ink: dark(mix(body, C.night, 0.5), 0.55), light: [255, 214, 120], bg: ['#3d1f55', '#120a1e'], colors: ['#ff5a6e', '#ffd166', '#4ac6ff', '#7ce0a5', '#ffffff', '#b38cff'],
        lid: [0.09, 0.74], mote: 'glint', moteColor: '#ffd98a', em: em(0, [0, -0.08, -0.675], 0.33),
        open: (k, t, P) => { P[1].t = [0.8 * k, 1.05 * k, 0.15 * k]; P[1].rz = -0.65 * k; P[1].rx = -0.4 * k; P[1].ry = 0.9 * k + Math.sin(t * 1.3) * 0.15 * k; P[1].alpha = away(k) },
        idle: (t, P) => { P[1].t[1] += Math.max(0, Math.sin(t * 2.6)) * 0.014; P[1].ry += Math.sin(t * 1.3) * 0.05 },
        burst: (x, y, s) => { s.emit(x, y, 90, 'confetti'); s.emit(x, y, 24, 'curl'); s.emit(x, y, 16, 'star') } }
    }
    case 'treasure': {
      m.box([0, -0.2, 0], 1.6, 0.8, 1.1, [C.woodDark, C.wood, C.woodDark], 0, 'wood', 0.05, { glowTop: [255, 214, 110], tex: 'wood' })
      for (const x of [-0.58, 0.58]) m.box([x, -0.2, 0], 0.16, 0.84, 1.14, C.iron, 0, 'iron', 0.03)
      m.box([0, -0.58, 0], 1.66, 0.1, 1.16, C.goldDeep, 0, 'metal', 0.03)
      for (const x of [-0.58, 0.58]) for (const y of [-0.42, 0.02]) m.box([x, y, -0.575], 0.06, 0.06, 0.03, C.gold, 0, 'metal', 0.02)
      m.box([0, 0.02, -0.57], 0.46, 0.48, 0.06, C.gold, 0, 'metal', 0.03)
      m.arch(-0.8, 0.8, 0.2, 0.55, 10, C.wood, 1, 'wood', 0, C.woodDark)
      for (const x of [-0.58, 0.58]) m.arch(x - 0.08, x + 0.08, 0.2, 0.58, 10, C.iron, 1, 'iron')
      m.box([0, 0.27, -0.585], 0.22, 0.16, 0.05, C.gold, 1, 'metal', 0.02)
      // a big carry handle on the lid
      for (const x of [-0.3, 0.3]) m.box([x, 0.8, 0], 0.1, 0.16, 0.14, C.iron, 1, 'iron', 0.03)
      m.box([0, 0.9, 0], 0.76, 0.1, 0.16, C.gold, 1, 'metal', 0.04)
      return { mesh: m, parts: 2, ink: [42, 20, 8], light: [255, 196, 90], bg: ['#3a240f', '#0c0704'], colors: ['#ffd166', '#f4b400', '#fff1b8', '#ffb347'],
        lid: [0.05, 0.8], mote: 'mote', moteColor: '#ffcf6a', em: em(0, [0, 0.02, -0.605], 0.27),
        open: (k, _t, P) => { P[1].pivot = [0, 0.2, 0.55]; P[1].rx = 1.9 * k },
        idle: (t, P) => { P[1].pivot = [0, 0.2, 0.55]; P[1].rx = 0.04 + Math.sin(t * 1.7) * 0.035 },
        burst: (x, y, s) => { s.emit(x, y - 10, 40, 'coin'); s.emit(x, y, 50, 'spark'); s.emit(x, y, 12, 'star') } }
    }
    case 'gold': {
      const n = 8
      m.prism([0, -0.16, 0], 0.8, 0.78, n, (i) => (i % 2 ? C.gold : lite(C.gold, 0.08)), C.goldDeep, 0, 'metal', { b: 0.06, glowTop: [255, 240, 190], tex: 'brushed', smooth: false })
      m.prism([0, -0.16, 0], 0.835, 0.1, n, () => C.goldDeep, C.goldDeep, 0, 'metal', { b: 0.03, smooth: false })
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4 + Math.PI / 8; m.gem([Math.cos(a) * 0.86, -0.16, Math.sin(a) * 0.86], 0.07, C.ruby, 0) }
      m.prism([0, 0.28, 0], 0.86, 0.1, n, () => lite(C.gold, 0.15), C.gold, 1, 'metal', { b: 0.03, smooth: false })
      m.cone([0, 0, 0], 0.84, 0.33, 0.78, n, (i) => (i % 2 ? lite(C.gold, 0.12) : C.gold), 1, 'metal')
      m.gem([0, 0.96, 0], 0.25, C.gem, 1)
      return { mesh: m, parts: 2, ink: [70, 40, 4], light: [255, 228, 150], bg: ['#3a300b', '#0b0902'], colors: ['#fff4c2', '#ffd166', '#ffe9a8', '#ffffff', '#7fe6f2'],
        lid: [0.07, 0.77], mote: 'glint', moteColor: '#fff1b8', em: em(0, [0, -0.22, -0.745], 0.25),
        open: (k, t, P) => { P[1].t = [-0.6 * k, 0.95 * k, 0.35 * k]; P[1].ry = 2.6 * k + t * 0.6 * k; P[1].rz = 0.35 * k; P[1].alpha = away(k) },
        idle: (t, P) => { P[1].ry += t * 0.35 },
        burst: (x, y, s) => { s.emit(x, y, 50, 'spark'); s.emit(x, y, 22, 'star'); s.emit(x, y, 26, 'mote', { speed: 4, color: '#ffe08a' }); s.emit(x, y, 12, 'glint', { speed: 5, color: '#fff4c2' }) } }
    }
    case 'parcel': {
      const k = C.kraft
      m.box([0, -0.12, 0], 1.7, 0.86, 1.3, [k, dark(k, 0.04), dark(k, 0.3)], 0, 'paper', 0.03, { glowTop: [255, 222, 160], tex: 'kraft', dec: { front: shipLabel } })
      m.box([0, 0.325, -0.33], 1.7, 0.03, 0.64, lite(k, 0.08), 1, 'paper', 0.012, { tex: 'kraft' })
      m.box([0, 0.325, 0.33], 1.7, 0.03, 0.64, lite(k, 0.04), 2, 'paper', 0.012, { tex: 'kraft' })
      // packing tape over the seam (split between the flaps), twine around and a small bow
      m.box([0, 0.343, -0.1], 1.72, 0.008, 0.2, C.tape, 1, 'satin', 0.003); m.box([0, 0.343, 0.1], 1.72, 0.008, 0.2, lite(C.tape, 0.05), 2, 'satin', 0.003)
      m.box([0.35, 0.35, -0.33], 0.05, 0.012, 0.64, C.twine, 1, 'paper', 0.004); m.box([0.35, 0.35, 0.33], 0.05, 0.012, 0.64, C.twine, 2, 'paper', 0.004)
      m.box([0.35, -0.12, -0.655], 0.05, 0.88, 0.012, C.twine, 0, 'paper', 0.004); m.box([0.86, -0.12, 0], 0.012, 0.88, 0.05, C.twine, 0, 'paper', 0.004)
      m.loop([0.37, 0.4, -0.02], 0.12, 0.07, 0.6, 0.2, C.twine, 1); m.loop([0.33, 0.4, -0.02], 0.12, 0.07, Math.PI - 0.6, -0.2, C.twine, 1)
      return { mesh: m, parts: 3, ink: [62, 38, 16], light: [255, 228, 170], bg: ['#34281a', '#0d0905'], colors: ['#e7c08a', '#fff1d6', '#c88e4f', '#ffd166', '#ffffff'],
        lid: [0.1, 0.72], mote: 'mote', moteColor: '#f1d9b0', em: em(0, [-0.36, -0.14, -0.655], 0.32),
        open: (q, _t, P) => { P[1].pivot = [0, 0.31, -0.65]; P[1].rx = -1.95 * Math.min(1, q * 1.25); P[2].pivot = [0, 0.31, 0.65]; P[2].rx = 1.95 * Math.max(0, Math.min(1, q * 1.25 - 0.18)) },
        idle: (t, P) => { P[1].pivot = [0, 0.31, -0.65]; P[1].rx = -Math.abs(Math.sin(t * 2.2)) * 0.05; P[2].pivot = [0, 0.31, 0.65]; P[2].rx = Math.abs(Math.sin(t * 2.2 + 1)) * 0.04 },
        burst: (x, y, s) => { s.emit(x, y, 46, 'paper'); s.emit(x, y, 22, 'star'); s.emit(x, y, 20, 'confetti') } }
    }
    case 'trophy': {
      m.prism([0, -0.5, 0], 0.96, 0.24, 24, () => C.night, lite(C.night, 0.15), 0, 'paint', { b: 0.05, rTop: 0.9 })
      m.prism([0, -0.33, 0], 0.88, 0.1, 24, () => C.gold, C.gold, 0, 'metal', { b: 0.025 })
      // a five-point star trophy on a short stem, inside the glass
      const st = Array.from({ length: 10 }, (_, i) => { const t = (i / 10) * Math.PI * 2 - Math.PI / 2; const r = i % 2 ? 0.15 : 0.36; return [Math.cos(t) * r, Math.sin(t) * r] as [number, number] })
      const z0 = -0.075, z1 = 0.075, cy = 0.08, cen: V = [0, cy, 0], P = (z: number) => st.map(([x, y]) => [x, -y + cy, z] as V)
      m.add(P(z0), C.gold, 2, 'metal', cen); m.add(P(z1).reverse(), C.goldDeep, 2, 'metal', cen)
      for (let i = 0; i < 10; i++) { const j = (i + 1) % 10; m.add([[st[i][0], -st[i][1] + cy, z0], [st[j][0], -st[j][1] + cy, z0], [st[j][0], -st[j][1] + cy, z1], [st[i][0], -st[i][1] + cy, z1]], i % 2 ? C.gold : C.goldDeep, 2, 'metal', cen) }
      m.prism([0, -0.2, 0], 0.05, 0.18, 8, () => C.goldDeep, C.goldDeep, 2, 'metal')
      m.prism([0, -0.27, 0], 0.16, 0.05, 12, () => C.gold, C.gold, 2, 'metal', { b: 0.015 })
      m.dome([0, -0.28, 0], 0.84, 6, 18, C.glass, 1)
      m.prism([0, 0.6, 0], 0.12, 0.12, 10, () => C.gold, C.gold, 1, 'metal', { b: 0.03 }); m.gem([0, 0.78, 0], 0.11, C.gem, 1)
      return { mesh: m, parts: 3, ink: [14, 16, 40], light: [190, 225, 255], bg: ['#15284a', '#050912'], colors: ['#bfe3ff', '#ffffff', '#ffd166', '#9ad0ff'],
        lid: [0.06, 0.8], mote: 'bubble', moteColor: '#d8efff', em: em(2, [0, 0.07, -0.08], 0.22),
        open: (k, t, P) => { P[1].t = [0, 1.4 * k, 0]; P[1].alpha = 1 - 0.8 * k; P[2].t = [0, 0.38 * k, 0]; P[2].ry = t * 1.6 * k; P[2].s = 1 + 0.35 * k },
        idle: (t, P) => { P[2].ry += t * 0.9 },
        burst: (x, y, s) => { s.emit(x, y, 30, 'star'); s.emit(x, y, 34, 'bubble'); s.emit(x, y, 20, 'glint', { color: '#dff2ff' }) } }
    }
    case 'hanukkah': {
      const b = C.royal, w = C.silver
      m.box([0, 0.1, 0], 0.96, 0.76, 0.96, [b, b, dark(b, 0.3)], 0, 'paint', 0.08, { glowTop: [255, 214, 140], dec: { front: letter('נ'), right: letter('ג'), back: letter('ה'), left: letter('ש') } })
      m.cone([0, 0, 0], 0.62, -0.28, -0.98, 4, (i) => (i % 2 ? lite(b, 0.12) : lite(b, 0.25)), 0, 'paint')
      m.box([0, 0.55, 0], 1.02, 0.16, 1.02, [w, dark(w, 0.06), w], 1, 'metal', 0.05)
      m.prism([0, 0.8, 0], 0.08, 0.34, 10, () => C.gold, C.gold, 1, 'metal', { b: 0.02 })
      m.prism([0, 0.99, 0], 0.13, 0.06, 12, () => C.gold, C.gold, 1, 'metal', { b: 0.02 })
      return { mesh: m, parts: 2, spin: 0.9, ink: [12, 18, 60], light: [255, 190, 100], bg: ['#1b2152', '#070818'], colors: ['#ffd166', '#ffffff', '#ffb347', '#8fb2ff'],
        lid: [0.08, 0.76], mote: 'ember', moteColor: '#ffc066', candles: true, em: em(1, [0, 1.17, 0], 0.17, 0.17, true),
        open: (k, _t, P) => { P[1].t = [0.5 * k, 0.9 * k, 0.2 * k]; P[1].ry = 1.8 * k; P[1].rz = -0.5 * k; P[1].alpha = away(k) },
        idle: none,
        burst: (x, y, s) => { s.emit(x, y, 40, 'ember', { speed: 6 }); s.emit(x, y, 26, 'confetti'); s.emit(x, y - 12, 12, 'coin') } }
    }
    case 'festive': {
      const stripe = (i: number) => (i % 3 === 0 ? C.mint : C.pink)
      m.prism([0, -0.12, 0], 0.8, 0.86, 24, stripe, C.cream, 0, 'paint', { b: 0.05, glowTop: [255, 220, 240] })
      m.prism([0, 0.37, 0], 0.87, 0.22, 24, () => mix(C.pink, C.cream, 0.6), mix(C.pink, C.cream, 0.45), 1, 'paint', { b: 0.05 })
      m.prism([0, 0.37, 0], 0.875, 0.07, 24, () => C.gold, C.gold, 1, 'satin')
      m.loop([0.03, 0.54, 0], 0.2, 0.16, 0.5, 0.4, C.red, 1); m.loop([-0.03, 0.54, 0], 0.2, 0.16, Math.PI - 0.5, -0.4, C.red, 1)
      m.box([0, 0.54, 0], 0.17, 0.14, 0.17, dark(C.red, 0.15), 1, 'satin', 0.05)
      return { mesh: m, parts: 2, ink: [60, 16, 52], light: [255, 196, 226], bg: ['#4a1840', '#0e0510'], colors: ['#ff6b9a', '#38c4a0', '#ffd166', '#7aa8ff', '#ffffff'],
        lid: [0.13, 0.66], mote: 'confetti', moteColor: '#ff9cc0', hop: true, em: em(0, [0, -0.1, -0.805], 0.34),
        open: (k, t, P) => { P[1].t = [-0.7 * k, 1.05 * k, 0.2 * k]; P[1].rz = 0.8 * k; P[1].ry = t * 1.4 * k; P[1].alpha = away(k) },
        idle: (t, P) => { P[1].rz += Math.sin(t * 3.1) * 0.02 },
        burst: (x, y, s) => { s.emit(x, y, 26, 'streamer'); s.emit(x, y, 80, 'confetti'); s.emit(x, y, 10, 'star') } }
    }
    case 'brand': {
      const p = look.primary, q = mix(look.secondary, look.primary, 0.45), a = look.accent
      m.box([0, 0, 0], 1.56, 0.66, 1.22, [p, dark(p, 0.08), dark(p, 0.35)], 0, 'paint', 0.07, { skip: ['front', 'back'], dec: { top: plate(look) } })
      for (const x of [-0.5, 0.5]) m.box([x, 0, 0], 0.12, 0.68, 1.24, a, 0, 'satin', 0.02, { skip: ['front', 'back'], tex: 'satin' })
      m.box([0, -0.02, 0], 1.4, 0.52, 1.14, [lite(q, 0.1), q, dark(q, 0.3)], 1, 'paint', 0.04, { skip: ['top'] })
      m.box([0, 0.05, 0], 1.3, 0.04, 1.04, [255, 236, 190], 1, 'glow', 0.005)
      return { mesh: m, parts: 2, ink: dark(mix(p, C.night, 0.5), 0.55), light: [255, 236, 200], bg: [`rgb(${mix(p, [12, 10, 24], 0.62).map(Math.round).join(',')})`, '#06060a'],
        colors: [`rgb(${p.join(',')})`, `rgb(${q.join(',')})`, '#ffffff', '#ffd166'],
        lid: [0.08, 0.76], mote: 'heart', moteColor: '#ffffff', zb: [-0.5, 0], em: { ...em(1, [0, -0.02, -0.575], 0.32, 0.28), late: true },
        open: (k, _t, P) => { P[1].t = [0, 0.04 * k, -1.0 * k] },
        idle: (t, P) => { P[1].t[2] -= Math.abs(Math.sin(t * 1.4)) * 0.04 },
        burst: (x, y, s) => { s.emit(x, y, 60, 'confetti'); s.emit(x, y, 22, 'heart', { color: '#ffffff', speed: 6 }); s.emit(x, y, 20, 'spark') } }
    }
  }
  return buildDesign('gift', look)
}
