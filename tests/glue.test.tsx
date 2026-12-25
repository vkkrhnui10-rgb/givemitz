/**
 * ws-glue (phase 2 cross-track wiring), jsdom on the labelled demo stores:
 *  - one pending-boxes UI: the personal area shows the boxes panel through worker E's slot; the campaign page shows only a teaser,
 *    which disappears while the personal area is open (the panel is never rendered twice);
 *  - a bonus task unlocked by a box (hidden from the public list) can be reported by that participant (report hook + teaser);
 *  - staff with 'review': give a box inside their scope and hand over a prize;
 *  - generator plan.boxes → real level boxes (fixed rewards) or an honest skip; automation suggestions applied in one click;
 *  - box counters for analytics and the end report (strict parsing, demo counters);
 *  - automations "give a box": a box must be chosen.
 */
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import type { BoxDef } from '../src/api/boxes'
import { boxInputError } from '../src/api/boxes'
import { ruleInputError } from '../src/api/ops'

const H = vi.hoisted(() => ({ view: null as any }))
vi.mock('../src/features/live/usePublicView', () => ({ usePublicView: () => ({ view: H.view, retry: () => {}, refresh: () => {} }) }))

let root: Root | null = null
const tick = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode, wait = 400) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick(wait)
}
const text = () => document.body.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(label) || (b.getAttribute('aria-label') ?? '').includes(label))
const click = async (label: string, wait = 300) => { const b = button(label); if (!b) throw new Error('no button: ' + label); await act(async () => { b.click() }); await tick(wait) }
/** waits (up to `ms`) until a selector is present: the boxes panel is a lazy chunk that vitest transforms on first use */
const until = async (sel: string, ms = 8000) => { for (let t = 0; t < ms && !document.querySelector(sel); t += 100) await tick(100) }
const setValue = async (el: HTMLInputElement | HTMLSelectElement, v: string, wait = 400) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
  await act(async () => { el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) })
  await tick(wait)
}

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 })
  window.matchMedia = ((q: string) => ({ matches: /reduce|max-width/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
})
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear() })

async function demoWithBox() {
  const { demoAdapter } = await import('../src/api/demoAdapter')
  const { demoBoxes } = await import('../src/api/demoBoxes')
  const c = (await demoAdapter.campaigns.get('demo'))!
  await demoAdapter.profiles.register('demo', { id: 'p1', name: 'דנה', groupId: c.groups[0]?.id, color: 'spark', restoreCode: 'ABC123' } as any)
  localStorage.setItem('givemitz:device:demo', JSON.stringify({ profiles: [{ id: 'p1', name: 'דנה', groupId: c.groups[0]?.id, color: 'spark', restoreCode: 'ABC123' }], activeId: 'p1' }))
  const list = await demoBoxes.list('demo')
  const g = await demoBoxes.grant('demo', list.boxes[0].id, 'p1')
  return { c, boxes: list.boxes, grantId: g.grantId }
}

describe('one pending-boxes UI', () => {
  it('campaign page: a teaser only; personal area: the full boxes panel (via the slot); never both at once', { timeout: 30000 }, async () => {
    const { c } = await demoWithBox()
    const { demoAdapter } = await import('../src/api/demoAdapter')
    H.view = { status: 'ready', campaign: c, snapshot: await demoAdapter.snapshot('demo'), features: await demoAdapter.features.list('demo'), generatedAt: Date.now(), delayed: false, provisional: true }
    const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>, 900)
    for (let t = 0; t < 8000 && !text().includes('קופסת הפתעה מחכה לך'); t += 100) await tick(100) // lazy chunks are slow under a loaded machine
    expect(text()).toContain('קופסת הפתעה מחכה לך')
    expect(document.querySelectorAll('.bx-me').length).toBe(0) // the panel is not on the page itself
    for (let t = 0; t < 8000 && !button('לפתיחה'); t += 100) await tick(100)
    await click('לפתיחה', 300) // the teaser opens the personal area
    await until('.bx-me')
    for (let t = 0; t < 8000 && !button('לפתוח: '); t += 100) await tick(100)
    expect(document.querySelectorAll('.bx-me').length).toBe(1)
    expect(document.querySelectorAll('.gl-tz').length).toBe(0) // teaser hidden while the area is open
    expect(button('לפתוח: ')).toBeTruthy()
  })
  it('the slot is registered for E\'s personal area and renders A\'s panel', { timeout: 30000 }, async () => {
    const { c } = await demoWithBox()
    await import('../src/features/glue/participantBoxes')
    const { ParticipantSlot } = await import('../src/features/participant/slots')
    await mount(<ParticipantSlot name="pending-boxes" campaign={c} profileId="p1" />, 300)
    await until('.bx-me')
    expect(document.querySelectorAll('.bx-me').length).toBe(1)
    expect(text()).toContain('קופסאות הפתעה')
  })
})

