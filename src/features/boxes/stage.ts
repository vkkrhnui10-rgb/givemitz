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
        burst: (x, y, s) => { s.emit(x, y, 60, 'spark'); s.emit(x, y, 18, 'star'); s.emit(x, y, 30, 'dust', { speed: 4, color: '#ffe08a' }); s.emit(x, y, 10, 'glint', { speed: 5, color: '#fff4c2' }) } }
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
        burst: (x, y, s) => { s.emit(x, y, 46, 'flame', { speed: 6 }); s.emit(x, y, 30, 'confetti'); s.emit(x, y - 12, 14, 'coin') } }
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
        burst: (x, y, s) => { s.emit(x, y, 60, 'confetti'); s.emit(x, y, 26, 'heart', { color: '#ffffff', speed: 6 }); s.emit(x, y, 24, 'spark') } }
    }
  }
  return buildDesign('gift', look)
}

// ---------- motion tokens (ms; estimates to tune by eye, after the motion reference written for this feature) ----------
export const BOX_MOTION = {
  drop: 400, breathe: 1800, autoStep: 650, minStep: 220, windup: 280, burst: 460, finalPause: 420, hintAfter: 1300, countUp: 650, revealGap: 220,
} as const

/** "Size of the good deed" (not rarity, not chance): derived for display from the server's content. */
export type Tier = 1 | 2 | 3 | 4 | 5
export const TIERS: Record<Tier, { name: string; icon: string; rgb: RGB }> = {
  1: { name: 'ניצוץ', icon: '✦', rgb: [255, 232, 176] },
  2: { name: 'אור', icon: '☀️', rgb: [255, 210, 110] },
  3: { name: 'להבה', icon: '🔥', rgb: [255, 150, 74] },
  4: { name: 'כוכב', icon: '⭐', rgb: [96, 226, 206] },
  5: { name: 'מאור גדול', icon: '🌟', rgb: [206, 164, 255] },
}
/** Weight of one revealed item (display only). Points count by size, a physical prize counts most. */
export function itemWeight(r: { kind: string; amount?: number }): number {
  switch (r.kind) {
    case 'prize': return 5
    case 'code': return 3.2
    case 'points': return Math.min(4.5, 0.6 + (r.amount ?? 0) / 60)
    case 'badge': return 2.2
    case 'unlock_mission': return 2
    case 'content': return 1
    default: return 0.6
  }
}
export function tierOf(items: { kind: string; amount?: number }[]): Tier {
  const s = items.reduce((a, r) => a + itemWeight(r), 0)
  return s < 1.5 ? 1 : s < 3 ? 2 : s < 5 ? 3 : s < 8 ? 4 : 5
}

// ---------- per-design motion (lid spring, idle life, ambient motes, metal sheen, signature particles) ----------
type PKind = 'confetti' | 'curl' | 'coin' | 'spark' | 'star' | 'paper' | 'bubble' | 'flame' | 'streamer' | 'mote' | 'dust' | 'heart' | 'glint'
interface Motion { lid: [number, number]; idle: (t: number, P: Part[]) => void; mote: PKind; moteColor: string; sheen?: boolean; candles?: boolean; hop?: boolean }
const MOTION: Record<BoxDesign, Motion> = {
  gift: { lid: [0.09, 0.74], mote: 'spark', moteColor: '#ffd98a', idle: (t, P) => { P[1].t[1] += Math.max(0, Math.sin(t * 2.6)) * 0.012; P[1].ry += Math.sin(t * 1.3) * 0.05 } },
  treasure: { lid: [0.05, 0.8], mote: 'dust', moteColor: '#ffcf6a', idle: (t, P) => { P[1].pivot = [0, 0.2, 0.55]; P[1].rx = 0.045 + Math.sin(t * 1.7) * 0.035 } },
  gold: { lid: [0.07, 0.77], mote: 'glint', moteColor: '#fff1b8', sheen: true, idle: (t, P) => { P[1].ry += t * 0.35 } },
  parcel: { lid: [0.1, 0.72], mote: 'dust', moteColor: '#f1d9b0', idle: (t, P) => { P[1].pivot = [0, 0.31, -0.65]; P[1].rx = -Math.abs(Math.sin(t * 2.2)) * 0.05; P[2].pivot = [0, 0.31, 0.65]; P[2].rx = Math.abs(Math.sin(t * 2.2 + 1)) * 0.04 } },
  trophy: { lid: [0.06, 0.8], mote: 'bubble', moteColor: '#d8efff', sheen: true, idle: (t, P) => { P[2].ry += t * 0.9 } },
  hanukkah: { lid: [0.08, 0.76], mote: 'flame', moteColor: '#ffc066', candles: true, idle: () => {} },
  festive: { lid: [0.13, 0.66], mote: 'confetti', moteColor: '#ff9cc0', hop: true, idle: (t, P) => { P[1].rz += Math.sin(t * 3.1) * 0.02 } },
  brand: { lid: [0.08, 0.76], mote: 'heart', moteColor: '#ffffff', idle: (t, P) => { P[1].t[2] -= Math.abs(Math.sin(t * 1.4)) * 0.04 } },
}

