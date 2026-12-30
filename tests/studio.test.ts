/**
 * Studio contract tests (mocked transport, demo storage). Not Edge/DB acceptance: it proves the web side sends
 * schema-1 documents the server validator accepts, never asks for AI, checks every receipt and keeps facts out
 * of saved documents.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDocument, validateDocument, switchTheme, factsFor } from 'gm/studio/editor-model.mjs'
import { createLiveAdapter } from '../src/api/live/liveAdapter'
import { createDemoStudio } from '../src/api/demoStudio'
import { RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import { errorText } from '../src/lib/errors'
import type { Campaign, Snapshot } from '../src/domain/app'
import type { FlyerDoc } from '../src/domain/studio'
import { LAYOUTS, layoutOf, suggestTemplates, templateDoc } from '../src/pages/dashboard/studio/layouts'
import { LOOKS } from '../src/pages/dashboard/studio/render'
import { compose, hasExtras, recompose, syncBase, text } from '../src/pages/dashboard/studio/compose'
import { moveLayer } from '../src/pages/dashboard/studio/proEdit'
import { boxInk, hitAt } from '../src/pages/dashboard/studio/ink'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { applyLayout } from '../src/pages/dashboard/studio/layouts'
import { applyLook } from '../src/pages/dashboard/studio/render'

const URL_ = 'https://abcdefghijklmnop.supabase.co/'
const KEY = 'sb_publishable_test_key_123'
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const USER = U(1), SESSION = U(2), CAMPAIGN = U(10), DOC = U(20)
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const DRAFT = { type: 'achievement', title: 'מלחמת השבטים', headline: 'תראו כמה עשינו', primary: null, metrics: [{ value: '1,240', label: 'נקודות' }, { value: '310', label: 'מעשים' }], as_of: '2026-12-10T20:00:00.000Z', phase: 'active', group_scoped: false, requires_review: true, generation: 'template' }

type Handler = (body: Record<string, any>) => Response
function harness(handlers: Record<string, Handler>) {
  const calls: { url: string; body: Record<string, any> }[] = []
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : {}
    calls.push({ url: String(input), body })
    const h = handlers[body.action]
    return h ? h(body) : json({ code: 'INVALID_INPUT', error: 'unexpected ' + body.action }, 400)
  }) as unknown as typeof fetch
  const api = createLiveAdapter({ projectUrl: URL_, publishableKey: KEY, turnstileSiteKey: null, publicOrigin: null, accepted: {} }, {
    fetchImpl,
    session: { read: async () => ({ userId: USER, sessionId: SESSION, accessToken: 'header.payload.sig', email: 'a@b.co', emailVerified: true, name: 'מנהלת' }) } as any,
  })
  return { api, calls }
}
const doc = (): FlyerDoc => makeDocument(DRAFT, { theme: 'youth', format: 'square' })

describe('documents', () => {
  it('a new flyer is a valid schema-1 document with no numbers in it', () => {
    const d = doc()
    expect(validateDocument(d).schema).toBe(1)
    expect(JSON.stringify(d)).not.toContain('1,240')
    expect(factsFor({ metrics: DRAFT.metrics }).value).toBe('1,240')
    expect(validateDocument(switchTheme(d, 'night')).theme).toBe('night')
  })
})

describe('live studio', () => {
  it('reads options and facts from campaign-workspace without asking for AI', async () => {
    const h = harness({
      'studio-draft-options': () => json({ types: ['achievement', 'goal', 'bogus'], group_scoped: false }),
      'studio-message-options': () => json({ types: ['achievement', 'participants'], group_scoped: false }),
      'studio-draft': () => json(DRAFT),
    })
    const o = await h.api.studio.options(CAMPAIGN)
    expect(o.flyer).toEqual(['achievement', 'goal'])
    expect(o.message).toEqual(['achievement', 'participants'])
    const d = await h.api.studio.draft(CAMPAIGN, 'achievement')
    expect(d.metrics[0]).toEqual({ value: '1,240', label: 'נקודות' })
    for (const c of h.calls) { expect(c.body.ai).toBeUndefined(); expect(c.body.campaign_id).toBe(CAMPAIGN) }
    expect(h.calls.every((c) => c.url.endsWith('/functions/v1/campaign-workspace'))).toBe(true)
  })
  it('a draft that is not marked for review is not shown', async () => {
    const h = harness({ 'studio-draft': () => json({ ...DRAFT, requires_review: false }) })
    await expect(h.api.studio.draft(CAMPAIGN, 'achievement')).rejects.toBeInstanceOf(UnavailableError)
  })
  it('saves through studio-editor and trusts only the exact receipt', async () => {
    let answer: Record<string, unknown> = { id: DOC, name: 'הישג', version: 1 }
    const h = harness({ save: () => json(answer) })
    const m = await h.api.studio.save(CAMPAIGN, { id: DOC, version: 0, name: ' הישג ', document: doc() })
    expect(m).toMatchObject({ id: DOC, version: 1, name: 'הישג' })
    const sent = h.calls[0]
    expect(sent.url).toMatch(/\/functions\/v1\/studio-editor$/)
    expect(sent.body).toMatchObject({ action: 'save', campaign_id: CAMPAIGN, id: DOC, version: 0, name: 'הישג' })
    expect(sent.body.document.schema).toBe(1)
    answer = { id: DOC, name: 'הישג', version: 5 }
    await expect(h.api.studio.save(CAMPAIGN, { id: DOC, version: 1, name: 'הישג', document: doc() })).rejects.toBeInstanceOf(UncertainError)
  })
  it('saves the campaign template to the brand kit and trusts only the exact receipt', async () => {
    let answer: Record<string, unknown> = { brand: null, version: 4, can_edit: true }
    const h = harness({ 'brand-save': (b) => json({ ...answer, brand: b.brand }) })
    const brand = { schema: 1 as const, theme: 'night' as const, palette: { bg: '#101a3d', accent: '#ffc933' }, fontId: null, numberFontId: null, logo: null, background: null }
    const r = await h.api.studio.saveBrand(CAMPAIGN, brand, 3)
    expect(r).toMatchObject({ version: 4, canEdit: true, brand: { theme: 'night' } })
    expect(h.calls[0].body).toMatchObject({ action: 'brand-save', campaign_id: CAMPAIGN, version: 3, brand: { theme: 'night' } })
    answer = { brand: null, version: 9, can_edit: true }
    await expect(h.api.studio.saveBrand(CAMPAIGN, brand, 3)).rejects.toBeInstanceOf(UncertainError)
    await expect(h.api.studio.saveBrand(CAMPAIGN, { ...brand, palette: { bg: 'red', accent: '#fff' } }, 3)).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls.length).toBe(2)
  })
  it('a version conflict is a refusal with its own Hebrew text, not a success', async () => {
    const h = harness({ save: () => json({ code: 'LIMIT_OR_CONFLICT', error: 'x' }, 409) })
    const e = await h.api.studio.save(CAMPAIGN, { id: DOC, version: 1, name: 'a', document: doc() }).catch((x) => x)
    expect(e).toBeInstanceOf(RejectedError)
    expect(errorText(e)).toContain('20 עיצובים')
  })
  it('an invalid document never leaves the browser', async () => {
    const h = harness({})
    const bad = { ...doc(), content: { ...doc().content, badge: 'x'.repeat(41) } }
    await expect(h.api.studio.save(CAMPAIGN, { id: DOC, version: 0, name: 'a', document: bad })).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls).toHaveLength(0)
  })
  it('opens schema-1 documents and refuses newer ones honestly', async () => {
    let document: unknown = doc()
    const h = harness({ get: () => json({ id: DOC, name: 'a', version: 2, document }), list: () => json([{ id: DOC, name: 'a', version: 2, updated_at: '2026-12-10T20:00:00Z' }]) })
    expect((await h.api.studio.list(CAMPAIGN))[0]).toMatchObject({ id: DOC, version: 2 })
    expect((await h.api.studio.get(CAMPAIGN, DOC)).document.theme).toBe('youth')
    document = { schema: 2, base: doc(), scene: {}, assets: {} }
    await expect(h.api.studio.get(CAMPAIGN, DOC)).rejects.toMatchObject({ code: 'STUDIO_NEWER_FORMAT' })
  })
})

describe('demo studio', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
  })
  const camp = { id: 'demo', name: 'דוגמה', state: 'active', startsAt: new Date(Date.now() - 36e5).toISOString(), durationHours: 72, goal: { label: 'מעשים', target: 1000 } } as unknown as Campaign
  const snap = { participants: 40, approvedPoints: 900, approvedReports: 300, goalValue: 300 } as unknown as Snapshot
  const s = createDemoStudio({ get: async () => camp, snap: async () => snap })
  it('keeps versions, refuses a stale save and caps at 20', async () => {
    const m = await s.save('demo', { id: DOC, version: 0, name: 'א', document: doc() })
    expect(m.version).toBe(1)
    await expect(s.save('demo', { id: DOC, version: 0, name: 'א', document: doc() })).rejects.toMatchObject({ code: 'LIMIT_OR_CONFLICT' })
    for (let i = 21; i < 40; i++) await s.save('demo', { id: U(i), version: 0, name: 'x', document: doc() })
    await expect(s.save('demo', { id: U(99), version: 0, name: 'x', document: doc() })).rejects.toMatchObject({ code: 'LIMIT_OR_CONFLICT' })
    await s.remove('demo', DOC, 1)
    expect((await s.list('demo')).length).toBe(19)
  }, 30000)
  it('offers goal only when the campaign has one and computes it from the marked demo numbers', async () => {
    expect((await s.options('demo')).flyer).toContain('goal')
    expect((await s.draft('demo', 'goal')).metrics[0].value).toBe('30%')
  })
})

describe('templates', () => {
  it('every look on every layout in every size is a document the server accepts', () => {
    for (const format of ['square', 'portrait', 'story'] as const) {
      const d = makeDocument(DRAFT, { theme: 'youth', format })
      for (const look of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) for (const layout of LAYOUTS) {
        const t = templateDoc(d, { look, layout })
        expect(() => validateDocument(t)).not.toThrow()
        expect(t.theme).toBe(look)
        expect(layoutOf(t)).toBe(layout)
        expect(t.content).toEqual(d.content)
      }
    }
  })
  it('suggestions follow the words of the request, and always give four choices', () => {
    const lux = suggestTemplates('משהו יוקרתי עם המספר בגדול', 'youth')
    expect(lux).toHaveLength(4)
    expect(lux[0]).toEqual({ look: 'premium', layout: 'hero' })
    expect(new Set(suggestTemplates('', 'night').map((t) => t.look)).size).toBe(4)
    expect(suggestTemplates('', 'night')[0].look).toBe('night')
  })
})

describe('layers (schema 2)', () => {
  it('every template becomes valid layers in every size, and its schema-1 base round-trips', () => {
    for (const format of ['square', 'portrait', 'story'] as const) {
      const d = makeDocument(DRAFT, { theme: 'youth', format })
      for (const look of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) for (const layout of LAYOUTS) {
        const base = applyLayout(applyLook(d, look), layout)
        for (const has of [{ value: true, unit: true }, { value: true, unit: true, second: true, third: true }, {}]) {
          const pro = compose(base, has)
          expect(() => validatePro(pro)).not.toThrow()
          expect(() => validateDocument(syncBase(pro))).not.toThrow()
          expect(hasExtras(pro, has)).toBe(false)
        }
      }
    }
  })
  it('added layers survive a template change, and make the design more than schema 1 can hold', () => {
    const base = makeDocument(DRAFT, { theme: 'youth', format: 'square' })
    const pro = compose(base, { value: true, unit: true })
    const mine = { ...pro, scene: [...pro.scene, text('u-1', { x: 0.5, y: 0.5, w: 0.5, h: 0.1, text: 'שלום', rotation: 12 })] }
    expect(hasExtras(mine, { value: true, unit: true })).toBe(true)
    const next = recompose(mine, applyLook(base, 'night'), { value: true, unit: true })
    expect(next.scene.at(-1)?.id).toBe('u-1')
    expect(next.base.theme).toBe('night')
    expect(() => validatePro(next)).not.toThrow()
    // a moved template text is kept by schema 1 too
    const moved = { ...pro, scene: pro.scene.map((l) => (l.id === 'headline' ? { ...l, y: 0.4 } : l)) }
    expect(syncBase(moved).layers.find((l) => l.id === 'headline')!.y).toBeCloseTo(0.4)
  })
  it('taps reach the top layer, but not the background, and layers reorder above it', () => {
    const base = { ...makeDocument(DRAFT, { theme: 'premium', format: 'square' }), background: null }
    const pro = compose(base, { value: true, unit: true })
    const v = pro.scene.find((l) => l.id === 'value')!
    expect(hitAt(pro, v.x, v.y, (l) => boxInk(pro, l))).toBe('value')
    // inside a frame (not on its line) a tap goes through it
    expect(hitAt(pro, 0.5, 0.97, (l) => boxInk(pro, l))).not.toBe('o-frame')
    const back = moveLayer(pro, 'value', 'back')
    expect(back.scene[0].id).toBe('value')
  })
})
