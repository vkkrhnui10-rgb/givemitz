/**
 * GiveMitz box stage: a tiny, original Canvas 2D renderer (no library). Each design is built from real 3D geometry (boxes,
 * prisms, half-cylinders, domes, pyramids, ribbon loops), lit with a key light + rim light, depth-sorted and projected with
 * perspective. Lids/flaps/domes/drawers move on damped springs. Particles are a small pooled system in screen space.
 * All shapes, colours and motion are original to GiveMitz.
 */
import type { BoxDesign } from '../../api/boxes'

type V = [number, number, number]
type RGB = [number, number, number]
type Mat = 'paint' | 'metal' | 'glass' | 'paper' | 'glow'
interface Face { pts: V[]; c: RGB; part: number; mat: Mat; two?: boolean; label?: { text: string; color: string; img?: HTMLImageElement | null }; n?: V; ctr?: V }
interface Part { pivot: V; rx: number; ry: number; rz: number; t: V; s: number; alpha: number }

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const avg = (ps: V[]): V => mul(ps.reduce((s, p) => add(s, p), [0, 0, 0] as V), 1 / ps.length)
function rot(p: V, rx: number, ry: number, rz: number): V {
  let [x, y, z] = p
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c] }
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c] }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c] }
  return [x, y, z]
}
export const hex = (h: string, f: RGB = [120, 120, 120]): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h.trim()); if (!m) return f; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

