/**
 * Part 13 (quality of the tests): cases that kill mutants which survived Stryker on the live billing client
 * (src/api/live/billing.ts). Each one would let the app say "paid" or "activated" when the server did not, show the
 * state of a different order, charge an upgrade on the wrong plan, or open a second order while the first is open.
 */
import { describe, expect, it } from 'vitest'
import { createLiveBilling, PENDING_ORDER_KEY, readPendingOrder, cleanBuyer } from '../src/api/live/billing'
import { ForbiddenError, RejectedError, UnavailableError } from '../src/api/contracts'
import type { LiveConfig } from '../src/config/live'

const C = '00000000-0000-4000-8000-0000000000c1', O = '00000000-0000-4000-8000-0000000000a1', O2 = '00000000-0000-4000-8000-0000000000a2'
const PAY = 'https://pay.grow.example/abc'
const buyer = { name: 'ישראל ישראלי', phone: '0501234567' }
class Mem implements Storage {
  m = new Map<string, string>()
  get length() { return this.m.size }
  clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
}
type Reply = { status?: number; body: unknown } | ((b: Record<string, unknown>) => { status?: number; body: unknown })
function setup(replies: Record<string, Reply>, o: { billing?: boolean; token?: string | null } = {}) {
  const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = []
  const tab = new Mem(), local = new Mem()
  const cfg = { projectUrl: 'https://proj.supabase.example', publishableKey: 'sb_publishable_x', turnstileSiteKey: null, publicOrigin: null, accepted: { billing: o.billing ?? true } } as LiveConfig
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push({ url, body, headers: init.headers as Record<string, string> })
    const r = replies[String(body.action)]
    if (!r) throw new Error('unexpected ' + body.action)
    const x = typeof r === 'function' ? r(body) : r
    return new Response(typeof x.body === 'string' ? x.body : JSON.stringify(x.body), { status: x.status ?? 200 })
  }) as unknown as typeof fetch
  const billing = createLiveBilling({ cfg, fetchImpl, readToken: async () => (o.token === undefined ? 'tok' : o.token), tab, local, ownerPrices: async () => [] })
  return { billing, calls, tab, local }
}
const pending = (over: Record<string, unknown> = {}) => ({ body: { order_id: O, state: 'PENDING', amount_agorot: 24900, checkout_url: PAY, ...over } })

