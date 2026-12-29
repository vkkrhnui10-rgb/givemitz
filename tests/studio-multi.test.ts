/** Several layers at once, copy and paste, copy style, ready-made text designs (editor helpers, no DOM). */
import { describe, expect, it } from 'vitest'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import type { FlyerDoc, ProDoc, ProText } from '../src/domain/studio'
import { compose, image, recompose, shape, text } from '../src/pages/dashboard/studio/compose'
import { clearAutosave, readAutosave, writeAutosave } from '../src/pages/dashboard/studio/autosave'
import { COMBOS, align, applyStyle, boxAround, boxOf, combo, copyOf, distribute, layersIn, moveMany, paste, pickable, removeMany, styleOf, usedColors } from '../src/pages/dashboard/studio/multi'

const DRAFT = { type: 'achievement', title: 'מבצע', headline: 'עשינו', metrics: [{ value: '1,240', label: 'נקודות' }] }
const base = (format: FlyerDoc['format'] = 'square'): FlyerDoc => makeDocument(DRAFT, { theme: 'youth', format })
const withScene = (extra: ProDoc['scene'], format: FlyerDoc['format'] = 'square'): ProDoc => { const d = compose(base(format), { value: true, unit: true }); return { ...d, scene: [...d.scene, ...extra] } }
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9)

describe('several layers', () => {
  it('lines up with each other, or with the flyer when there is one', () => {
    const d = withScene([shape('u-a', { x: 0.3, y: 0.2, w: 0.2, h: 0.1 }), shape('u-b', { x: 0.6, y: 0.5, w: 0.1, h: 0.1 })])
    const l = align(d, ['u-a', 'u-b'], 'left')
    near(boxOf(l, l.scene.find((x) => x.id === 'u-b')!).x0, 0.2)
    const t = align(d, ['u-a', 'u-b'], 'top')
    near(t.scene.find((x) => x.id === 'u-b')!.y, 0.2)
    const one = align(d, ['u-a'], 'right')
    near(one.scene.find((x) => x.id === 'u-a')!.x, 0.9)
    const mid = align(d, ['u-a', 'u-b'], 'centerX')
    near(mid.scene.find((x) => x.id === 'u-a')!.x, mid.scene.find((x) => x.id === 'u-b')!.x)
  })
  it('a rotated layer lines up by its outline, not its middle', () => {
    const d = withScene([shape('u-a', { x: 0.5, y: 0.5, w: 0.2, h: 0.2, rotation: 45 })])
    const b = boxOf(d, d.scene.at(-1)!)
    expect(b.x1 - b.x0).toBeGreaterThan(0.28)
    const r = align(d, ['u-a'], 'left')
    near(boxOf(r, r.scene.at(-1)!).x0, 0)
  })
  it('spreads three or more evenly, keeping the ends', () => {
    const d = withScene([shape('u-a', { x: 0.1, y: 0.5, w: 0.1, h: 0.1 }), shape('u-b', { x: 0.25, y: 0.5, w: 0.1, h: 0.1 }), shape('u-c', { x: 0.9, y: 0.5, w: 0.1, h: 0.1 })])
    const n = distribute(d, ['u-a', 'u-b', 'u-c'], 'x')
    const xs = ['u-a', 'u-b', 'u-c'].map((id) => n.scene.find((l) => l.id === id)!.x)
    near(xs[0], 0.1); near(xs[2], 0.9); near(xs[1], 0.5)
    expect(distribute(d, ['u-a', 'u-b'], 'x')).toBe(d)
  })
  it('moves together, leaves locked ones, and picks by a dragged box', () => {
    const d = withScene([shape('u-a', { x: 0.2, y: 0.2, w: 0.1, h: 0.1 }), shape('u-b', { x: 0.4, y: 0.4, w: 0.1, h: 0.1, locked: true })])
    const m = moveMany(d, ['u-a', 'u-b'], 0.1, 0)
    near(m.scene.find((l) => l.id === 'u-a')!.x, 0.3)
    near(m.scene.find((l) => l.id === 'u-b')!.x, 0.4)
    expect(layersIn(d, { x0: 0.1, y0: 0.1, x1: 0.3, y1: 0.3 })).toEqual(['u-a'])
    expect(pickable(d)).not.toContain('u-b')
    expect(pickable(d)).not.toContain('photo')
    const g = boxAround(d, ['u-a', 'u-b'])!
    near(g.x0, 0.15); near(g.y0, 0.15); near(g.x1, 0.45); near(g.y1, 0.45)
  })
  it('removing hides template parts and deletes the rest', () => {
    const d = withScene([shape('u-a', { x: 0.2, y: 0.2, w: 0.1, h: 0.1 })])
    const n = removeMany(d, ['u-a', 'headline'])
    expect(n.scene.some((l) => l.id === 'u-a')).toBe(false)
    expect(n.scene.find((l) => l.id === 'headline')!.visible).toBe(false)
  })
})