// ---------- geometry builders (faces get outward normals from the primitive's centre, so winding never matters) ----------
class Mesh {
  faces: Face[] = []
  add(pts: V[], c: RGB, part: number, mat: Mat, center: V | null, extra: Partial<Face> = {}) {
    const f: Face = { pts, c, part, mat, ...extra }
    if (center) {
      let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))
      if (dot(n, sub(avg(pts), center)) < 0) n = mul(n, -1)
      f.n = n
    }
    this.faces.push(f)
  }
  /** cuboid; colours per face optional: [top, sides, bottom]. Quads are listed TL,TR,BR,BL as seen from outside. */
  box(c: V, w: number, h: number, d: number, col: RGB | RGB[], part = 0, mat: Mat = 'paint', opts: { skip?: string[]; labels?: Record<string, Face['label']>; glowTop?: RGB } = {}) {
    const [x, y, z] = c, a = w / 2, b = h / 2, e = d / 2
    const cols = Array.isArray(col[0]) ? (col as RGB[]) : [col as RGB, col as RGB, col as RGB]
    const F: Record<string, V[]> = {
      top: [[x - a, y + b, z + e], [x + a, y + b, z + e], [x + a, y + b, z - e], [x - a, y + b, z - e]],
      bottom: [[x - a, y - b, z - e], [x + a, y - b, z - e], [x + a, y - b, z + e], [x - a, y - b, z + e]],
      front: [[x - a, y + b, z - e], [x + a, y + b, z - e], [x + a, y - b, z - e], [x - a, y - b, z - e]],
      back: [[x + a, y + b, z + e], [x - a, y + b, z + e], [x - a, y - b, z + e], [x + a, y - b, z + e]],
      right: [[x + a, y + b, z - e], [x + a, y + b, z + e], [x + a, y - b, z + e], [x + a, y - b, z - e]],
      left: [[x - a, y + b, z + e], [x - a, y + b, z - e], [x - a, y - b, z - e], [x - a, y - b, z + e]],
    }
    for (const k of Object.keys(F)) if (!opts.skip?.includes(k)) this.add(F[k], k === 'top' ? opts.glowTop ?? cols[0] : k === 'bottom' ? cols[2] : cols[1], part, k === 'top' && opts.glowTop ? 'glow' : mat, c, { label: opts.labels?.[k], two: !!opts.skip?.length })
  }
  /** n-sided prism (cylinder); per-side colour function for stripes */
  prism(c: V, r: number, h: number, n: number, col: (i: number) => RGB, cap: RGB, part = 0, mat: Mat = 'paint', rTop = r, caps = true, glowTop?: RGB) {
    const ring = (y: number, rr: number) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2 + Math.PI / n; return [c[0] + Math.cos(t) * rr, y, c[2] + Math.sin(t) * rr] as V })
    const lo = ring(c[1] - h / 2, r), hi = ring(c[1] + h / 2, rTop)
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.add([hi[i], hi[j], lo[j], lo[i]], col(i), part, mat, c) }
    if (caps) { this.add([...hi].reverse(), glowTop ?? cap, part, glowTop ? 'glow' : mat, c); this.add(lo, mix(cap, [0, 0, 0], 0.3), part, mat, c) }
  }
  /** pyramid / cone from a ring at y0 to an apex */
  cone(c: V, r: number, y0: number, apexY: number, n: number, col: (i: number) => RGB, part = 0, mat: Mat = 'paint') {
    const ring = Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2 + Math.PI / n; return [c[0] + Math.cos(t) * r, y0, c[2] + Math.sin(t) * r] as V })
    const apex: V = [c[0], apexY, c[2]], cen: V = [c[0], (y0 + apexY) / 2, c[2]]
    for (let i = 0; i < n; i++) this.add([ring[i], ring[(i + 1) % n], apex], col(i), part, mat, cen)
    this.add(ring, col(0), part, mat, cen)
  }
  /** half cylinder along x (chest lid), sitting on y0, spanning z in [-r, r] */
  arch(x0: number, x1: number, y0: number, r: number, n: number, col: RGB, part: number, mat: Mat = 'paint', zc = 0) {
    const pts = Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * Math.PI; return [Math.sin(t) * r + y0, Math.cos(t) * r + zc] as [number, number] })
    const cen: V = [(x0 + x1) / 2, y0 + r * 0.42, zc]
    for (let i = 0; i < n; i++) this.add([[x0, pts[i][0], pts[i][1]], [x1, pts[i][0], pts[i][1]], [x1, pts[i + 1][0], pts[i + 1][1]], [x0, pts[i + 1][0], pts[i + 1][1]]], col, part, mat, cen)
    this.add([[x0, y0, zc - r], [x1, y0, zc - r], [x1, y0, zc + r], [x0, y0, zc + r]], mix(col, [120, 20, 40], 0.55), part, 'paint', [cen[0], y0 + r, zc])
    this.add(pts.map(([y, z]) => [x0, y, z] as V), mix(col, [0, 0, 0], 0.1), part, mat, cen)
    this.add(pts.map(([y, z]) => [x1, y, z] as V), mix(col, [0, 0, 0], 0.1), part, mat, cen)
  }
  /** hemisphere dome (glass) */
  dome(c: V, r: number, lat: number, lon: number, col: RGB, part: number) {
    const p = (i: number, j: number): V => { const a = (i / lat) * Math.PI / 2, b = (j / lon) * Math.PI * 2; return [c[0] + Math.cos(a) * Math.cos(b) * r, c[1] + Math.sin(a) * r, c[2] + Math.cos(a) * Math.sin(b) * r] }
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) this.add(i === lat - 1 ? [p(i, j), p(i, j + 1), p(i + 1, j)] : [p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j)], col, part, 'glass', c)
  }
  /** a ribbon loop (bow): a circle of quads in a tilted plane, two-sided */
  loop(c: V, r: number, width: number, tiltZ: number, col: RGB, part: number) {
    const seg = 10, pts: V[] = []
    for (let i = 0; i <= seg; i++) { const t = (i / seg) * Math.PI * 2; pts.push(rot([Math.cos(t) * r * 1.25 + r * 1.25, Math.sin(t) * r * 0.85, 0], 0, 0, tiltZ)) }
    for (let i = 0; i < seg; i++) {
      const a = add(c, pts[i]), b = add(c, pts[i + 1])
      this.add([add(a, [0, 0, -width / 2]), add(b, [0, 0, -width / 2]), add(b, [0, 0, width / 2]), add(a, [0, 0, width / 2])], col, part, 'paint', null, { two: true, n: norm(cross(sub(b, a), [0, 0, 1])) })
    }
  }
  octa(c: V, r: number, col: RGB, part: number) {
    const v: V[] = [[r, 0, 0], [-r, 0, 0], [0, r * 1.3, 0], [0, -r * 1.3, 0], [0, 0, r], [0, 0, -r]].map((p) => add(c, p as V))
    for (const [a, b, d] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]]) this.add([v[a], v[b], v[d]], col, part, 'metal', c)
  }
}

export interface Look { primary: RGB; secondary: RGB; accent: RGB; initial: string; logo: HTMLImageElement | null }
export interface DesignSpec { mesh: Mesh; parts: number; spin?: number; open: (k: number, t: number, P: Part[]) => void; burst: (cx: number, cy: number, s: Stage) => void; colors: string[]; ray: string; bg: [string, string] }

const C = { gold: [244, 186, 52] as RGB, goldDeep: [196, 134, 24] as RGB, wood: [138, 84, 46] as RGB, woodDark: [96, 56, 30] as RGB, iron: [88, 92, 104] as RGB, red: [232, 72, 86] as RGB, cream: [250, 238, 214] as RGB, kraft: [205, 160, 108] as RGB, twine: [240, 232, 214] as RGB, navy: [40, 64, 150] as RGB, sky: [74, 140, 236] as RGB, silver: [214, 220, 232] as RGB, glass: [210, 232, 255] as RGB, ink: [36, 34, 52] as RGB, mint: [56, 196, 160] as RGB, pink: [246, 120, 170] as RGB }