describe('checkout', () => {
  it('only a server PENDING order with an id, a safe link and an amount becomes a redirect', async () => {
    for (const bad of [{ state: 'OPEN' }, { order_id: undefined }, { order_id: 'not-a-uuid' }, { order_id: `x${O}` }, { amount_agorot: 0 }, { amount_agorot: 12.5 }, { checkout_url: 'http://pay.grow.example/a' }, { checkout_url: `${PAY}?${'x'.repeat(2000)}` }]) {
      const s = setup({ 'create-checkout': pending(bad) })
      await expect(s.billing.checkout(C, 'regular', { buyer })).rejects.toBeInstanceOf(UnavailableError)
      expect(s.local.getItem(PENDING_ORDER_KEY)).toBeNull()
    }
  })
  it('a server VERIFIED answer is "paid" and a cancelled or refunded one is a failure, each freeing the next request', async () => {
    const paid = setup({ 'create-checkout': { body: { order_id: O, state: 'VERIFIED' } } })
    expect(await paid.billing.checkout(C, 'regular', { buyer })).toEqual({ status: 'paid', orderId: O })
    expect(paid.tab.length).toBe(0)
    for (const state of ['REFUNDED', 'CANCELLED']) {
      const s = setup({ 'create-checkout': { body: { order_id: O, state } } })
      expect(await s.billing.checkout(C, 'regular', { buyer })).toMatchObject({ status: 'failed' })
      expect(s.tab.length).toBe(0)
    }
  })
  it('an upgrade is sent only for the extended plan', async () => {
    const s = setup({ 'create-checkout': pending() })
    await s.billing.checkout(C, 'regular', { buyer, upgrade: true })
    await s.billing.checkout(C, 'extended', { buyer, upgrade: true })
    await s.billing.checkout(C, 'extended', { buyer })
    expect(s.calls.map((c) => [c.body.plan_code, c.body.upgrade])).toEqual([['regular', false], ['extended', true], ['extended', false]])
    // three different purchases, three different request ids, stored per campaign in lower case
    expect(new Set(s.calls.map((c) => c.body.request_id)).size).toBe(3)
    expect([...s.tab.m.keys()].every((k) => k.includes(C.toLowerCase()))).toBe(true)
  })
  it('a stored request id that is not a uuid is replaced; the buyer is stored with the order in lower case', async () => {
    const s = setup({ 'create-checkout': pending() })
    s.tab.setItem(`gm:live:checkout:v1:${C}:regular:full`, 'garbage')
    await s.billing.checkout(C.toUpperCase(), 'regular', { buyer })
    expect(String(s.calls[0].body.request_id)).toMatch(/^[0-9a-f-]{36}$/)
    expect(JSON.parse(s.local.getItem(PENDING_ORDER_KEY)!)).toMatchObject({ orderId: O, campaignId: C, plan: 'regular' })
  })
  it('no request at all without the billing switch, a valid campaign id, or a signed-in owner', async () => {
    const off = setup({}, { billing: false })
    await expect(off.billing.checkout(C, 'regular', { buyer })).rejects.toBeInstanceOf(UnavailableError)
    await expect(off.billing.status(O)).rejects.toBeInstanceOf(UnavailableError)
    const bad = setup({})
    await expect(bad.billing.checkout('nope', 'regular', { buyer })).rejects.toMatchObject({ code: 'INVALID_ID' })
    await expect(bad.billing.quote('nope')).rejects.toMatchObject({ code: 'INVALID_ID' })
    const anon = setup({}, { token: null })
    await expect(anon.billing.checkout(C, 'regular', { buyer })).rejects.toBeInstanceOf(ForbiddenError)
    expect([...off.calls, ...bad.calls, ...anon.calls]).toHaveLength(0)
  })
  it('server answers: 400 is an invalid request, other errors keep the server code, and the token goes in the header', async () => {
    const s = setup({ 'create-checkout': { status: 400, body: { error: 'x' } } })
    await expect(s.billing.checkout(C, 'regular', { buyer })).rejects.toMatchObject({ code: 'CHECKOUT_INVALID' })
    expect(s.calls[0].headers.authorization).toBe('Bearer tok')
    const e = await setup({ 'create-checkout': { status: 403, body: { error: 'אסור', code: 'FORBIDDEN' } } }).billing.checkout(C, 'regular', { buyer }).catch((x) => x)
    expect(e).toMatchObject({ status: 403, code: 'FORBIDDEN', message: 'אסור' })
    const e2 = await setup({ 'create-checkout': { status: 500, body: { code: 7 } } }).billing.checkout(C, 'regular', { buyer }).catch((x) => x)
    expect(e2).toMatchObject({ status: 500, message: 'REJECTED' })
    expect(e2.code).toBeUndefined()
  })
})

