/**
 * ws-ops (R58): analytics from aggregates (never the 200-row pending list), Jerusalem time, guide scope, recommendations,
 * CSV, rule input rules, the live adapter against a fake campaign-api (accepted / not accepted / server without R58),
 * and the screens (insights tab, automations editor, overview charts) on the labelled demo store. jsdom only.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Report, Task } from '../src/domain/app'
import { computeAnalytics, local, nextWeekly, pageOf } from '../src/api/demoOps'
import { recommend } from '../src/features/ops/recommend'
import { csvParticipants } from '../src/features/ops/exports'
import { ruleInputError, opsAccepted, type Analytics, type RuleInput } from '../src/api/ops'
import { createLiveOps, analyticsFromServer } from '../src/api/live/ops'
import { routedOps } from '../src/api/routedOps'
import { RejectedError, UnavailableError } from '../src/api/contracts'
import { errorText } from '../src/lib/errors'

const task = (id: string, p: Partial<Task> = {}): Task => ({ id, kind: 'good-deed', title: `משימה ${id}`, points: 10, repeat: 'unlimited', approval: 'manual', active: true, ...p })
const camp = (p: Partial<Campaign> = {}): Campaign => ({
  id: 'c1', slug: 'camp-one', name: 'קמפיין', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [task('t1'), task('t2', { kind: 'torah' }), task('t3')],
  groups: [{ id: 'g1', name: 'א', color: 'spark' }, { id: 'g2', name: 'ב', color: 'sky' }], competition: 'group', startsAt: '2026-12-01T08:00:00.000Z', durationHours: 30 * 24, state: 'active',
  entitlement: { plan: 'regular', maxParticipants: 1000, hours: 720, activatedAt: '2026-12-01T08:00:00.000Z', expiresAt: '2026-12-31T08:00:00.000Z' }, createdAt: '2026-12-01T08:00:00.000Z', demo: true, ...p,
} as Campaign)
const NOW = Date.parse('2026-12-11T10:00:00.000Z')
const people = Array.from({ length: 60 }, (_, i) => ({ profileId: `p${i}`, alias: `משתתף ${i}`, groupId: i % 2 ? 'g2' : 'g1', joinedAt: Date.parse('2026-12-02T08:00:00Z') }))
function reports(n: number): Report[] {
  return Array.from({ length: n }, (_, i) => ({ id: `r${i}`, campaignId: 'c1', taskId: i % 7 === 0 ? 't2' : 't1', profileId: `p${i % 50}`, profileName: '', createdAt: Date.parse('2026-12-03T07:00:00Z') + i * 11 * 6e4, status: i % 13 === 12 ? 'rejected' : i % 10 === 8 ? 'pending' : 'approved', points: 10 } as Report))
}

describe('analytics aggregate (demo store, same rules as the server)', () => {
  it('counts every report, not a sample of 200', () => {
    const rs = reports(900)
    const a = computeAnalytics(camp(), rs, people, { now: NOW })
    expect(a.totals.reports).toBe(900)
    expect(a.totals.approved).toBe(rs.filter((r) => r.status === 'approved').length)
    expect(a.byDay.reduce((s, d) => s + d.reports, 0)).toBe(900)
    expect(a.byHour!.reduce((s, h) => s + h.reports, 0)).toBe(900)
    expect(a.totals.points).toBe(rs.filter((r) => r.status === 'approved').length * 10)
    expect(a.totals.activeParticipants).toBe(50)
    expect(a.totals.participants - a.totals.activeParticipants).toBe(10)
    for (const d of a.byDay) expect(d.new + d.returning).toBe(d.active)
    expect(a.byDay.reduce((s, d) => s + d.new, 0)).toBe(50)
    expect(a.tasks.find((t) => t.id === 't3')!.reports).toBe(0)
  })
  it('days and hours are Jerusalem time: 21:59:59Z is still that day (winter +2), 22:00Z is the next', () => {
    expect(local(Date.parse('2026-12-10T21:59:59Z'))).toMatchObject({ date: '2026-12-10', hour: 23 })
    expect(local(Date.parse('2026-12-10T22:00:00Z'))).toMatchObject({ date: '2026-12-11', hour: 0 })
    expect(local(Date.parse('2026-07-10T20:59:59Z'))).toMatchObject({ date: '2026-07-10', hour: 23 })
    const rs = [Date.parse('2026-12-10T21:59:59Z'), Date.parse('2026-12-10T22:00:00Z')].map((t, i) => ({ id: `b${i}`, campaignId: 'c1', taskId: 't1', profileId: 'p1', profileName: '', createdAt: t, status: 'approved', points: 1 } as Report))
    const a = computeAnalytics(camp(), rs, people, { now: NOW })
    expect(a.byDay.find((d) => d.date === '2026-12-10')!.reports).toBe(1)
    expect(a.byDay.find((d) => d.date === '2026-12-11')!.reports).toBe(1)
    expect(a.byHour![23].reports).toBe(1); expect(a.byHour![0].reports).toBe(1)
  })
  it('a guide (group scope) sees only their group in every section', () => {
    const a = computeAnalytics(camp(), reports(300), people, { now: NOW, groupId: 'g1' })
    expect(a.totals.participants).toBe(30)
    expect(a.groups.map((g) => g.id)).toEqual(['g1'])
    expect(a.trend!.series.map((s) => s.groupId)).toEqual(['g1'])
    expect(a.scope).toEqual({ role: 'guide', groupId: 'g1' })
  })
  it('participant pages are sorted and bounded; inactive filter', () => {
    const rs = reports(300)
    const p = pageOf(rs, people, { sort: 'points', limit: 20 }, NOW)
    expect(p.rows).toHaveLength(20); expect(p.total).toBe(60); expect(p.nextOffset).toBe(20)
    expect(p.rows[0].points).toBeGreaterThanOrEqual(p.rows[19].points)
    expect(pageOf(rs, people, { filter: 'inactive' }, NOW).total).toBe(10)
  })
  it('weekly rule time is Jerusalem: Sunday 09:00 is 07:00Z in winter and 06:00Z in summer', () => {
    expect(new Date(nextWeekly([0], '09:00', Date.parse('2026-12-11T10:00:00Z'))!).toISOString()).toBe('2026-12-13T07:00:00.000Z')
    expect(new Date(nextWeekly([0], '09:00', Date.parse('2026-07-03T10:00:00Z'))!).toISOString()).toBe('2026-07-05T06:00:00.000Z')
  })
})

describe('recommendations (rules, no AI)', () => {
  const base = (): Analytics => computeAnalytics(camp(), reports(400), people, { now: NOW })
  it('low participation, a task nobody reported, the best hour; at most 5', () => {
    const lowPeople = [...people, ...Array.from({ length: 80 }, (_, i) => ({ profileId: `x${i}`, alias: `x${i}`, groupId: 'g1', joinedAt: NOW }))]
    const a = computeAnalytics(camp(), reports(400), lowPeople, { now: NOW })
    const ids = recommend(a, NOW).map((r) => r.id)
    expect(ids).toContain('low-participation')
    expect(ids).toContain('never-reported')
    expect(ids).toContain('best-hour')
    expect(recommend(a, NOW).length).toBeLessThanOrEqual(5)
    expect(recommend({ ...base(), available: false }, NOW)).toEqual([])
  })
  it('partial (older server) data never produces participation advice it cannot back', () => {
    const a = { ...base(), partial: true, byHour: undefined }
    expect(recommend(a, NOW).map((r) => r.id)).not.toContain('low-participation')
  })
})

describe('CSV', () => {
  it('UTF-8 BOM, CRLF, quoting and formula protection', () => {
    const csv = csvParticipants([{ profileId: 'p', alias: '=HYPERLINK("x")', groupId: 'g1', points: 5, reports: 1, approved: 1, rejected: 0, pending: 0, lastAt: null, firstAt: null, joinedAt: null, rank: 1 }], () => 'קבוצה, "א"')
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain('\r\n')
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).toContain('"קבוצה, ""א"""')
  })
})

describe('rule input (same matrix as the server)', () => {
  const r = (p: Partial<RuleInput>): RuleInput => ({ name: 'כלל', trigger: 'campaign_start', triggerParams: {}, action: 'show_banner', actionParams: { text: 'שלום', hours: 24 }, ...p })
  it('points and boxes only for one participant; messages only campaign-wide; no links', () => {
    expect(ruleInputError(r({}))).toBeNull()
    expect(ruleInputError(r({ action: 'grant_bonus', actionParams: { points: 5 } }))).toMatch(/משתתף אחד/)
    expect(ruleInputError(r({ trigger: 'participant_joined' }))).toMatch(/בונוס/)
    expect(ruleInputError(r({ trigger: 'participant_joined', action: 'grant_bonus', actionParams: { points: 501 } }))).toMatch(/500/)
    expect(ruleInputError(r({ actionParams: { text: 'ראו https://x.example', hours: 2 } }))).toMatch(/קישורים/)
    expect(ruleInputError(r({ trigger: 'specific_time', triggerParams: { at: '2020-01-01T00:00:00Z' } }))).toMatch(/עתידי/)
    expect(ruleInputError(r({ trigger: 'specific_day', triggerParams: { weekdays: [], time: '20:00' } }))).toMatch(/יום/)
  })
})

describe('live ops adapter (fake campaign-api, no network)', () => {
  const CID = '00000000-0000-4000-8000-0000000000c1'
  const srv = { campaign_id: CID, available: true, timezone: 'Asia/Jerusalem', scope: { role: 'owner', group_id: null }, totals: { participants: 6000, active_participants: 4200, reports: 25000, pending: 3, approved: 24000, rejected: 997, points: 99999, dormant_participants: 12 },
    goal: { unit: 'פרקים', amount: 30000, progress: 24000, scope: 'campaign' }, by_day: [{ date: '2026-12-10', reports: 900, approved: 880, rejected: 10, pending: 10, active: 700, new: 20, returning: 680 }], by_hour: Array.from({ length: 24 }, (_, h) => ({ hour: h, reports: h, approved: h })),
    by_weekday: [], groups: [], tasks: [], ranking_trend: { days: [], series: [] }, shop: { enabled: false, orders: 0 }, extensions: { boxes: null }, generated_at: '2026-12-11T10:00:00Z' }
  const make = (accepted: { analytics: boolean; automations: boolean; org: boolean }, impl: (k: string, c: string, a: string, b: any) => any) => {
    const campaign = vi.fn(async (k: string, c: string, a: string, b?: any) => impl(k, c, a, b))
    return { campaign, ops: createLiveOps({ campaign, account: vi.fn(async (k: string, a: string, b?: any) => impl(k, '', a, b)), accepted, uuid: () => 'u' }) }
  }
  it('accepted: ops-analytics totals from the server; the pending queue is never read', async () => {
    const { campaign, ops } = make({ analytics: true, automations: true, org: true }, async (_k, _c, a) => { if (a === 'ops-analytics') return { analytics: srv }; throw new Error(a) })
    const a = await ops.analytics(CID)
    expect(a.totals).toMatchObject({ participants: 6000, reports: 25000, activeParticipants: 4200 })
    expect(a.partial).toBeUndefined()
    expect(campaign.mock.calls.map((x) => x[2])).toEqual(['ops-analytics'])
  })
  it('server without R58 (MODULE_LOCKED) or not accepted: the older server aggregate, marked partial', async () => {
    const legacy = { campaign_id: CID, available: true, reports: { submitted: 30, pending: 2, approved: 25, rejected: 3 }, ledgers: { participants: 9, approved_points: 250 }, daily_approved: [{ date: '2026-12-10', approved: 7 }], top_missions: [{ mission_id: 'm', title: 'T', approved: 25 }], impact_by_unit: [], groups: [] }
    const { campaign, ops } = make({ analytics: true, automations: false, org: false }, async (_k, _c, a) => { if (a === 'ops-analytics') throw new RejectedError('MODULE_LOCKED'); if (a === 'admin-campaign-analytics') return { analytics: legacy }; throw new Error(a) })
    const a = await ops.analytics(CID)
    expect(a.partial).toBe(true); expect(a.totals.reports).toBe(30); expect(a.byHour).toBeUndefined()
    expect(campaign.mock.calls.map((x) => x[2])).toEqual(['ops-analytics', 'admin-campaign-analytics'])
    expect(ops.automations).toBeNull(); expect(ops.org).toBeNull()
    const off = make({ analytics: false, automations: false, org: false }, async (_k, _c, a) => { if (a === 'admin-campaign-analytics') return { analytics: legacy }; throw new Error(a) })
    expect((await off.ops.analytics(CID)).partial).toBe(true)
    expect(off.campaign.mock.calls.map((x) => x[2])).toEqual(['admin-campaign-analytics'])
    await expect(off.ops.participants(CID, {})).rejects.toBeInstanceOf(UnavailableError)
  })
  it('rules, manual events and transfers use the server shapes; server conflicts get ops Hebrew', async () => {
    const { campaign, ops } = make({ analytics: true, automations: true, org: true }, async (_k, _c, a, b) => {
      if (a === 'ops-rule') return { rule: { id: 'r1', name: b.rule.name, trigger: b.rule.trigger, action: b.rule.action, trigger_params: b.rule.trigger_params, action_params: b.rule.action_params, active: true, version: 1, fired_count: 0 } }
      if (a === 'ops-rule-fire') return { fire: { status: 'done', code: 'MESSAGE_PUBLISHED', replayed: false } }
      if (a === 'ops-transfer' && b.op === 'start') return { transfer: { campaign_id: CID, expires_at: 'x', token: 'tok' } }
      if (a === 'ops-transfer' && b.op === 'cancel') throw new RejectedError('CONFLICT')
      throw new Error(a)
    })
    const r = await ops.automations!.save(CID, 'save', { name: ' באנר ', trigger: 'campaign_start', triggerParams: {}, action: 'show_banner', actionParams: { text: 'שלום', hours: 2 } })
    expect(r).toMatchObject({ id: 'r1', name: 'באנר', version: 1 })
    expect(campaign).toHaveBeenLastCalledWith('write', CID, 'ops-rule', { op: 'save', rule: { name: 'באנר', trigger: 'campaign_start', trigger_params: {}, action: 'show_banner', action_params: { text: 'שלום', hours: 2 } } })
    expect(await ops.automations!.fire(CID, 'r1', 'req')).toEqual({ status: 'done', code: 'MESSAGE_PUBLISHED', replayed: false })
    expect(await ops.org!.startTransfer(CID, 'a@b.co', 'קמפיין')).toEqual({ token: 'tok', expiresAt: 'x' })
    const e = await ops.org!.cancelTransfer(CID).catch((x) => x)
    expect(e).toBeInstanceOf(RejectedError); expect(e.code).toBe('OPS_CONFLICT'); expect(errorText(e)).not.toMatch(/חידון/)
    expect(analyticsFromServer({ available: true, totals: { reports: 'NaN' } }).totals.reports).toBe(0)
  })
  it('routed: automations/org exist only when this build accepted them (VITE_GM_ACCEPTED)', () => {
    expect(opsAccepted({ VITE_GM_ACCEPTED: 'results, ops-analytics,ops-automations' })).toEqual({ analytics: true, automations: true, org: false })
    const r = routedOps(Promise.resolve({}), { analytics: true, automations: false, org: false })
    expect(r.automations).toBeNull(); expect(r.org).toBeNull()
  })
})

// ---------------------------------------------------------------- screens (demo store)
let root: Root | null = null
const tick = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick()
}
const text = () => document.body.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button, a')].find((b) => (b.textContent ?? '').includes(label) || b.getAttribute('aria-label')?.includes(label)) as HTMLElement | undefined
async function waitFor(fn: () => boolean, ms = 4000) { const end = Date.now() + ms; while (!fn() && Date.now() < end) await tick(60); return fn() }
async function dash(node: (c: Campaign) => React.ReactNode, c: Campaign, reportsData: Report[] = []) {
  const { Ctx } = await import('../src/pages/dashboard/ctx')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
  const ctx = { c, setC: () => {}, save: async () => {}, reports: as(reportsData), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
  await mount(<ToastProvider><Ctx.Provider value={ctx}>{node(c)}</Ctx.Provider></ToastProvider>)
  return ctx
}
async function demoCampaign() { const { demoAdapter } = await import('../src/api/demoAdapter'); return (await demoAdapter.campaigns.get('demo'))! }

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
})
afterEach(() => { act(() => root?.unmount()); root = null })

describe('screens', { timeout: 30000 }, () => {
  it('overview charts read the analytics aggregate: an empty pending list does not empty the chart', async () => {
    const c = await demoCampaign()
    const { WeekChart } = await import('../src/pages/dashboard/tabs/Charts')
    await dash(() => <WeekChart />, c, [])
    expect(await waitFor(() => !!document.querySelector('.ch__bars'))).toBe(true)
    expect(text()).toContain('לדוגמה')
    expect(document.querySelector('.ch__bars')!.getAttribute('aria-label')).toMatch(/פעילות שבועית/)
  })
  it('insights tab: KPIs, recommendations, charts with a table view, paged participants, demo label', async () => {
    const c = await demoCampaign()
    const { InsightsTab } = await import('../src/features/ops/InsightsTab')
    await dash(() => <InsightsTab />, c)
    expect(await waitFor(() => text().includes('השתתפות'))).toBe(true)
    expect(text()).toContain('נתוני הדגמה') // the example-campaign banner itself lives on the dashboard frame (one banner, not two)
    expect(text()).toContain('פעילות לפי יום')
    expect(document.querySelector('[role="img"][aria-label*="דיווחים לפי יום"]')).not.toBeNull()
    await act(async () => { button('הצגה כטבלה')!.click() })
    expect(document.querySelector('.op__chart table')).not.toBeNull()
    expect(await waitFor(() => !!document.querySelector('.op__pager'))).toBe(true)
    expect(text()).toMatch(/מתוך/)
    expect([...document.querySelectorAll('[role="tab"]')].map((x) => x.textContent)).toEqual(['נתונים', 'אוטומציות', 'הארגון', 'דוח סיום', 'קמפיין עירוני']) // ws-city: + the unit's city-campaign view
  })
  it('automations: create a manual-event rule in the editor, run it now: a WhatsApp draft, nothing sent', async () => {
    localStorage.removeItem('givemitz:ops:v1')
    const c = await demoCampaign()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { AutomationsView } = await import('../src/features/ops/AutomationsView')
    await dash(() => <AutomationsView />, c)
    expect(await waitFor(() => text().includes('עוד אין אוטומציות'))).toBe(true)
    await act(async () => { button('אוטומציה חדשה')!.click() })
    const dialog = document.querySelector('[role="dialog"]')!
    const name = dialog.querySelector('input') as HTMLInputElement
    const set = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, v: string) => { const proto = Object.getPrototypeOf(el); Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }
    await act(async () => { set(name, 'הודעת וואטסאפ') })
    const [when, what] = [...dialog.querySelectorAll('select')] as HTMLSelectElement[]
    await act(async () => { set(when, 'special_event') })
    await act(async () => { set(what, 'prepare_whatsapp') })
    expect([...(dialog.querySelectorAll('select')[1] as HTMLSelectElement).options].map((o) => o.value)).not.toContain('grant_bonus')
    await act(async () => { set(dialog.querySelector('textarea')!, 'כבר {משתתפים} משתתפים ב{קמפיין}! {קישור}') })
    await act(async () => { button('יצירה')!.click() })
    expect(await waitFor(() => text().includes('הכללים שלכם'))).toBe(true)
    await act(async () => { ([...document.querySelectorAll('.op__rules button')].find((b) => b.textContent?.includes('עכשיו')) as HTMLElement).click() })
    expect(await waitFor(() => text().includes('מוכן בשבילכם'))).toBe(true)
    const draft = document.querySelector('.op__draft')!.textContent!
    expect(draft).toMatch(/^כבר \d+ משתתפים בסיירת עם כלביא! /)
    expect(draft).toContain('#/c/demo')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('no serious accessibility issue (axe) on the data view and the rule editor', async () => {
    const axe = (await import('axe-core')).default
    const serious = async () => { document.title = 'GiveMitz'; const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'color-contrast': { enabled: false } } }); return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`) }
    const c = await demoCampaign()
    const { InsightsTab } = await import('../src/features/ops/InsightsTab')
    await dash(() => <InsightsTab />, c)
    await waitFor(() => !!document.querySelector('.op__pager'))
    expect(await serious()).toEqual([])
    const { AutomationsView } = await import('../src/features/ops/AutomationsView')
    await dash(() => <AutomationsView />, c)
    await waitFor(() => !!button('אוטומציה חדשה'))
    await act(async () => { button('אוטומציה חדשה')!.click() })
    expect(await serious()).toEqual([])
  })
  it('automations: a live campaign on a deployment without the center shows that it is not connected (no controls)', async () => {
    const { AutomationsView } = await import('../src/features/ops/AutomationsView')
    await dash(() => <AutomationsView />, { ...camp(), id: '00000000-0000-4000-8000-0000000000c9', demo: false } as Campaign)
    expect(text()).toContain('עוד לא זמין')
    expect(button('אוטומציה חדשה')).toBeUndefined()
  })
})
afterEach(() => { vi.useRealTimers() })
export { UnavailableError }