/** Builds the 8 designs. Every design has its own construction and its own opening, not only its own colour. */
export function buildDesign(d: BoxDesign, look: Look): DesignSpec {
  const m = new Mesh()
  switch (d) {
    case 'gift': {
      const body = look.primary, rib = C.gold
      m.box([0, -0.05, 0], 1.3, 0.95, 1.3, [body, body, mix(body, [0, 0, 0], 0.3)], 0, 'paint', { glowTop: [255, 226, 150] })
      m.box([0, -0.05, -0.66], 0.22, 0.96, 0.02, rib, 0, 'metal'); m.box([0, -0.05, 0.66], 0.22, 0.96, 0.02, rib, 0, 'metal')
      m.box([0.66, -0.05, 0], 0.02, 0.96, 0.22, rib, 0, 'metal'); m.box([-0.66, -0.05, 0], 0.02, 0.96, 0.22, rib, 0, 'metal')
      m.box([0, 0.55, 0], 1.42, 0.26, 1.42, [mix(body, [255, 255, 255], 0.12), mix(body, [255, 255, 255], 0.05), body], 1)
      m.box([0, 0.55, 0], 0.24, 0.28, 1.44, rib, 1, 'metal'); m.box([0, 0.55, 0], 1.44, 0.28, 0.24, rib, 1, 'metal')
      m.loop([0.02, 0.72, 0], 0.17, 0.14, 0.5, mix(rib, [255, 255, 255], 0.1), 1); m.loop([-0.02, 0.72, 0], 0.17, 0.14, Math.PI - 0.5, rib, 1)
      m.box([0, 0.74, 0], 0.16, 0.12, 0.16, C.goldDeep, 1, 'metal')
      return { mesh: m, parts: 2, colors: ['#ff5a6e', '#ffd166', '#4ac6ff', '#7ce0a5', '#ffffff', '#b38cff'], ray: 'rgba(255,214,120,', bg: ['#3a1c4a', '#120a1e'],
        open: (k, t, P) => { P[1].t = [0.75 * k, 0.95 * k, 0.1 * k]; P[1].rz = -0.6 * k; P[1].rx = -0.35 * k; P[1].ry = 0.9 * k + Math.sin(t * 1.3) * 0.15 * k },
        burst: (x, y, s) => { s.emit(x, y, 90, 'confetti'); s.emit(x, y, 26, 'curl') } }
    }
    case 'treasure': {
      m.box([0, -0.2, 0], 1.6, 0.8, 1.1, [C.woodDark, C.wood, C.woodDark], 0, 'paint', { glowTop: [255, 214, 110] })
      for (const x of [-0.62, 0.62]) { m.box([x, -0.2, 0], 0.12, 0.84, 1.14, C.gold, 0, 'metal') }
      m.box([0, -0.2, 0], 1.64, 0.1, 1.14, C.goldDeep, 0, 'metal')
      m.box([0, 0.05, -0.57], 0.26, 0.3, 0.05, C.gold, 0, 'metal')
      m.arch(-0.8, 0.8, 0.2, 0.55, 8, C.wood, 1)
      for (const x of [-0.62, 0.62]) m.arch(x - 0.06, x + 0.06, 0.2, 0.58, 8, C.gold, 1, 'metal')
      m.box([0, 0.33, -0.58], 0.18, 0.22, 0.05, C.goldDeep, 1, 'metal')
      return { mesh: m, parts: 2, colors: ['#ffd166', '#f4b400', '#fff1b8', '#ffb347'], ray: 'rgba(255,200,80,', bg: ['#2c1a0e', '#0c0704'],
        open: (k, _t, P) => { P[1].pivot = [0, 0.2, 0.55]; P[1].rx = 1.85 * k },
        burst: (x, y, s) => { s.emit(x, y - 10, 40, 'coin'); s.emit(x, y, 60, 'spark') } }
    }
    case 'gold': {
      const n = 8
      m.prism([0, -0.15, 0], 0.82, 0.8, n, (i) => (i % 2 ? C.gold : C.goldDeep), C.goldDeep, 0, 'metal', 0.82, true, [255, 240, 190])
      m.prism([0, 0.28, 0], 0.88, 0.1, n, () => mix(C.gold, [255, 255, 255], 0.2), C.gold, 1, 'metal')
      m.cone([0, 0, 0], 0.86, 0.33, 0.85, n, (i) => (i % 2 ? mix(C.gold, [255, 255, 255], 0.15) : C.gold), 1, 'metal')
      m.octa([0, 1.0, 0], 0.13, [120, 220, 255], 1)
      return { mesh: m, parts: 2, colors: ['#fff4c2', '#ffd166', '#ffe9a8', '#ffffff'], ray: 'rgba(255,230,150,', bg: ['#2a2208', '#0b0902'],
        open: (k, t, P) => { P[1].t = [-0.55 * k, 0.85 * k, 0.35 * k]; P[1].ry = 2.6 * k + t * 0.6 * k; P[1].rz = 0.35 * k },
        burst: (x, y, s) => { s.emit(x, y, 70, 'spark'); s.emit(x, y, 18, 'star') } }
    }
    case 'parcel': {
      const k = C.kraft
      m.box([0, -0.12, 0], 1.7, 0.86, 1.3, [k, mix(k, [0, 0, 0], 0.06), mix(k, [0, 0, 0], 0.3)], 0, 'paper', { skip: ['top'] })
      // four top flaps, hinged on the top edges
      m.box([0, 0.31, -0.33], 1.7, 0.02, 0.64, mix(k, [255, 255, 255], 0.08), 1, 'paper')
      m.box([0, 0.31, 0.33], 1.7, 0.02, 0.64, mix(k, [255, 255, 255], 0.04), 2, 'paper')
      m.box([0, 0.322, -0.33], 0.08, 0.02, 0.64, C.twine, 1, 'paper'); m.box([0, 0.322, 0.33], 0.08, 0.02, 0.64, C.twine, 2, 'paper')
      m.box([0, -0.12, -0.655], 0.08, 0.88, 0.01, C.twine, 0, 'paper'); m.box([0.855, -0.12, 0], 0.01, 0.88, 0.08, C.twine, 0, 'paper')
      m.box([0, -0.5, 0], 1.6, 0.02, 1.2, [255, 222, 160], 0, 'glow')
      return { mesh: m, parts: 3, colors: ['#e7c08a', '#fff1d6', '#c88e4f', '#ffd166', '#ffffff'], ray: 'rgba(255,236,190,', bg: ['#2b2014', '#0d0905'],
        open: (q, _t, P) => { P[1].pivot = [0, 0.31, -0.65]; P[1].rx = -1.9 * Math.min(1, q * 1.25); P[2].pivot = [0, 0.31, 0.65]; P[2].rx = 1.9 * Math.max(0, Math.min(1, q * 1.25 - 0.18)) },
        burst: (x, y, s) => { s.emit(x, y, 50, 'paper'); s.emit(x, y, 26, 'star') } }
    }
    case 'trophy': {
      m.prism([0, -0.48, 0], 0.95, 0.26, 10, () => C.ink, mix(C.ink, [255, 255, 255], 0.1), 0, 'paint')
      m.prism([0, -0.3, 0], 0.86, 0.1, 10, () => C.gold, C.gold, 0, 'metal')
      // a five-point star trophy inside (two stacked prisms make a faceted star body)
      const star = (r1: number, r2: number) => Array.from({ length: 10 }, (_, i) => { const t = (i / 10) * Math.PI * 2 - Math.PI / 2; const r = i % 2 ? r2 : r1; return [Math.cos(t) * r, Math.sin(t) * r] as [number, number] })
      const st = star(0.34, 0.15), z0 = -0.06, z1 = 0.06, cy = 0.05
      const pf = (z: number) => st.map(([x, y]) => [x, y + cy, z] as V)
      const cen: V = [0, cy, 0]
      m.add(pf(z0), C.gold, 2, 'metal', cen); m.add(pf(z1).reverse(), C.goldDeep, 2, 'metal', cen)
      for (let i = 0; i < st.length; i++) { const j = (i + 1) % st.length; m.add([[st[i][0], st[i][1] + cy, z0], [st[j][0], st[j][1] + cy, z0], [st[j][0], st[j][1] + cy, z1], [st[i][0], st[i][1] + cy, z1]], i % 2 ? C.gold : C.goldDeep, 2, 'metal', cen) }
      m.box([0, -0.2, 0], 0.08, 0.16, 0.08, C.goldDeep, 2, 'metal')
      m.dome([0, -0.25, 0], 0.82, 5, 14, C.glass, 1)
      m.prism([0, 0.6, 0], 0.07, 0.1, 8, () => C.silver, C.silver, 1, 'metal')
      return { mesh: m, parts: 3, colors: ['#bfe3ff', '#ffffff', '#ffd166', '#9ad0ff'], ray: 'rgba(190,225,255,', bg: ['#0f1b33', '#050912'],
        open: (k, t, P) => { P[1].t = [0, 1.3 * k, 0]; P[1].alpha = 1 - 0.75 * k; P[2].t = [0, 0.35 * k, 0]; P[2].ry = t * 1.6 * k; P[2].s = 1 + 0.35 * k },
        burst: (x, y, s) => { s.emit(x, y, 40, 'star'); s.emit(x, y, 40, 'bubble') } }
    }
    case 'hanukkah': {
      const b = C.navy, w = C.silver
      const letters = { front: 'נ', right: 'ג', back: 'ה', left: 'ש' }
      const lab = Object.fromEntries(Object.entries(letters).map(([k, v]) => [k, { text: v, color: '#ffd166' }]))
      m.box([0, 0.12, 0], 0.95, 0.75, 0.95, [b, b, b], 0, 'paint', { labels: lab, glowTop: [200, 220, 255] })
      m.cone([0, 0, 0], 0.67, -0.26, -1.02, 4, (i) => (i % 2 ? mix(b, [255, 255, 255], 0.25) : mix(b, [255, 255, 255], 0.4)), 0, 'paint')
      m.box([0, 0.57, 0], 1.0, 0.16, 1.0, [w, mix(w, [0, 0, 0], 0.08), w], 1, 'metal')
      m.prism([0, 0.79, 0], 0.07, 0.34, 8, () => C.gold, C.gold, 1, 'metal')
      return { mesh: m, parts: 2, spin: 0.9, colors: ['#4a8cec', '#ffffff', '#ffd166', '#c7d7ff'], ray: 'rgba(160,200,255,', bg: ['#0f1a3d', '#050a1c'],
        open: (k, _t, P) => { P[1].t = [0.45 * k, 0.8 * k, 0.2 * k]; P[1].ry = 1.8 * k; P[1].rz = -0.45 * k },
        burst: (x, y, s) => { s.emit(x, y, 50, 'confetti'); s.emit(x, y, 30, 'flame'); s.emit(x, y - 12, 16, 'coin') } }
    }
    case 'festive': {
      const stripe = (i: number) => (i % 2 ? C.mint : C.pink)
      m.prism([0, -0.12, 0], 0.8, 0.86, 16, stripe, C.cream, 0, 'paint', 0.8, true, [255, 220, 240])
      m.prism([0, 0.37, 0], 0.86, 0.2, 16, (i) => (i % 2 ? C.gold : C.cream), C.cream, 1, 'paint')
      m.prism([0, 0.52, 0], 0.12, 0.12, 8, () => C.red, C.red, 1, 'paint')
      return { mesh: m, parts: 2, colors: ['#ff6b9a', '#38c4a0', '#ffd166', '#7aa8ff', '#ffffff'], ray: 'rgba(255,190,220,', bg: ['#2c0f2a', '#0e0510'],
        open: (k, t, P) => { P[1].t = [-0.75 * k, 0.85 * k, 0.2 * k]; P[1].rz = 0.75 * k; P[1].ry = t * 1.4 * k },
        burst: (x, y, s) => { s.emit(x, y, 30, 'streamer'); s.emit(x, y, 80, 'confetti') } }
    }
    case 'brand': {
      const p = look.primary, q = look.secondary
      // a sleeve (4 sides) and a drawer that slides toward the viewer
      m.box([0, 0, 0], 1.5, 0.62, 1.2, [p, mix(p, [0, 0, 0], 0.12), mix(p, [0, 0, 0], 0.35)], 0, 'paint',
        { skip: ['front', 'back'], labels: { top: { text: look.initial, color: '#ffffff', img: look.logo } } })
      m.box([0, -0.02, 0], 1.38, 0.5, 1.12, [mix(q, [255, 255, 255], 0.2), q, mix(q, [0, 0, 0], 0.3)], 1, 'paint', { skip: ['top'] })
      m.box([0, -0.02, -0.565], 0.36, 0.08, 0.04, mix(q, [0, 0, 0], 0.3), 1, 'paint')
      m.box([0, 0.08, 0], 0.5, 0.18, 0.5, C.gold, 2, 'glow')
      return { mesh: m, parts: 3, colors: [`rgb(${p.join(',')})`, `rgb(${q.join(',')})`, '#ffffff', '#ffd166'], ray: 'rgba(255,240,200,', bg: [`rgb(${mix(p, [0, 0, 0], 0.55).join(',')})`, '#06060a'],
        open: (k, _t, P) => { P[1].t = [0, 0, -1.05 * k]; P[2].t = [0, 0.45 * k, -1.05 * k]; P[2].alpha = k; P[2].ry = k * 0.8 },
        burst: (x, y, s) => { s.emit(x, y, 80, 'confetti'); s.emit(x, y, 30, 'spark') } }
    }
  }
  return buildDesign('gift', look)
}

