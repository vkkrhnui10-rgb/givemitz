/**
 * Geometry for the box stage (ws-boxes2): vector helpers and a tiny mesh builder with bevelled primitives. Faces carry a
 * material, optional per-vertex normals (smooth shading across round parts), a texture key and a decal painter.
 * All shapes are original to GiveMitz.
 */
export type V = [number, number, number]
export type RGB = [number, number, number]
export type Mat = 'paint' | 'metal' | 'glass' | 'paper' | 'glow' | 'wood' | 'satin' | 'gem' | 'iron'
export type Tex = 'wood' | 'kraft' | 'brushed' | 'dots' | 'satin'
/** Draws on a face in a 100 x 100 space (top-left = the face's first corner). */
export type Decal = (g: CanvasRenderingContext2D) => void
export interface Face { pts: V[]; c: RGB; part: number; mat: Mat; two?: boolean; n?: V; vn?: V[]; tex?: Tex; dec?: Decal; edge?: boolean }

export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const avg = (ps: V[]): V => mul(ps.reduce((s, p) => add(s, p), [0, 0, 0] as V), 1 / ps.length)
export function rot(p: V, rx: number, ry: number, rz: number): V {
  let [x, y, z] = p
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c] }
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c] }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c] }
  return [x, y, z]
}
export const hex = (h: string, f: RGB = [120, 120, 120]): RGB => { const m = /^#?([0-9a-f]{6})$/i.exec(h.trim()); if (!m) return f; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const lite = (c: RGB, t: number) => mix(c, [255, 255, 255], t)
export const dark = (c: RGB, t: number) => mix(c, [0, 0, 0], t)
export const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`

type Cols = RGB | [RGB, RGB, RGB]
interface BoxOpts { skip?: string[]; dec?: Record<string, Decal>; tex?: Tex; glowTop?: RGB; texSides?: boolean }

export class Mesh {
  faces: Face[] = []
  add(pts: V[], c: RGB, part: number, mat: Mat, center: V | null, extra: Partial<Face> = {}) {
    const f: Face = { pts, c, part, mat, ...extra }
    if (center && !f.n) {
      let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))
      if (dot(n, sub(avg(pts), center)) < 0) n = mul(n, -1)
      f.n = n
    }
    this.faces.push(f)
    return f
  }
  /**
   * Bevelled cuboid: six inset faces, twelve chamfer strips and eight corner triangles. Colours [top, sides, bottom].
   * Quads are TL, TR, BR, BL as seen from outside (decals and textures rely on it).
   */
  box(c: V, w: number, h: number, d: number, col: Cols, part = 0, mat: Mat = 'paint', b = 0.04, o: BoxOpts = {}) {
    const cols = (Array.isArray(col[0]) ? col : [col, col, col]) as [RGB, RGB, RGB]
    const [x, y, z] = c, A = w / 2, B = h / 2, E = d / 2
    b = Math.min(b, A * 0.45, B * 0.45, E * 0.45)
    const a = A - b, bb = B - b, e = E - b
    const F: Record<string, V[]> = {
      top: [[x - a, y + B, z + e], [x + a, y + B, z + e], [x + a, y + B, z - e], [x - a, y + B, z - e]],
      bottom: [[x - a, y - B, z - e], [x + a, y - B, z - e], [x + a, y - B, z + e], [x - a, y - B, z + e]],
      front: [[x - a, y + bb, z - E], [x + a, y + bb, z - E], [x + a, y - bb, z - E], [x - a, y - bb, z - E]],
      back: [[x + a, y + bb, z + E], [x - a, y + bb, z + E], [x - a, y - bb, z + E], [x + a, y - bb, z + E]],
      right: [[x + A, y + bb, z - e], [x + A, y + bb, z + e], [x + A, y - bb, z + e], [x + A, y - bb, z - e]],
      left: [[x - A, y + bb, z + e], [x - A, y + bb, z - e], [x - A, y - bb, z - e], [x - A, y - bb, z + e]],
    }
    const skip = o.skip ?? []
    for (const k in F) {
      if (skip.includes(k)) continue
      const top = k === 'top', bot = k === 'bottom', glow = top && o.glowTop
      this.add(F[k], glow ? o.glowTop! : top ? cols[0] : bot ? cols[2] : cols[1], part, glow ? 'glow' : mat, c,
        { dec: o.dec?.[k], tex: glow ? undefined : top || o.texSides !== false ? o.tex : undefined, two: skip.length > 0 })
    }
    if (b <= 0.001) return
    // chamfers: between each pair of neighbouring faces
    const sx = [-1, 1], ec = (sxv: number, syv: number, szv: number): V => [x + sxv, y + syv, z + szv]
    const strip = (p: V[], cc: RGB) => this.add(p, cc, part, mat, c, { edge: true })
    for (const s of sx) {
      // edges along z (x = ±, y = ±)
      for (const t of sx) strip([ec(s * a, t * B, -e), ec(s * A, t * bb, -e), ec(s * A, t * bb, e), ec(s * a, t * B, e)], t > 0 ? cols[0] : cols[1])
      // edges along x (y = ±, z = ±)
      for (const t of sx) strip([ec(-a, s * B, t * e), ec(a, s * B, t * e), ec(a, s * bb, t * E), ec(-a, s * bb, t * E)], s > 0 ? cols[0] : cols[1])
      // edges along y (x = ±, z = ±)
      for (const t of sx) strip([ec(s * a, bb, t * E), ec(s * A, bb, t * e), ec(s * A, -bb, t * e), ec(s * a, -bb, t * E)], cols[1])
    }
    for (const s of sx) for (const t of sx) for (const u of sx) this.add([ec(s * a, t * B, u * e), ec(s * A, t * bb, u * e), ec(s * a, t * bb, u * E)], t > 0 ? cols[0] : cols[1], part, mat, c, { edge: true })
  }
  /**
   * Round prism (cylinder) with smooth shading, optional bevel on both rims and optional taper. `col(i)` colours side i
   * (stripes). The top cap can glow (the light inside).
   */
  prism(c: V, r: number, h: number, n: number, col: (i: number) => RGB, cap: RGB, part = 0, mat: Mat = 'paint', o: { rTop?: number; b?: number; glowTop?: RGB; caps?: boolean; tex?: Tex; smooth?: boolean } = {}) {
    const rT = o.rTop ?? r, b = Math.min(o.b ?? 0, h * 0.3), sm = o.smooth !== false
    const ang = (i: number) => (i / n) * Math.PI * 2 + Math.PI / n
    const ring = (yy: number, rr: number) => Array.from({ length: n }, (_, i) => [c[0] + Math.cos(ang(i)) * rr, yy, c[2] + Math.sin(ang(i)) * rr] as V)
    const y0 = c[1] - h / 2, y1 = c[1] + h / 2
    const rad = (i: number, ny = 0): V => norm([Math.cos(ang(i)), ny, Math.sin(ang(i))])
    const band = (lo: V[], hi: V[], ny0: number, ny1: number, colf: (i: number) => RGB, edge: boolean) => {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        this.add([hi[i], hi[j], lo[j], lo[i]], colf(i), part, mat, c, { vn: sm ? [rad(i, ny1), rad(j, ny1), rad(j, ny0), rad(i, ny0)] : undefined, edge, tex: edge ? undefined : o.tex })
      }
    }
    if (b > 0) {
      const lo0 = ring(y0, r - b), lo1 = ring(y0 + b, r), hi1 = ring(y1 - b, rT), hi0 = ring(y1, rT - b)
      band(lo1, hi1, 0, 0, col, false)
      band(hi1, hi0, 0.6, 1.4, () => lite(cap, 0.05), true)
      band(lo0, lo1, -1.4, -0.6, () => dark(cap, 0.2), true)
      if (o.caps !== false) { this.add([...hi0].reverse(), o.glowTop ?? cap, part, o.glowTop ? 'glow' : mat, c); this.add(lo0, dark(cap, 0.3), part, mat, c) }
    } else {
      band(ring(y0, r), ring(y1, rT), 0, 0, col, false)
      if (o.caps !== false) { this.add([...ring(y1, rT)].reverse(), o.glowTop ?? cap, part, o.glowTop ? 'glow' : mat, c); this.add(ring(y0, r), dark(cap, 0.3), part, mat, c) }
    }
  }
  /** Pyramid / cone from a ring at y0 to an apex (faceted: gems, roofs, the dreidel tip). */
  cone(c: V, r: number, y0: number, apexY: number, n: number, col: (i: number) => RGB, part = 0, mat: Mat = 'paint', base = true) {
    const ring = Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2 + Math.PI / n; return [c[0] + Math.cos(t) * r, y0, c[2] + Math.sin(t) * r] as V })
    const apex: V = [c[0], apexY, c[2]], cen: V = [c[0], (y0 + apexY) / 2, c[2]]
    for (let i = 0; i < n; i++) this.add([ring[i], ring[(i + 1) % n], apex], col(i), part, mat, cen)
    if (base) this.add(ring, col(0), part, mat, cen)
  }
  /** A brilliant-cut gem: a table, a crown and a pavilion. */
  gem(c: V, r: number, col: RGB, part: number) {
    const n = 8, ring = (yy: number, rr: number, off = 0) => Array.from({ length: n }, (_, i) => { const t = ((i + off) / n) * Math.PI * 2; return [c[0] + Math.cos(t) * rr, c[1] + yy, c[2] + Math.sin(t) * rr] as V })
    const girdle = ring(0, r), table = ring(r * 0.42, r * 0.55, 0.5), tip: V = [c[0], c[1] - r * 1.05, c[2]]
    this.add([...table].reverse(), lite(col, 0.35), part, 'gem', c)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      this.add([girdle[i], girdle[j], table[i]], i % 2 ? col : lite(col, 0.2), part, 'gem', c)
      this.add([table[i], girdle[j], table[j]], i % 2 ? lite(col, 0.15) : dark(col, 0.1), part, 'gem', c)
      this.add([girdle[j], girdle[i], tip], i % 2 ? dark(col, 0.25) : dark(col, 0.05), part, 'gem', c)
    }
  }
  /** Half cylinder along x (a chest lid) on y0, spanning z in [zc - r, zc + r]; smooth shading along the curve. */
  arch(x0: number, x1: number, y0: number, r: number, n: number, col: RGB, part: number, mat: Mat = 'paint', zc = 0, under?: RGB) {
    const P = Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * Math.PI; return [Math.sin(t) * r + y0, Math.cos(t) * r + zc, Math.sin(t), Math.cos(t)] as const })
    const cen: V = [(x0 + x1) / 2, y0, zc]
    for (let i = 0; i < n; i++) {
      const [ya, za, na, ma] = P[i], [yb, zb, nb, mb] = P[i + 1]
      this.add([[x0, ya, za], [x0, yb, zb], [x1, yb, zb], [x1, ya, za]], col, part, mat, cen, { vn: [[0, na, ma], [0, nb, mb], [0, nb, mb], [0, na, ma]] })
    }
    this.add([[x0, y0, zc - r], [x1, y0, zc - r], [x1, y0, zc + r], [x0, y0, zc + r]], under ?? dark(col, 0.55), part, 'paint', [cen[0], y0 + r, zc])
    const side = (x: number) => this.add(P.map(([yy, zz]) => [x, yy, zz] as V), dark(col, 0.08), part, mat, [cen[0], y0 + r * 0.4, zc])
    side(x0); side(x1)
  }
  /** Glass dome (hemisphere); drawn as one glass shell by the stage. */
  dome(c: V, r: number, lat: number, lon: number, col: RGB, part: number) {
    const p = (i: number, j: number): V => { const a = (i / lat) * Math.PI / 2, b = (j / lon) * Math.PI * 2; return [c[0] + Math.cos(a) * Math.cos(b) * r, c[1] + Math.sin(a) * r, c[2] + Math.cos(a) * Math.sin(b) * r] }
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) this.add(i === lat - 1 ? [p(i, j), p(i, j + 1), p(i + 1, j)] : [p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j)], col, part, 'glass', c)
  }
  /** A ribbon loop (bow): a ring of quads in a tilted plane, two-sided, smooth. */
  loop(c: V, r: number, width: number, tiltZ: number, yaw: number, col: RGB, part: number) {
    const seg = 12, pts: V[] = []
    for (let i = 0; i <= seg; i++) { const t = (i / seg) * Math.PI * 2; pts.push(rot([Math.cos(t) * r * 1.2 + r * 1.2, Math.sin(t) * r * 0.8, 0], 0, yaw, tiltZ)) }
    const nz = rot([0, 0, 1], 0, yaw, tiltZ)
    for (let i = 0; i < seg; i++) {
      const a = add(c, pts[i]), b = add(c, pts[i + 1]), hw = mul(nz, width / 2)
      const n = norm(cross(sub(b, a), nz))
      this.add([sub(a, hw), sub(b, hw), add(b, hw), add(a, hw)], col, part, 'satin', null, { two: true, n })
    }
  }
  /** A flat strip (ribbon tail, tape) between two points, lying on a plane with normal `up`. */
  strip(a: V, b: V, width: number, up: V, col: RGB, part: number, mat: Mat = 'satin', notch = false) {
    const side = mul(norm(cross(sub(b, a), up)), width / 2), lift = mul(up, 0.004)
    const pts: V[] = [add(sub(a, side), lift), add(add(a, side), lift), add(add(b, side), lift)]
    if (notch) pts.push(add(add(b, mul(norm(sub(a, b)), width * 0.5)), lift))
    pts.push(add(sub(b, side), lift))
    this.add(pts, col, part, mat, null, { n: norm(up) })
  }
}
