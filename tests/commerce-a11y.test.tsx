/**
 * ws-commerce: axe (WCAG 2.x A/AA, 2.1, 2.2 AA) on the new screens in the demo build: two audience landing pages, the
 * purchases page and the demo admin console. Same setup and rules as tests/a11y-sweep.test.tsx (jsdom: no colour
 * contrast, focus visibility or reflow; those need a browser pass, which was not done).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const ROUTES: [string, string][] = [['audience youth', '#/for/youth-branches'], ['audience national', '#/for/national-organizations'], ['purchases', '#/purchases'], ['control demo', '#/control']]
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let root: Root | null = null
let host: HTMLElement

beforeAll(async () => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
  const { api } = await import('../src/api')
  await api.auth.signInWithGoogle()
})
afterAll(() => { act(() => root?.unmount()) })
const tick = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)))

describe('axe on the ws-commerce screens', () => {
  it.each(ROUTES)('%s', async (_name, hash) => {
    act(() => root?.unmount())
    document.body.innerHTML = ''
    window.location.hash = hash
    host = document.createElement('div'); host.id = 'root'; document.body.appendChild(host)
    const { default: App } = await import('../src/App')
    root = createRoot(host)
    await act(async () => { root!.render(<App />) })
    for (let i = 0; i < 12 && (host.querySelector('.route-wait, [aria-busy="true"], .ui-skel') || host.innerHTML.length < 400); i++) await tick(400)
    await tick(600)
    const r = await axe.run(document, { runOnly: { type: 'tag', values: TAGS }, rules: { 'color-contrast': { enabled: false } } })
    const blocking = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} x${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target).join(' | ')}`)
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(blocking).toEqual([])
  }, 30000)
})