// ---------- particles ----------
type PKind = 'confetti' | 'curl' | 'coin' | 'spark' | 'star' | 'paper' | 'bubble' | 'flame' | 'streamer'
interface Pt { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: PKind; r: number; vr: number }

export interface StageState { mode: 'idle' | 'charge' | 'open' | 'done'; charge: number }

/** One stage per canvas. `frame(now)` draws everything; the caller drives the clock (and can stop it for reduced motion). */
export class Stage {
  ctx: CanvasRenderingContext2D
  spec: DesignSpec
  parts: Part[]
  pts: Pt[] = []
  w = 0; h = 0; dpr = 1
  st: StageState = { mode: 'idle', charge: 0 }
  k = 0; kv = 0 // lid spring (0 closed, 1 open)
  flash = 0; rays = 0; t0 = 0; shake = 0; squash = 0; yaw = -0.62; lift = 0
  compact: boolean
  canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement, design: BoxDesign, look: Look, opts: { compact?: boolean } = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.spec = buildDesign(design, look)
    this.parts = Array.from({ length: this.spec.parts }, () => ({ pivot: [0, 0, 0] as V, rx: 0, ry: 0, rz: 0, t: [0, 0, 0] as V, s: 1, alpha: 1 }))
    this.compact = !!opts.compact
    this.resize()
  }
  resize() {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height)
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr)
  }
  emit(x: number, y: number, n: number, kind: PKind) {
    const cols = this.spec.colors, cap = this.compact ? 0.35 : 1
    for (let i = 0; i < Math.round(n * cap); i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * (kind === 'bubble' || kind === 'flame' ? 1.2 : 2.6), sp = (kind === 'coin' ? 6 : kind === 'spark' ? 9 : 7) * (0.45 + Math.random())
      this.pts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'streamer' ? 3 : 0), life: 0, max: 70 + Math.random() * 70, size: (kind === 'coin' ? 9 : kind === 'streamer' ? 5 : 4) + Math.random() * 4,
        color: kind === 'coin' ? '#ffcc3a' : kind === 'flame' ? (Math.random() < 0.5 ? '#ffb347' : '#ffe08a') : cols[i % cols.length], kind, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4 })
    }
  }
  /** Shading of a face colour by its (view-space) normal. */
  private shade(f: Face, n: V, view: V): string {
    const L = norm([-0.45, 0.85, -0.55]), rim = norm([0.8, 0.2, 0.6])
    let d = dot(n, L); if (f.two) d = Math.abs(d)
    const diff = Math.max(0, d), back = Math.max(0, dot(n, rim)) * 0.25, fill = Math.max(0, -dot(n, norm(view))) * 0.28
    let c = mul(f.c as unknown as V, 0.34 + 0.7 * diff + back + fill) as unknown as RGB
    if (f.mat === 'metal' || f.mat === 'glass') {
      const r = sub(mul(n, 2 * dot(n, L)), L), sp = Math.pow(Math.max(0, -dot(norm(r), norm(view))), f.mat === 'metal' ? 14 : 30)
      c = mix(c, [255, 250, 235], Math.min(0.85, sp * 1.1))
    }
    if (f.mat === 'paper') c = mix(c, f.c, 0.25)
    if (f.mat === 'glow') c = mix(f.c, [255, 255, 230], 0.5)
    return `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')})`
  }
  /** Draw one frame. `dt` in 60 fps units. */
  frame(time: number, dt = 1) {
    const { ctx, w, h, dpr } = this
    if (!this.t0) this.t0 = time
    const t = (time - this.t0) / 1000
    // springs: lid opens after the burst; idle float; charge shake
    const target = this.st.mode === 'open' || this.st.mode === 'done' ? 1 : 0
    const stiff = 0.075, damp = 0.78
    this.kv = (this.kv + (target - this.k) * stiff * dt) * Math.pow(damp, dt)
    this.k += this.kv * dt
    if (this.st.mode === 'done' && Math.abs(target - this.k) < 0.002) { this.k = 1; this.kv = 0 }
    const k = Math.max(-0.05, this.k)
    this.flash *= Math.pow(0.88, dt)
    this.rays += ((this.st.mode === 'open' || this.st.mode === 'done' ? 1 : 0) - this.rays) * 0.05 * dt
    const charging = this.st.mode === 'charge'
    const amp = charging ? 0.05 + 0.1 * this.st.charge : 0
    this.shake = charging ? Math.sin(t * (28 + 22 * this.st.charge)) * amp : this.shake * 0.85
    this.squash += ((charging ? 0.06 * this.st.charge : 0) - this.squash) * 0.2 * dt
    if (this.spec.spin && this.st.mode !== 'done') this.yaw += this.spec.spin * (this.st.mode === 'charge' ? 6 : this.st.mode === 'open' ? 2 : 1) * 0.016 * dt
    else this.yaw += ((this.st.mode === 'idle' ? -0.62 + Math.sin(t * 0.7) * 0.22 : -0.5) - this.yaw) * 0.04 * dt
    const float = this.st.mode === 'idle' ? Math.sin(t * 1.6) * 0.05 : 0
    this.lift += ((this.st.mode === 'open' || this.st.mode === 'done' ? -0.25 : 0) - this.lift) * 0.05 * dt
    for (const p of this.parts) { p.pivot = [0, 0, 0]; p.rx = p.ry = p.rz = 0; p.t = [0, 0, 0]; p.s = 1; p.alpha = 1 }
    this.spec.open(k, t, this.parts)

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const cx = w / 2, cy = h * (this.compact ? 0.56 : 0.52), scale = Math.min(w, h) * (this.compact ? 0.52 : 0.4) * (1 - 0.14 * Math.max(0, Math.min(1, k)))
    // light rays behind
    if (this.rays > 0.01) {
      ctx.save(); ctx.translate(cx, cy - scale * 0.25); ctx.rotate(t * 0.25); ctx.globalCompositeOperation = 'lighter'
      const R = Math.max(w, h)
      for (let i = 0; i < 12; i++) { ctx.rotate((Math.PI * 2) / 12); const g = ctx.createLinearGradient(0, 0, R, 0); g.addColorStop(0, this.spec.ray + (0.35 * this.rays) + ')'); g.addColorStop(1, this.spec.ray + '0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R, -R * 0.09); ctx.lineTo(R, R * 0.09); ctx.closePath(); ctx.fill() }
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, scale * 1.3); glow.addColorStop(0, this.spec.ray + (0.55 * this.rays) + ')'); glow.addColorStop(1, this.spec.ray + '0)'); ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, scale * 1.3, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }
    // ground shadow (shrinks while the box floats)
    const sh = ctx.createRadialGradient(cx, cy + scale * 0.72, 1, cx, cy + scale * 0.72, scale * 0.95)
    sh.addColorStop(0, `rgba(0,0,0,${0.38 - float * 1.5})`); sh.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = sh; ctx.save(); ctx.translate(cx, cy + scale * 0.72); ctx.scale(1, 0.28); ctx.beginPath(); ctx.arc(0, 0, scale * 0.95, 0, Math.PI * 2); ctx.fill(); ctx.restore()

    // transform + project
    const D = 4.2, f = scale * 3.3, pitch = -0.42
    const sx = 1 + this.squash * 0.6, sy = 1 - this.squash
    const tf = (p: V, part: Part): V => {
      let q = add(rot(sub(p, part.pivot), part.rx, part.ry, part.rz), part.pivot)
      if (part.s !== 1) q = mul(q, part.s)
      q = add(q, part.t)
      q = [q[0] * sx, (q[1] + 0.5) * sy - 0.5 + float + this.lift, q[2] * sx]
      return rot(rot(rot(q, 0, 0, this.shake), 0, this.yaw, 0), pitch, 0, 0)
    }
    type Drawn = { f: Face; p: V[]; z: number; n: V; a: number }
    const list: Drawn[] = []
    for (const face of this.spec.mesh.faces) {
      const part = this.parts[face.part]
      if (part.alpha <= 0.02) continue
      const p = face.pts.map((v) => tf(v, part))
      const n = face.n ? norm(sub(tf(add(face.pts[0], face.n), { ...part, t: [0, 0, 0] }), tf(face.pts[0], { ...part, t: [0, 0, 0] }))) : norm(cross(sub(p[1], p[0]), sub(p[2], p[0])))
      const c = avg(p), view = [c[0], c[1], c[2] + D] as V
      if (!face.two && face.mat !== 'glass' && dot(n, view) >= 0) continue
      list.push({ f: face, p, z: c[2], n, a: part.alpha })
    }
    list.sort((a, b) => b.z - a.z)
    const proj = (v: V): [number, number] => { const z = v[2] + D; return [cx + (v[0] * f) / z, cy - (v[1] * f) / z] }
    for (const d of list) {
      const P = d.p.map(proj)
      ctx.globalAlpha = d.f.mat === 'glass' ? 0.22 * d.a : d.a
      ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]); ctx.closePath()
      const view = [avg(d.p)[0], avg(d.p)[1], avg(d.p)[2] + D] as V
      ctx.fillStyle = this.shade(d.f, d.n, view); ctx.fill()
      if (d.f.mat === 'glass') { ctx.globalAlpha = 0.35 * d.a; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.6; ctx.stroke() }
      else { ctx.globalAlpha = 0.18 * d.a; ctx.strokeStyle = '#000'; ctx.lineWidth = 0.5; ctx.stroke() }
      if (d.f.label && P.length === 4) {
        const [p0, p1, , p3] = P
        ctx.save(); ctx.globalAlpha = d.a
        ctx.setTransform(dpr * (p1[0] - p0[0]) / 100, dpr * (p1[1] - p0[1]) / 100, dpr * (p3[0] - p0[0]) / 100, dpr * (p3[1] - p0[1]) / 100, dpr * p0[0], dpr * p0[1])
        if (d.f.label.img && d.f.label.img.complete && d.f.label.img.naturalWidth) ctx.drawImage(d.f.label.img, 20, 20, 60, 60)
        else { ctx.fillStyle = d.f.label.color; ctx.font = '700 62px Heebo, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.f.label.text, 50, 54) }
        ctx.restore()
      }
    }
    ctx.globalAlpha = 1
    // particles (additive for sparks/stars)
    const g = 0.22
    for (let i = this.pts.length - 1; i >= 0; i--) {
      const p = this.pts[i]
      p.life += dt
      if (p.life > p.max) { this.pts.splice(i, 1); continue }
      const drag = p.kind === 'confetti' || p.kind === 'paper' || p.kind === 'curl' || p.kind === 'streamer' ? 0.965 : 0.985
      p.vx *= Math.pow(drag, dt); p.vy = p.vy * Math.pow(drag, dt) + (p.kind === 'bubble' || p.kind === 'flame' ? -0.05 : g) * dt
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt
      const a = 1 - p.life / p.max
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = Math.min(1, a * 1.6)
      switch (p.kind) {
        case 'confetti': case 'paper': ctx.fillStyle = p.color; ctx.scale(1, Math.cos(p.r * 2)); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); break
        case 'streamer': ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.beginPath(); for (let s = 0; s < 6; s++) ctx.lineTo(s * 5, Math.sin(s + p.life * 0.3) * 6); ctx.stroke(); break
        case 'curl': ctx.strokeStyle = p.color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 1.4); ctx.stroke(); break
        case 'coin': { ctx.scale(Math.cos(p.r), 1); const cg = ctx.createLinearGradient(-p.size, -p.size, p.size, p.size); cg.addColorStop(0, '#fff2b0'); cg.addColorStop(0.5, '#ffc83a'); cg.addColorStop(1, '#c78a10'); ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#a86f08'; ctx.lineWidth = 1; ctx.stroke(); break }
        case 'spark': case 'flame': { ctx.globalCompositeOperation = 'lighter'; const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 2); sg.addColorStop(0, p.color); sg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, p.size * 2, 0, Math.PI * 2); ctx.fill(); break }
        case 'star': { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = p.color; ctx.beginPath(); for (let s = 0; s < 8; s++) { const rr = s % 2 ? p.size * 0.35 : p.size * 1.3; ctx.lineTo(Math.cos((s / 8) * Math.PI * 2) * rr, Math.sin((s / 8) * Math.PI * 2) * rr) } ctx.fill(); break }
        case 'bubble': ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.stroke(); break
      }
      ctx.restore()
    }
    // seam glow while charging, white flash at the burst
    if (charging) { ctx.globalCompositeOperation = 'lighter'; const sg = ctx.createRadialGradient(cx, cy - scale * 0.2, 0, cx, cy - scale * 0.2, scale * (0.6 + this.st.charge * 0.6)); sg.addColorStop(0, this.spec.ray + (0.25 + 0.35 * this.st.charge) + ')'); sg.addColorStop(1, this.spec.ray + '0)'); ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over'; if (Math.random() < 0.25 + this.st.charge * 0.5) this.emit(cx + (Math.random() - 0.5) * scale, cy - scale * 0.3, 1, 'spark') }
    if (this.flash > 0.01) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = `rgba(255,255,255,${this.flash})`; ctx.fillRect(0, 0, w, h) }
    ctx.globalCompositeOperation = 'source-over'
  }
  /** The moment the box bursts open: flash, design particles, lid spring released. */
  burst() {
    this.st.mode = 'open'; this.flash = 0.85; this.kv = 0.09
    const scale = Math.min(this.w, this.h) * (this.compact ? 0.52 : 0.4)
    this.spec.burst(this.w / 2, this.h * (this.compact ? 0.56 : 0.5) - scale * 0.35, this)
  }
  /** Jump straight to the opened pose (skip / reduced motion). */
  settle() { this.st.mode = 'done'; this.k = 1; this.kv = 0; this.rays = 1; this.flash = 0; this.pts = [] }
}

/** Colours of a campaign for the "brand" design, read from the page's CSS custom properties. */
export function campaignLook(opts: { color?: string; name?: string; logoUrl?: string }): Look {
  const css = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null
  const v = (n: string, f: string) => (css?.getPropertyValue(n).trim() || f)
  const primary = hex(v(`--${opts.color ?? 'spark'}`, '#7c4dff'), [124, 77, 255])
  let logo: HTMLImageElement | null = null
  if (opts.logoUrl && typeof Image !== 'undefined') { logo = new Image(); logo.decoding = 'async'; logo.src = opts.logoUrl }
  return { primary, secondary: mix(primary, [255, 255, 255], 0.45), accent: [255, 209, 102], initial: [...(opts.name ?? 'G').trim()][0] ?? 'G', logo }
}
