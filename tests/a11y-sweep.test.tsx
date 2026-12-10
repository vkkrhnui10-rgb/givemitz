/**
 * Automated accessibility sweep (jsdom + axe-core): renders the real App on every main route on the demo adapter
 * and fails on serious/critical WCAG 2.x A/AA violations.
 * What jsdom can NOT check: colour contrast (no layout — see backend/unified/evidence/unified/w4_contrast.md for the
 * computed token table), focus visibility, reflow at 320px, motion. Those are covered by static audits, not here.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const ROUTES: [string, string][] = [
  ['home', '#/'],
  ['campaign', '#/c/demo'],
  ['group', '#/c/demo/g/g2'],
  ['screen', '#/c/demo/tv'],
  ['start', '#/start'],
  ['branches', '#/branches?noshirt'],
  ['login', '#/login'],
  ['help', '#/help'],
  ['campaigns', '#/campaigns'],
  ['dashboard', '#/dashboard/demo'],
  ['pricing', '#/pricing'],
  ['schools', '#/schools'],
  ['accessibility', '#/accessibility'],
  ['notfound', '#/nope'],
]

/**
 * Known serious/critical findings in files owned by another worker, each with the request that fixes it
 * (requests/ws-design.md). The test still fails on anything NOT listed here, and on a listed rule that
 * spreads to more nodes than recorded.
 */
const KNOWN: Record<string, Record<string, number>> = {
  // aria-label on a plain <div>/<span> (no role): screen readers ignore it. Requests W4-R3..R6.
  campaign: { 'aria-prohibited-attr': 2 }, // CampaignPage .pod, .tick (worker 2 / campaign page)
  group: { 'aria-prohibited-attr': 1 }, // GroupPage .gp__rank
  screen: { 'aria-prohibited-attr': 2 }, // ScreenPage .scr__clock, brand <span> (worker 2)
  start: { 'aria-prohibited-attr': 1 }, // StartPage .wz__prog
  // PricingPage renders no <h1> (worker 3, launch pages). Request W4-R7.
  pricing: { 'page-has-one-h1': 1 },
}
/**
 * Rules that jsdom reports as "incomplete" (needs review) but that do not depend on layout, so their result is
 * trustworthy here and counts like a violation. (label-content-name-mismatch and color-contrast DO need layout.)
 */
const STRICT_INCOMPLETE = new Set(['aria-prohibited-attr'])

let root: Root | null = null
let host: HTMLElement
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const results: Record<string, unknown> = {}

beforeAll(async () => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
  document.title = 'GiveMitz' // index.html carries the <title>; jsdom starts without one
  const { api } = await import('../src/api')
  await api.auth.signInWithGoogle()
})
afterAll(async () => {
  act(() => root?.unmount())
  if (process.env.A11Y_OUT) {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(process.env.A11Y_OUT, JSON.stringify({ axe: axe.version, tags: TAGS, results }, null, 2))
  }
})

const tick = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)))

async function renderAt(hash: string) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  window.location.hash = hash
  host = document.createElement('div')
  host.id = 'root'
  document.body.appendChild(host)
  const { default: App } = await import('../src/App')
  root = createRoot(host)
  await act(async () => { root!.render(<App />) })
  // lazy routes + the demo adapter's simulated latency: wait until the page has settled
  for (let i = 0; i < 12 && (host.querySelector('.route-wait, [aria-busy="true"], .ui-skel') || host.innerHTML.length < 400); i++) await tick(400)
  await tick(600)
}

describe('a11y sweep (axe, wcag2a/aa + 2.1 + 2.2 AA)', () => {
  it.each(ROUTES)('%s', async (name, hash) => {
    await renderAt(hash)
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: TAGS },
      rules: { 'color-contrast': { enabled: false } },
    })
    results[name] = { html: host.innerHTML.length, h1: document.querySelectorAll('h1').length, text: (host.textContent ?? '').slice(0, 80), violations: r.violations.map((v) => ({ id: v.id, impact: v.impact ?? '', nodes: v.nodes.length, targets: v.nodes.slice(0, 4).map((n) => String(n.target)) })), incomplete: r.incomplete.map((v) => ({ id: v.id, impact: v.impact ?? '', nodes: v.nodes.length, targets: v.nodes.slice(0, 6).map((n) => String(n.target) + ' :: ' + n.html.slice(0, 140)) })) } as any
    const h1 = document.querySelectorAll('h1').length
    const found = [
      ...r.violations,
      ...r.incomplete.filter((v) => STRICT_INCOMPLETE.has(v.id)),
      ...(h1 === 1 ? [] : [{ id: 'page-has-one-h1', impact: 'serious', nodes: [{ target: [`h1 x${h1}`] }] } as any]),
    ]
    const blocking = found
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .filter((v) => !(KNOWN[name]?.[v.id] && v.nodes.length <= KNOWN[name][v.id]))
      .map((v) => `${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target).join(' | ')}`)
    expect(blocking).toEqual([])
  }, 30000)
})
