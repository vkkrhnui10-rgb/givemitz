/**
 * Live billing: one campaign, one hosted payment page (Grow, created by a Make scenario on the server).
 * This module never sees card data and never decides that something is paid: only the server's order state does.
 * Closed unless the deployment accepted billing (VITE_GM_ACCEPTED includes "billing"), after a full sandbox run.
 */
import type { LiveConfig } from '../../config/live'
import type { PlanId } from '../../domain/app'
import { ForbiddenError, RejectedError, UnavailableError, type Buyer, type CheckoutOptions, type CheckoutResult, type OrderState, type OrderStatus, type PriceQuote } from '../contracts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const STATES: OrderState[] = ['PENDING', 'VERIFIED', 'REFUNDED', 'CANCELLED']
/** The order this browser was sent to pay for, so the return page can find it even without a URL parameter. */
export const PENDING_ORDER_KEY = 'gm:live:pay:v1'

export interface PendingOrder { orderId: string; campaignId: string; plan: PlanId; at: number }

export function readPendingOrder(store: Storage): PendingOrder | null {
  try {
    const v = JSON.parse(store.getItem(PENDING_ORDER_KEY) ?? 'null')
    // A page left open for more than a day is not "just returned from paying".
    return v && UUID.test(v.orderId) && UUID.test(v.campaignId) && Date.now() - Number(v.at) < 864e5 ? v : null
  } catch { return null }
}
export const clearPendingOrder = (store: Storage) => { try { store.removeItem(PENDING_ORDER_KEY) } catch { /* ignore */ } }

/** Same rules the Edge applies; checked here so a typo never becomes an order. */
export function cleanBuyer(b?: Buyer): Buyer {
  const name = (b?.name ?? '').trim().replace(/\s+/g, ' ')
  const phone = (b?.phone ?? '').replace(/[\s()-]/g, '').replace(/^\+?972/, '0')
  // Grow opens a payment page only for a full name and an Israeli mobile; it takes letters, spaces and hyphens in the name
  const words = name.replace(/[^\p{L}\p{M} -]/gu, '').trim().split(' ')
  // eslint-disable-next-line no-control-regex -- same control-character rule as the Edge
  if (words.length < 2 || words[0]!.length < 2 || words.at(-1)!.length < 2 || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) throw new RejectedError('BUYER_NAME')
  if (!/^05[0-9]{8}$/.test(phone)) throw new RejectedError('BUYER_PHONE')
  return { name, phone }
}

function safeUrl(u: unknown): string | null {
  if (typeof u !== 'string' || u.length > 2000) return null
  try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password && !x.port ? x.href : null } catch { return null }
}
const agorot = (x: unknown) => (Number.isSafeInteger(x) && (x as number) > 0 ? (x as number) : NaN)

