/**
 * ws-participant journeys in a phone viewport (375px, jsdom): gamification truth on the owner's Features tab, the
 * participant's personal area, advanced tasks (lock, steps) on the campaign page, the owner's advanced-task editor,
 * the private photo review and the photo privacy text. The demo uses the real local demo store; live campaigns are
 * fed a mocked public/owner view. Not looked at in a real browser (none in this container).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import { withModules, type ModuleCaps } from '../src/domain/modules'

const H = vi.hoisted(() => ({ view: null as any }))
vi.mock('../src/features/live/usePublicView', () => ({ usePublicView: () => ({ view: H.view, retry: () => {}, refresh: () => {} }) }))

const CID = '00000000-0000-4000-8000-0000000000c1'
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
const card = (title: string) => [...document.querySelectorAll('.ft')].find((x) => x.querySelector('h3')?.textContent === title) as HTMLElement | undefined

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 })
  window.matchMedia = ((q: string) => ({ matches: /reduce|max-width/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  ;(URL as any).createObjectURL ??= () => 'blob:proof'
  ;(URL as any).revokeObjectURL ??= () => {}
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
})
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear() })

const liveCamp = (extra: Partial<Campaign> = {}): Campaign => ({
  id: CID, slug: 'live-camp', name: 'קמפיין חי', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], groups: [], competition: 'none',
  tasks: [{ id: '00000000-0000-4000-8000-0000000000a1', kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'manual', active: true } as Task],
  startsAt: new Date(Date.now() - 864e5).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72, expiresAt: new Date(Date.now() + 2 * 864e5).toISOString() },
  createdAt: '', demo: false, source: 'owner', privacy: 'hidden', ...extra,
} as Campaign)

async function dash(c: Campaign, tab: 'features' | 'tasks', wait = 500) {
  const { Ctx } = await import('../src/pages/dashboard/ctx')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const { FeaturesTab } = await import('../src/pages/dashboard/tabs/Features')
  const { TasksTab } = await import('../src/pages/dashboard/tabs/Tasks')
  const { demoAdapter } = await import('../src/api/demoAdapter')
  const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
  const reports = c.demo ? await demoAdapter.reports.list(c.id) : []
  const go = vi.fn()
  const state = { c }
  const ctx = { get c() { return state.c }, setC: (x: Campaign) => { state.c = x }, save: async (p: Partial<Campaign>) => { state.c = await demoAdapter.campaigns.update(c.id, p) }, reports: as(reports), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go } as any
  await mount(<ToastProvider><Ctx.Provider value={ctx}>{tab === 'features' ? <FeaturesTab /> : <TasksTab />}</Ctx.Provider></ToastProvider>, wait)
  return { go, state }
}

describe('owner: gamification truth (no "בקרוב" for what the server gives, no working toggle for what it does not)', () => {
  const ALL: ModuleCaps = { dailyChallenge: true, flashTasks: true, quiz: true, rewardShop: true, raffles: false, wheel: false, studioHistory: true }
  it('live with R54 capabilities: daily challenge / flash / quiz / bonus / double hour are available; surprise is locked without a toggle; raffles locked', async () => {
    const { go } = await dash(withModules(liveCamp(), { caps: ALL, dailyChallengeOn: false, rewardShop: false }), 'features')
    for (const t of ['אתגר יומי', 'משימות בזק', 'חידונים', 'בונוס אישי', 'שעת כפל']) expect(card(t)!.textContent, t).not.toContain('בקרוב')
    const surprise = card('כפתור הפתעה יומי')!
    expect(surprise.textContent).toContain('נעול')
    expect(surprise.querySelector('[role="switch"], input[type="checkbox"]')).toBeNull()
    expect(card('בונוס אישי')!.querySelector('[role="switch"], input[type="checkbox"]')).toBeNull()
    expect(card('רצף יומי')!.querySelector('[role="switch"], input[type="checkbox"], button[aria-pressed], button[aria-checked]')).toBeTruthy()
    for (const t of ['כרטיסי הגרלה', 'הגרלות']) expect(card(t)!.textContent).toContain('ממתין לאישור')
    expect(card('גלגל מזל')!.textContent).toContain('בקרוב') // the wheel works in the demo; a real campaign waits for the server
    await act(async () => { (card('בונוס אישי')!.querySelector('button') as HTMLButtonElement).click() })
    expect(go).toHaveBeenCalledWith('people')
    // advanced tasks: this test build has no live R59 kit → honest "בקרוב", never a control
    expect(card('משימות מתקדמות')!.textContent).toContain('בקרוב')
    expect(card('משימות מתקדמות')!.querySelector('button')).toBeNull()
  })
  it('live without capabilities: daily challenge, flash and quiz stay "בקרוב" (no working toggle)', async () => {
    await dash(liveCamp(), 'features')
    for (const t of ['אתגר יומי', 'משימות בזק', 'חידונים']) {
      expect(card(t)!.textContent).toContain('בקרוב')
      expect(card(t)!.querySelector('[role="switch"]')).toBeNull()
    }
  })
  it('demo: advanced tasks and the photo policy are available (marked demo); the photo choice toggles', async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    await dash((await demoAdapter.campaigns.get('demo'))!, 'features', 900)
    expect(card('משימות מתקדמות')!.textContent).not.toContain('בקרוב')
    const photo = card('תמונות בדיווחים')!
    expect(photo.textContent).toContain('30 יום אחרי סוף הקמפיין')
    const sw = photo.querySelector('[role="switch"]') as HTMLElement
    await act(async () => { sw.click() }); await tick(200)
    const { demoProofPolicy } = await import('../src/api/demoParticipantKit')
    expect(demoProofPolicy('demo').deleteOnReject).toBe(true)
  })
})

async function participantPage() {
  const { demoAdapter } = await import('../src/api/demoAdapter')
  const c = (await demoAdapter.campaigns.get('demo'))!
  const features = await demoAdapter.features.list('demo')
  const snapshot = await demoAdapter.snapshot('demo')
  localStorage.setItem('givemitz:device:demo', JSON.stringify({ profiles: [{ id: 'p1', name: 'דנה', groupId: 'g1', color: 'spark', restoreCode: 'ABC123' }, { id: 'p2', name: 'יואב', groupId: 'g1', color: 'sky', restoreCode: 'XYZ789' }], activeId: 'p1' }))
  H.view = { status: 'ready', campaign: c, snapshot, features, generatedAt: Date.now(), delayed: false, provisional: true }
  const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
  const { ToastProvider } = await import('../src/components/ui/kit')
  await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>, 700)
  return c
}

describe('participant journey (phone)', () => {
  it('personal area: progress to the next level, tasks now, history with statuses, recovery code, notifications, siblings', async () => {
    await participantPage()
    await click('האזור שלי', 600)
    expect(text()).toContain('לדרגה')
    expect(text()).toContain('הישגים')
    expect(document.querySelector('[role="progressbar"][aria-label="התקדמות לדרגה הבאה"]')).toBeTruthy()
    await click('משימות')
    expect(text()).toContain('אפשר עכשיו')
    expect(text()).toContain('פרק תהילים')
    await click('היסטוריה')
    expect(text()).toContain('עוד אין פעולות')
    await click('עוד')
    expect(text()).not.toContain('ABC123')
    await click('הצגת הקוד')
    expect(text()).toContain('ABC123')
    expect(text()).toContain('התראות')
    expect(button('+ אח/ות באותו מכשיר')).toBeTruthy()
    expect(button('שיתוף הקמפיין')).toBeTruthy()
    expect([...document.querySelectorAll('a')].some((a) => a.getAttribute('href') === '#/c/demo/g/g1')).toBe(true)
  })
  it('a task that needs another task first is locked on the page and explains why; report history shows the status', async () => {
    const { demoParticipantKit } = await import('../src/api/demoParticipantKit')
    await demoParticipantKit.rulesSave('demo', 'd2', { kind: 'solo', steps: 1, target: null, requires: ['d1'] }, 0)
    await demoParticipantKit.rulesSave('demo', 'd3', { kind: 'solo', steps: 3, target: null, requires: [] }, 0)
    await participantPage()
    expect(text()).toContain('ייפתח אחרי ש"פרק תהילים" תאושר')
    expect((button('עשיתי! דיווח על עזרה לשכן') as HTMLButtonElement).disabled).toBe(true)
    expect(text()).toContain('שלבים: 0/3')
    await act(async () => { button('עשיתי! דיווח על פרק תהילים')!.click() })
    await tick(1500)
    expect(text()).not.toContain('ייפתח אחרי ש"פרק תהילים"')
    expect((button('עשיתי! דיווח על עזרה לשכן') as HTMLButtonElement).disabled).toBe(false)
  }, 15_000)
})

describe('owner: advanced task editor and private photo review (demo)', () => {
  it('progressive disclosure: closed for a plain task; saving 3 steps shows on the task list', async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    await dash((await demoAdapter.campaigns.get('demo'))!, 'tasks', 700)
    await click('עריכת פרק תהילים')
    const adv = [...document.querySelectorAll('details.ow-rules')][0] as HTMLDetailsElement
    expect(adv).toBeTruthy(); expect(adv.open).toBe(false)
    const steps = adv.querySelector('input[type="number"]') as HTMLInputElement
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(steps, '3'); steps.dispatchEvent(new Event('input', { bubbles: true })) })
    await click('שמירת האפשרויות המתקדמות', 1500)
    expect(text()).toContain('הכללים המתקדמים נשמרו')
    expect(text()).toContain('3 שלבים')
  })
  it('a report with a photo has a private viewer; nothing about it is in the public snapshot', async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const { demoProofs } = await import('../src/api/demoParticipantKit')
    const c = (await demoAdapter.campaigns.get('demo'))!
    await demoAdapter.campaigns.update('demo', { tasks: c.tasks.map((t) => (t.id === 'd4' ? { ...t, proof: 'required' as const } : t)) })
    const id = crypto.randomUUID()
    demoProofs.put('demo', id, 'data:image/jpeg;base64,/9j/AA==')
    await demoAdapter.reports.submit({ id, campaignId: 'demo', taskId: 'd4', profileId: 'p1', profileName: 'דנה', createdAt: Date.now(), points: 30 })
    const snap = await demoAdapter.snapshot('demo')
    expect(JSON.stringify(snap)).not.toContain('data:image')
    await dash((await demoAdapter.campaigns.get('demo'))!, 'tasks', 700)
    await click('דיווחים')
    await click('התמונה בדיווח של דנה', 600)
    expect(text()).toContain('פרטית')
    expect(document.querySelector('.pa-pv img, .pa-pv [role="alert"], .pa-pv .ui-banner')).toBeTruthy()
  }, 15_000)
})

describe('photo step: what is sent, who sees it, how long (minors)', () => {
  it('the sheet explains the upload in plain words and the retention period', async () => {
    const { ProofSheet } = await import('../src/components/campaign/ProofSheet')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const api = { prepare: vi.fn(), upload: vi.fn() }
    const t = { id: 't', kind: 'custom', title: 'ניקיון החצר', points: 5, repeat: 'once', approval: 'manual', active: true, proof: 'required' } as Task
    await mount(<ToastProvider><ProofSheet task={t} campaignId="demo" profileId="p1" api={api} report={vi.fn()} onClose={() => {}} onDone={() => {}} demo /></ToastProvider>, 50)
    for (const s of ['רק התמונה', 'בלי מיקום', 'רק מארגני הקמפיין', '30 יום אחרי סוף הקמפיין', 'בלי פנים של אחרים']) expect(text()).toContain(s)
    expect((button('שליחה עם התמונה') as HTMLButtonElement).disabled).toBe(true)
  })
})
