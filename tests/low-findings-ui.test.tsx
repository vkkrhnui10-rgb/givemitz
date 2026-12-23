/**
 * Part ה (low findings, UI): B5, B6, B7, C3, C4 from docs/FINISH_REPORT.md. Each test failed before its fix.
 * The 320px width itself (B7) is checked in the browser by e2e 08 (its expected failure at w320 is removed).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const H = vi.hoisted(() => ({ view: null as any }))
vi.mock('../src/features/live/usePublicView', () => ({ usePublicView: () => ({ view: H.view, retry: () => {}, refresh: () => {} }) }))

let root: Root | null = null
const tick = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode, wait = 300) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick(wait)
}
const until = async (f: () => boolean, ms = 8000) => { for (let t = 0; t < ms && !f(); t += 50) await tick(50) }
const h1 = () => document.querySelector('h1, h2')?.textContent ?? ''

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
})
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear(); vi.restoreAllMocks() })

describe('C3: a network or server error is not shown as "no access"', () => {
  it('staff screen: network error → "אין חיבור לשרת"; a real refusal stays "אין גישה"', { timeout: 20000 }, async () => {
    const { api } = await import('../src/api')
    const { NetworkError, ForbiddenError } = await import('../src/api/contracts')
    const { StaffPage } = await import('../src/pages/misc/StaffPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    vi.spyOn(api.team, 'overview').mockRejectedValue(new NetworkError())
    await mount(<ToastProvider><StaffPage id="00000000-0000-4000-8000-000000000001" /></ToastProvider>)
    await until(() => h1() !== '')
    expect(h1()).toContain('אין חיבור לשרת')
    expect(h1()).not.toContain('אין גישה')
    vi.spyOn(api.team, 'overview').mockRejectedValue(new ForbiddenError())
    await mount(<ToastProvider><StaffPage id="00000000-0000-4000-8000-000000000002" /></ToastProvider>)
    await until(() => h1() !== '')
    expect(h1()).toContain('אין גישה')
  })

  it('teacher screen: a roster read that hit the network → "אין חיבור לשרת"', { timeout: 20000 }, async () => {
    const schools = await import('../src/api/schools')
    const { NetworkError } = await import('../src/api/contracts')
    const real = schools.schoolsFor({ demo: true })!
    vi.spyOn(schools, 'schoolsFor').mockReturnValue({ ...real, roster: () => Promise.reject(new NetworkError()) } as any)
    const { TeacherPage } = await import('../src/features/schools/TeacherPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><TeacherPage id="demo" /></ToastProvider>)
    await until(() => h1() !== '')
    expect(h1()).toContain('אין חיבור לשרת')
    expect(h1()).not.toContain('אין גישה')
  })
})

describe('B5: the teacher screen reads the staff view first (no owner calls that fail for a teacher)', () => {
  it('the team read comes first; the owner read is only the fallback', { timeout: 20000 }, async () => {
    const { api } = await import('../src/api')
    const own = vi.spyOn(api.campaigns, 'get')
    const team = vi.spyOn(api.team, 'overview')
    const { TeacherPage } = await import('../src/features/schools/TeacherPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><TeacherPage id="demo" /></ToastProvider>, 600)
    expect(team).toHaveBeenCalledTimes(1)
    // the demo's own team view reads the sample campaign inside it; the page itself asks the team view first
    const firstOwn = own.mock.invocationCallOrder[0] ?? Infinity
    expect(team.mock.invocationCallOrder[0]).toBeLessThan(firstOwn)
  })
})

describe('C4: a screen reader hears that the page is loading', () => {
  it('campaign page skeleton has a status line with words', async () => {
    H.view = { status: 'loading' }
    const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
    await mount(<CampaignPage slug="x" />, 50)
    const said = [...document.querySelectorAll('[role="status"]')].map((n) => n.textContent ?? '').join(' ')
    expect(said).toContain('טוען')
  })

  it('dashboard skeleton has a status line with words', async () => {
    const { ShellSkeleton } = await import('../src/pages/dashboard/DashboardPage')
    await mount(<ShellSkeleton />, 50)
    const said = [...document.querySelectorAll('[role="status"]')].map((n) => n.textContent ?? '').join(' ')
    expect(said).toContain('טוען')
  })
})

describe('B6 + B7: the task row in the dashboard', () => {
  it('the switch keeps one name and says its state only through aria-checked; a long title can shrink', { timeout: 30000 }, async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const c = (await demoAdapter.campaigns.get('demo'))!
    const { TasksTab } = await import('../src/pages/dashboard/tabs/Tasks')
    const { Ctx } = await import('../src/pages/dashboard/ctx')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
    const ctx = { c, setC: () => {}, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
    await mount(<ToastProvider><Ctx.Provider value={ctx}><TasksTab /></Ctx.Provider></ToastProvider>, 400)
    await until(() => !!document.querySelector('[role="switch"]'))
    const sw = [...document.querySelectorAll<HTMLElement>('.tk__end [role="switch"]')]
    expect(sw.length).toBeGreaterThan(0)
    const t0 = c.tasks[0]
    const first = sw[0]
    expect(first.getAttribute('aria-label')).toBe(`המשימה ${t0.title}`)
    expect(first.getAttribute('aria-label')).not.toMatch(/פעילה|כבויה/)
    expect(first.getAttribute('aria-checked')).toBe(String(t0.active))
    // B7: the title is its own text box with the ellipsis, not the flex <b> that also holds the star
    const title = document.querySelector('.tk__t b > .ui-ellipsis')
    expect(title?.textContent).toBe(t0.title)
    expect(document.querySelector('.tk__t b.ui-ellipsis')).toBeNull()
  })
})