// ---------- cached sprites (glow dots and god rays); null where no canvas exists (tests, offline preview) ----------
type Img = CanvasImageSource
function offscreen(w: number, h: number): { cv: Img; g: CanvasRenderingContext2D } | null {
  try {
    const O = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas }).OffscreenCanvas
    if (O) { const cv = new O(w, h); const g = cv.getContext('2d') as unknown as CanvasRenderingContext2D | null; if (g) return { cv, g } }
    if (typeof document !== 'undefined') { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); if (g) return { cv, g } }
  } catch { /* no canvas */ }
  return null
}
const glowCache = new Map<string, Img | null>()
function glowSprite(color: string): Img | null {
  if (glowCache.has(color)) return glowCache.get(color)!
  const o = offscreen(64, 64)
  if (o) { const rg = o.g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.18, color); rg.addColorStop(1, 'rgba(0,0,0,0)'); o.g.fillStyle = rg; o.g.fillRect(0, 0, 64, 64) }
  glowCache.set(color, o?.cv ?? null)
  return o?.cv ?? null
}
const rayCache = new Map<string, Img | null>()
function raySprite(rgb: RGB, n: number): Img | null {
  const key = rgb.join(',') + '/' + n
  if (rayCache.has(key)) return rayCache.get(key)!
  const o = offscreen(256, 256)
  if (o) {
    const g = o.g
    g.translate(128, 128); g.fillStyle = `rgb(${rgb.join(',')})`
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, w = Math.PI / n * (i % 2 ? 0.35 : 0.55); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 128, a - w, a + w); g.closePath(); g.fill() }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in'
    const rg = g.createRadialGradient(128, 128, 6, 128, 128, 128); rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(0.45, 'rgba(0,0,0,0.45)'); rg.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256)
  }
  rayCache.set(key, o?.cv ?? null)
  return o?.cv ?? null
}

// ---------- particles (fixed pool, two layers: behind the box and in front of it) ----------
interface Pt { on: boolean; x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: PKind; r: number; vr: number; back: boolean; floor: number }
const GRAV: Partial<Record<PKind, number>> = { bubble: -0.05, flame: -0.07, mote: -0.012, dust: -0.008, glint: 0, heart: -0.02 }
const DRAG: Partial<Record<PKind, number>> = { confetti: 0.962, paper: 0.958, curl: 0.962, streamer: 0.965, mote: 0.99, dust: 0.99 }
const ADD = new Set<PKind>(['spark', 'flame', 'star', 'glint', 'mote'])

export interface StageState { mode: 'idle' | 'charge' | 'windup' | 'open' | 'done'; charge: number }
interface Ring { r: number; v: number; a: number; rgb: RGB; w: number }

