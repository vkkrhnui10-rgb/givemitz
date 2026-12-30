import { describe, expect, it } from 'vitest'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { lineFonts } from '../src/pages/dashboard/studio/fonts'
import { familyOf, setLineFace } from '../src/pages/dashboard/studio/proRender'
import { FLYER_FONT } from '../src/pages/dashboard/studio/util'
import type { ProDoc, ProLayer } from '../src/domain/studio'
import { shape, text } from '../src/pages/dashboard/studio/compose'
import { freeSide, hitAt, onLayer, scaled, seenBox, snapSeen, type Ink, type InkOf } from '../src/pages/dashboard/studio/ink'

const base = makeDocument({ type: 'achievement', title: 'א', headline: 'ב', metrics: [] }, { theme: 'youth', format: 'square' })
const doc = (...scene: ProLayer[]): ProDoc => ({ schema: 2, base, scene, assets: [] }) as never
// Letters 400 x 100 in the middle of a box that is much bigger than them.
const letters: Ink = { x0: -200, y0: -50, x1: 200, y1: 50, size: 100 }
const a = text('u-a', { x: 0.5, y: 0.3, w: 0.9, h: 0.4, text: 'א' }), b = text('u-b', { x: 0.5, y: 0.45, w: 0.9, h: 0.4, text: 'ב' })
const card = shape('u-card', { x: 0.5, y: 0.5, w: 0.8, h: 0.8 })
const ink: InkOf = (l) => (l.kind === 'text' ? letters : { x0: (-l.w * 1080) / 2, y0: (-l.h * 1080) / 2, x1: (l.w * 1080) / 2, y1: (l.h * 1080) / 2, size: 0 })

describe('picking by what is seen', () => {
  it('a tap takes the line under it, also where the box of another line covers it', () => {
    const d = doc(card, a, b)
    expect(hitAt(d, 0.5, 0.3, ink)).toBe('u-a')
    expect(hitAt(d, 0.5, 0.45, ink)).toBe('u-b')
    // between the lines and beside the letters is the card, not an invisible box
    expect(hitAt(d, 0.15, 0.3, ink)).toBe('u-card')
    expect(hitAt(d, 0.02, 0.3, ink)).toBeNull()
  })
  it('a near miss still takes the words, the nearest first', () => {
    const d = doc(card, a, b)
    expect(hitAt(d, 0.5, 0.3 - 60 / 1080, ink)).toBe('u-card')
    expect(hitAt(d, 0.5, 0.3 - 60 / 1080, ink, 20)).toBe('u-a')
    expect(hitAt(d, 0.5, 0.3 + 75 / 1080, ink, 60)).toBe('u-a')
    expect(hitAt(d, 0.5, 0.45 - 75 / 1080, ink, 60)).toBe('u-b')
  })
  it('hidden, locked and empty layers are never taken', () => {
    expect(hitAt(doc({ ...a, visible: false }), 0.5, 0.3, ink)).toBeNull()
    expect(hitAt(doc({ ...a, locked: true }), 0.5, 0.3, ink)).toBeNull()
    expect(hitAt(doc(a), 0.5, 0.3, () => null)).toBeNull()
  })
  it('follows the rotation', () => {
    const r = { ...a, rotation: 90 }
    expect(hitAt(doc(r), 0.5, 0.3 + 180 / 1080, ink)).toBe('u-a')
    expect(hitAt(doc(r), 0.5 + 180 / 1080, 0.3, ink)).toBeNull()
    const s = seenBox(doc(r), r, letters)
    expect(s.x1 - s.x0).toBeCloseTo(100 / 1080)
    expect(onLayer(doc(r), r, 0.5, 0.3 + 205 / 1080, letters, 8)).toBe(true)
  })
})

describe('moving and scaling by what is seen', () => {
  it('a corner follows the hand and the opposite one stays', () => {
    const d = doc(a), from = seenBox(d, a, letters)
    const p = scaled(d, a, letters, 'se', from.x1 + 200 / 1080, from.y1 + 50 / 1080)
    const n = { ...a, ...p } as typeof a, f = 1.5
    const to = seenBox(d, n, { x0: -200 * f, y0: -50 * f, x1: 200 * f, y1: 50 * f, size: 150 })
    expect(n.size).toBe(150)
    expect(to.x0).toBeCloseTo(from.x0); expect(to.y0).toBeCloseTo(from.y0)
    expect(to.x1).toBeCloseTo(from.x1 + 200 / 1080)
  })
  it('letters stay between 10 and 600', () => {
    expect((scaled(doc(a), a, letters, 'se', 5, 5) as { size: number }).size).toBeLessThanOrEqual(600)
    expect((scaled(doc(a), a, letters, 'se', -5, -5) as { size: number }).size).toBeGreaterThanOrEqual(10)
  })
  it('pulls to the page and to the letters of the others, not to their boxes', () => {
    const s = snapSeen(doc(a, b), 'u-b', 0.505, 0.7, ink, 0.012)
    expect(s.x).toBe(0.5)
    const left = snapSeen(doc(a, card), 'u-a', 0.05 + 200 / 1080 + 0.004, 0.3, ink, 0.012)
    expect(left.x).toBeCloseTo(0.05 + 200 / 1080)
    expect(snapSeen(doc(a, b), 'u-b', 0.505, 0.7, ink, 0).x).toBe(0.505)
  })
  it('the rotation handle never stands on another line', () => {
    expect(freeSide(doc(a), a, letters, ink, 40)).toBe('bottom')
    const under = { ...b, y: 0.3 + 100 / 1080 } as typeof b
    expect(freeSide(doc(a, under), a, letters, ink, 40)).toBe('top')
  })
})

describe('a font for one line', () => {
  const F = 'abcdef22-2222-4222-8222-222222222120'
  it('is a valid design; anything that is not a font id is not', () => {
    for (const font of ['brand', 'number', 'default', F]) expect(() => validatePro(doc({ ...a, font } as ProLayer))).not.toThrow()
    for (const font of ['Arial', '', F.toUpperCase(), null, 5]) expect(() => validatePro(doc({ ...a, font } as never))).toThrow()
  })
  it('is brought once for every line that asks, and drawn as the flyer’s own font until it arrives', () => {
    const d = doc({ ...a, font: F } as ProLayer, { ...b, font: F } as ProLayer, card)
    expect(lineFonts(d)).toEqual([F])
    const res = { font: 'Text', numberFont: 'Number' }
    expect(familyOf({ font: F }, res)).toBe('Text')
    setLineFace(F, 'Own')
    expect(familyOf({ font: F }, res)).toBe('Own')
    expect(familyOf({ font: 'number' }, res)).toBe('Number')
    expect(familyOf({ font: 'default' }, res)).toBe(FLYER_FONT)
  })
})
