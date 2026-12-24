/**
 * The countdown on the campaign page ticks by itself. The page around it used to draw again every second, with or without
 * an end date (a warm phone and a lost battery for nothing). What depended on that second (the "last hour" message, "לפני
 * דקה") still changes on time.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const H = vi.hoisted(() => ({ view: null as any, draws: 0 }))
vi.mock('../src/features/live/usePublicView', () => ({ usePublicView: () => ({ view: H.view, retry: () => {}, refresh: () => {} }) }))
// called once every time the page itself draws
vi.mock('../src/lib/useKeepPlace', () => ({ useKeepPlace: () => { H.draws++ } }))

let root: Root | null = null
const tick = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)))
const clock = () => document.querySelector('.clk__cells')?.textContent ?? ''

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
})
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; localStorage.clear() })

/** The example campaign with nothing else that counts down: no flash task, no daily challenge, no feed that drips in. */
async function open(expiresAt: string | undefined, generatedAt = Date.now()) {
  const { demoAdapter } = await import('../src/api/demoAdapter')
  const c = (await demoAdapter.campaigns.get('demo'))!
  const features = (await demoAdapter.features.list('demo')).map((f) => (f.id === 'daily-challenge' ? { ...f, enabled: false } : f))
  H.view = {
    status: 'ready', features, generatedAt, delayed: false, provisional: true,
    campaign: { ...c, entitlement: { ...c.entitlement, expiresAt }, tasks: c.tasks.map((t) => ({ ...t, availableUntil: undefined, scheduledFrom: undefined })) },
    snapshot: { ...(await demoAdapter.snapshot('demo')), feed: [], generatedAt },
  }
  const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>) })
  for (let t = 0; t < 8000 && !document.querySelector('.cp__hero'); t += 50) await tick(50)
  await tick(1200)
}

describe('campaign page clock', () => {
  it('counts down every second while the page itself does not draw again', { timeout: 30000 }, async () => {
    await open(new Date(Date.now() + 3 * 86400_000).toISOString())
    const before = clock(), draws = H.draws
    expect(before).toContain('שניות')
    await tick(3200)
    expect(clock()).not.toBe(before)
    expect(H.draws - draws).toBe(0)
  })

  it('without an end date it says so, and nothing draws every second', { timeout: 30000 }, async () => {
    await open(undefined)
    expect(document.querySelector('.clk')?.textContent).toContain('בלי תאריך סיום')
    const draws = H.draws
    await tick(3200)
    expect(H.draws - draws).toBe(0)
  })

  it('the "last hour" message still comes at the right second, once', { timeout: 30000 }, async () => {
    const at = Date.now()
    await open(new Date(at + 3600_000 + 6000).toISOString())
    const said = () => document.body.textContent!.includes('שעה אחרונה')
    if (Date.now() - at < 5000) expect(said()).toBe(false)
    await tick(Math.max(0, at + 6600 - Date.now()))
    expect(said()).toBe(true)
  })

  it('"עודכן לפני" moves on by itself', { timeout: 30000 }, async () => {
    await open(undefined, Date.now() - 42_000) // under 45 seconds is "עכשיו"
    await tick(5000)
    expect(document.querySelector('.cp__upd')?.textContent).toContain('לפני דקה')
  })
})
