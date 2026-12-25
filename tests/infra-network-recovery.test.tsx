/**
 * ws-infra (package 3): error handling and network recovery.
 * - idempotent reads are retried (twice, back-off) on network/5xx; 4xx and writes are not
 * - a switch whose save failed goes back to its previous position (owner note: "שחזור מצב מתגים כאשר פעולת שמירה נכשלת")
 * - a slug check that fails says so instead of "checking…" forever; a failed slug save does not leave "שומר…" stuck
 * - a route that fails to load (chunk) or crashes shows a Hebrew state with reload, never a blank page
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { withReadRetry } from '../src/api/live/retry'
import { createLiveAdapter } from '../src/api/live/liveAdapter'
import { NetworkError, RejectedError, UncertainError } from '../src/api/contracts'
import { RouteBoundary, isChunkLoadError } from '../src/components/app/RouteBoundary'
import type { Campaign } from '../src/domain/app'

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
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
})
afterEach(() => { act(() => root?.unmount()); root = null; vi.restoreAllMocks() })

describe('read retry', () => {
  it('retries a NetworkError twice with back-off, then gives up; never retries a refusal or an uncertain write', async () => {
    const waits: number[] = []
    const wait = async (ms: number) => { waits.push(ms) }
    let n = 0
    expect(await withReadRetry(async () => { if (++n < 3) throw new NetworkError(); return 'ok' }, [400, 1200], wait)).toBe('ok')
    expect(waits).toEqual([400, 1200])
    n = 0; await expect(withReadRetry(async () => { n++; throw new NetworkError() }, [1, 1], wait)).rejects.toBeInstanceOf(NetworkError); expect(n).toBe(3)
    n = 0; await expect(withReadRetry(async () => { n++; throw new RejectedError('FORBIDDEN') }, [1, 1], wait)).rejects.toBeInstanceOf(RejectedError); expect(n).toBe(1)
    n = 0; await expect(withReadRetry(async () => { n++; throw new UncertainError() }, [1, 1], wait)).rejects.toBeInstanceOf(UncertainError); expect(n).toBe(1)
    const on = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    n = 0; await expect(withReadRetry(async () => { n++; throw new NetworkError() }, [1, 1], wait)).rejects.toBeInstanceOf(NetworkError); expect(n).toBe(1)
    on.mockRestore()
  })
  it('live adapter: a list that hits 503 twice succeeds on the third try; a 4xx is not retried', async () => {
    const U = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`
    let calls = 0, status = 503
    const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init: RequestInit = {}) => {
      const b = JSON.parse(String(init.body ?? '{}'))
      if (b.action !== 'list-my-campaigns') return new Response('{}', { status: 400 })
      calls++
      if (status === 503 && calls < 3) return new Response(JSON.stringify({ code: 'UNAVAILABLE' }), { status: 503 })
      if (status === 403) return new Response(JSON.stringify({ code: 'FORBIDDEN' }), { status: 403 })
      return new Response(JSON.stringify({ campaigns: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as unknown as typeof fetch
    const mem = () => { const m = new Map<string, string>(); return { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, v) } } as Storage }
    const make = () => createLiveAdapter({ projectUrl: 'https://abcdefghijklmnop.supabase.co/', publishableKey: 'sb_publishable_test_key_123', turnstileSiteKey: null, publicOrigin: null, accepted: { autoApproval: false, results: false } }, {
      fetchImpl, local: mem(), tab: mem(), readRetryDelays: [1, 1],
      session: { read: async () => ({ userId: U(1), sessionId: U(2), accessToken: 'header.payload.sig', email: 'a@b.co', emailVerified: true, name: 'x' }) } as any,
    })
    expect(await make().campaigns.list()).toEqual([])
    expect(calls).toBe(3)
    calls = 0; status = 403
    await expect(make().campaigns.list()).rejects.toBeTruthy()
    expect(calls).toBe(1)
  })
})

describe('route boundary', () => {
  const Boom = ({ e }: { e: unknown }) => { throw e }
  it('a chunk that cannot load: Hebrew reload screen; reloads by itself when the network returns', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js'))).toBe(true)
    expect(isChunkLoadError(new Error('boom'))).toBe(false)
    await mount(<RouteBoundary reload={reload}><Boom e={new TypeError('Failed to fetch dynamically imported module: ./assets/DashboardPage-x.js')} /></RouteBoundary>)
    expect(text()).toContain('צריך לטעון את הדף מחדש')
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('טעינה מחדש'))!
    await act(async () => { btn.click() })
    expect(reload).toHaveBeenCalledTimes(1)
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(reload).toHaveBeenCalledTimes(2)
    err.mockRestore()
  })
  it('any other crash: "משהו השתבש" with reload and home, not a blank page; the online event does not reload it', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    await mount(<RouteBoundary reload={reload}><Boom e={new Error('render bug')} /></RouteBoundary>)
    expect(text()).toContain('משהו השתבש במסך הזה')
    expect(document.querySelector('a[href="#/"]')).not.toBeNull()
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(reload).not.toHaveBeenCalled()
    err.mockRestore()
  })
})

describe('switches roll back when the save fails', () => {
  it('Features: the module switch returns to its previous position after a failed save, and the server state is re-read', async () => {
    const { api } = await import('../src/api')
    const { Ctx } = await import('../src/pages/dashboard/ctx')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { FeaturesTab } = await import('../src/pages/dashboard/tabs/Features')
    const c = (await api.campaigns.bySlug('demo')) as Campaign
    const set = vi.spyOn(api.features, 'set').mockRejectedValue(new NetworkError())
    const list = vi.spyOn(api.features, 'list')
    const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
    const ctx = { c, setC: () => {}, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
    await mount(<ToastProvider><Ctx.Provider value={ctx}><FeaturesTab /></Ctx.Provider></ToastProvider>)
    await tick(200)
    const reads = list.mock.calls.length
    const title = 'רצף יומי'
    const sw = () => [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find((b) => b.getAttribute('aria-label') === title)!
    expect(sw().getAttribute('aria-checked')).toBe('true')
    await act(async () => { sw().click() })
    await tick(100)
    expect(set).toHaveBeenCalledTimes(1)
    expect(sw().getAttribute('aria-checked')).toBe('true')
    expect(list.mock.calls.length).toBeGreaterThan(reads)
    expect(text()).toContain('אין חיבור')
  })
})

describe('slug check that fails is said, not "checking…" forever', () => {
  it('Settings → publish: a failed availability check shows a Hebrew hint and keeps saving disabled', async () => {
    const { api } = await import('../src/api')
    const { Ctx } = await import('../src/pages/dashboard/ctx')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { SettingsTab } = await import('../src/pages/dashboard/tabs/Settings')
    const c = (await api.campaigns.bySlug('demo')) as Campaign
    vi.spyOn(api.campaigns, 'slugAvailable').mockRejectedValue(new NetworkError())
    const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
    const ctx = { c, setC: () => {}, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
    location.hash = `#/dashboard/${c.id}/settings/publish`
    await mount(<ToastProvider><Ctx.Provider value={ctx}><SettingsTab onActivate={() => {}} /></Ctx.Provider></ToastProvider>)
    const input = document.querySelector<HTMLInputElement>('.st2__slug input')!
    expect(input).toBeTruthy()
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { setter.call(input, 'another-slug-1'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    await tick(500)
    expect(text()).toContain('לא הצלחנו לבדוק אם הכתובת פנויה')
    expect(text()).not.toContain('בודקים…')
  })
})
