import { beforeEach, describe, expect, it } from 'vitest'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import type { ProDoc, ProText } from '../src/domain/studio'
import { EXTERNAL_FONTS } from '../src/domain/studioFonts'
import { compose, image, shape, text } from '../src/pages/dashboard/studio/compose'
import { blankPage, fromTemplate, hasLogoPlace, toTemplate } from '../src/pages/dashboard/studio/ownTemplates'
import { isDesignLayer, withoutDesign } from '../src/pages/dashboard/studio/designs'
import { templateFrom } from '../src/api/live/studio'
import { api } from '../src/api'

const PIC = 'data:image/png;base64,iVBORw0KGgo=', BG = 'data:image/png;base64,iVBORw0KGgoAAAAA', LOGO = 'data:image/png;base64,iVBORw0KGgoAAAA='
const has = { value: true, unit: true }
const flyer = (title: string, format: 'square' | 'portrait' | 'story' = 'square', logo: string | null = null): ProDoc =>
  compose({ ...makeDocument({ type: 'achievement', title, headline: 'מה עשינו', metrics: [] }, { theme: 'youth', format }), logo } as never, has)
const mine = (): ProDoc => {
  const d = flyer('הקמפיין שלי', 'square', LOGO), f = EXTERNAL_FONTS[0]
  return { ...d, base: { ...d.base, background: BG, fontId: f.id, content: { ...d.base.content, footer: 'שורה שלי' } }, assets: [{ id: 'a-1', data: PIC }, { id: 'qr-1', data: `${PIC.slice(0, -1)}A=` }],
    scene: [image('photo', { x: 0.5, y: 0.5, w: 1, h: 1 }), ...d.scene, shape('u-box', { x: 0.5, y: 0.5, w: 0.3, h: 0.3 }), text('u-free', { x: 0.5, y: 0.2, w: 0.4, h: 0.1, text: 'מילים חופשיות' }),
      image('u-pic', { x: 0.2, y: 0.2, w: 0.2, h: 0.2, source: 'a-1' }), image('u-qr', { x: 0.8, y: 0.8, w: 0.2, h: 0.2, source: 'qr-1' }), text('u-cap', { x: 0.8, y: 0.9, w: 0.4, h: 0.05, text: 'סורקים ומצטרפים' })] }
}

describe('templates made in the editor', () => {
  beforeEach(() => localStorage.clear())
  it('a template keeps the design and leaves the campaign out', () => {
    const t = toTemplate(mine())
    expect(t.base.logo).toBeNull()
    expect(t.base.content.title).toBe('')
    expect(JSON.stringify(t)).not.toContain('הקמפיין שלי')
    expect(t.assets.map((a) => a.id)).toEqual(['a-1'])
    expect(t.scene.some((l) => l.id === 'u-qr' || l.id === 'u-cap')).toBe(false)
    expect(t.scene.some((l) => l.id === 'u-free')).toBe(true)
    expect(hasLogoPlace(t)).toBe(true)
    // a code that was copied carries another name: it is known by its picture
    const copied = mine(); copied.assets[1].id = 'a-2'; copied.scene = copied.scene.map((l) => (l.id === 'u-qr' ? { ...l, source: 'a-2' } as never : l))
    expect(toTemplate(copied, new Set([copied.assets[1].data])).assets).toHaveLength(1)
  })
  it('on another campaign it takes that campaign’s name, words, logo and size, and is valid in every size', () => {
    const t = toTemplate(mine())
    for (const f of ['square', 'portrait', 'story'] as const) for (const logo of [LOGO, null]) for (const h of [has, {}]) {
      const other = flyer('קמפיין אחר', f, logo)
      const d = { ...other, assets: [{ id: 't0', data: LOGO }], scene: [...other.scene, image('u-own', { x: 0.1, y: 0.9, w: 0.1, h: 0.1, source: 't0' })] }
      const n = fromTemplate(d, t, h, EXTERNAL_FONTS)
      expect(() => validatePro(n)).not.toThrow()
      expect(n.base.format).toBe(f)
      expect(n.base.content.title).toBe('קמפיין אחר')
      expect(n.base.content.footer).toBe(other.base.content.footer)
      expect(n.base.logo).toBe(logo)
      expect(n.base.fontId).toBe(EXTERNAL_FONTS[0].id)
      expect(n.assets).toHaveLength(2)
      const pic = n.scene.find((l) => l.id === 'u-rd-t-pic') as { source: string }
      expect(n.assets.find((a) => a.id === pic.source)?.data).toBe(PIC)
      expect((n.scene.find((l) => l.id === 'u-own') as { source: string }).source).toBe('t0')
    }
  })
  it('the next design takes it away whole, and the person’s own layers stay', () => {
    const d = flyer('אחר')
    const n = fromTemplate({ ...d, scene: [...d.scene, shape('u-own', { x: 0.5, y: 0.5, w: 0.1, h: 0.1 })] }, toTemplate(mine()), has, EXTERNAL_FONTS)
    const clean = withoutDesign(n)
    expect(clean.scene.some(isDesignLayer)).toBe(false)
    expect(clean.base.background).toBeNull()
    expect(clean.assets).toEqual([])
    expect(clean.scene.some((l) => l.id === 'u-own')).toBe(true)
  })
  it('editing a template and saving it again changes nothing by itself', () => {
    const t = toTemplate(mine()), again = toTemplate(fromTemplate(flyer('אחר', 'square', LOGO), t, has, EXTERNAL_FONTS, 'template'))
    expect(again.scene).toEqual(t.scene.map((l) => (l.kind === 'image' && l.source === 'a-1' ? { ...l, source: 't0' } : l)))
    expect(again.base.content).toEqual(t.base.content)
  })
  it('a missing number leaves no hole, and an unknown font falls back', () => {
    const t = toTemplate(mine()), n = fromTemplate(flyer('אחר'), t, {}, [])
    const h = (d: ProDoc) => (d.scene.find((l) => l.id === 'headline') as ProText).h
    expect(h(n)).toBeGreaterThan(h(t))
    expect(n.base.fontId).toBeNull()
    expect(blankPage(mine()).scene.every((l) => l.id === 'logo' || (l.kind === 'text' && l.binding))).toBe(true)
  })
  it('is saved, hidden and removed, and a stale edit is refused', async () => {
    const id = crypto.randomUUID(), document = toTemplate(mine())
    const m = await api.studio.saveTemplate('demo', { id, version: 0, name: ' יפה ', moment: 'daily', active: true, document })
    expect(m).toMatchObject({ name: 'יפה', version: 1 })
    const h = await api.studio.saveTemplate('demo', { ...m, active: false, document: null })
    expect((await api.studio.templates('demo')).items).toEqual([h])
    expect(await api.studio.template('demo', id, 2)).toEqual(document)
    await expect(api.studio.saveTemplate('demo', { ...m, document: null })).rejects.toThrow()
    await api.studio.removeTemplate('demo', id, 2)
    expect((await api.studio.templates('demo')).items).toEqual([])
  })
  it('a malformed server answer is not trusted', () => {
    const ok = { id: crypto.randomUUID(), name: 'א', moment: 'daily', active: true, version: 1 }
    expect(templateFrom(ok).name).toBe('א')
    for (const bad of [{ ...ok, moment: 'x' }, { ...ok, version: 0 }, { ...ok, active: 1 }, { ...ok, id: 'x' }, null]) expect(() => templateFrom(bad)).toThrow()
  })
})
