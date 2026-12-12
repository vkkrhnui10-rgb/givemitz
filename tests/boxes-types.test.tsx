/**
 * The box types on the owner's chest (ws-boxtypes): every type is the owner's image recoloured. The original type is the
 * chest exactly as drawn; the others move the lacquer, the accents and (two types) the frame, never the logo plate; each type
 * has its own light, room, confetti, burst particle and (five types) one of four signature sounds on the cue plan.
 */
import { describe, expect, it } from 'vitest'
import { BOX_DESIGNS } from '../src/api/boxes'
import { HERO_LABEL, brandMaps, heroVariant, mapColor, rgbToHsv, variantKey, LAC_CENTER } from '../src/features/boxes/variants'
import { PLATE, plateMask, tintPixels } from '../src/features/boxes/tint'
import { CUES, SFX_NAMES } from '../src/features/boxes/sfxPlan'
import { PAL, ROOM } from '../src/features/boxes/palette'
import { HeroStage } from '../src/features/boxes/hero'
import { giftVariant, roomOf, roomVars, sigOf } from '../src/features/boxes/variants'
import { CLASSIC_ROOM, classicRoom } from '../src/features/boxes/palette'
import { typeBurst, TYPE_KINDS } from '../src/features/boxes/typeFx'
import { readFileSync } from 'node:fs'

const px = (...c: number[][]) => new Uint8ClampedArray(c.flatMap((x) => [...x, 255]))
const hueOf = (a: Uint8ClampedArray, i: number) => rgbToHsv([a[i * 4], a[i * 4 + 1], a[i * 4 + 2]])[0]