describe('copy and paste', () => {
  it('never copies a number, turns template text into free text, and carries pictures', () => {
    const d0 = withScene([image('u-p', { x: 0.5, y: 0.5, w: 0.3, h: 0.3, source: 'a-1' })])
    const d: ProDoc = { ...d0, assets: [{ id: 'a-1', data: 'data:image/png;base64,AA==' }] }
    const c = copyOf(d, ['value', 'headline', 'u-p'])
    expect(c.layers.map((l) => l.kind)).toEqual(['text', 'image'])
    expect((c.layers[0] as ProText).binding).toBeNull()
    expect((c.layers[0] as ProText).text).toBe('עשינו')
    // the picture is gone from the design, the copy still brings it back
    const gone: ProDoc = { ...d, scene: d.scene.filter((l) => l.id !== 'u-p'), assets: [] }
    const r = paste(gone, c)
    expect(r.ids.length).toBe(2)
    expect(r.doc.assets.map((a) => a.id)).toEqual(['a-1'])
    expect(() => validatePro(r.doc)).not.toThrow()
    const full: ProDoc = { ...gone, assets: Array.from({ length: 12 }, (_, i) => ({ id: `a-x${i}`, data: 'data:image/png;base64,AA==' })) }
    expect(paste(full, c).skipped).toBe(1)
  })
})

describe('copy style', () => {
  it('goes from text to text and shape to shape only', () => {
    const d = withScene([
      text('u-t', { x: 0.5, y: 0.3, w: 0.5, h: 0.1, text: 'א', color: '#ff0000', size: 90, weight: 900, spacing: 4 }),
      text('u-u', { x: 0.5, y: 0.6, w: 0.5, h: 0.1, text: 'ב' }),
      shape('u-s', { x: 0.5, y: 0.8, w: 0.2, h: 0.1, fill: '#00ff00' }),
    ])
    const st = styleOf(d.scene.find((l) => l.id === 'u-t')!)
    const n = applyStyle(d, ['u-u', 'u-s'], st)
    const u = n.scene.find((l) => l.id === 'u-u') as ProText
    expect([u.color, u.size, u.weight, u.spacing, u.text]).toEqual(['#ff0000', 90, 900, 4, 'ב'])
    expect(n.scene.find((l) => l.id === 'u-s')).toEqual(d.scene.find((l) => l.id === 'u-s'))
    expect(usedColors(n)).toEqual(expect.arrayContaining(['#ff0000', '#00ff00']))
  })
})

describe('ready-made text designs', () => {
  it('every design in every size is valid, and they all start in the middle', () => {
    for (const f of ['square', 'portrait', 'story'] as const) {
      for (const c of COMBOS) {
        const ls = combo(c.id, f)
        expect(ls.length).toBeGreaterThan(1)
        expect(new Set(ls.map((l) => l.id)).size).toBe(ls.length)
        expect(ls.every((l) => l.id.startsWith('u-'))).toBe(true)
        const d = withScene(ls, f)
        expect(() => validatePro(d), `${c.id} ${f}`).not.toThrow()
        const b = boxAround(d, ls.map((l) => l.id))!
        expect(b.x0).toBeGreaterThan(0); expect(b.x1).toBeLessThan(1); expect(b.y0).toBeGreaterThan(0); expect(b.y1).toBeLessThan(1)
      }
    }
  })
})