describe('bonus task unlocked by a box', () => {
  it('the teaser offers "report" for it, and the report hook accepts a task the public list does not carry', { timeout: 20000 }, async () => {
    const { BoxesTeaser } = await import('../src/features/glue/participantBoxes')
    const onBonus = vi.fn()
    const t: Task = { id: 'hidden-1', kind: 'custom', title: 'משימה סודית', points: 15, repeat: 'once', approval: 'manual', active: true, special: true }
    await mount(<BoxesTeaser data={{ sealed: 0, bonus: [t] }} onOpen={() => {}} onBonus={onBonus} />, 30)
    expect(text()).toContain('משימת בונוס רק לך')
    await click('דיווח על משימת הבונוס משימה סודית', 30)
    expect(onBonus).toHaveBeenCalledWith('hidden-1')
    await mount(<BoxesTeaser data={{ sealed: 2, bonus: [t] }} hidden onOpen={() => {}} />, 30)
    expect(document.querySelector('.gl-tz')).toBeNull()

    await demoWithBox()
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const c = (await demoAdapter.campaigns.get('demo'))!
    const { useParticipant } = await import('../src/features/participant/useParticipant')
    const out: { r?: unknown; none?: unknown } = {}
    function Probe() {
      const me = useParticipant(c)
      useEffect(() => { if (!me.active) return; void me.report('hidden-1').then((x) => { out.none = x }); void me.report('hidden-1', { task: t }).then((x) => { out.r = x }) }, [me.active?.id]) // eslint-disable-line react-hooks/exhaustive-deps
      return null
    }
    await mount(<Probe />, 1200)
    expect(out.none).toBeNull() // unknown task without the box's task: nothing is sent
    expect(out.r).toMatchObject({ taskId: 'hidden-1', points: 15, profileId: 'p1' })
  })
})

describe('staff (review) boxes', () => {
  it('gives a box to a participant found in the scoped list, and hands over a prize', { timeout: 30000 }, async () => {
    const { demoBoxes } = await import('../src/api/demoBoxes')
    await demoWithBox()
    const prizeBox: BoxDef = await demoBoxes.save('demo', { design: 'gift', title: 'פרס', teaser: '', rewards: [{ kind: 'prize', name: 'כדור' }], trigger: { kind: 'manual' }, prizeStock: 3, maxGrants: null, active: true })
    await demoBoxes.grant('demo', prizeBox.id, 'p1')
    const { StaffBoxes } = await import('../src/features/glue/StaffBoxes')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><StaffBoxes campaignId="demo" demo /></ToastProvider>, 900)
    expect(text()).toContain('פרסים למסירה')
    expect(text()).toContain('כדור')
    await setValue(document.querySelector('select') as HTMLSelectElement, prizeBox.id, 50)
    await setValue(document.querySelector('#gl-sb-q') as HTMLInputElement, 'דנה', 1200)
    await click('דנה', 100)
    const before = (await demoBoxes.grants('demo', 'all')).grants.length
    await click('לתת את הקופסה', 900)
    expect((await demoBoxes.grants('demo', 'all')).grants.length).toBe(before + 1)
    for (let t = 0; t < 6000 && !button('סימון שהפרס נמסר'); t += 100) await tick(100)
    if (!button('סימון שהפרס נמסר')) throw new Error(text().slice(0, 300))
    await click('סימון שהפרס נמסר', 600)
    const g = (await demoBoxes.grants('demo', 'all')).grants.filter((x) => x.prizeName === 'כדור')
    expect(g.some((x) => x.prizeState === 'REDEEMED')).toBe(true)
  })
})