export function createLiveBilling(o: {
  cfg: LiveConfig
  fetchImpl: typeof fetch
  readToken: () => Promise<string | null>
  /** per-tab: request ids, so an explicit retry after an unclear answer is the same order */
  tab: Storage
  /** per-device: the order we sent the buyer to pay */
  local: Storage
  ownerPrices: (campaignId: string) => Promise<unknown>
}) {
  const url = new URL('/functions/v1/grow-make-billing', o.cfg.projectUrl).href

  async function call(action: string, fields: Record<string, unknown>) {
    if (!o.cfg.accepted?.billing) throw new UnavailableError('CHECKOUT_NOT_ACCEPTED')
    const token = await o.readToken()
    if (!token) throw new ForbiddenError()
    const res = await o.fetchImpl(url, {
      method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit',
      headers: { authorization: `Bearer ${token}`, apikey: o.cfg.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ ...fields, action }), signal: AbortSignal.timeout(20000),
    })
    let data: any
    try { data = await res.json() } catch { throw Object.assign(new Error('UNAVAILABLE'), { status: 503, code: 'UNAVAILABLE' }) }
    if (res.status === 409) throw new RejectedError(data?.code === 'RAFFLE_DATES' ? 'RAFFLE_DATES' : 'CHECKOUT_CONFLICT')
    if (res.status === 400) throw new RejectedError('CHECKOUT_INVALID')
    if (!res.ok) throw Object.assign(new Error(String(data?.error ?? 'REJECTED')), { status: res.status, code: typeof data?.code === 'string' ? data.code : undefined })
    return data
  }

  return {
    async quote(campaignId: string): Promise<PriceQuote[]> {
      if (!UUID.test(campaignId)) throw new RejectedError('INVALID_ID')
      const r = await o.ownerPrices(campaignId)
      const rows = Array.isArray(r) ? r : []
      return rows.flatMap((x: any): PriceQuote[] => {
        const amount = agorot(x?.amount_agorot), list = agorot(x?.list_price_agorot), bp = Number(x?.discount_basis_points)
        if (!['regular', 'extended', 'upgrade'].includes(x?.code) || !amount || !list || !Number.isInteger(bp) || bp < 0 || bp > 9000) return []
        return [{ code: x.code, listAgorot: list, discountPercent: bp / 100, amountAgorot: amount }]
      })
    },

    async checkout(campaignId: string, plan: PlanId, opts: CheckoutOptions = {}): Promise<CheckoutResult> {
      if (!o.cfg.accepted?.billing) throw new UnavailableError('CHECKOUT_NOT_ACCEPTED')
      if (!UUID.test(campaignId)) throw new RejectedError('INVALID_ID')
      if (plan !== 'regular' && plan !== 'extended') throw new RejectedError('PLAN_NOT_FOR_SALE')
      const upgrade = !!opts.upgrade && plan === 'extended'
      const buyer = cleanBuyer(opts.buyer)
      const key = `gm:live:checkout:v1:${campaignId.toLowerCase()}:${plan}:${upgrade ? 'up' : 'full'}`
      let rid = o.tab.getItem(key)
      if (!rid || !UUID.test(rid)) { rid = crypto.randomUUID(); o.tab.setItem(key, rid) }
      const r = await call('create-checkout', { campaign_id: campaignId, request_id: rid, plan_code: plan, upgrade, buyer_name: buyer.name, buyer_phone: buyer.phone })
      if (!UUID.test(r?.order_id ?? '')) throw new UnavailableError('CHECKOUT_BAD_ANSWER')
      if (r.state === 'VERIFIED') { o.tab.removeItem(key); return { status: 'paid', orderId: r.order_id } }
      if (r.state === 'REFUNDED' || r.state === 'CANCELLED') { o.tab.removeItem(key); return { status: 'failed', reason: 'ההזמנה הקודמת בוטלה. אפשר לנסות שוב, וזו תהיה הזמנה חדשה.' } }
      const link = safeUrl(r.checkout_url), amount = agorot(r.amount_agorot)
      if (r.state !== 'PENDING' || !link || !amount) throw new UnavailableError('CHECKOUT_BAD_ANSWER')
      try { o.local.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId: r.order_id, campaignId: campaignId.toLowerCase(), plan, at: Date.now() } satisfies PendingOrder)) } catch { /* private mode: the return URL still carries the order */ }
      return { status: 'redirect', url: link, orderId: r.order_id, amountAgorot: amount }
    },

    /** `fresh`: the server also asks the payment provider about this order (for a payment whose notification never came). */
    async status(orderId: string, fresh = false): Promise<OrderStatus> {
      if (!UUID.test(orderId)) throw new RejectedError('INVALID_ID')
      const r = (await call(fresh ? 'payment-check' : 'payment-status', { order_id: orderId }))?.order
      if (r?.order_id !== orderId.toLowerCase() || !STATES.includes(r.state)) throw new UnavailableError('CHECKOUT_BAD_ANSWER')
      if (r.state !== 'PENDING') {
        // The order is settled: a later purchase for this campaign must be a NEW order, not a replay of this one.
        const p = readPendingOrder(o.local)
        if (p && p.orderId === r.order_id) {
          const prefix = `gm:live:checkout:v1:${p.campaignId}:`
          for (let i = o.tab.length - 1; i >= 0; i--) { const k = o.tab.key(i); if (k?.startsWith(prefix)) o.tab.removeItem(k) }
        }
      }
      const by = typeof r.activate_by === 'string' && Number.isFinite(Date.parse(r.activate_by)) ? new Date(r.activate_by).toISOString() : undefined
      return { orderId: r.order_id, state: r.state, activated: r.activated === true, plan: r.plan_code === 'extended' ? 'extended' : 'regular', amountAgorot: agorot(r.amount_agorot) || 0, ...(by && !r.activated ? { activateBy: by } : {}), ...(r.refund_due === true ? { refundDue: true } : {}) }
    },

    /** Start a paid campaign from a verified purchase that waits for activation (campaign-api "activate-paid"). `days` absent = the whole period. Not tied to online
     * payment being open: the order may have been paid by transfer (R114), and only the server says that one is waiting. */
    async activate(campaignId: string, orderId: string, days?: number): Promise<void> {
      if (!UUID.test(campaignId) || !UUID.test(orderId)) throw new RejectedError('INVALID_ID')
      const token = await o.readToken()
      if (!token) throw new ForbiddenError()
      const res = await o.fetchImpl(new URL('/functions/v1/campaign-api', o.cfg.projectUrl).href, {
        method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit',
        headers: { authorization: `Bearer ${token}`, apikey: o.cfg.publishableKey, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'activate-paid', campaign_id: campaignId, order_id: orderId, ...(days ? { days } : {}) }), signal: AbortSignal.timeout(20000),
      })
      let data: any
      try { data = await res.json() } catch { throw Object.assign(new Error('UNAVAILABLE'), { status: 503, code: 'UNAVAILABLE' }) }
      if (res.status === 409 && ['RAFFLE_DATES', 'REFUND_DUE'].includes(data?.code)) throw new RejectedError(data.code)
      if (res.status === 409 || res.status === 400) throw new RejectedError('PAID_WINDOW_CLOSED')
      if (!res.ok) throw Object.assign(new Error(String(data?.error ?? 'REJECTED')), { status: res.status, code: typeof data?.code === 'string' ? data.code : undefined })
      if (!data?.entitlement) throw new UnavailableError('CHECKOUT_BAD_ANSWER')
    },
  }
}