describe('background blend', () => {
  it('stays right above the background picture when the template changes', () => {
    const b = { ...base(), background: 'data:image/png;base64,AA==' }
    const d = compose(b, { value: true })
    const withBg: ProDoc = { ...d, scene: [...d.scene.slice(0, 2), shape('u-bggrad', { x: 0.5, y: 0.5, w: 1, h: 1, locked: true, gradient: { from: '@accent', to: '@accent', angle: 90, fromOpacity: 0, toOpacity: 0.6 } }), ...d.scene.slice(2), text('u-t', { x: 0.5, y: 0.5, w: 0.3, h: 0.1, text: 'x' })] }
    const n = recompose(withBg, { ...b, theme: 'night' }, { value: true })
    expect(n.scene.slice(0, 3).map((l) => l.id)).toEqual(['photo', 'o-veil', 'u-bggrad'])
    expect(n.scene.at(-1)!.id).toBe('u-t')
    expect(() => validatePro(n)).not.toThrow()
  })
})

describe('unsaved copy on this device', () => {
  it('keeps a valid design, refuses a broken one, and clears only its own', () => {
    const doc = withScene([text('u-t', { x: 0.5, y: 0.5, w: 0.3, h: 0.1, text: 'x' })])
    const meta = { id: 'd1', version: 2, name: 'פלייר' }
    expect(writeAutosave('c1', { at: '2026-12-10T22:00:00.000Z', meta, doc })).toBe(true)
    expect(readAutosave('c1')?.meta).toEqual(meta)
    clearAutosave('c1', 'other')
    expect(readAutosave('c1')).not.toBeNull()
    clearAutosave('c1', 'd1')
    expect(readAutosave('c1')).toBeNull()
    localStorage.setItem('givemitz:studio-autosave:c2', JSON.stringify({ at: 'x', meta, doc: { schema: 2, scene: 'no' } }))
    expect(readAutosave('c2')).toBeNull()
  })
})

