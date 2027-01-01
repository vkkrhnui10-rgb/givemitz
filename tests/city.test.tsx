/**
 * ws-city (R67): city campaigns. The board rules (same as gm_r67_board: per participant with a minimum, per capita, ties, no
 * ranking in a shared-goal city), invite codes (only a hash leaves the browser), the live adapter against a fake campaign-api
 * (strict mapping, MODULE_LOCKED = not connected, the public CDN board validated and freshness-checked, badge cache), routes,
 * and the screens on the labelled demo store: organiser creates a city, makes a one-use code, a unit owner joins with explicit
 * consent (button disabled until the box is ticked), the board shows aggregates only, the public page and the TV screen
 * (rotating views, pause), the generator's city templates (the city section never enters the campaign blueprint). jsdom only.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { computeBoard, inviteHash, newInviteCode, normalizeInviteCode, validInviteCode, fairnessLine, DEMO_CITY_SLUG, cityApi } from '../src/api/city'
import { createLiveCity, cityPublicFrom } from '../src/api/live/city'
import { RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import { parse } from '../src/lib/router'
import { ToastProvider } from '../src/components/ui/kit'

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'; document.title = 'GiveMitz'
})
let root: Root | null = null
const tick = (ms = 40) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<ToastProvider>{node}</ToastProvider>) })
  await tick()
}
afterEach(() => { act(() => root?.unmount()); root = null })
const text = () => document.body.textContent ?? ''
const btn = (t: string | RegExp) => [...document.querySelectorAll('button, a')].find((b) => { const s = (b.textContent ?? '') + ' ' + (b.getAttribute('aria-label') ?? ''); return typeof t === 'string' ? s.includes(t) : t.test(s) }) as HTMLButtonElement | undefined
async function until(f: () => boolean, ms = 8000) { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('timeout: ' + text().slice(0, 500)); await tick(60) } }
const type = (el: HTMLInputElement, v: string) => act(() => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
const byLabel = (l: string) => { const lab = [...document.querySelectorAll('label')].find((x) => (x.textContent ?? '').includes(l)); return (lab?.htmlFor ? document.getElementById(lab.htmlFor) : lab?.querySelector('input')) as HTMLInputElement }
async function axeOk() {
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, rules: { 'color-contrast': { enabled: false } } })
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target).join(' | ')}`)).toEqual([])
}

const row = (key: string, participants: number, approved: number, points = approved * 5, population: number | null = null) => ({ key, name: `יחידה ${key}`, kind: 'school' as const, participants, points, approved, impact: approved, population, pending: false })
const SPEC = { mode: 'schools' as const, metric: 'approved' as const, normalization: 'per_participant' as const, minParticipants: 5, goalAmount: 100 }

describe('board rules (demo = gm_r67_board)', () => {
  it('per participant: a small active unit beats a big one; under the minimum it is shown but not ranked; ties share a place', () => {
    const b = computeBoard(SPEC, [row('a', 400, 400), row('b', 20, 40), row('c', 3, 30), row('d', 10, 20)])
    expect(b.units.map((u) => [u.key, u.score, u.rank])).toEqual([['b', 2, 1], ['d', 2, 1], ['a', 1, 3], ['c', null, null]])
    expect(b.totals).toMatchObject({ units: 4, participants: 433, approved: 490, value: 490 })
    expect(b.goal!.milestones.every((m) => m.reached)).toBe(true)
  })
  it('per capita uses the declared population; none = totals; city_goal never ranks', () => {
    expect(computeBoard({ ...SPEC, normalization: 'per_capita' }, [row('a', 10, 30, 0, 300), row('b', 10, 30)]).units.map((u) => [u.key, u.score, u.rank])).toEqual([['a', 0.1, 1], ['b', null, null]])
    expect(computeBoard({ ...SPEC, normalization: 'none', metric: 'points' }, [row('a', 1, 1, 90), row('b', 9, 9, 10)]).units[0]).toMatchObject({ key: 'a', score: 90, rank: 1 })
    const g = computeBoard({ ...SPEC, mode: 'city_goal', goalAmount: 1000 }, [row('a', 5, 300), row('b', 5, 10)])
    expect(g.units.every((u) => u.rank === null)).toBe(true)
    expect(g.goal!.milestones.map((m) => m.reached)).toEqual([true, false, false, false])
    expect(fairnessLine({ ...SPEC, mode: 'city_goal', impactUnit: null })).toMatch(/אין דירוג/)
  })
})

describe('invite codes', () => {
  it('20 characters without look-alikes; only a sha-256 hash is ever sent', async () => {
    const c = newInviteCode()
    expect(c).toMatch(/^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/)
    expect(validInviteCode(c.toLowerCase().replace(/-/g, ' '))).toBe(true)
    expect(validInviteCode('ABC')).toBe(false)
    expect(await inviteHash(c)).toMatch(/^[0-9a-f]{64}$/)
    expect(await inviteHash(c)).toBe(await inviteHash(normalizeInviteCode(c.toLowerCase())))
  })
})

const CITY = { id: 'c6700000-0000-4000-8000-000000000001', slug: 'city-abcdef1234', name: 'קמפיין', city_name: 'עיר', mode: 'schools', metric: 'approved', impact_unit: null, normalization: 'per_participant', min_participants: 5, goal_amount: null, description: '', starts_at: '2026-12-10T08:00:00.000Z', ends_at: '2026-12-20T08:00:00.000Z', status: 'LIVE', phase: 'RUNNING', version: 2 }
function live(answer: (action: string, body: any) => any, fetchImpl: typeof fetch = (async () => new Response('', { status: 404 })) as any) {
  const calls: [string, string, any][] = []
  const api = createLiveCity({ account: async (kind, action, body) => { calls.push([kind, action, body]); return answer(action, body) }, projectUrl: 'https://qa.supabase.co/', fetchImpl, random: () => 0 })
  return { api, calls }
}
describe('live adapter', () => {
  it('invite: the code is made here and only its hash goes to campaign-api', async () => {
    const { api, calls } = live(() => ({ invite: { id: 'i1', label: 'א', kind: 'school', max_uses: 1, uses: 0, expires_at: '2026-12-25T00:00:00Z', revoked: false, open: true } }))
    const r = await api.invite(CITY.id, { label: 'א', kind: 'school', maxUses: 1, days: 14 })
    expect(calls[0][1]).toBe('city-admin'); expect(calls[0][2].op).toBe('invite')
    expect(calls[0][2].args.token_hash).toBe(await inviteHash(r.code))
    expect(JSON.stringify(calls)).not.toContain(normalizeInviteCode(r.code))
    expect(r.link).toContain('#/city-join/' + normalizeInviteCode(r.code))
  })
  it('join sends explicit consent + version; a malformed answer is uncertain; a locked module is not connected', async () => {
    const { api, calls } = live(() => ({ status: 'active', replayed: false }))
    await api.join('AAAAA-BBBBB-CCCCC-DDDDD', { campaignId: 'c6700000-0000-4000-8000-000000000002', displayName: 'אולפנה', population: null })
    expect(calls[0][2]).toMatchObject({ op: 'join', args: { consent: true, consent_version: 'city-consent-v1', campaign_id: 'c6700000-0000-4000-8000-000000000002', display_name: 'אולפנה' } })
    expect('population' in calls[0][2].args).toBe(false)
    await expect(live(() => ({ status: 'maybe' })).api.join('AAAAA-BBBBB-CCCCC-DDDDD', { campaignId: CITY.id, displayName: '', population: null })).rejects.toBeInstanceOf(UncertainError)
    await expect(live(() => { throw new RejectedError('MODULE_LOCKED') }).api.list()).rejects.toBeInstanceOf(UnavailableError)
    await expect(live(() => ({ city: { ...CITY, slug: '../x' } })).api.publish(CITY.id)).rejects.toBeInstanceOf(UncertainError)
  })
  it('public board: field allowlist, stale running board refused, ended board readable for a week', () => {
    const now = Date.parse('2026-12-11T10:00:00Z')
    const d = { version: 1, slug: CITY.slug, generated_at: new Date(now - 60_000).toISOString(), city: { ...CITY }, totals: { units: 1, participants: 9, value: 3 }, goal: null,
      units: [{ key: 'k1', name: 'א', kind: 'school', participants: 9, value: 3, score: null, rank: null, population: null, alias: 'נועה' }], messages: [] }
    const ok = cityPublicFrom(d, CITY.slug, now)!
    expect(ok.units[0]).toEqual({ key: 'k1', name: 'א', kind: 'school', participants: 9, value: 3, score: null, rank: null, population: null })
    expect(cityPublicFrom({ ...d, generated_at: new Date(now - 3600_000).toISOString() }, CITY.slug, now)).toBeNull()
    expect(cityPublicFrom({ ...d, city: { ...CITY, phase: 'ENDED' }, generated_at: new Date(now - 3 * 864e5).toISOString() }, CITY.slug, now)).not.toBeNull()
    expect(cityPublicFrom(d, 'city-0000000000', now)).toBeNull()
  })
  it('watchPublic reads ONLY the CDN object; the badge read is cached per campaign (a 404 too)', async () => {
    const urls: string[] = []
    const f = (async (u: string) => { urls.push(String(u)); return String(u).includes('/cities/') ? Response.json({ version: 1, slug: CITY.slug, generated_at: new Date().toISOString(), city: CITY, totals: { units: 0, participants: 0, value: 0 }, goal: null, units: [], messages: [] }) : new Response('', { status: 404 }) }) as any
    const { api, calls } = live(() => ({}), f)
    const seen: string[] = []
    const stop = api.watchPublic(CITY.slug, (v) => seen.push(v.status))
    await until(() => seen.includes('ready'))
    stop()
    expect(urls[0]).toBe('https://qa.supabase.co/storage/v1/object/public/givemitz-public-snapshots/cities/city-abcdef1234.json')
    expect(calls).toEqual([])
    sessionStorage.clear()
    expect(await api.badge('c6700000-0000-4000-8000-000000000009')).toBeNull()
    expect(await api.badge('c6700000-0000-4000-8000-000000000009')).toBeNull()
    expect(urls.filter((u) => u.includes('city-badges')).length).toBe(1)
  })
})

describe('routes', () => {
  it('organiser, join, public board and TV', () => {
    expect(parse('#/city')).toEqual({ name: 'cityHub' })
    expect(parse('#/city?new=1')).toEqual({ name: 'cityHub' })
    expect(parse('#/city/abc-123')).toEqual({ name: 'cityManage', id: 'abc-123' })
    expect(parse('#/city-join/ABCDE-FGHJK-MNPQR-STUVW')).toEqual({ name: 'cityJoin', code: 'ABCDE-FGHJK-MNPQR-STUVW' })
    expect(parse('#/city-join')).toEqual({ name: 'cityJoin' })
    expect(parse(`#/cv/${DEMO_CITY_SLUG}`)).toEqual({ name: 'cityView', slug: DEMO_CITY_SLUG })
    expect(parse(`#/cv/${DEMO_CITY_SLUG}/tv`)).toEqual({ name: 'cityScreen', slug: DEMO_CITY_SLUG })
    expect(parse('#/cv/not-a-city')).toEqual({ name: 'notfound' })
  })
})

describe('screens (demo store)', () => {
  it('organiser → one-use code → unit owner consents → aggregates only → leave stops the count', async () => {
    localStorage.clear(); sessionStorage.clear()
    const { demoAdapter } = await import('../src/api/demoAdapter')
    await demoAdapter.auth.signInWithGoogle()
    const city = cityApi()!
    expect(city.mode).toBe('demo')
    // organiser: a new city campaign is ONE campaign, the schools are its groups: the form fills the ordinary wizard
    const { CityHubPage } = await import('../src/features/city/CityHubPage')
    await mount(<CityHubPage />)
    await until(() => !!btn('קמפיין עירוני חדש'))
    await act(async () => btn('קמפיין עירוני חדש')!.click())
    await type(byLabel('שם העיר או המועצה'), 'בית שמש')
    await type(byLabel('בתי הספר והסניפים, כל אחד בשורה'), 'בית ספר אורות\nסניף הגבעה')
    await act(async () => btn('להמשיך לפתיחת הקמפיין')!.click())
    await until(() => location.hash === '#/start')
    const draft = JSON.parse(localStorage.getItem('givemitz:wizard-draft')!)
    expect(draft.groups.map((g: { name: string }) => g.name)).toEqual(['בית ספר אורות', 'סניף הגבעה'])
    // campaigns that were opened as separate units stay manageable
    const { defaultSpec } = await import('../src/features/city/CityForm')
    const made = await city.create({ ...defaultSpec({}), name: 'מבצע חנוכה העירוני', cityName: 'בית שמש' })
    location.hash = `#/city/${made.id}`
    const id = location.hash.split('/')[2]
    const { CityManagePage } = await import('../src/features/city/CityManagePage')
    await mount(<CityManagePage id={id} />)
    await until(() => text().includes('מבצע חנוכה העירוני'))
    await act(async () => [...document.querySelectorAll('[role="tab"], button')].find((b) => b.textContent === 'יחידות')!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await until(() => !!byLabel('למי ההזמנה'))
    await type(byLabel('למי ההזמנה'), 'הקמפיין לדוגמה')
    await act(async () => btn('יצירת קוד הצטרפות')!.click())
    await until(() => !!document.querySelector('.cty__codebig'))
    const code = document.querySelector('.cty__codebig')!.textContent!
    expect(validInviteCode(code)).toBe(true)
    expect(localStorage.getItem('gm:demo:city:v1')).not.toContain(normalizeInviteCode(code))
    await axeOk()
    // unit owner: consent is explicit
    const { CityJoinPage } = await import('../src/features/city/CityJoinPage')
    await mount(<CityJoinPage code={normalizeInviteCode(code)} />)
    await until(() => text().includes('מה העיר לא תראה'))
    const joinBtn = () => btn('הצטרפות לקמפיין העירוני') as HTMLButtonElement
    expect(joinBtn().disabled).toBe(true)
    await act(async () => (document.querySelector('.cty__agree input') as HTMLInputElement).click())
    expect(joinBtn().disabled).toBe(false)
    await axeOk()
    await act(async () => joinBtn().click())
    await until(() => text().includes('הצטרפתם!'))
    // board: the unit with its aggregates, never a participant name
    const s = await city.get(id)
    expect(s.board.units).toHaveLength(1)
    expect(s.board.units[0].participants).toBeGreaterThan(0)
    const snap = await demoAdapter.snapshot('demo')
    expect(snap.people.length).toBeGreaterThan(0)
    for (const p of snap.people) expect(JSON.stringify(s)).not.toContain(p.name)
    // status → leave → the count stops
    expect((await city.status('demo'))?.status).toBe('active')
    await city.leave('demo')
    expect((await city.get(id)).board.units).toHaveLength(0)
    expect(await city.status('demo')).toBeNull()
  }, 30_000)

  it('public board and TV screen of the labelled example city: aggregates, fairness line, rotation and pause', async () => {
    const { CityPublicPage } = await import('../src/features/city/CityPublicPage')
    await mount(<CityPublicPage slug={DEMO_CITY_SLUG} />)
    await until(() => text().includes('מי מוביל בעיר'))
    expect(text()).toContain('לדוגמה')
    expect(text()).toContain('איך מחושב הדירוג')
    expect(text()).toContain('פחות מ־5 משתתפים') // a tiny unit is shown, not ranked
    await axeOk()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { CityScreenPage } = await import('../src/features/city/CityScreenPage')
      await mount(<CityScreenPage slug={DEMO_CITY_SLUG} />)
      await until(() => text().includes('בתי הספר המובילים בעיר'))
      await act(async () => { vi.advanceTimersByTime(14_100) })
      await until(() => text().includes('היעד העירוני'))
      await act(async () => btn('עצירת החלפת המסכים')!.click())
      await act(async () => { vi.advanceTimersByTime(30_000) })
      expect(text()).toContain('היעד העירוני')
      await axeOk()
    } finally { vi.useRealTimers() }
  }, 30_000)

  it('generator: three city templates; the city section is a separate draft, never a blueprint key', async () => {
    const { LIBRARY, fromLibrary } = await import('../src/features/generator/library')
    const { CITY_TEMPLATES, CityDraftCard, CITY_DRAFT_KEY } = await import('../src/features/city/generatorCity')
    for (const id of ['lib-city-schools', 'lib-city-movements', 'lib-city-goal']) {
      expect(LIBRARY.some((t) => t.id === id)).toBe(true)
      const bp = fromLibrary(id, '2026-12-11')!
      expect(bp.templateId).toBe(id)
      expect('city' in bp).toBe(false)
      expect(CITY_TEMPLATES[id]).toBeTruthy()
    }
    await mount(<CityDraftCard templateId="lib-city-goal" />)
    expect(text()).toContain('כל העיר יחד ליעד אחד')
    await act(async () => btn('לפתיחת קמפיין עירוני')!.click())
    expect(JSON.parse(sessionStorage.getItem(CITY_DRAFT_KEY)!).mode).toBe('city_goal')
    expect(location.hash).toBe('#/city?new=1')
  })
})