describe('order status', () => {
  const status = (order: Record<string, unknown>) => ({ body: { order: { order_id: O, state: 'VERIFIED', amount_agorot: 24900, plan_code: 'regular', activated: false, ...order } } })
  it('never shows the state of a different order, or a state the server does not have', async () => {
    for (const order of [{ order_id: O2 }, { state: 'PAID' }, { state: undefined }]) {
      await expect(setup({ 'payment-status': status(order) }).billing.status(O)).rejects.toBeInstanceOf(UnavailableError)
    }
    await expect(setup({ 'payment-status': { body: {} } }).billing.status(O)).rejects.toBeInstanceOf(UnavailableError)
    const s = setup({ 'payment-status': status({ order_id: O, state: 'PENDING', amount_agorot: 24900 }), 'payment-check': status({ order_id: O, state: 'VERIFIED', amount_agorot: 24900 }) })
    expect((await s.billing.status(O)).state).toBe('PENDING')
    expect((await s.billing.status(O, true)).state).toBe('VERIFIED') // "check again" asks the provider through the server
    await expect(setup({}).billing.status('nope')).rejects.toMatchObject({ code: 'INVALID_ID' })
    const up = setup({ 'payment-status': status({}) })
    expect((await up.billing.status(O.toUpperCase())).orderId).toBe(O)
    expect(up.calls[0].body).toEqual({ order_id: O.toUpperCase(), action: 'payment-status' })
  })
  it('plan, amount and the activation deadline are read as the server says, the deadline only while not activated', async () => {
    const by = '2027-01-09T22:00:00Z'
    expect(await setup({ 'payment-status': status({ plan_code: 'extended', activate_by: by }) }).billing.status(O)).toEqual({ orderId: O, state: 'VERIFIED', activated: false, plan: 'extended', amountAgorot: 24900, activateBy: '2027-01-09T22:00:00.000Z' })
    expect(await setup({ 'payment-status': status({ activated: true, activate_by: by }) }).billing.status(O)).not.toHaveProperty('activateBy')
    expect(await setup({ 'payment-status': status({ activated: 'yes' }) }).billing.status(O)).toMatchObject({ activated: false })
    expect(await setup({ 'payment-status': status({ activate_by: 12345 }) }).billing.status(O)).not.toHaveProperty('activateBy')
    expect(await setup({ 'payment-status': status({ activate_by: 'soon' }) }).billing.status(O)).not.toHaveProperty('activateBy')
  })
  it('while the order is still PENDING, a retry is the same order (same request id); once settled the next one is new', async () => {
    let state = 'PENDING'
    const ids: unknown[] = []
    const s = setup({ 'create-checkout': (b) => { ids.push(b.request_id); return pending() }, 'payment-status': () => status({ state }) })
    s.tab.setItem('unrelated', 'keep')
    await s.billing.checkout(C, 'regular', { buyer })
    await s.billing.status(O)
    await s.billing.checkout(C, 'regular', { buyer })
    expect(ids[1]).toBe(ids[0])
    state = 'CANCELLED'
    await s.billing.status(O)
    await s.billing.checkout(C, 'regular', { buyer })
    expect(ids[2]).not.toBe(ids[0])
    expect(s.tab.getItem('unrelated')).toBe('keep')
  })
})

