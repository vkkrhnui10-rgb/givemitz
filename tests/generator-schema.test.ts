/**
 * Generator schema and wiring: validate/normalize against the real wizard + server limits, the ready library,
 * text-to-design, blueprint → CampaignInput / plan, plan size, the live API acknowledgments, the demo store
 * (templates + duplication without personal data), and agreement with the Edge-side validator (same rules).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { analyze } from '../src/features/generator/analyze'
import { buildBlueprint } from '../src/features/generator/build'
import { normalize, validate } from '../src/features/generator/validate'
import { LIBRARY, fromLibrary } from '../src/features/generator/library'
import { textToDesign } from '../src/features/generator/textToDesign'
import { fitPlan, planOf, toCampaignInput } from '../src/features/generator/apply'
import { fillCertificate, withLink } from '../src/features/generator/messages'
import { aiProvider, rulesProvider } from '../src/features/generator/provider'
import { createLiveGenerator } from '../src/api/live/generator'
import { createDemoGenerator } from '../src/api/demoGenerator'
import { demoAdapter } from '../src/api/demoAdapter'
import { draftFromInput } from '../src/api/live/mappers'
import { RejectedError, UnavailableError } from '../src/api/contracts'
// The Edge validator (Deno module) is plain JS: the same file runs here.
import { validateBlueprintShape } from '../backend/unified/supabase/functions/_shared/generator-ai.mjs'

const TODAY = '2026-11-20'
const OWNER = 'מבצע חנוכה לסניף לשבוע, שישה שבטים, תחרות ביניהם על לימוד תורה, תפילה ומעשים טובים, משימות יומיות, דרגות, תיבות הפתעה, פרס לשבט המנצח, הפתעה בכל יום ופליירים'
const bp = () => buildBlueprint(analyze(OWNER, TODAY), TODAY)

describe('schema', () => {
  it('rejects what the server would refuse, with Hebrew messages', () => {
    const b = bp()
    const bad = validate({ ...b, name: 'א', tasks: [], competition: 'group', groups: [{ name: 'א', color: 'spark' }], rules: 'ראו https://x.example', levels: [{ at: 5, name: 'א', icon: '⭐' }, { at: 1, name: 'ב', icon: '⭐' }], doubleHours: [{ day: 30, hour: 19 }] })
    expect(bad.ok).toBe(false)
    expect(bad.errors.map((e) => e.path)).toEqual(expect.arrayContaining(['name', 'tasks', 'groups', 'rules', 'levels', 'doubleHours']))
    expect(bad.errors.every((e) => /[א-ת]/.test(e.message))).toBe(true)
    const t = validate({ ...b, tasks: [{ ...b.tasks[0], points: 5000 }, { ...b.tasks[1], quiz: { question: 'ש', options: ['א', 'א'], correct: 'ב' } }] })
    expect(t.errors.map((e) => e.path)).toEqual(expect.arrayContaining(['tasks.0.points', 'tasks.1.quiz']))
    expect(validate({ ...b, tasks: Array.from({ length: 13 }, (_, k) => ({ ...b.tasks[0], key: `t${k}`, title: `משימה ${k}` })) }).errors[0].path).toBe('tasks')
  })
  it('a week on the free plan is a warning (paid flow), not an error', () => {
    const v = validate(bp())
    expect(v.ok).toBe(true)
    expect(v.warnings.some((w) => w.path === 'days')).toBe(true)
  })
  it('normalize repairs foreign/garbage input (template, AI) into a valid draft', () => {
    for (const raw of [null, {}, { name: '<b>x</b>', tasks: [{ title: 'a', points: 1e9, repeat: 'weird', kind: 'hack' }], competition: 'group', groups: [{ name: 'רק אחת' }], days: 99, occasion: 'nope', levels: [{ at: 3 }] }, { ...bp(), schema: 1 }]) {
      const n = normalize(raw, TODAY)
      expect(validate(n).errors).toEqual([])
    }
    const n = normalize({ name: 'שם', tasks: [{ title: 'x', points: 1e9, repeat: 'daily', dailyLimit: 900 }] }, TODAY)
    expect(n.tasks[0]).toMatchObject({ points: 1000, dailyLimit: 50 })
    expect(normalize({ name: 'שם', startDate: '2020-01-01' }, TODAY).startDate).toBe(TODAY)
  })
  it('every draft the rules engine makes also passes the Edge validator (one schema)', () => {
    const drafts = [bp(), ...LIBRARY.map((t) => fromLibrary(t.id, TODAY)!)]
    for (const d of drafts) {
      const { startDate: _s, ...rest } = d
      expect(validateBlueprintShape(JSON.parse(JSON.stringify(rest))), d.name).toEqual([])
    }
    expect(validateBlueprintShape({ ...bp(), rules: 'https://x' })).toContain('not_plain_text')
  })
})

describe('ready-made library', () => {
  it('has the 15 owner-requested templates, each a full valid draft with tasks, points, goals, levels, rules, design and messages', () => {
    const ids = LIBRARY.map((t) => t.id)
    expect(ids).toEqual(['lib-tehillim', 'lib-torah', 'lib-good-deeds', 'lib-prayer', 'lib-hanukkah', 'lib-purim', 'lib-tu-bishvat', 'lib-pesach', 'lib-shavuot', 'lib-elul', 'lib-summer', 'lib-tribes', 'lib-school', 'lib-reading', 'lib-volunteer', 'lib-sick', 'lib-emergency', 'lib-memorial', 'lib-remote', 'lib-remote-strength', 'lib-shared', 'lib-city-schools', 'lib-city-movements', 'lib-city-goal']) // ws-schools: + remote learning; ws-city: + three city templates
    for (const t of LIBRARY) {
      const b = fromLibrary(t.id, TODAY)!
      expect(validate(b).errors, t.id).toEqual([])
      expect(b.tasks.length, t.id).toBeGreaterThanOrEqual(2)
      expect(b.rules.length, t.id).toBeGreaterThan(100)
      expect(b.messages.opening, t.id).toContain('[קישור לקמפיין]')
      expect(b.levels.length, t.id).toBeGreaterThanOrEqual(2)
      expect(b.source).toBe('template')
      expect(b.name).toBe(t.name)
    }
  })
  it('respectful campaigns (sick, memorial, emergency, shared goal) have no competition, prizes or surprise boxes', () => {
    for (const id of ['lib-sick', 'lib-memorial', 'lib-emergency', 'lib-shared']) {
      const b = fromLibrary(id, TODAY)!
      expect(b.competition, id).toBe('none')
      expect(b.prizes, id).toEqual([])
      expect(b.boxes, id).toBeNull()
    }
    expect(fromLibrary('lib-memorial', TODAY)!.messages.closing).not.toMatch(/🎉|כל הכבוד!/)
  })
})

describe('text to design (studio seam)', () => {
  it('turns a sentence into occasion, palette, headline and numbers', () => {
    const d = textToDesign(OWNER)
    expect(d).toMatchObject({ occasion: 'hanukkah', palette: { bg: '#0B1E4B', accent: '#F5B82E' }, headline: 'מבצע חנוכה לסניף לשבוע', mood: 'festive', studioTheme: 'night' })
    expect(d.numbers).toEqual(expect.arrayContaining(['6 שבטים', 'שבוע']))
    expect(textToDesign('יעד של 5,000 פרקי תהילים לרפואה').numbers).toContain('5,000')
    expect(textToDesign('').headline.length).toBeGreaterThan(2)
  })
})

describe('apply: the normal create path and the plan', () => {
  it('maps to the wizard input; the live draft builder accepts it', () => {
    const b = { ...bp(), startDate: '2027-12-25' }
    const input = toCampaignInput(b, TODAY, 'hanukkah-op')
    expect(input).toMatchObject({ name: b.name, orgKind: 'youth', template: 'night', competition: 'group', plan: 'free', durationHours: 72 })
    expect(input.groups).toHaveLength(6)
    expect(input.tasks).toHaveLength(b.tasks.length)
    const draft = draftFromInput(input, { autoApproval: false })
    expect(draft.tasks.every((t) => t.approval === 'MANUAL')).toBe(true)
    expect(draft).toMatchObject({ duration_hours: 72, start_mode: '2027-12-25', theme_key: 'night' })
    expect(draft.groups.map((g) => g.name)).toEqual(b.groups.map((g) => g.name))
  })
  it('plan: future double hours only, plain text, under the Edge request limit', () => {
    const b = { ...bp(), startDate: '2026-12-05', doubleHours: [{ day: 0, hour: 19 }, { day: 3, hour: 18 }] }
    const now = new Date(2026, 11, 5, 20, 0).getTime() // day 0 at 19:00 already passed
    const p = planOf(b, TODAY, now)
    expect(p.double_hours).toHaveLength(1)
    expect(p.double_hours![0].starts_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(JSON.stringify(p)).not.toMatch(/https?:|</)
    const month = { ...fromLibrary('lib-summer', TODAY)! }
    const fitted = fitPlan(planOf(month, TODAY), 14_500)
    expect(new TextEncoder().encode(JSON.stringify({ plan: fitted })).length).toBeLessThan(15_000)
    expect(fitted.messages?.daily.length).toBe(30)
  })
  it('certificates and links', () => {
    const c = bp().certificate
    expect(fillCertificate(c, { name: 'נועם', group: 'שבט לוי', points: 120 })).toContain('נועם (שבט לוי)')
    expect(fillCertificate(c, { name: 'נועם', points: 120 })).not.toContain('120')
    expect(fillCertificate(c, { name: 'נועם', points: 120, showPoints: true })).toContain('120')
    expect(fillCertificate(c, { group: 'שבט לוי', points: 900, showPoints: true }, true)).toContain('שבט לוי')
    expect(withLink('הצטרפו: [קישור לקמפיין]', 'https://g.example/#/c/x')).toBe('הצטרפו: https://g.example/#/c/x')
  })
})

describe('providers', () => {
  it('rules provider is free, labelled honestly, and never claims AI', async () => {
    expect(rulesProvider).toMatchObject({ id: 'rules', label: 'נבנה מתבניות', costsMoney: false })
    const r = await rulesProvider.draft('קמפיין', { today: TODAY })
    expect(r.questions.length).toBeGreaterThan(0)
    const a = await rulesProvider.answer(r, 'audience', 'kids', { today: TODAY })
    expect(a.blueprint.audience).toBe('kids')
    expect(a.questions.some((q) => q.id === 'audience')).toBe(false)
  })
  it('AI provider is unavailable unless the server reports it; its output must pass the same schema', async () => {
    expect(await aiProvider(null).available()).toBe(false)
    const off = createLiveGenerator({ accepted: false, call: vi.fn() })
    expect(await aiProvider(off).available()).toBe(false)
    const call = vi.fn(async (_k: string, action: string) => action === 'generator-capabilities' ? { plan: true, templates: true, duplicate: true, ai: true } : { blueprint: { schema: 1, name: '<x>', tasks: [] } })
    const on = createLiveGenerator({ accepted: true, call })
    expect(await aiProvider(on).available()).toBe(true)
    const r = await aiProvider(on).draft('מבצע חנוכה', { today: TODAY })
    expect(r.blueprint.source).toBe('ai')
    expect(validate(r.blueprint).ok).toBe(true)
    expect(JSON.stringify(r.blueprint)).not.toContain('<x>')
  })
})

describe('live generator API (fake campaign-api)', () => {
  const CID = '00000000-0000-4000-8000-0000000000c1', T = '00000000-0000-4000-8000-0000000000e1'
  it('nothing is called unless this build accepted the generator', async () => {
    const call = vi.fn()
    const g = createLiveGenerator({ accepted: false, call })
    expect(await g.capabilities()).toMatchObject({ plan: false, templates: false, duplicate: false, ai: false })
    await expect(g.listTemplates()).rejects.toBeInstanceOf(UnavailableError)
    expect(call).not.toHaveBeenCalled()
  })
  it('server shapes, strict acknowledgments, explicit request id for duplicates', async () => {
    const call = vi.fn(async (_k: string, action: string, body: Record<string, unknown>) => {
      if (action === 'generator-capabilities') return { plan: true, templates: true, duplicate: true, ai: false, template_limit: 50 }
      if (action === 'plan-save') return { campaign_id: CID, version: 1, changed: true, double_hours: 'applied' }
      if (action === 'template-list') return { templates: [{ id: T, name: 'ת', description: '', version: 2, updated_at: 'x', tasks: 3, source_kind: 'campaign' }, { id: 'bad' }] }
      if (action === 'duplicate-campaign') return { campaign_id: '00000000-0000-4000-8000-0000000000c2', replayed: false, copied: { tasks: 5 }, skipped: [{ component: 'design', reason: 'pictures_not_copied' }], echo: body }
      if (action === 'duplicate-preview') return { campaign_id: 'other' }
      throw new Error(action)
    })
    const g = createLiveGenerator({ accepted: true, call })
    expect(await g.savePlan(CID, { schema: 1 }, 0)).toEqual({ version: 1, doubleHours: 'applied' })
    expect(await g.listTemplates()).toEqual([{ id: T, name: 'ת', description: '', version: 2, updatedAt: 'x', tasks: 3, sourceKind: 'campaign' }])
    const d = await g.duplicate(CID, { components: { tasks: true } }, 'req-1')
    expect(d).toMatchObject({ replayed: false, skipped: [{ component: 'design', reason: 'pictures_not_copied' }] })
    expect(call).toHaveBeenCalledWith('write', 'duplicate-campaign', { campaign_id: CID, client_request_id: 'req-1', options: { components: { tasks: true } } })
    await expect(g.duplicatePreview(CID)).rejects.toBeInstanceOf(RejectedError)
    // capabilities are read once
    expect(call.mock.calls.filter((c) => c[1] === 'generator-capabilities')).toHaveLength(1)
  })
})

describe('demo store: templates and duplication (labelled demo, same rules as R57)', () => {
  beforeEach(() => localStorage.clear())
  it('templates: create, replay conflict, update by version, limit, no dates or links', async () => {
    const g = createDemoGenerator(() => demoAdapter)
    const { startDate: _s, ...b } = bp()
    const id = crypto.randomUUID()
    expect(await g.saveTemplate({ id, version: 0, name: 'חנוכה', description: '', blueprint: b })).toEqual({ id, version: 1 })
    await expect(g.saveTemplate({ id, version: 0, name: 'חנוכה', description: '', blueprint: b })).rejects.toBeInstanceOf(RejectedError)
    expect((await g.saveTemplate({ id, version: 1, name: 'חנוכה 2', description: '', blueprint: b })).version).toBe(2)
    await expect(g.saveTemplate({ id: crypto.randomUUID(), version: 0, name: 'עם תאריך', description: '', blueprint: { ...b, startDate: '2027-01-01' } })).rejects.toBeInstanceOf(RejectedError)
    await expect(g.saveTemplate({ id: crypto.randomUUID(), version: 0, name: 'קישור', description: '', blueprint: { ...b, rules: 'https://x.example' } })).rejects.toBeInstanceOf(RejectedError)
    expect((await g.listTemplates()).map((t) => t.name)).toEqual(['חנוכה 2'])
    await g.deleteTemplate(id, 2)
    expect(await g.listTemplates()).toEqual([])
  })
  it('duplicate: configuration only, schedule re-based by days, no participants/reports/points, idempotent', async () => {
    const g = createDemoGenerator(() => demoAdapter)
    const list = await demoAdapter.campaigns.list()
    const src = list.find((c) => c.id === 'demo')!
    const t0 = src.tasks.find((t) => t.active)!
    await demoAdapter.campaigns.update(src.id, { tasks: src.tasks.map((t) => (t.id === t0.id ? { ...t, scheduledFrom: new Date(Date.parse(src.startsAt) + 2 * 864e5).toISOString() } : t)), rules: 'תקנון', levels: [{ at: 0, name: 'א', icon: '⭐' }, { at: 50, name: 'ב', icon: '🔥' }] })
    const pv = await g.duplicatePreview(src.id)
    expect(pv.neverCopied).toEqual(expect.arrayContaining(['participants', 'reports', 'scores', 'staff', 'invites']))
    const start = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10)
    const r = await g.duplicate(src.id, { name: 'עותק בדיקה', start, components: { tasks: true, groups: true, rules: true, levels: true } }, 'req-a')
    const copy = (await demoAdapter.campaigns.get(r.campaignId))!
    expect(copy).toMatchObject({ name: 'עותק בדיקה', rules: 'תקנון', entitlement: { plan: 'free' } })
    expect(copy.levels).toHaveLength(2)
    expect(copy.groups.map((g2) => g2.name)).toEqual(src.groups.map((g2) => g2.name))
    const moved = copy.tasks.find((t) => t.title === t0.title)!
    // compared in the campaign's Israel day: the UTC date of a late-evening time is a day behind (this used to flake at night)
    const ilDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
    expect(ilDay(moved.scheduledFrom!)).toBe(new Date(Date.parse(start + 'T12:00:00Z') + 2 * 864e5).toISOString().slice(0, 10))
    expect((await demoAdapter.participants(r.campaignId))).toEqual([])
    expect((await demoAdapter.reports.list(r.campaignId))).toEqual([])
    expect((await demoAdapter.snapshot(r.campaignId)).approvedPoints).toBe(0)
    // explicit retry with the same request id: the same copy, nothing new
    const again = await g.duplicate(src.id, { name: 'עותק בדיקה', start, components: { tasks: true, groups: true, rules: true, levels: true } }, 'req-a')
    expect(again).toMatchObject({ campaignId: r.campaignId, replayed: true })
    await expect(g.duplicate(src.id, { components: {} }, 'req-a')).rejects.toBeInstanceOf(RejectedError)
    await expect(g.duplicate(src.id, { start: '2020-01-01', components: {} }, 'req-b')).rejects.toBeInstanceOf(RejectedError)
  }, 20000)
})
