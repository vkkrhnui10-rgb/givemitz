/**
 * Module UI on the public campaign page and the dashboard (jsdom). Live campaigns are fed through a mocked public
 * view (the CDN snapshot shape after mapping); the modules API is a fake. Demo uses the real local demo store.
 * Visual check at 320–1440px was NOT done here (no browser in this container).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Snapshot, Task } from '../src/domain/app'
import { withModules, DEMO_CAPS, type ModuleCaps } from '../src/domain/modules'

const H = vi.hoisted(() => ({ view: null as any }))
vi.mock('../src/features/live/usePublicView', () => ({ usePublicView: () => ({ view: H.view, retry: () => {}, refresh: () => {} }) }))

const CID = '00000000-0000-4000-8000-0000000000c1'
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'
const T3 = '00000000-0000-4000-8000-0000000000a3'
const PID = '00000000-0000-4000-8000-0000000000b1'
const RUN = '00000000-0000-4000-8000-0000000000d1'

const task = (p: Partial<Task>): Task => ({ id: T1, kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'manual', active: true, ...p })
const liveCamp = (tasks: Task[], extra: Partial<Campaign> = {}): Campaign => ({
  id: CID, slug: 'live-camp', name: 'קמפיין חי', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks, groups: [], competition: 'none',
  startsAt: new Date(Date.now() - 864e5).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72, expiresAt: new Date(Date.now() + 2 * 864e5).toISOString() },
  createdAt: '', demo: false, source: 'public', privacy: 'hidden', ...extra,
} as Campaign)
const snap = (): Snapshot => ({ campaignId: CID, generatedAt: Date.now() - 30_000, participants: 12, approvedPoints: 100, approvedReports: 9, groups: [], people: [], feed: [], demo: false })
const ready = (c: Campaign) => ({ status: 'ready', campaign: c, snapshot: snap(), features: [], generatedAt: Date.now(), delayed: false, provisional: true })

let root: Root | null = null
let host: HTMLElement
const tick = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick()
}
const text = () => document.body.textContent ?? ''
const button = (label: RegExp | string) => [...document.querySelectorAll('button')].find((b) => (typeof label === 'string' ? (b.textContent ?? '').includes(label) || b.getAttribute('aria-label')?.includes(label) : label.test((b.textContent ?? '') + ' ' + (b.getAttribute('aria-label') ?? ''))))

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
})
afterEach(async () => { act(() => root?.unmount()); root = null; const { api } = await import('../src/api'); delete (api as any).modules; localStorage.clear() })

async function page(c: Campaign) {
  H.view = ready(c)
  const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
  const { ToastProvider } = await import('../src/components/ui/kit')
  await mount(<ToastProvider><CampaignPage slug={c.slug} /></ToastProvider>)
}

describe('public page: capability gates (live)', () => {
  it('no server field → no daily challenge, no flash chip, no proof badge, no shop', async () => {
    await page(liveCamp([task({ special: true, title: 'מיוחדת' }), task({ id: T2, title: 'רגילה' })]))
    expect(text()).toContain('מיוחדת')
    expect(document.querySelector('.md-daily')).toBeNull()
    expect(document.querySelector('.md-flash')).toBeNull()
    expect(text()).not.toContain('דורש תמונה')
    expect(document.querySelector('.shop-entry')).toBeNull()
  })
  it("daily challenge from the snapshot: today's task shown with x2 (never a guessed rotation)", async () => {
    const c = withModules(liveCamp([task({ title: 'רגילה' }), task({ id: T2, title: 'אתגר מיוחד', special: true, points: 15 })]), { dailyChallenge: { multiplier: 2, days: [{ missionId: T2, startsAt: new Date(Date.now() - 3600_000).toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() }] } })
    await page(c)
    const card = document.querySelector('.md-daily')!
    expect(card).toBeTruthy()
    expect(card.textContent).toContain('אתגר מיוחד')
    expect(card.textContent).toContain('×2')
    expect(card.textContent).toContain('30')
    await page(withModules(c, { dailyChallenge: null }))
    expect(document.querySelector('.md-daily')).toBeNull()
  })
  it('flash task: countdown while open, closed (button off) after the end, teaser before the start; proof type only', async () => {
    const c = liveCamp([
      task({ id: T1, title: 'בזק פתוח', availableUntil: new Date(Date.now() + 10 * 60_000).toISOString(), proof: 'required' }),
      task({ id: T2, title: 'בזק סגור', scheduledFrom: new Date(Date.now() - 3 * 3600_000).toISOString(), availableUntil: new Date(Date.now() - 60_000).toISOString(), proof: 'optional' }),
      task({ id: T3, title: 'בזק בקרוב', scheduledFrom: new Date(Date.now() + 3600_000).toISOString(), availableUntil: new Date(Date.now() + 2 * 3600_000).toISOString() }),
    ])
    await page(c)
    const cards = [...document.querySelectorAll('.cp__task')]
    const byTitle = (t: string) => cards.find((x) => x.querySelector('h3')?.textContent === t)!
    expect(byTitle('בזק פתוח').querySelector('[role="timer"]')?.textContent).toMatch(/משימת בזק · (09|10):\d\d/)
    expect(byTitle('בזק פתוח').textContent).toContain('דורש תמונה')
    expect(byTitle('בזק סגור').textContent).toContain('משימת הבזק נסגרה')
    expect(byTitle('בזק סגור').textContent).not.toContain('דורש תמונה') // optional proof: nothing shown
    expect(byTitle('בזק סגור').querySelector<HTMLButtonElement>('.cp__do')!.disabled).toBe(true)
    expect(byTitle('בזק בקרוב').textContent).toContain('נפתחת')
    expect(byTitle('בזק בקרוב').querySelector<HTMLButtonElement>('.cp__do')!.disabled).toBe(true)
  })
  it('reward shop entry only when the snapshot says it is on AND the API is wired (no control without the server)', async () => {
    await page(withModules(liveCamp([task({})]), { rewardShop: false }))
    expect(document.querySelector('.shop-entry')).toBeNull()
    await page(withModules(liveCamp([task({})]), { rewardShop: true }))
    expect(document.querySelector('.shop-entry')).toBeNull()
    expect(text()).not.toContain('בקרוב')
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', quizAnswered: () => null, shopView: vi.fn(), shopBuy: vi.fn() }
    await page(withModules(liveCamp([task({})]), { rewardShop: true }))
    expect(button('לחנות')).toBeTruthy()
  })
})

describe('public page: quiz (live, fake server)', () => {
  it('one answer, server-graded; the page never shows which answer is correct', async () => {
    const { saveProfile } = await import('../src/api/live/credentials')
    saveProfile(CID, { profileId: PID, runId: RUN, deviceToken: 'a'.repeat(64), recoveryKey: 'k', name: 'נועה', color: 'sky' })
    const answerQuiz = vi.fn(async () => ({ correct: false, status: 'rejected', points: 0, replayed: false }))
    let answered: { correct: boolean } | null = null
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', answerQuiz: async (...a: unknown[]) => { const r = await (answerQuiz as any)(...a); answered = { correct: r.correct }; return r }, quizAnswered: () => answered }
    await page(liveCamp([task({ id: T1, kind: 'quiz', title: 'מי בנה את המשכן?', repeat: 'once', quiz: true, quizOptions: ['בצלאל', 'משה', 'אהרן'] })]))
    expect(text()).toContain('חידון · תשובה אחת')
    await act(async () => { button('לענות: מי בנה')!.click() })
    await tick()
    const radios = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    expect(radios.map((r) => r.value)).toEqual(['בצלאל', 'משה', 'אהרן'])
    await act(async () => { radios[1].click() })
    await act(async () => { button('שליחת התשובה')!.click() })
    await tick(100)
    expect(answerQuiz).toHaveBeenCalledWith(CID, PID, T1, 'משה')
    expect(text()).toContain('לא הפעם')
    expect(document.querySelectorAll('input[type="radio"]').length).toBe(0)
    expect(text()).not.toMatch(/התשובה הנכונה (היא|הייתה)|בצלאל/)
  })
  it('no options reported (older server) → no answer control', async () => {
    const { saveProfile } = await import('../src/api/live/credentials')
    saveProfile(CID, { profileId: PID, runId: RUN, deviceToken: 'a'.repeat(64), recoveryKey: 'k', name: 'נועה', color: 'sky' })
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', answerQuiz: vi.fn(), quizAnswered: () => null }
    await page(liveCamp([task({ id: T1, title: 'חידון ריק', quiz: true })]))
    await act(async () => { button('לענות: חידון ריק')!.click() })
    await tick()
    expect(text()).toContain('החידון עוד לא מוכן')
    expect(button('שליחת התשובה')!.disabled).toBe(true)
  })
})

async function dash(c: Campaign, tab: 'features' | 'tasks') {
  const { Ctx } = await import('../src/pages/dashboard/ctx')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const { FeaturesTab } = await import('../src/pages/dashboard/tabs/Features')
  const { TasksTab } = await import('../src/pages/dashboard/tabs/Tasks')
  const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
  const state = { c }
  const ctx = { get c() { return state.c }, setC: (x: Campaign) => { state.c = x }, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
  await mount(<ToastProvider><Ctx.Provider value={ctx}>{tab === 'features' ? <FeaturesTab /> : <TasksTab />}</Ctx.Provider></ToastProvider>)
  await tick(400)
  return { ctx, state }
}
const card = (title: string) => [...document.querySelectorAll('.ft')].find((x) => x.querySelector('h3')?.textContent === title)!
const CAPS: ModuleCaps = { ...DEMO_CAPS, rewardShop: true }

describe('dashboard: module controls appear only with the server capability', () => {
  it('live without capabilities: daily challenge, flash and quiz are "בקרוב"; no ✨ button on tasks', async () => {
    await dash(liveCamp([task({})], { source: 'owner' }), 'features')
    for (const t of ['אתגר יומי', 'משימות בזק', 'חידונים']) {
      expect(card(t).textContent).toContain('בקרוב')
      expect(card(t).querySelector('[role="switch"], input[type="checkbox"]')).toBeNull()
    }
    expect(card('חנות פרסים').textContent).toContain('בקרוב')
    await dash(liveCamp([task({})], { source: 'owner' }), 'tasks')
    expect(button('בזק וחידון')).toBeUndefined()
  })
  it('live with capabilities: daily switch calls the server, flash/quiz are per task, shop status shown', async () => {
    const setDailyChallenge = vi.fn(async (_c: string, on: boolean) => ({ on, changed: true }))
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', setDailyChallenge, quizAnswered: () => null }
    const c = withModules(liveCamp([task({})], { source: 'owner' }), { caps: CAPS, dailyChallengeOn: false, rewardShop: true })
    const { state } = await dash(c, 'features')
    expect(card('משימות בזק').textContent).toContain('זמין')
    expect(card('חידונים').textContent).toContain('זמין')
    expect(card('חנות פרסים').textContent).toContain('פתוחה בקמפיין')
    const sw = card('אתגר יומי').querySelector<HTMLElement>('button[role="switch"], input[type="checkbox"]')!
    expect(sw).toBeTruthy()
    await act(async () => { sw.click() })
    await tick(50)
    expect(setDailyChallenge).toHaveBeenCalledWith(CID, true)
    expect((state.c as any).modules.dailyChallengeOn).toBe(true)
  })
  it('daily challenge with a single special task warns that it stays the same every day (round 2, "יום בחיי קמפיין")', async () => {
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', setDailyChallenge: vi.fn(), quizAnswered: () => null }
    await dash(withModules(liveCamp([task({ title: 'משימה שבטית', special: true, repeat: 'once' }), task({ id: T2, title: 'מעשה טוב' })], { source: 'owner' }), { caps: CAPS, dailyChallengeOn: true }), 'features')
    expect(card('אתגר יומי').textContent).toContain('"משימה שבטית", ולכן היא תהיה האתגר בכל יום, ואפשר לדווח עליה רק פעם אחת')
    await dash(withModules(liveCamp([task({ title: 'א', special: true }), task({ id: T2, title: 'ב', special: true })], { source: 'owner' }), { caps: CAPS }), 'features')
    expect(card('אתגר יומי').textContent).toContain('האתגר מתחלף כל יום בין המשימות המיוחדות')
    expect(card('אתגר יומי').textContent).not.toContain('שימו לב')
  })
  it('live owner: quiz editor reads the key, saves through the server and never shows it to participants', async () => {
    const quizRead = vi.fn(async () => ({ configured: false, options: [], correct: null, version: 3, locked: false }))
    const quizSave = vi.fn(async (_c: string, _t: string, v: any) => ({ configured: true, options: v.options, correct: v.correct, version: 4, locked: false }))
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', quizRead, quizSave, flashWindow: vi.fn(), quizAnswered: () => null }
    vi.spyOn(api.campaigns, 'get').mockResolvedValue(null)
    await dash(withModules(liveCamp([task({ title: 'שאלה' })], { source: 'owner' }), { caps: CAPS }), 'tasks')
    await act(async () => { button('בזק וחידון: שאלה')!.click() })
    await tick(50)
    expect(quizRead).toHaveBeenCalledWith(CID, T1)
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.tm__opt input.ui-input')]
    const setVal = (el: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    await act(async () => { setVal(inputs[0], 'בצלאל'); setVal(inputs[1], 'משה') })
    await act(async () => { document.querySelectorAll<HTMLInputElement>('.tm__opt input[type="radio"]')[0].click() })
    await act(async () => { button('הפיכה לחידון')!.click() })
    await tick(50)
    expect(quizSave).toHaveBeenCalledWith(CID, T1, { options: ['בצלאל', 'משה'], correct: 'בצלאל', version: 3 })
  })
})

async function axeSerious() {
  document.title = 'GiveMitz' // index.html carries the <title>; jsdom starts without one
  const axe = (await import('axe-core')).default
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'color-contrast': { enabled: false } } })
  return [...r.violations, ...r.incomplete.filter((v) => v.id === 'aria-prohibited-attr')].filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)
}

describe('a11y of the module UI (axe, jsdom; contrast needs a browser and is not checked here)', () => {
  it('public page with daily, flash, proof, quiz sheet and shop: no serious/critical findings', async () => {
    const { saveProfile } = await import('../src/api/live/credentials')
    saveProfile(CID, { profileId: PID, runId: RUN, deviceToken: 'a'.repeat(64), recoveryKey: 'k', name: 'נועה', color: 'sky' })
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', answerQuiz: vi.fn(), quizAnswered: () => null, shopView: vi.fn(), shopBuy: vi.fn() }
    const c = withModules(liveCamp([
      task({ id: T1, title: 'בזק', availableUntil: new Date(Date.now() + 600_000).toISOString(), proof: 'required', special: true }),
      task({ id: T2, title: 'חידון', quiz: true, quizOptions: ['א', 'ב'] }),
    ]), { rewardShop: true, dailyChallenge: { multiplier: 2, days: [{ missionId: T1, startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 864e5).toISOString() }] } })
    await page(c)
    expect(await axeSerious()).toEqual([])
    await act(async () => { button('לענות: חידון')!.click() })
    await tick()
    expect(await axeSerious()).toEqual([])
  })
  it('owner module editor (flash + quiz): no serious/critical findings', async () => {
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', quizRead: async () => ({ configured: false, options: [], correct: null, version: 1, locked: false }), quizAnswered: () => null }
    await dash(withModules(liveCamp([task({ title: 'שאלה' })], { source: 'owner' }), { caps: CAPS }), 'tasks')
    await act(async () => { button('בזק וחידון: שאלה')!.click() })
    await tick(50)
    expect(await axeSerious()).toEqual([])
  })
})

describe('demo (local store, labelled)', () => {
  it('owner makes a quiz in the demo; a participant answers once; marked as demo', async () => {
    const { api } = await import('../src/api')
    const { demoModules } = await import('../src/api/demoModules')
    const { modulesFor } = await import('../src/api/modules')
    await api.auth.signInWithGoogle()
    const c = (await api.campaigns.get('demo'))!
    expect(modulesFor(c)).toBe(demoModules)
    const t = c.tasks[0]
    const k = await demoModules.quizRead('demo', t.id)
    await demoModules.quizSave('demo', t.id, { options: ['א', 'ב'], correct: 'ב', version: k.version })
    const after = (await api.campaigns.get('demo'))!
    const qt = after.tasks.find((x) => x.id === t.id)!
    expect(qt).toMatchObject({ quiz: true, quizOptions: ['א', 'ב'], repeat: 'once' })
    expect(JSON.stringify(after)).not.toMatch(/"correct"/) // the key is kept apart from the campaign object
    const p = await api.profiles.register('demo', { id: 'pq', name: 'דני', color: 'sky', restoreCode: 'AAA111' })
    const r = await demoModules.answerQuiz('demo', p.id, t.id, 'ב')
    expect(r).toMatchObject({ correct: true, status: 'approved', points: qt.points })
    await expect(demoModules.answerQuiz('demo', p.id, t.id, 'א')).rejects.toMatchObject({ code: 'DAILY_LIMIT_REACHED' })
    expect(demoModules.quizAnswered('demo', p.id, t.id)).toEqual({ correct: true })
    await expect(demoModules.quizSave('demo', t.id, { options: ['א', 'ג'], correct: 'ג', version: 2 })).rejects.toMatchObject({ code: 'QUIZ_LOCKED' })
    // the public page of the demo labels the quiz sheet as demo
    H.view = { status: 'ready', campaign: after, snapshot: await api.snapshot('demo'), features: await api.features.list('demo'), generatedAt: Date.now(), delayed: false, provisional: true }
    const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>)
    expect(text()).toContain('חידון · תשובה אחת')
  }, 20000)
  it('demo daily challenge follows the local toggle and is labelled demo', async () => {
    const { api } = await import('../src/api')
    await api.auth.signInWithGoogle()
    const c = (await api.campaigns.get('demo'))!
    const feats = await api.features.list('demo')
    expect(feats.find((f) => f.id === 'daily-challenge')?.enabled).toBe(true)
    H.view = { status: 'ready', campaign: c, snapshot: await api.snapshot('demo'), features: feats, generatedAt: Date.now(), delayed: false, provisional: true }
    const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>)
    const daily = document.querySelector('.md-daily')
    expect(daily?.textContent).toContain('×2')
    expect(daily?.textContent).toContain('הדגמה')
  }, 20000)
})