/** Low-end device guess (fewer particles, no camera shake). Runtime frame timing can also switch it on. */
const lowEnd = () => { const n = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined; return !!n && ((n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2) }

/**
 * One stage per canvas. The caller drives the clock: `frame(now, dt)` draws everything (dt in 60 fps units). Motion is built from
 * damped springs (squash/stretch, wobble, lid, zoom) and impulses (taps, burst), so every input answers within one frame.
 * Phase API used by the opener: enter() → tap(level) ×3 (+ upgrade(tier)) → windup() → burst(tier) → pop() per reward; settle().
 */
export class Stage {
  ctx: CanvasRenderingContext2D
  spec: DesignSpec
  mo: Motion
  parts: Part[]
  pool: Pt[]
  w = 0; h = 0; dpr = 1
  st: StageState = { mode: 'idle', charge: 0 }
  // springs
  k = 0; kv = 0 // lid (0 closed, 1 open)
  sq = 0; sqv = 0 // squash (negative = squashed)
  wob = 0; wobv = 0 // wobble (radians, z)
  zoom = 1; zoomv = 0
  rattle = 0 // lid rattle on each knock (decays)
  // light
  flash = 0; glow = 0; rays = 0; beam = 0; tierRgb: RGB | null = null; tier: Tier = 2; rings: Ring[] = []
  shakeAmp = 0; lift = 0; yaw = -0.62; t0 = 0; tNow = 0
  enterAt = 0; hint = false; rumble = false; rain = false; candles = 0
  quality: 'high' | 'low'
  compact: boolean
  canvas: HTMLCanvasElement
  top: [number, number] = [0, 0]
  private flashes: number[] = []
  private moteClock = 0
  private perf = { n: 0, sum: 0 }
  constructor(canvas: HTMLCanvasElement, design: BoxDesign, look: Look, opts: { compact?: boolean } = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.spec = buildDesign(design, look)
    this.mo = MOTION[design] ?? MOTION.gift
    this.parts = Array.from({ length: this.spec.parts }, () => ({ pivot: [0, 0, 0] as V, rx: 0, ry: 0, rz: 0, t: [0, 0, 0] as V, s: 1, alpha: 1 }))
    this.compact = !!opts.compact
    this.quality = lowEnd() ? 'low' : 'high'
    this.pool = Array.from({ length: this.compact ? 48 : 170 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, color: '#fff', kind: 'spark' as PKind, r: 0, vr: 0, back: false, floor: 1e9 }))
    this.resize()
  }
  resize() {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(this.compact ? 1.5 : 2, globalThis.window?.devicePixelRatio || 1)
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height)
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr)
  }
  get scale() { return Math.min(this.w, this.h) * (this.compact ? 0.52 : 0.4) }
  get cy() { return this.h * (this.compact ? 0.56 : 0.52) }
  /** Is anything still moving? (lets a host stop its loop) */
  get busy() { return this.st.mode !== 'done' || this.flash > 0.01 || this.rings.length > 0 || this.pool.some((p) => p.on) }

  emit(x: number, y: number, n: number, kind: PKind, o: { spread?: number; speed?: number; back?: boolean; color?: string; up?: number } = {}) {
    const cols = this.spec.colors
    const cap = (this.compact ? 0.35 : 1) * (this.quality === 'low' ? 0.5 : 1)
    const count = Math.max(n > 0 ? 1 : 0, Math.round(n * cap))
    let made = 0
    for (const p of this.pool) {
      if (made >= count) break
      if (p.on) continue
      const spread = o.spread ?? (kind === 'bubble' || kind === 'flame' ? 1.2 : 2.6)
      const a = -Math.PI / 2 + (Math.random() - 0.5) * spread
      const sp = (o.speed ?? (kind === 'coin' ? 6.5 : kind === 'spark' ? 9.5 : kind === 'mote' || kind === 'dust' || kind === 'glint' ? 0.5 : 7)) * (0.45 + Math.random())
      p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp - (o.up ?? (kind === 'streamer' ? 3 : 0)); p.life = 0
      p.max = kind === 'mote' || kind === 'dust' ? 110 + Math.random() * 90 : kind === 'glint' ? 34 + Math.random() * 20 : 60 + Math.random() * 70
      p.size = (kind === 'coin' ? 8.5 : kind === 'streamer' ? 5 : kind === 'mote' || kind === 'dust' ? 2 : kind === 'heart' ? 6 : 3.6) + Math.random() * (kind === 'mote' ? 2 : 4)
      p.color = o.color ?? (kind === 'coin' ? '#ffcc3a' : kind === 'flame' ? (Math.random() < 0.5 ? '#ffb347' : '#ffe08a') : cols[made % cols.length])
      p.kind = kind; p.r = Math.random() * 6; p.vr = (Math.random() - 0.5) * 0.4; p.back = !!o.back
      p.floor = kind === 'coin' ? this.cy + this.scale * 0.72 + (Math.random() - 0.5) * this.scale * 0.2 : 1e9
      made++
    }
  }
  private flashTo(v: number) {
    // never more than 3 flashes a second, never brighter than 0.7 (photosensitivity)
    const now = this.tNow; this.flashes = this.flashes.filter((x) => now - x < 1000)
    if (this.flashes.length >= 3) return
    this.flashes.push(now); this.flash = Math.max(this.flash, Math.min(0.7, v))
  }
  private ring(rgb: RGB, v = 1, w = 3) { if (this.rings.length < 6) this.rings.push({ r: this.scale * 0.35, v: this.scale * 0.055 * v, a: 0.85, rgb, w }) }
  private rayRgb(): RGB { if (this.tierRgb) return this.tierRgb; const m = /rgba?\((\d+),(\d+),(\d+)/.exec(this.spec.ray); return m ? [+m[1], +m[2], +m[3]] : [255, 220, 150] }

  // ---------- phase API ----------
  /** Entrance: the box drops in from above and lands with a squash and a bounce. */
  enter() { this.enterAt = this.tNow || -1 }
  /** One knock (level 1..3): instant squash, wobble, lid rattle, a brief flash on the box; glow, rays and sparks grow per level. */
  tap(level: number) {
    const L = Math.max(1, Math.min(3, level))
    if (this.st.mode !== 'charge') this.st.mode = 'charge'
    this.st.charge = L / 3; this.hint = false
    this.sqv -= 0.075 + 0.025 * L
    this.wobv += (L % 2 ? 1 : -1) * (0.045 + 0.03 * L)
    this.rattle = 1
    this.flashTo(0.18 + 0.06 * L)
    if (this.mo.candles) this.candles = [0, 3, 6, 8][L]
    const [x, y] = this.top
    this.emit(x, y, 3 + L * 3, 'spark', { speed: 4 + L, spread: 2.2 })
    if (L >= 2) this.ring(this.rayRgb(), 0.6, 2)
  }
  /** The good deed is bigger than it looked: the glow changes colour with a flash and a shockwave ring (before the reveal). */
  upgrade(tier: Tier) {
    this.tier = tier; this.tierRgb = TIERS[tier].rgb
    this.flashTo(0.6); this.ring(this.tierRgb, 1.3, 5); this.sqv -= 0.12; this.wobv += 0.08
    const [x, y] = this.top; this.emit(x, y, 26, 'star', { color: `rgb(${this.tierRgb.join(',')})`, speed: 6 })
  }
  /** Wind-up before the burst: the box sinks and squashes like a pressed spring; the camera leans in. */
  windup() { this.st.mode = 'windup'; this.rumble = false }
  /** The box bursts open: flash, light column, rings, shake, design particles scaled by the tier, lid released on its spring. */
  burst(tier: Tier = this.tier) {
    this.tier = tier
    if (tier >= 4 && !this.tierRgb) this.tierRgb = TIERS[tier].rgb
    this.st.mode = 'open'; this.st.charge = 1; this.rumble = false
    this.kv = 0.1 + this.mo.lid[0] * 0.6; this.sqv += 0.22; this.zoomv -= 0.02
    this.flashTo(0.45 + 0.05 * tier); this.beam = 1; this.glow = 1
    this.ring(this.rayRgb(), 1, 4); if (tier >= 3) this.ring([255, 255, 255], 1.6, 2)
    if (!this.compact && this.quality === 'high') this.shakeAmp = [0, 3, 5, 7, 9][tier - 1]
    if (this.mo.candles) this.candles = 8
    const mult = [0.45, 0.65, 0.85, 1, 1.15][tier - 1]
    const [x, y] = this.top
    const before = this.pool.filter((p) => p.on).length
    this.spec.burst(x, y + this.scale * 0.12, this)
    // trim the design burst to the tier: drop the newest extras beyond the tier share
    const made = this.pool.filter((p) => p.on).length - before, keep = Math.round(made * mult)
    let drop = made - keep
    for (let i = this.pool.length - 1; i >= 0 && drop > 0; i--) if (this.pool[i].on && this.pool[i].life === 0) { this.pool[i].on = false; drop-- }
    this.emit(x, y, 10 + tier * 4, 'glint', { speed: 3, color: '#ffffff' })
    this.rain = tier >= 5
  }
  /** A small sparkle as each reward comes out. */
  pop(big = false) { const [x, y] = this.top; this.emit(x, y - this.scale * 0.3, big ? 22 : 12, big ? 'star' : 'glint', { speed: big ? 5 : 3.5 }); if (big) this.ring(this.rayRgb(), 0.8, 2) }
  /** Jump straight to the opened pose (skip / reduced motion). */
  settle() {
    this.st.mode = 'done'; this.st.charge = 1; this.k = 1; this.kv = 0; this.rays = 1; this.glow = 1; this.flash = 0; this.beam = 0; this.rings = []
    this.sq = this.sqv = this.wob = this.wobv = this.zoomv = 0; this.zoom = 1; this.shakeAmp = 0; this.rumble = false; this.enterAt = 0
    for (const p of this.pool) p.on = false
    if (this.mo.candles) this.candles = 8
  }
  /** Back to the closed idle pose (owner preview). */
  reset() { this.settle(); this.st = { mode: 'idle', charge: 0 }; this.k = 0; this.rays = 0; this.glow = 0; this.candles = 0; this.tierRgb = null; this.rain = false }

  /** Shading of a face colour by its (view-space) normal. */
  private shade(f: Face, n: V, view: V, sheen: number): string {
    const L = norm([-0.45, 0.85, -0.55]), rim = norm([0.8, 0.2, 0.6])
    let d = dot(n, L); if (f.two) d = Math.abs(d)
    const diff = Math.max(0, d), back = Math.max(0, dot(n, rim)) * 0.25, fill = Math.max(0, -dot(n, norm(view))) * 0.28
    let c = mul(f.c as unknown as V, 0.34 + 0.7 * diff + back + fill) as unknown as RGB
    if (f.mat === 'metal' || f.mat === 'glass') {
      const r = sub(mul(n, 2 * dot(n, L)), L), sp = Math.pow(Math.max(0, -dot(norm(r), norm(view))), f.mat === 'metal' ? 14 : 30)
      c = mix(c, [255, 250, 235], Math.min(0.85, sp * 1.1))
      if (sheen > 0) c = mix(c, [255, 252, 240], sheen * 0.55)
    }
    if (f.mat === 'paper') c = mix(c, f.c, 0.25)
    if (f.mat === 'glow') c = mix(mix(f.c, [255, 255, 230], 0.5), this.rayRgb(), Math.min(1, this.glow) * 0.35)
    return `rgb(${Math.max(0, Math.min(255, c[0] | 0))},${Math.max(0, Math.min(255, c[1] | 0))},${Math.max(0, Math.min(255, c[2] | 0))})`
  }

  /** Draw one frame. `dt` in 60 fps units. */
  frame(time: number, dt = 1) {
    const { ctx, w, h, dpr } = this
    if (!this.t0) this.t0 = time
    this.tNow = time
    const t = (time - this.t0) / 1000
    const mode = this.st.mode, opened = mode === 'open' || mode === 'done', charging = mode === 'charge'
    // adaptive quality: if the first second of real animation runs slow, halve the work
    if (dt > 0 && !this.compact && this.quality === 'high' && this.perf.n < 60) { this.perf.n++; this.perf.sum += dt; if (this.perf.n === 60 && this.perf.sum / 60 > 1.4) this.quality = 'low' }
    if (this.enterAt === -1) this.enterAt = time

    // --- springs ---
    const [ks, kd] = this.mo.lid
    this.kv = (this.kv + ((opened ? 1 : 0) - this.k) * ks * dt) * Math.pow(kd, dt); this.k += this.kv * dt
    if (mode === 'done' && Math.abs(1 - this.k) < 0.002) { this.k = 1; this.kv = 0 }
    const sqT = mode === 'windup' ? -0.1 : charging ? -0.02 * this.st.charge : 0
    this.sqv = (this.sqv + (sqT - this.sq) * 0.32 * dt) * Math.pow(0.72, dt); this.sq += this.sqv * dt
    this.wobv = (this.wobv + (0 - this.wob) * 0.28 * dt) * Math.pow(0.8, dt); this.wob += this.wobv * dt
    const zT = mode === 'windup' ? 1.07 : 1
    this.zoomv = (this.zoomv + (zT - this.zoom) * 0.12 * dt) * Math.pow(0.72, dt); this.zoom += this.zoomv * dt
    this.rattle *= Math.pow(0.86, dt)
    this.flash *= Math.pow(0.84, dt); this.beam *= Math.pow(0.95, dt); this.shakeAmp *= Math.pow(0.86, dt)
    const glowT = opened ? 0.8 : mode === 'windup' ? 1 : charging ? [0.15, 0.4, 0.7, 1][Math.round(this.st.charge * 3)] : mode === 'idle' ? 0.12 : 0
    this.glow += (glowT - this.glow) * 0.12 * dt
    const raysT = opened ? 1 : mode === 'windup' ? 0.85 : charging ? (this.st.charge > 0.6 ? 0.6 : this.st.charge > 0.3 ? 0.32 : 0) : 0
    this.rays += (raysT - this.rays) * 0.08 * dt
    if (this.rumble || mode === 'windup') { this.wobv += (Math.random() - 0.5) * 0.02 * dt }

    // entrance drop (accelerating fall, then a squash on landing)
    let drop = 0
    if (this.enterAt > 0) {
      const e = (time - this.enterAt) / BOX_MOTION.drop
      if (e < 1) drop = (1 - e * e * e) * 1.7
      else { this.enterAt = 0; this.sqv -= 0.16; this.wobv += 0.03 }
    }
    // idle life: breathing, floating, the design's own small motion; festive hops every few seconds
    const idle = mode === 'idle'
    const breathe = idle ? 0.015 * (1 + Math.sin((t * Math.PI * 2 * 1000) / BOX_MOTION.breathe)) : 0
    let float = idle ? Math.sin(t * 1.6) * 0.05 : 0
    if (idle && this.mo.hop) { const ph = t % 2.6; if (ph < 0.35) { float += Math.sin((ph / 0.35) * Math.PI) * 0.12; if (ph < 0.02) this.sqv -= 0.05 } }
    if (this.spec.spin && mode !== 'done') this.yaw += this.spec.spin * (charging ? 3 + this.st.charge * 5 : mode === 'windup' ? 9 : opened ? 2 : 1) * 0.016 * dt
    else this.yaw += ((idle ? -0.62 + Math.sin(t * 0.7) * 0.22 : -0.5) - this.yaw) * 0.04 * dt
    this.lift += ((opened ? -0.25 : mode === 'windup' ? -0.06 : 0) - this.lift) * 0.08 * dt
    for (const p of this.parts) { p.pivot = [0, 0, 0]; p.rx = p.ry = p.rz = 0; p.t = [0, 0, 0]; p.s = 1; p.alpha = 1 }
    const k = Math.max(-0.05, this.k)
    this.spec.open(Math.max(k, 0), t, this.parts)
    if (k < 0.02 && (idle || charging)) this.mo.idle(t, this.parts)
    // lid rattle on knocks and a constant chatter while charging
    const chatter = (this.rattle * 0.07 + (charging ? this.st.charge * 0.012 : 0) + (mode === 'windup' ? 0.02 : 0)) * (k < 0.2 ? 1 : 0)
    for (let i = 1; i < this.parts.length; i++) { this.parts[i].t[1] += chatter * Math.abs(Math.sin(t * 47 + i * 1.7)); this.parts[i].rz += chatter * 0.6 * Math.sin(t * 39 + i) }

    // --- camera ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const cx = w / 2, cy = this.cy
    const sh = this.shakeAmp > 0.2 ? this.shakeAmp : 0
    const jitter = charging && this.st.charge > 0.9 && this.quality === 'high' && !this.compact ? 2.5 : 0
    const ox = sh * Math.sin(time * 0.061) * Math.cos(time * 0.023) + (jitter ? (Math.random() - 0.5) * jitter : 0), oy = sh * Math.cos(time * 0.053) * Math.sin(time * 0.031)
    ctx.translate(cx + ox, cy + oy); ctx.scale(this.zoom, this.zoom); ctx.translate(-cx, -cy)
    const scale = this.scale * (1 - 0.14 * Math.max(0, Math.min(1, k)))
    const rgb = this.rayRgb(), rgbS = rgb.join(',')

    // --- light behind the box: soft halo, then god rays (two counter-rotating sprite wheels) ---
    if (this.glow > 0.02) {
      const gs = glowSprite(`rgb(${rgbS})`), R = scale * (1.1 + 0.25 * this.glow + (opened ? 0.25 : 0))
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, this.glow * 0.55)
      if (gs) ctx.drawImage(gs, cx - R, cy - scale * 0.25 - R, R * 2, R * 2)
      else { ctx.fillStyle = `rgba(${rgbS},0.25)`; ctx.beginPath(); ctx.arc(cx, cy - scale * 0.25, R * 0.7, 0, Math.PI * 2); ctx.fill() }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    }
    if (this.rays > 0.01) {
      const R = Math.min(Math.max(w, h) * 0.62, scale * 3.2)
      const layers: [number, number, number][] = this.quality === 'low' ? [[12, 0.22, 1]] : [[12, 0.22, 1], [7, -0.14, 0.6]]
      ctx.globalCompositeOperation = 'lighter'
      for (const [n, speed, a] of layers) {
        const sp = raySprite(rgb, n), spin = t * speed * (charging ? 1 + this.st.charge * 2 : 1)
        ctx.save(); ctx.translate(cx, cy - scale * 0.25); ctx.rotate(spin); ctx.globalAlpha = Math.min(1, this.rays * 0.55 * a)
        if (sp) ctx.drawImage(sp, -R, -R, R * 2, R * 2)
        else { ctx.fillStyle = `rgba(${rgbS},0.35)`; for (let i = 0; i < n; i++) { ctx.rotate((Math.PI * 2) / n); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R, -R * 0.07); ctx.lineTo(R, R * 0.07); ctx.closePath(); ctx.fill() } }
        ctx.restore()
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    }
    // ambient motes (behind the box) while idle or charging
    if (!opened || this.rain) {
      this.moteClock += dt
      const every = this.rain ? 5 : this.compact ? 46 : idle ? 26 : 10
      if (this.moteClock >= every) {
        this.moteClock = 0
        if (this.rain) this.emit(cx + (Math.random() - 0.5) * w * 0.9, -8, 1, 'glint', { speed: 0.4, color: `rgb(${rgbS})`, spread: 0.4 })
        else this.emit(cx + (Math.random() - 0.5) * scale * 1.6, cy + scale * (0.1 + Math.random() * 0.4), 1, this.mo.mote, { back: true, color: this.mo.moteColor, speed: 0.6 })
      }
    }
    this.drawParticles(dt, true)

    // ground shadow (shrinks while the box floats) and the tap hint ring
    const lift0 = float + this.lift + drop
    const shA = Math.max(0.06, 0.38 - Math.max(0, lift0) * 1.4)
    const shR = scale * 0.95 * (1 - Math.min(0.5, Math.max(0, lift0) * 0.5))
    ctx.save(); ctx.translate(cx, cy + scale * 0.72); ctx.scale(1, 0.28)
    const shG = ctx.createRadialGradient(0, 0, 1, 0, 0, shR); shG.addColorStop(0, `rgba(0,0,0,${shA})`); shG.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = shG; ctx.beginPath(); ctx.arc(0, 0, shR, 0, Math.PI * 2); ctx.fill()
    if (this.hint && idle && !this.compact) {
      const ph = (t * 0.9) % 1
      ctx.globalAlpha = 0.55 * (1 - ph); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3 / 0.28 * 0.35
      ctx.beginPath(); ctx.arc(0, 0, scale * (0.7 + ph * 0.5), 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1
    }
    ctx.restore()

    // --- the box ---
    const D = 4.2, f = scale * 3.3, pitch = -0.42
    const s1 = 1 + breathe
    const sx = s1 * (1 - this.sq * 0.6), sy = s1 * (1 + this.sq)
    const tilt = this.wob
    const tf = (p: V, part: Part): V => {
      let q = add(rot(sub(p, part.pivot), part.rx, part.ry, part.rz), part.pivot)
      if (part.s !== 1) q = mul(q, part.s)
      q = add(q, part.t)
      q = [q[0] * sx, (q[1] + 0.5) * sy - 0.5 + lift0, q[2] * sx]
      return rot(rot(rot(q, 0, 0, tilt), 0, this.yaw, 0), pitch, 0, 0)
    }
    const proj = (v: V): [number, number] => { const z = v[2] + D; return [cx + (v[0] * f) / z, cy - (v[1] * f) / z] }
    const tp = proj(tf([0, 0.42, 0], this.parts[0])); this.top = [tp[0], tp[1]]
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
    // metal sheen: a soft diagonal band sweeping across every few seconds (idle only)
    const sweep = this.mo.sheen && idle ? ((t % 3.4) / 3.4) * 4 - 2 : 99
    for (const d of list) {
      const P = d.p.map(proj)
      ctx.globalAlpha = d.f.mat === 'glass' ? 0.22 * d.a : d.a
      ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]); ctx.closePath()
      const ca = avg(d.p), view = [ca[0], ca[1], ca[2] + D] as V
      let sheen = 0
      if (sweep < 90 && d.f.mat === 'metal') { const u = ca[0] + ca[1] * 0.7 - sweep; sheen = Math.exp(-(u * u) / 0.03) }
      ctx.fillStyle = this.shade(d.f, d.n, view, sheen); ctx.fill()
      if (d.f.mat === 'glass') { ctx.globalAlpha = 0.35 * d.a; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.6; ctx.stroke() }
      else { ctx.globalAlpha = 0.18 * d.a; ctx.strokeStyle = '#000'; ctx.lineWidth = 0.5; ctx.stroke() }
      if (d.f.label && P.length === 4) {
        const [p0, p1, , p3] = P
        ctx.save(); ctx.globalAlpha = d.a
        const z = this.zoom, zx = cx + ox - cx * z, zy = cy + oy - cy * z
        ctx.setTransform(dpr * z * (p1[0] - p0[0]) / 100, dpr * z * (p1[1] - p0[1]) / 100, dpr * z * (p3[0] - p0[0]) / 100, dpr * z * (p3[1] - p0[1]) / 100, dpr * (z * p0[0] + zx), dpr * (z * p0[1] + zy))
        if (d.f.label.img && d.f.label.img.complete && d.f.label.img.naturalWidth) ctx.drawImage(d.f.label.img, 20, 20, 60, 60)
        else { ctx.fillStyle = d.f.label.color; ctx.font = '700 62px Heebo, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(d.f.label.text, 50, 54) }
        ctx.restore()
      }
    }
    ctx.globalAlpha = 1

    // Hanukkah: candles light one by one above the box with each knock (8 at the burst)
    if (this.mo.candles && this.candles > 0) {
      const n = Math.round(this.candles), bw = scale * 1.5, y0 = cy - scale * (opened ? 1.15 : 1.0) - lift0 * f / D
      ctx.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 8; i++) {
        const x = cx - bw / 2 + (bw / 7) * i, lit = i < n
        ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = lit ? '#f2f5ff' : 'rgba(242,245,255,0.35)'
        ctx.fillRect(x - scale * 0.035, y0, scale * 0.07, scale * 0.28)
        if (lit) {
          ctx.globalCompositeOperation = 'lighter'
          const fl = 0.85 + Math.sin(t * 13 + i * 2.1) * 0.15, gs = glowSprite('#ffb347'), r = scale * 0.16 * fl
          if (gs) ctx.drawImage(gs, x - r, y0 - r * 1.25, r * 2, r * 2)
          ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.ellipse?.(x, y0 - scale * 0.06, scale * 0.028, scale * 0.06 * fl, 0, 0, Math.PI * 2); ctx.fill()
        }
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    // light column rising out of the opened box
    if (this.beam > 0.02) {
      ctx.globalCompositeOperation = 'lighter'
      const bw = scale * 0.7 * (0.6 + this.beam * 0.6), top = this.top
      const g = ctx.createLinearGradient(0, top[1], 0, top[1] - h)
      g.addColorStop(0, `rgba(255,255,255,${0.7 * this.beam})`); g.addColorStop(0.4, `rgba(${rgbS},${0.4 * this.beam})`); g.addColorStop(1, `rgba(${rgbS},0)`)
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(top[0] - bw * 0.35, top[1]); ctx.lineTo(top[0] + bw * 0.35, top[1]); ctx.lineTo(top[0] + bw, top[1] - h); ctx.lineTo(top[0] - bw, top[1] - h); ctx.closePath(); ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
    }
    // sparks leaking from the seam while charging
    if (charging || mode === 'windup') {
      const rate = (mode === 'windup' ? 0.6 : 0.08 + this.st.charge * 0.3) * dt
      if (Math.random() < rate) this.emit(this.top[0] + (Math.random() - 0.5) * scale * 0.9, this.top[1] + scale * 0.05, 1, 'spark', { speed: 2.5, spread: 1.4 })
    }
    this.drawParticles(dt, false)
    // shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]
      r.r += r.v * dt; r.v *= Math.pow(0.94, dt); r.a *= Math.pow(0.9, dt)
      if (r.a < 0.02) { this.rings.splice(i, 1); continue }
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = r.a; ctx.strokeStyle = `rgb(${r.rgb.join(',')})`; ctx.lineWidth = r.w * (0.5 + r.a)
      ctx.beginPath(); ctx.arc(this.top[0], this.top[1] + scale * 0.1, r.r, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    // flash: a radial bloom (no hard edges), capped at 0.7
    if (this.flash > 0.01) {
      const R = Math.max(w, h) * 0.75, gs = glowSprite('rgb(255,255,255)')
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(0.7, this.flash)
      if (gs) ctx.drawImage(gs, this.top[0] - R, this.top[1] - R, R * 2, R * 2)
      else { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.7, this.flash) * 0.5})`; ctx.fillRect(0, 0, w, h) }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    }
  }

  private drawParticles(dt: number, back: boolean) {
    const ctx = this.ctx
    for (const p of this.pool) {
      if (!p.on || p.back !== back) continue
      p.life += dt
      if (p.life > p.max) { p.on = false; continue }
      const drag = DRAG[p.kind] ?? 0.985
      p.vx *= Math.pow(drag, dt); p.vy = p.vy * Math.pow(drag, dt) + (GRAV[p.kind] ?? 0.22) * dt
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt
      if (p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.42; p.vx *= 0.7; if (Math.abs(p.vy) < 0.8) p.vy = 0 }
      const a = 1 - p.life / p.max
      const alpha = Math.min(1, (p.kind === 'mote' || p.kind === 'dust' ? Math.sin(Math.PI * (p.life / p.max)) : a * 1.6))
      if (alpha <= 0.01) continue
      if (ADD.has(p.kind)) {
        // additive glow dots from one cached sprite (no gradient per particle per frame)
        const gs = glowSprite(p.color), r = p.size * (p.kind === 'glint' ? 2.2 : 2) * (p.kind === 'glint' ? 0.6 + 0.4 * Math.sin(p.life * 0.4) : 1)
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha
        if (gs) ctx.drawImage(gs, p.x - r, p.y - r, r * 2, r * 2)
        else { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.32, 0, Math.PI * 2); ctx.fill() }
        if (p.kind === 'star' || p.kind === 'glint') {
          ctx.fillStyle = '#ffffff'; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r * 0.2)
          const L = p.size * (p.kind === 'glint' ? 1.6 : 1.3), Wd = p.size * 0.22
          ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(0, -Wd); ctx.lineTo(L, 0); ctx.lineTo(0, Wd); ctx.closePath(); ctx.fill()
          ctx.beginPath(); ctx.moveTo(0, -L); ctx.lineTo(Wd, 0); ctx.lineTo(0, L); ctx.lineTo(-Wd, 0); ctx.closePath(); ctx.fill()
          ctx.restore()
        }
        continue
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r)
      switch (p.kind) {
        case 'confetti': case 'paper': ctx.fillStyle = p.color; ctx.scale(1, Math.cos(p.r * 2) || 0.05); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); break
        case 'streamer': ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.beginPath(); for (let s = 0; s < 6; s++) ctx.lineTo(s * 5, Math.sin(s + p.life * 0.3) * 6); ctx.stroke(); break
        case 'curl': ctx.strokeStyle = p.color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 1.4); ctx.stroke(); break
        case 'coin': { ctx.scale(Math.cos(p.r) || 0.05, 1); ctx.fillStyle = '#ffc83a'; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff2b0'; ctx.beginPath(); ctx.arc(-p.size * 0.25, -p.size * 0.25, p.size * 0.45, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#a86f08'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.stroke(); break }
        case 'bubble': ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.stroke(); break
        case 'dust': ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, p.size * 0.6, 0, Math.PI * 2); ctx.fill(); break
        case 'heart': { const s = p.size / 6; ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(0, 2.2 * s); ctx.lineTo(-3 * s, -0.6 * s); ctx.arc(-1.5 * s, -1.4 * s, 1.6 * s, Math.PI * 0.85, Math.PI * 1.95); ctx.arc(1.5 * s, -1.4 * s, 1.6 * s, Math.PI * 1.05, Math.PI * 0.15 + Math.PI * 2); ctx.closePath(); ctx.fill(); break }
      }
      ctx.restore()
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }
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