describe('activating a paid campaign', () => {
  const act = (reply: Reply, o: { billing?: boolean; token?: string | null } = {}) => setup({ 'activate-paid': reply }, o).billing
  it('succeeds only when the server answers ok with an entitlement', async () => {
    await expect(act({ body: { entitlement: { run_id: 'r' } } }).activate(C, O)).resolves.toBeUndefined()
    await expect(act({ body: { ok: true } }).activate(C, O)).rejects.toBeInstanceOf(UnavailableError)
    await expect(act({ status: 500, body: { entitlement: { run_id: 'r' } } }).activate(C, O)).rejects.toMatchObject({ status: 500 })
    await expect(act({ status: 400, body: {} }).activate(C, O)).rejects.toMatchObject({ code: 'PAID_WINDOW_CLOSED' })
    await expect(act({ status: 200, body: 'not json' }).activate(C, O)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  })
  it('sends nothing without the switch, valid ids or a signed-in owner, and sends the token when it does', async () => {
    await expect(act({ body: {} }, { billing: false }).activate(C, O)).rejects.toBeInstanceOf(UnavailableError)
    await expect(act({ body: {} }).activate(C, 'nope')).rejects.toMatchObject({ code: 'INVALID_ID' })
    await expect(act({ body: {} }).activate('nope', O)).rejects.toMatchObject({ code: 'INVALID_ID' })
    await expect(act({ body: {} }, { token: null }).activate(C, O)).rejects.toBeInstanceOf(ForbiddenError)
    const s = setup({ 'activate-paid': { body: { entitlement: {} } } })
    await s.billing.activate(C, O)
    expect(s.calls[0]).toMatchObject({ url: 'https://proj.supabase.example/functions/v1/campaign-api', headers: { authorization: 'Bearer tok', apikey: 'sb_publishable_x' } })
  })
})

describe('prices and the pending order on this device', () => {
  it('a price row is shown only when the plan, amounts and discount are all valid', async () => {
    const rows = [
      { code: 'regular', amount_agorot: 24900, list_price_agorot: 29900, discount_basis_points: 1000 },
      { code: 'extended', amount_agorot: 100, list_price_agorot: 100, discount_basis_points: 0 },
      { code: 'upgrade', amount_agorot: 1000, list_price_agorot: 10000, discount_basis_points: 9000 },
      { code: 'org', amount_agorot: 1, list_price_agorot: 1, discount_basis_points: 0 },
      { code: 'regular', amount_agorot: 0, list_price_agorot: 1, discount_basis_points: 0 },
      { code: 'regular', amount_agorot: 1, list_price_agorot: 0, discount_basis_points: 0 },
      { code: 'regular', amount_agorot: 1, list_price_agorot: 1, discount_basis_points: -1 },
      { code: 'regular', amount_agorot: 1, list_price_agorot: 1, discount_basis_points: 9001 },
      { code: 'regular', amount_agorot: 1, list_price_agorot: 1, discount_basis_points: 1.5 },
      null,
    ]
    const b = createLiveBilling({ cfg: { projectUrl: 'https://p.example', publishableKey: 'k', turnstileSiteKey: null, publicOrigin: null, accepted: { billing: true } }, fetchImpl: fetch, readToken: async () => 't', tab: new Mem(), local: new Mem(), ownerPrices: async () => rows })
    expect(await b.quote(C)).toEqual([
      { code: 'regular', listAgorot: 29900, discountPercent: 10, amountAgorot: 24900 },
      { code: 'extended', listAgorot: 100, discountPercent: 0, amountAgorot: 100 },
      { code: 'upgrade', listAgorot: 10000, discountPercent: 90, amountAgorot: 1000 },
    ])
  })
  it('the "just paid" order is trusted only with valid ids and for one day', () => {
    const s = new Mem()
    const put = (v: Record<string, unknown>) => s.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId: O, campaignId: C, plan: 'regular', at: Date.now(), ...v }))
    put({}); expect(readPendingOrder(s)?.orderId).toBe(O)
    put({ orderId: 'x' }); expect(readPendingOrder(s)).toBeNull()
    put({ orderId: `x${O}` }); expect(readPendingOrder(s)).toBeNull()
    put({ campaignId: 'x' }); expect(readPendingOrder(s)).toBeNull()
    put({ at: Date.now() - 864e5 - 1000 }); expect(readPendingOrder(s)).toBeNull()
    put({ at: Date.now() - 864e5 + 60_000 }); expect(readPendingOrder(s)?.orderId).toBe(O)
    s.setItem(PENDING_ORDER_KEY, '{bad'); expect(readPendingOrder(s)).toBeNull()
  })
  it('buyer details: the phone is digits only (8 to 15), the name up to 100 characters', () => {
    expect(cleanBuyer({ name: `${'א'.repeat(50)} ${'א'.repeat(49)}`, phone: '0501234567' }).name).toHaveLength(100)
    expect(() => cleanBuyer({ name: `${'א'.repeat(51)} ${'א'.repeat(49)}`, phone: '0501234567' })).toThrow(RejectedError)
    expect(() => cleanBuyer({ name: 'ישראל כהן', phone: '0501234567x' })).toThrow(RejectedError)
    expect(() => cleanBuyer({ name: 'ישראל כהן', phone: 'x0501234567' })).toThrow(RejectedError)
    expect(() => cleanBuyer(undefined)).toThrow(RejectedError)
    expect(cleanBuyer({ name: 'ישראל כהן', phone: '+972 (50) 123-4567' }).phone).toBe('0501234567')
  })
})
