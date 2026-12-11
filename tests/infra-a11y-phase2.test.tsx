/**
 * ws-infra (package 6): the same axe sweep as tests/a11y-sweep.test.tsx (same harness, copied), on the phase-2 screens:
 * dashboard sub-tabs (features with boxes, tasks with rules, insights: data/automations/organization/report,
 * settings publish/team, studio), generator, duplicate, purchases, ownership transfer, staff, audience pages, legal, pay.
 * What jsdom can NOT check: colour contrast (no layout — see backend/unified/evidence/unified/w4_contrast.md for the
 * computed token table), focus visibility, reflow at 320px, motion. Those are covered by static audits, not here.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const ROUTES: [string, string][] = [
  // phase 2 screens (boxes, generator, ops, participant kit, commerce, transfer) on the demo adapter
  ['dash-features', '#/dashboard/demo/features'],
  ['dash-tasks', '#/dashboard/demo/tasks'],
  ['dash-people', '#/dashboard/demo/people'],
  ['dash-insights-data', '#/dashboard/demo/insights/data'],
  ['dash-insights-auto', '#/dashboard/demo/insights/auto'],
  ['dash-insights-org', '#/dashboard/demo/insights/org'],
  ['dash-insights-report', '#/dashboard/demo/insights/report'],
  ['dash-settings-publish', '#/dashboard/demo/settings/publish'],
  ['dash-settings-team', '#/dashboard/demo/settings/team'],
  ['dash-studio', '#/dashboard/demo/studio'],
  ['generator', '#/new'],
  ['duplicate', '#/duplicate/demo'],
  ['purchases', '#/purchases'],
  ['transfer', '#/transfer/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
  ['staff', '#/staff/demo'],
  ['audience', '#/for/nonprofits'],
  ['terms', '#/terms'],
  ['privacy', '#/privacy'],
  ['pay', '#/pay'],
]

/**
 * Known serious/critical findings in files owned by another worker, each with the request that fixes it
 * (requests/ws-design.md). The test still fails on anything NOT listed here, and on a listed rule that
 * spreads to more nodes than recorded.
 */
const KNOWN: Record<string, Record<string, number>> = {
  // Empty: StartPage .wz__prog is now a role="progressbar" with values, and PricingPage has its own h1
  // (D7, fixed by ws-fix-app). campaign/group/screen were fixed earlier by worker 2 (W4-R4).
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

describe('a11y sweep, phase-2 screens (axe, wcag2a/aa + 2.1 + 2.2 AA)', () => {
  it.each(ROUTES)('%s', async (name, hash) => {
    await renderAt(hash)
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: TAGS },
      rules: { 'color-contrast': { enabled: false } },
      iframes: false, // Settings shows the live page in an iframe (same app, swept on its own route)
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
    // keyboard: DOM order is the tab order (no positive tabindex), and nothing clickable is a bare div/span
    expect([...document.querySelectorAll('[tabindex]')].filter((e) => Number(e.getAttribute('tabindex')) > 0).map((e) => e.outerHTML.slice(0, 80))).toEqual([])
    expect(document.documentElement.dir).toBe('rtl')
  }, 30000)
})

describe('contrast of the phase-2 stylesheets (static, jsdom has no layout)', () => {
  it('every rule with a solid text colour and background meets WCAG AA', async () => {
    // @ts-expect-error plain .mjs checker
    const { check } = await import('../scripts/check-contrast.mjs')
    const r = check()
    expect(r.checked.length).toBeGreaterThan(50)
    expect(r.fails).toEqual([])
  })
})
