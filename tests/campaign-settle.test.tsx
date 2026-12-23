/**
 * P4 (CLS): the campaign page stays hidden under its skeleton until the fonts it asked for have loaded and the city
 * badge (a late CDN read) is known, so neither the font swap nor the badge moves the clock and the buttons.
 * A cap shows the page anyway when a font or the badge is slow. jsdom has no FontFaceSet, so the test gives it one.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const H = vi.hoisted(() => ({ view: null as any }))
vi.mock('../src/features/live/usePublicView', () => ({ usePublicView: () => ({ view: H.view, retry: () => {}, refresh: () => {} }) }))

let root: Root | null = null
const tick = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
}
const until = async (sel: string, ms = 8000) => { for (let t = 0; t < ms && !document.querySelector(sel); t += 50) await tick(50) }

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
})
afterEach(() => {
  act(() => root?.unmount()); root = null; localStorage.clear()
  delete (document as any).fonts
})

async function demoView() {
  const { demoAdapter } = await import('../src/api/demoAdapter')
  const c = (await demoAdapter.campaigns.get('demo'))!
  H.view = { status: 'ready', campaign: c, snapshot: await demoAdapter.snapshot('demo'), features: await demoAdapter.features.list('demo'), generatedAt: Date.now(), delayed: false, provisional: true }
}
function fakeFonts() {
  let done!: () => void
  const ready = new Promise<void>((r) => { done = r })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', ready } })
  return () => { (document as any).fonts.status = 'loaded'; done() }
}

describe('campaign page waits for fonts and the city badge before it shows (P4)', () => {
  it('skeleton on top and the page hidden while a font loads; then the page with the badge already in place', { timeout: 30000 }, async () => {
    await demoView()
    const loaded = fakeFonts()
    const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>)
    await until('.cp__hero')
    await tick(200)
    expect(document.querySelector('.cp-wait')).not.toBeNull() // the skeleton covers the page
    expect(document.querySelector('.cp-settle.is-settling')).not.toBeNull() // the real page is laid out but hidden
    expect(document.querySelector('.cp-wait')?.getAttribute('aria-busy')).toBe('true')
    loaded()
    await tick(100)
    expect(document.querySelector('.cp-wait')).toBeNull()
    expect(document.querySelector('.cp-settle.is-settling')).toBeNull()
    expect(document.querySelector('.cty-badge')).not.toBeNull() // known before the page showed, so it moves nothing
  })

  it('a font that never loads does not hide the page for long', { timeout: 30000 }, async () => {
    await demoView()
    fakeFonts() // never resolves
    const { CampaignPage, SETTLE_CAP_MS } = await import('../src/pages/campaign/CampaignPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    expect(SETTLE_CAP_MS).toBeLessThanOrEqual(800)
    await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>)
    await until('.cp__hero')
    await tick(SETTLE_CAP_MS + 150)
    expect(document.querySelector('.cp-wait')).toBeNull()
    expect(document.querySelector('.cp-settle.is-settling')).toBeNull()
  })

  it('without a FontFaceSet (old browsers, jsdom) the page shows at once, as before', { timeout: 30000 }, async () => {
    await demoView()
    const { CampaignPage } = await import('../src/pages/campaign/CampaignPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><CampaignPage slug="demo" /></ToastProvider>)
    await until('.cp__hero')
    expect(document.querySelector('.cp-wait')).toBeNull()
    expect(document.querySelector('.cp-settle.is-settling')).toBeNull()
  })
})
