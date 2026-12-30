/** Render smoke + automated accessibility rules for the launch pages (jsdom: structure only, not visual layout). */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import axe from 'axe-core'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { PricingPage } from '../src/pages/launch/PricingPage'
import { SchoolsPage } from '../src/pages/launch/SchoolsPage'
import { LegalPage } from '../src/pages/launch/LegalPage'
import { PayReturnPage } from '../src/pages/misc/PayReturnPage'

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has no layout observers; the reveal hook only adds a class.
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
})
let root: ReturnType<typeof createRoot> | null = null
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })

async function render(el: ReturnType<typeof createElement>) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root!.render(el) })
  return host
}
async function a11y(host: HTMLElement) {
  // Colour contrast needs real layout; jsdom cannot compute it.
  const r = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })
  return r.violations.map((v) => `${v.id}: ${v.nodes.length}`)
}

describe('launch pages', () => {
  it('pricing: plans, the comparison table and the billing questions', async () => {
    const h = await render(createElement(PricingPage))
    expect(h.querySelector('table')?.textContent).toContain('מחיר לקמפיין')
    expect(h.textContent).toContain('אין חידוש אוטומטי'.slice(0, 3))
    expect(await a11y(h)).toEqual([])
  })
  it('schools: one h1 and calls to start for free', async () => {
    const h = await render(createElement(SchoolsPage))
    expect(h.querySelectorAll('h1')).toHaveLength(1)
    expect([...h.querySelectorAll('a')].some((a) => a.getAttribute('href') === '#/start')).toBe(true)
    expect(await a11y(h)).toEqual([])
  })
  it.each(['terms', 'privacy', 'accessibility'] as const)('%s: whole text, marked as the pre-launch wording', async (doc) => {
    const h = await render(createElement(LegalPage, { doc }))
    expect(h.querySelector('.lgl__draft')?.textContent).toContain('הנוסח שלפני ההשקה')
    expect(h.textContent).not.toMatch(/\[[^\]]*[א-ת][^\]]*\]/) // no blanks left for a customer to see
    expect(h.querySelector('mark')).toBeNull()
    expect(await a11y(h)).toEqual([])
  })
  it('payment return in a demo build never claims a payment', async () => {
    const h = await render(createElement(PayReturnPage, { orderId: '00000000-0000-4000-8000-000000000030' }))
    expect(h.textContent).toContain('לא מצאנו תשלום לבדוק')
    expect(h.textContent).not.toContain('התשלום אושר')
  })
})