describe('generator → real boxes and automation suggestions', () => {
  it('plan boxes map to fixed level boxes that pass the owner rules; the demo creates them once; no capability = honest skip', { timeout: 20000 }, async () => {
    const { planBoxInputs, applyPlanBoxes } = await import('../src/features/glue/planBoxes')
    const plan = { schema: 1 as const, applied: false, unlockBy: 'level' as const, items: [
      { level: 1, levelName: 'עולה', title: 'תיבת עולה', reveal: 'message' as const, content: 'מילה אישית מהמדריך' },
      { level: 2, levelName: 'אלוף', title: 'תיבת אלוף', reveal: 'badge' as const, content: 'תג "מוביל" בדף האישי' },
      { level: 3, levelName: 'כוכב', title: 'תיבת כוכב', reveal: 'bonus-task' as const, content: 'משימת בונוס סודית' }] }
    const inputs = planBoxInputs(plan, 'hanukkah')
    expect(inputs).toHaveLength(3)
    for (const x of inputs) { expect(boxInputError(x)).toBeNull(); expect(x.trigger.kind).toBe('level'); expect(x.design).toBe('hanukkah'); expect(x.rewards.some((r) => ['points', 'prize', 'code'].includes(r.kind))).toBe(false) }
    expect(inputs[1].rewards[0]).toMatchObject({ kind: 'badge', name: 'מוביל' })
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const c = (await demoAdapter.campaigns.get('demo'))!
    const skip = (note: string) => Object.assign(new Error('SKIP'), { note })
    const r1 = await applyPlanBoxes(c, plan, 'general' as any, skip)
    const { demoBoxes } = await import('../src/api/demoBoxes')
    const lv = (await demoBoxes.list('demo')).boxes.filter((b) => b.trigger.kind === 'level')
    expect(r1.ids.length).toBeGreaterThan(0)
    const r2 = await applyPlanBoxes(c, plan, 'general' as any, skip)
    expect(r2.ids).toHaveLength(0) // a level that has a box never gets a second
    expect((await demoBoxes.list('demo')).boxes.filter((b) => b.trigger.kind === 'level')).toHaveLength(lv.length)
    await expect(applyPlanBoxes({ id: 'x', demo: false }, plan, 'general' as any, skip)).rejects.toMatchObject({ note: expect.stringContaining('נשמרו בתוכנית') })
  })
  it('automation suggestions are valid rules and are saved in one click through the automations center', { timeout: 20000 }, async () => {
    const { suggestAutomations, AutomationApply } = await import('../src/features/glue/automationSuggestions')
    const { normalize } = await import('../src/features/generator/validate')
    const bp = normalize({ name: 'חנוכה בסניף', days: 5, certificate: { title: 'תעודה', line: 'x' } } as any, '2026-12-11')
    const s = suggestAutomations(bp)
    expect(s.map((x) => x.key)).toEqual(expect.arrayContaining(['opening', 'last-evening']))
    for (const x of s) expect(ruleInputError(x.rule)).toBeNull()
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const c = (await demoAdapter.campaigns.get('demo'))!
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><AutomationApply bp={bp} campaign={c} /></ToastProvider>, 50)
    const boxes = [...document.querySelectorAll('.gl-au input[type="checkbox"]')] as HTMLInputElement[]
    expect(boxes.length).toBe(s.length)
    await act(async () => { boxes[0].click() }) // leave the first one out
    await click('להפעיל', 900)
    const { demoOps } = await import('../src/api/demoOps')
    const rules = (await demoOps.automations!.read('demo')).rules
    expect(rules.length).toBe(s.length - 1)
    expect(text()).toContain('נשמרה')
  })
  it('"give a box" needs a box', () => {
    const base = { name: 'קופסה בדרגה', trigger: 'level_reached' as const, triggerParams: { level: 1 }, action: 'grant_box' as const }
    expect(ruleInputError({ ...base, actionParams: {} })).toContain('קופסה')
    expect(ruleInputError({ ...base, actionParams: { box_id: '00000000-0000-4000-8000-000000000001' } })).toBeNull()
  })
})

describe('box counters (analytics + end report)', () => {
  it('strict parsing; demo counters; card and report section', { timeout: 20000 }, async () => {
    const { parseBoxStats, demoBoxStats, BoxStatsCard, BoxReportSection } = await import('../src/features/glue/boxStats')
    expect(parseBoxStats(null)).toBeNull()
    expect(parseBoxStats({ granted: 3 })).toBeNull()
    expect(parseBoxStats({ enabled: true, granted: '4', opened: -2, by_box: [{ box_id: 'b', title: 'x'.repeat(60), design: 'evil', granted: 2 }] })).toMatchObject({ granted: 4, opened: 0, byBox: [{ title: 'x'.repeat(40), design: 'gift', granted: 2 }] })
    const { grantId } = await demoWithBox()
    const { demoBoxes } = await import('../src/api/demoBoxes')
    await demoBoxes.open('demo', 'p1', grantId)
    const raw = await demoBoxStats('demo')
    expect(raw).toMatchObject({ enabled: true, granted: 1, opened: 1, sealed: 0, participants: 1, manual: 1 })
    await mount(<><BoxStatsCard raw={raw} /><BoxReportSection raw={raw} /></>, 20)
    expect(text()).toContain('קופסאות הפתעה')
    expect(text()).toContain('קופסה אחת ניתנה למשתתף אחד, אחת נפתחה')
    await mount(<BoxStatsCard raw={null} />, 20)
    expect(text()).toBe('')
  })
})