describe('box types (ws-boxtypes)', () => {
  it('eight types, each with its own name; the original is the chest exactly as drawn, with the original room', () => {
    expect(BOX_DESIGNS.length).toBe(8)
    const names = BOX_DESIGNS.map((d) => HERO_LABEL[d])
    expect(new Set(names).size).toBe(8)
    const g = heroVariant('gift')
    expect(g.lac).toBeNull(); expect(g.acc).toBeNull(); expect(g.metal).toBeNull()
    expect(variantKey(g)).toBe('orig')
    expect(g.light).toEqual(PAL.chestTurq); expect(g.glow2).toEqual(PAL.chestViolet)
    expect(g.room).toEqual(ROOM)
    for (const d of BOX_DESIGNS) {
      const v = heroVariant(d, { primary: [22, 184, 157], accent: [255, 209, 102] })
      expect(v.confetti.length).toBe(6)
      if (v.sig) expect(SFX_NAMES).toContain(v.sig)
      if (d !== 'gift') expect(variantKey(v)).not.toBe('orig')
    }
  })
  it('the original type leaves every pixel as it is', () => {
    const a = px([120, 70, 230], [70, 220, 200], [210, 210, 220], [255, 255, 255])
    const b = new Uint8ClampedArray(a)
    tintPixels(b, 4, 1, { lac: null, acc: null, metal: null })
    expect([...b]).toEqual([...a])
  })
  it('a type moves the lacquer and the accents, turns the frame to gold, keeps shading, and never touches the logo plate', () => {
    const v = heroVariant('treasure')
    // four pixels outside the plate (top-left corner of the image): violet lacquer, turquoise crystal, silver frame, white highlight
    const out = px([110, 60, 220], [70, 220, 200], [170, 172, 182], [250, 250, 252])
    tintPixels(out, 4, 1, v, [0.01, 0.01, 0.02, 0.005])
    expect(Math.abs(((hueOf(out, 0) - v.lac![0] + 540) % 360) - 180)).toBeLessThan(25) // lacquer: red
    expect(Math.abs(hueOf(out, 1) - 170)).toBeLessThan(20) // accent: teal
    const [mh, ms] = rgbToHsv([out[8], out[9], out[10]])
    expect(mh).toBeGreaterThan(25); expect(mh).toBeLessThan(55); expect(ms).toBeGreaterThan(0.2) // frame: gold
    expect(out[12]).toBeGreaterThan(235) // a highlight stays bright
    // the same turquoise and white inside the logo plate: unchanged (the logo's heart, dot and letters)
    const cx = (PLATE.x0 + PLATE.x1) / 2, cy = (PLATE.y0 + PLATE.y1) / 2
    expect(plateMask(cx, cy)).toBe(1); expect(plateMask(0.02, 0.02)).toBe(0)
    const logo = px([70, 220, 200], [255, 255, 255])
    tintPixels(logo, 2, 1, v, [cx, cy, 0.002, 0.002])
    expect([...logo]).toEqual([70, 220, 200, 255, 255, 255, 255, 255])
  })
  it('transparent pixels stay untouched; colours keep their order of brightness', () => {
    const a = new Uint8ClampedArray([110, 60, 220, 0, 60, 30, 120, 255, 170, 120, 255, 255])
    tintPixels(a, 3, 1, heroVariant('hanukkah'), [0, 0, 0.01, 0.01])
    expect([...a.slice(0, 4)]).toEqual([110, 60, 220, 0])
    const lum = (i: number) => 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]
    expect(lum(4)).toBeLessThan(lum(8))
  })
  it('the brand type takes the campaign colours; a grey campaign colour keeps the chest', () => {
    const { lac } = brandMaps([230, 90, 30], [255, 209, 102])
    expect(Math.round(lac[0])).toBe(Math.round(rgbToHsv([230, 90, 30])[0]))
    expect(brandMaps([128, 128, 128], [200, 200, 200]).lac).toEqual([LAC_CENTER, 1, 1, 1])
    const b1 = heroVariant('brand', { primary: [230, 90, 30], accent: [255, 209, 102] }), b2 = heroVariant('brand', { primary: [22, 184, 157], accent: [255, 209, 102] })
    expect(variantKey(b1)).not.toBe(variantKey(b2))
    expect(mapColor(PAL.chestViolet, null, LAC_CENTER)).toEqual(PAL.chestViolet)
  })
  it('five types add one of four signature sounds to the burst; the others keep the burst as it was', () => {
    expect(CUES.burst(3).map((c) => c.name)).toEqual(['gift-pop', 'sparkle']) // the gift box's pop (ws-giftbox)
    const sig = heroVariant('treasure').sig!
    const cues = CUES.burst(3, sig)
    expect(cues.map((c) => c.name)).toContain(sig)
    expect(cues.every((c) => c.gain <= 1)).toBe(true)
    expect(BOX_DESIGNS.filter((d) => heroVariant(d).sig).length).toBe(5)
    expect(new Set(BOX_DESIGNS.map((d) => heroVariant(d).sig).filter(Boolean)).size).toBe(4)
  })
  it('a typed stage runs every phase with its own particles (no layers yet: no wrong-colour chest is drawn)', () => {
    const calls: string[] = []
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? undefined : (...a: unknown[]) => { if (k === 'drawImage') calls.push('img'); return k === 'createLinearGradient' || k === 'createRadialGradient' ? { addColorStop() {} } : undefined }), set: () => true }) as unknown as CanvasRenderingContext2D
    const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: 360, height: 640 }), width: 0, height: 0 } as unknown as HTMLCanvasElement
    for (const d of BOX_DESIGNS) {
      const s = new HeroStage(canvas, { full: true, design: d, look: { primary: [22, 184, 157], accent: [255, 209, 102] } })
      let t = 1000; const run = (n: number) => { for (let i = 0; i < n; i++) { t += 16.7; s.frame(t, 1) } }
      run(3); s.tap(1); run(5); s.windup(); run(5); s.burst(4); run(40)
      if (s.vt.extra && s.vt.extra !== 'confetti' && s.vt.extra !== 'ice') expect(s.pool.some((p) => p.on && p.kind === ({ coin: 'coin', ember: 'ember', heart: 'heart' } as const)[s.vt.extra as 'coin'])).toBe(true)
      s.reveal({ kind: 'points', amount: 10 }); run(10); s.summary([{ kind: 'points', amount: 10 }]); run(10); s.settle()
    }
  })
  it('the room around the canvas comes from the canvas palette (variants/palette), never from boxes.css', () => {
    const look = { primary: [22, 184, 157] as [number, number, number], accent: [255, 209, 102] as [number, number, number] }
    // the active renderer is the gift (renderer.ts): the room and the signature come from its type (variants.giftVariant)
    for (const d of BOX_DESIGNS) {
      expect(roomOf(d, look)).toEqual(giftVariant(d, look).room)
      expect(roomVars(d, look)).toEqual({ '--box-room': giftVariant(d, look).room[0], '--box-night': giftVariant(d, look).room[1] })
      expect(sigOf(d, look)).toBe(giftVariant(d, look).sig)
    }
    expect(classicRoom('treasure', look.primary)).toEqual(CLASSIC_ROOM.treasure)
    expect(classicRoom('brand', look.primary)[0]).toMatch(/^rgb\(/)
    const css = readFileSync('src/features/boxes/boxes.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull()
  })
  it('the types\' burst particles live apart from the motion (typeFx.ts) and scale with the tier', () => {
    expect([...TYPE_KINDS].sort()).toEqual(['coin', 'ember', 'heart'])
    for (const d of BOX_DESIGNS) {
      const v = heroVariant(d, { primary: [230, 90, 30], accent: [255, 209, 102] })
      const a = typeBurst(v, 0.55), b = typeBurst(v, 1.15)
      expect(a.length).toBe(v.extra ? (v.extra === 'ice' ? 2 : 1) : 0)
      a.forEach((e, i) => expect(b[i].n).toBeGreaterThan(e.n))
    }
  })
})