describe('finished designs', async () => {
  const { DESIGNS, applyDesign, designsFor, isDesignLayer, reformat, suited, withoutDesign } = await import('../src/pages/dashboard/studio/designs')
  const { EXTERNAL_FONTS } = await import('../src/domain/studioFonts')
  const PIC = 'data:image/png;base64,iVBORw0KGgo='
  const all = { value: true, unit: true, second: true, third: true }
  it('are valid in every size, with and without a number, with and without their pictures, and keep the person’s own layers', () => {
    for (const f of ['square', 'portrait', 'story'] as const) {
      const d = withScene([text('u-mine', { x: 0.5, y: 0.5, w: 0.3, h: 0.1, text: 'שלי' })], f)
      for (const x of DESIGNS) for (const has of [all, {}]) for (const pic of [PIC, null]) {
        const n = applyDesign(d, x, has, EXTERNAL_FONTS, () => pic)
        expect(() => validatePro(n), `${x.id} ${f}`).not.toThrow()
        expect(n.scene.some((l) => l.id === 'u-mine')).toBe(true)
        expect(n.base.content).toEqual(d.base.content)
        expect(n.base.fontId, `${x.id} text face`).toBeTruthy()
        expect(n.base.numberFontId, `${x.id} number face`).toBeTruthy()
      }
    }
  })
  it('one replaces another and leaves nothing behind; a background the person chose stays', () => {
    const d = withScene([]), a = DESIGNS.find((x) => x.id === 'gold')!, b = DESIGNS.find((x) => x.id === 'day')!
    const once = applyDesign(d, b, all, EXTERNAL_FONTS, () => PIC)
    const after = applyDesign(applyDesign(d, a, all, EXTERNAL_FONTS, () => PIC), b, all, EXTERNAL_FONTS, () => PIC)
    expect(after).toEqual(once)
    const clean = withoutDesign(after)
    expect(clean.scene.some(isDesignLayer)).toBe(false)
    expect(clean.assets).toEqual([])
    expect(withoutDesign(applyDesign(d, a, all, EXTERNAL_FONTS, () => PIC)).base.background).toBeNull()
    const own = applyDesign(d, a, all, EXTERNAL_FONTS, () => PIC), mine = 'data:image/png;base64,iVBORw0KGgoAAAA='
    expect(withoutDesign({ ...own, base: { ...own.base, background: mine } }).base.background).toBe(mine)
  })
  it('another size keeps every change, and circles stay round', () => {
    const plain = applyDesign(withScene([]), DESIGNS.find((x) => x.id === 'day')!, all, EXTERNAL_FONTS, () => PIC)
    const d = { ...plain, scene: [...plain.scene, shape('u-ring', { x: 0.5, y: 0.5, w: 0.6, h: 0.6, shape: 'ellipse' })] }
    expect(reformat(d, 'story', (name, r) => `${PIC.slice(0, -1)}${name}${Math.round(r * 9)}=`).base.background).toContain('day16')
    const red = { ...d, scene: d.scene.map((l) => (l.id === 'headline' ? { ...l, color: '#ff0000' } as ProText : l)) }
    const s = reformat(red, 'story')
    expect((s.scene.find((l) => l.id === 'headline') as ProText).color).toBe('#ff0000')
    const c = s.scene.find((l) => l.kind === 'shape' && l.shape === 'ellipse')!
    near(c.w * 1080, c.h * 1920)
    expect(reformat(s, 'square').scene.map((l) => +l.h.toFixed(9))).toEqual(red.scene.map((l) => +l.h.toFixed(9)))
    expect(() => validatePro(s)).not.toThrow()
  })
  it('a short number gets a wide face and its own places; a long one, or one with more lines, keeps the ordinary places', () => {
    for (const x of DESIGNS) {
      const two = suited(x, { value: '2', unit: 'שעות!' })
      expect(two.fonts[1]).toBe(x.short.number)
      for (const f of ['square', 'portrait', 'story'] as const) {
        const n = applyDesign(withScene([], f), two, { value: true, unit: true }, EXTERNAL_FONTS, () => PIC)
        expect(() => validatePro(n), `${x.id} ${f}`).not.toThrow()
        const y = (id: string) => n.scene.find((l) => l.id === id)!.y
        expect(y('headline')).toBeLessThan(y('value')); expect(y('value')).toBeLessThan(y('unit')); expect(y('unit')).toBeLessThan(y('footer'))
      }
      expect(suited(x, { value: '21,300' }).fonts).toEqual(x.fonts)
      expect(suited(x, { value: '21,300', second: '311 מעשים' })).toBe(x)
      expect(suited(x, {})).toBe(x)
      expect(suited(x, { value: '24', second: '311 מעשים' }).places).toEqual(x.places)
    }
  })
  it('are found by the words of a request', () => {
    expect(designsFor('סיכום יום').map((x) => x.id)).toContain('day')
    expect(designsFor('הגענו ליעד').map((x) => x.id)).toContain('sky')
    expect(designsFor('משהו יוקרתי').map((x) => x.id)).toContain('gold')
  })
  it('the campaign’s own photograph takes the place of our sky, and stays when the design goes', () => {
    const d = withScene([]), photo = 'data:image/png;base64,iVBORw0KGgoAAAA=', x = DESIGNS.find((q) => q.id === 'gold')!
    const n = applyDesign({ ...d, base: { ...d.base, background: photo } }, x, all, EXTERNAL_FONTS, () => PIC)
    expect(n.base.background).toBe(photo)
    expect(reformat(n, 'story', () => PIC).base.background).toBe(photo)
    expect(withoutDesign(n).base.background).toBe(photo)
  })
})

describe('one font, several thicknesses', async () => {
  const { EXTERNAL_FONTS, thicknesses, weightChoices, weightOf } = await import('../src/domain/studioFonts')
  const f = (family: string) => EXTERNAL_FONTS.find((x) => x.family === family)!
  it('gathers the cuts of a family, and keeps the chosen one in its place', () => {
    expect(thicknesses(f('yavin-regular')).map((x) => [x.weight, x.font.family])).toEqual([[400, 'yavin-regular'], [700, 'yavin-bold'], [900, 'yavin-black']])
    expect(thicknesses(f('leon-thin')).map((x) => x.font.family)).toEqual(['leon-thin', 'leon-bold', 'leon-heavy'])
    expect(thicknesses(f('leon-productbold')).map((x) => x.font.family)).toEqual(['leon-productregular', 'leon-productbold', 'leon-productheavy'])
    expect(thicknesses(f('ella-italic')).map((x) => x.font.family)).toEqual(['ella-italic', 'ella-bolditalic'])
    for (const x of EXTERNAL_FONTS) expect(thicknesses(x).find((t) => t.weight === weightOf(x))?.font).toBe(x)
  })
  it('widths are not thicknesses, and a font with one cut offers no choice', () => {
    expect(weightChoices(f('nitzotz-superwide'))).toEqual([])
    expect(weightChoices(f('sn-balon'))).toEqual([])
    expect(weightChoices(null).map((x) => x.weight)).toEqual([400, 700, 900])
  })
})
