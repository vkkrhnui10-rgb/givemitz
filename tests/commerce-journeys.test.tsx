/**
 * ws-commerce (R60), package 1: purchase journeys on the client. Live clients against a fake commerce-api (no network),
 * the demo journeys end to end, the one price source, and the purchases screen in jsdom (not a browser pass).
 * Server and provider contracts: backend/unified/tests/r60-commerce.test.mjs (fake provider, HMAC) and r60_commerce_admin_pg17.sql.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLiveCommerce } from '../src/api/live/commerce'
import { ForbiddenError, RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import { CATALOG_AGOROT } from '../src/config/priceCatalog'
import { PLANS, UPGRADE_PRICE } from '../src/config/plans'
import { REFUND_POLICY } from '../src/config/refundPolicy'
import { parse } from '../src/lib/router'

const O = '00000000-0000-4000-8000-0000000000a1'
const C = '00000000-0000-4000-8000-0000000000c1'
const cfg = (accepted: Record<string, boolean>) => ({ projectUrl: 'https://qa.supabase.co/', publishableKey: 'sb_publishable_qa', turnstileSiteKey: null, publicOrigin: null, accepted })
const row = (p: Record<string, unknown> = {}) => ({ order_id: O, campaign_id: C, campaign_name: 'שבט אריאל', plan_code: 'regular', kind: 'FULL', list_price_agorot: 24900, discount_basis_points: 0, amount_agorot: 24900, state: 'VERIFIED', created_at: '2026-12-01T10:00:00Z', verified_at: '2026-12-01T10:01:00Z', redeemed: false, activate_by: '2026-12-31T10:01:00Z', late_until: '2027-01-30T10:01:00Z', pay_url: null, cancellable: false, request: null, ...p })

function live(answer: (body: any) => { status: number; body: unknown } | Error, accepted = { commerce: true }) {
  const calls: any[] = []
  const fetchImpl = vi.fn(async (url: string, init: any) => { const body = JSON.parse(init.body); calls.push({ url, body, headers: init.headers }); const a = answer(body); if (a instanceof Error) throw a; return new Response(JSON.stringify(a.body), { status: a.status }) })
  const c = createLiveCommerce({ cfg: cfg(accepted) as any, fetchImpl: fetchImpl as any, readToken: async () => 'session-token', tab: sessionStorage })
  return { c, calls }
}

describe('one price source', () => {
  it('the client catalog equals the server seed (S46 migration) and every plan/upgrade price comes from it', () => {
    const sql = readFileSync(join(__dirname, '../backend/unified/supabase/migrations/20261124103639_s46_control_prices_discounts_grants_suspension.sql'), 'utf8')
    expect(sql).toContain(`VALUES ('regular',${CATALOG_AGOROT.regular}),('extended',${CATALOG_AGOROT.extended}),('upgrade',${CATALOG_AGOROT.upgrade})`)
    expect(PLANS.find((p) => p.id === 'regular')!.price).toBe(CATALOG_AGOROT.regular / 100)
    expect(PLANS.find((p) => p.id === 'extended')!.price).toBe(CATALOG_AGOROT.extended / 100)
    expect(UPGRADE_PRICE).toBe(CATALOG_AGOROT.upgrade / 100)
    // No build-time price override is left that could drift from what the server charges.
    expect(readFileSync(join(__dirname, '../src/config/plans.ts'), 'utf8')).not.toContain('VITE_PRICE')
  })
})

describe('live commerce client (fake commerce-api)', () => {
  beforeEach(() => sessionStorage.clear())
  it('is closed (no request at all) unless this build accepted "commerce"', async () => {
    const { c, calls } = live(() => ({ status: 200, body: {} }), { commerce: false } as any)
    expect(c.available()).toBe(false)
    await expect(c.purchases()).rejects.toBeInstanceOf(UnavailableError)
    expect(calls).toHaveLength(0)
  })
  it('purchase history maps the server rows; a non-https payment link is dropped; an unknown state is refused', async () => {
    const { c, calls } = live((b) => ({ status: 200, body: b.action === 'purchases' ? { items: [row(), row({ order_id: '00000000-0000-4000-8000-0000000000a2', state: 'PENDING', pay_url: 'http://evil.test/pay', cancellable: true })], next_before: '2026-11-01T00:00:00Z' } : null }))
    const r = await c.purchases()
    expect(calls[0].url).toBe('https://qa.supabase.co/functions/v1/commerce-api')
    expect(calls[0].headers.authorization).toBe('Bearer session-token')
    expect(r.items[0]).toMatchObject({ state: 'VERIFIED', redeemed: false, activateBy: '2026-12-31T10:01:00Z', lateUntil: '2027-01-30T10:01:00Z' })
    expect(r.items[1].payUrl).toBeUndefined()
    expect(r.next).toBe('2026-11-01T00:00:00Z')
    const bad = live(() => ({ status: 200, body: { items: [row({ state: 'MAYBE' })] } }))
    await expect(bad.c.purchases()).rejects.toBeInstanceOf(UnavailableError)
  })
  it('server refusals keep their code; a stale session is Forbidden; a switched-off server is Unavailable', async () => {
    const t = live(() => ({ status: 409, body: { code: 'CANCEL_TOO_SOON' } }))
    await expect(t.c.cancelPending(O)).rejects.toMatchObject({ code: 'CANCEL_TOO_SOON' })
    await expect(live(() => ({ status: 401, body: {} })).c.purchases()).rejects.toBeInstanceOf(ForbiddenError)
    await expect(live(() => ({ status: 409, body: { code: 'DISABLED' } })).c.purchases()).rejects.toMatchObject({ code: 'COMMERCE_NOT_ACCEPTED' })
    await expect(live(() => ({ status: 503, body: {} })).c.cancelPending(O)).rejects.toBeInstanceOf(UncertainError)
  })
  it('a service request carries the policy version, and an explicit retry after an unclear answer reuses the same request id', async () => {
    let n = 0
    const { c, calls } = live((b) => (++n === 1 ? new TypeError('network') : { status: 200, body: { request_id: b.request_id, status: 'OPEN', replayed: true } }))
    const v = { kind: 'REFUND' as const, message: 'נא להחזיר את התשלום על המסלול', orderId: O }
    await expect(c.requestService(v)).rejects.toBeInstanceOf(UncertainError)
    const r = await c.requestService(v)
    expect(calls[0].body.request_id).toBe(calls[1].body.request_id)
    expect(calls[1].body).toMatchObject({ action: 'service-request', kind: 'REFUND', order_id: O, policy_version: REFUND_POLICY.version })
    expect(r.replayed).toBe(true)
    await expect(c.requestService({ kind: 'OTHER', message: 'קצר' })).rejects.toMatchObject({ code: 'REQUEST_MESSAGE' })
  })
  it('a coupon is normalised and never carries a price; a malformed code never leaves the browser', async () => {
    const { c, calls } = live(() => ({ status: 200, body: { status: 'applied', basis_points: 2500, expires_at: '2027-01-01T00:00:00Z' } }))
    expect(await c.applyCoupon(C, ' spring-27 ')).toEqual({ status: 'applied', percent: 25, expiresAt: '2027-01-01T00:00:00Z' })
    expect(calls[0].body).toEqual({ action: 'coupon-apply', campaign_id: C, code: 'SPRING27' })
    expect(await c.applyCoupon(C, '<b>')).toEqual({ status: 'invalid' })
    expect(calls).toHaveLength(1)
  })
  it('the public price list is read without a session and must be complete', async () => {
    const { c, calls } = live(() => ({ status: 200, body: { prices: [{ code: 'regular', amount_agorot: 24900, version: 2 }, { code: 'extended', amount_agorot: 34900, version: 1 }, { code: 'upgrade', amount_agorot: 10000, version: 1 }] } }))
    expect((await c.publicPrices()).map((p) => p.amountAgorot)).toEqual([24900, 34900, 10000])
    expect(calls[0].headers.authorization).toBeUndefined()
    await expect(live(() => ({ status: 200, body: { prices: [] } })).c.publicPrices()).rejects.toBeInstanceOf(UnavailableError)
  })
})

describe('demo journeys (local, flagged demo)', () => {
  beforeEach(() => localStorage.clear())
  it('buy → paid, waiting for activation → activate → applied; coupon lowers the next price', async () => {
    {
      const { demoAdapter } = await import('../src/api/demoAdapter')
      await demoAdapter.auth.signInWithEmail('qa@example.test', 'x')
      const camp = await demoAdapter.campaigns.create({ name: 'קמפיין בדיקה', slug: 'qa-commerce', template: 'branch', taskKinds: [], goal: { unit: 'מעשים', amount: 100 }, groups: [], competition: 'none', plan: 'free' } as any)
      const r = await demoAdapter.billing.checkout(camp.id, 'regular')
      expect(r.status).toBe('success')
      const c = demoAdapter.commerce!
      let h = await c.purchases()
      expect(h.items[0]).toMatchObject({ campaignId: camp.id, state: 'VERIFIED', redeemed: false, amountAgorot: 24900, demo: true })
      expect(h.items[0].activateBy).toBeTruthy()
      await demoAdapter.campaigns.setState(camp.id, 'active')
      h = await c.purchases()
      expect(h.items[0].redeemed).toBe(true)
      expect(await c.applyCoupon(camp.id, 'demo-10')).toMatchObject({ status: 'applied', percent: 10 })
      expect(await c.applyCoupon(camp.id, 'DEMO10')).toMatchObject({ status: 'already' })
      const q = await demoAdapter.billing.quote(camp.id)
      expect(q.find((x) => x.code === 'extended')).toMatchObject({ listAgorot: 34900, discountPercent: 10, amountAgorot: 31410 })
      for (let i = 0; i < 10; i++) expect((await c.applyCoupon(camp.id, `WRONG${i}XX`)).status).toBe('invalid')
      await expect(c.applyCoupon(camp.id, 'WRONGXX')).rejects.toMatchObject({ code: 'COUPON_LIMIT' })
      const s = await c.requestService({ kind: 'REFUND', message: 'בקשת החזר לבדיקה בהדגמה', orderId: h.items[0].orderId })
      expect((await c.requests())[0]).toMatchObject({ id: s.id, kind: 'REFUND', status: 'OPEN', campaignName: 'קמפיין בדיקה' })
    }
  }, 30000)
})

describe('routes and the purchases screen', () => {
  let root: Root | null = null, host: HTMLElement
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); vi.resetModules() })
  it('#/purchases is a route', () => { expect(parse('#/purchases')).toEqual({ name: 'purchases' }) })
  it('lists a paid purchase waiting for activation (no last day) and a refund request with the draft policy marked', async () => {
    vi.doMock('../src/api', async (orig) => {
      const real: any = await orig()
      const purchases = vi.fn(async () => ({ items: [{ orderId: O, campaignId: C, campaignName: 'שבט אריאל', plan: 'regular', kind: 'FULL', listAgorot: 24900, discountPercent: 20, amountAgorot: 19920, state: 'VERIFIED', createdAt: '2026-12-01T10:00:00Z', verifiedAt: '2026-12-01T10:01:00Z', redeemed: false, activateBy: new Date(Date.now() + 5 * 864e5).toISOString(), lateUntil: new Date(Date.now() + 35 * 864e5).toISOString(), cancellable: false }], next: null }))
      const commerce = { available: () => true, purchases, requests: async () => [], orgPlans: async () => [], requestService: vi.fn(async () => ({ id: 'x', replayed: false })) }
      return { ...real, api: { ...real.api, mode: 'live', auth: { current: async () => ({ id: 'u', name: 'דנה', email: 'd@x.test' }) }, commerce } }
    })
    const { PurchasesPage } = await import('../src/pages/account/PurchasesPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root!.render(<ToastProvider><PurchasesPage /></ToastProvider>) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(host.textContent).toContain('שבט אריאל')
    expect(host.textContent).toContain('שולם, מחכה להפעלה')
    expect(host.textContent).toContain('אפשר להפעיל את הקמפיין מתי שתרצו, בלי תאריך אחרון')
    expect(host.textContent).not.toContain('הימים נספרים מסוף החלון')
    expect(host.querySelector('s')?.textContent).toContain('249')
    expect(host.querySelector('a[href="#/dashboard/' + C + '"]')).not.toBeNull()
    const ask = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('בקשת שירות או החזר'))!
    await act(async () => { ask.click() })
    expect(document.body.textContent).toContain('טיוטה, ממתין לאישור הבעלים')
    const send = [...document.querySelectorAll('button')].find((b) => b.textContent === 'שליחה') as HTMLButtonElement
    expect(send.disabled).toBe(true)
  })
  it('without the commerce API the page says it is not open and shows no working control', async () => {
    vi.doMock('../src/api', async (orig) => { const real: any = await orig(); return { ...real, api: { ...real.api, commerce: { available: () => false } } } })
    const { PurchasesPage } = await import('../src/pages/account/PurchasesPage')
    host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root!.render(<PurchasesPage />) })
    expect(host.textContent).toContain('עמוד הרכישות עוד לא פתוח')
    expect(host.querySelectorAll('button')).toHaveLength(0)
  })
})

void RejectedError
