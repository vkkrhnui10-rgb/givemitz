import { describe, expect, it } from 'vitest'
import { plainEdge, removeFlat } from '../src/pages/dashboard/studio/bg/flat'

const canvas = (w: number, h: number, bg: [number, number, number]) => {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) { px[i * 4] = bg[0]; px[i * 4 + 1] = bg[1]; px[i * 4 + 2] = bg[2]; px[i * 4 + 3] = 255 }
  return px
}
const paint = (px: Uint8ClampedArray, w: number, test: (x: number, y: number) => boolean, c: [number, number, number]) => {
  for (let i = 0; i < px.length / 4; i++) if (test(i % w, Math.floor(i / w))) { px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2] }
}
const at = (a: Uint8ClampedArray, w: number, x: number, y: number) => a[y * w + x]

describe('background removal for logos on a plain background', () => {
  it('clears a white background and keeps the logo solid', () => {
    const w = 80, h = 50, px = canvas(w, h, [255, 255, 255])
    paint(px, w, (x, y) => x >= 20 && x < 60 && y >= 15 && y < 35, [200, 20, 40])
    const r = removeFlat(px, w, h)!
    expect(r).not.toBeNull()
    expect([at(r.alpha, w, 2, 2), at(r.alpha, w, 10, 25), at(r.alpha, w, 77, 47)]).toEqual([0, 0, 0])
    expect([at(r.alpha, w, 21, 16), at(r.alpha, w, 40, 25), at(r.alpha, w, 58, 33)]).toEqual([255, 255, 255])
    expect(r.holes).toEqual({ found: 0, removed: 0 })
  })

  it('opens the inside of a letter by itself, and keeps it when asked', () => {
    const w = 90, h = 90, px = canvas(w, h, [250, 250, 250])
    const d = (x: number, y: number) => Math.hypot(x - 45, y - 45)
    paint(px, w, (x, y) => d(x, y) <= 24 && d(x, y) >= 12, [20, 20, 20])
    const auto = removeFlat(px, w, h, 'auto')!
    expect(auto.holes).toEqual({ found: 1, removed: 1 })
    expect(at(auto.alpha, w, 45, 45)).toBe(0)
    expect(at(auto.alpha, w, 45, 27)).toBe(255)
    expect(at(removeFlat(px, w, h, 'none')!.alpha, w, 45, 45)).toBe(255)
  })

  it('keeps white text inside a coloured badge, which is part of the logo', () => {
    const w = 120, h = 70, px = canvas(w, h, [255, 255, 255])
    paint(px, w, (x, y) => x >= 10 && x < 110 && y >= 8 && y < 62, [210, 30, 40])
    paint(px, w, (x, y) => ((x >= 30 && x < 34) || (x >= 60 && x < 64)) && y >= 22 && y < 48, [255, 255, 255])
    const r = removeFlat(px, w, h, 'auto')!
    expect(r.holes.found).toBe(2)
    expect(r.holes.removed).toBe(0)
    expect(at(r.alpha, w, 31, 35)).toBe(255)
    expect(at(removeFlat(px, w, h, 'all')!.alpha, w, 31, 35)).toBe(0)
  })

  it('works on a coloured background and with a soft gradient across it', () => {
    const w = 100, h = 60, px = canvas(w, h, [0, 0, 0])
    paint(px, w, () => true, [20, 60, 160])
    for (let i = 0; i < w * h; i++) { const x = i % w; px[i * 4 + 2] = 140 + Math.round(x * 0.4) }
    paint(px, w, (x, y) => x >= 40 && x < 60 && y >= 20 && y < 40, [255, 210, 0])
    const r = removeFlat(px, w, h)!
    expect([at(r.alpha, w, 1, 1), at(r.alpha, w, 98, 58), at(r.alpha, w, 30, 30)]).toEqual([0, 0, 0])
    expect(at(r.alpha, w, 50, 30)).toBe(255)
  })

  it('takes the background tint out of soft edges, so no light halo is left', () => {
    const w = 40, h = 20, px = canvas(w, h, [255, 255, 255])
    paint(px, w, (x, y) => x >= 15 && x < 25 && y >= 5 && y < 15, [0, 0, 0])
    paint(px, w, (x, y) => x === 14 && y >= 5 && y < 15, [128, 128, 128])
    const r = removeFlat(px, w, h)!
    const i = 10 * w + 14
    expect(r.alpha[i]).toBeGreaterThan(60)
    expect(r.alpha[i]).toBeLessThan(200)
    expect(r.rgba[i * 4]).toBeLessThan(40)
  })

  it('leaves a photo to the model: busy edges give null', () => {
    const w = 64, h = 64, px = canvas(w, h, [0, 0, 0])
    let s = 7
    for (let i = 0; i < px.length; i++) if (i % 4 !== 3) { s = (s * 1103515245 + 12345) & 0x7fffffff; px[i] = s % 256 }
    expect(plainEdge(px, w, h)).toBeLessThan(0.7)
    expect(removeFlat(px, w, h)).toBeNull()
  })

  it('keeps only the logo colours: noise in a flat logo is snapped away, a gradient logo keeps its shades', () => {
    const w = 100, h = 60
    let seed = 3
    const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed % 13) - 6 }
    const flat = canvas(w, h, [255, 255, 255])
    paint(flat, w, (x, y) => x >= 20 && x < 80 && y >= 15 && y < 45, [30, 90, 200])
    for (let i = 0; i < w * h; i++) if (i % w >= 20 && i % w < 80 && Math.floor(i / w) >= 15 && Math.floor(i / w) < 45) for (let k = 0; k < 3; k++) flat[i * 4 + k] += noise()
    const r = removeFlat(flat, w, h)!
    const colours = new Set<string>()
    for (let i = 0; i < w * h; i++) if (r.alpha[i] > 0) colours.add(`${r.rgba[i * 4]},${r.rgba[i * 4 + 1]},${r.rgba[i * 4 + 2]}`)
    expect(colours.size).toBe(1)
    const grad = canvas(w, h, [0, 0, 0])
    paint(grad, w, (x, y) => x >= 10 && x < 90 && y >= 15 && y < 45, [0, 0, 0])
    for (let i = 0; i < w * h; i++) { const x = i % w, y = Math.floor(i / w); if (x >= 10 && x < 90 && y >= 15 && y < 45) { grad[i * 4] = 40 + x * 2; grad[i * 4 + 1] = 80; grad[i * 4 + 2] = 220 - x * 2 } }
    const g = removeFlat(grad, w, h)!
    const shades = new Set<number>()
    for (let i = 0; i < w * h; i++) if (g.alpha[i] === 255) shades.add(g.rgba[i * 4])
    expect(shades.size).toBeGreaterThan(30)
  })
})
