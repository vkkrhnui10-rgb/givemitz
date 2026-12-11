/**
 * Demo (ws-commerce): purchase history, service requests, coupons and a small platform console, all in this browser,
 * all flagged demo. It mirrors the server rules of R60 (15-minute abandon rule, one request id per request, coupon once
 * per campaign, 10 wrong codes per hour) so screens are built against real states. Nothing is charged.
 */
import { RejectedError } from './contracts'
import type { OrderState } from './contracts'
import type { AdminApi, AdminCoupon, AdminIncident, CommerceApi, Purchase, ServiceRequest } from './commerceTypes'
import { CATALOG_AGOROT } from '../config/priceCatalog'

const KEY = 'givemitz:demo:commerce:v1'
const DB_KEY = 'givemitz:db:v1'
const DAY = 864e5
type Order = { orderId: string; campaignId: string; plan: 'regular' | 'extended'; kind: 'FULL' | 'UPGRADE'; amountAgorot: number; listAgorot: number; state: OrderState; createdAt: string; verifiedAt?: string }
type Store = { orders: Order[]; requests: (ServiceRequest & { policyVersion: string; version: number })[]; discounts: Record<string, number>; coupons: AdminCoupon[]; redeemed: Record<string, string[]>; attempts: number[]; incidents: AdminIncident[]; prices: Record<string, { amountAgorot: number; version: number }> }
const empty = (): Store => ({ orders: [], requests: [], discounts: {}, coupons: [{ id: 'demo-coupon', code: 'DEMO10', percent: 10, appliesTo: ['regular', 'extended'], maxRedemptions: 50, redeemed: 0, expiresAt: new Date(Date.now() + 60 * DAY).toISOString(), active: true, note: 'קוד הדגמה', version: 1 }], redeemed: {}, attempts: [], incidents: [], prices: {} })
function load(): Store { try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) ?? 'null') } } catch { return empty() } }
function save(s: Store) { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* full or private: the demo just forgets */ } }
const wait = (ms = 200) => new Promise((r) => setTimeout(r, ms))
type DemoCampaign = { id: string; name: string; state: string; entitlement: { plan: string; paidPending?: { orderId: string } } }
const campaigns = (): DemoCampaign[] => { try { return JSON.parse(localStorage.getItem(DB_KEY) ?? 'null')?.campaigns ?? [] } catch { return [] } }

/** Called by the demo checkout so that the history shows what the demo "paid". */
export function recordDemoOrder(o: { orderId: string; campaignId: string; plan: 'regular' | 'extended'; upgrade: boolean }) {
  const s = load()
  const code = o.upgrade ? 'upgrade' : o.plan
  const list = s.prices[code]?.amountAgorot ?? CATALOG_AGOROT[code]
  const pct = s.discounts[`${o.campaignId}:${code}`] ?? 0
  const at = new Date().toISOString()
  s.orders.unshift({ orderId: o.orderId, campaignId: o.campaignId, plan: o.plan, kind: o.upgrade ? 'UPGRADE' : 'FULL', listAgorot: list, amountAgorot: Math.max(100, Math.floor(list * (100 - pct) / 100)), state: 'VERIFIED', createdAt: at, verifiedAt: at })
  save(s)
}
/** The demo campaign's own discount (percent) for a price code, so the demo checkout shows what a coupon changed. */
export const demoDiscount = (campaignId: string, code: 'regular' | 'extended' | 'upgrade') => load().discounts[`${campaignId}:${code}`] ?? 0

function view(o: Order): Purchase {
  const c = campaigns().find((x) => x.id === o.campaignId)
  const pending = c?.entitlement.paidPending?.orderId === o.orderId
  const verified = o.verifiedAt ? Date.parse(o.verifiedAt) : 0
  const req = load().requests.find((r) => r.orderId === o.orderId)
  return {
    orderId: o.orderId, campaignId: o.campaignId, campaignName: c?.name ?? 'קמפיין', plan: o.plan, kind: o.kind, listAgorot: o.listAgorot, discountPercent: Math.round((1 - o.amountAgorot / o.listAgorot) * 10000) / 100, amountAgorot: o.amountAgorot,
    state: o.state, createdAt: o.createdAt, verifiedAt: o.verifiedAt, redeemed: o.state === 'VERIFIED' && !pending,
    activateBy: o.state === 'VERIFIED' && pending ? new Date(verified + 30 * DAY).toISOString() : undefined, lateUntil: o.state === 'VERIFIED' && pending ? new Date(verified + 60 * DAY).toISOString() : undefined,
    cancellable: o.state === 'PENDING' && Date.now() - Date.parse(o.createdAt) >= 15 * 6e4, request: req ? { id: req.id, kind: req.kind, status: req.status } : undefined, demo: true,
  }
}

export const demoCommerce: CommerceApi = {
  available: () => true,
  async purchases() { await wait(); return { items: load().orders.map(view), next: null } },
  async cancelPending(orderId) {
    await wait(); const s = load(); const o = s.orders.find((x) => x.orderId === orderId)
    if (!o) throw new RejectedError('INVALID_ID')
    if (o.state === 'CANCELLED') return
    if (o.state !== 'PENDING' || Date.now() - Date.parse(o.createdAt) < 15 * 6e4) throw new RejectedError('CANCEL_TOO_SOON')
    o.state = 'CANCELLED'; save(s)
  },
  async requestService(v) {
    await wait(); const message = v.message.trim()
    if (message.length < 10 || message.length > 1000) throw new RejectedError('REQUEST_MESSAGE')
    const s = load()
    if (s.requests.filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS').length >= 5) throw new RejectedError('REQUEST_LIMIT')
    const at = new Date().toISOString(), id = crypto.randomUUID()
    const campaignId = v.campaignId ?? s.orders.find((o) => o.orderId === v.orderId)?.campaignId
    s.requests.unshift({ id, kind: v.kind, status: 'OPEN', message, orderId: v.orderId, campaignId, campaignName: campaigns().find((c) => c.id === campaignId)?.name, createdAt: at, updatedAt: at, policyVersion: 'demo', version: 1 })
    save(s); return { id, replayed: false }
  },
  async requests() { await wait(); return load().requests.map(({ policyVersion: _p, version: _v, ...r }) => r) },
  async applyCoupon(campaignId, code) {
    await wait(); const s = load(); const c = code.replace(/[\s-]/g, '').toUpperCase()
    s.attempts = s.attempts.filter((t) => Date.now() - t < 36e5)
    if (s.attempts.length >= 10) throw new RejectedError('COUPON_LIMIT')
    const cp = s.coupons.find((x) => x.code === c && x.active && Date.parse(x.expiresAt) > Date.now())
    if (!cp) { s.attempts.push(Date.now()); save(s); return { status: 'invalid' } }
    if ((s.redeemed[cp.id] ?? []).includes(campaignId)) return { status: 'already', percent: cp.percent }
    if (cp.redeemed >= cp.maxRedemptions) { s.attempts.push(Date.now()); save(s); return { status: 'used_up' } }
    for (const k of cp.appliesTo) s.discounts[`${campaignId}:${k}`] = Math.max(s.discounts[`${campaignId}:${k}`] ?? 0, cp.percent)
    s.redeemed[cp.id] = [...(s.redeemed[cp.id] ?? []), campaignId]; cp.redeemed++
    save(s); return { status: 'applied', percent: cp.percent, expiresAt: cp.expiresAt }
  },
  async orgPlans() { await wait(); return [] },
  async claimOrgPlan() { throw new RejectedError('NO_AGREEMENT') },
  async publicPrices() { const s = load(); return (['regular', 'extended', 'upgrade'] as const).map((code) => ({ code, amountAgorot: s.prices[code]?.amountAgorot ?? CATALOG_AGOROT[code], version: s.prices[code]?.version ?? 1 })) },
}

/** A local console over the demo data (one demo organisation: this browser). Marked demo everywhere it is shown. */
export const demoAdmin: AdminApi = {
  available: () => true,
  demo: true,
  async reauth(code) { await wait(); if (!/^\d{6}$/.test(code)) throw new RejectedError('MFA_CODE') },
  async customers() {
    await wait(); const s = load(); const cs = campaigns()
    return { items: [{ organizationId: 'demo-org', name: 'הארגון שלי (הדגמה)', ownerId: 'me', email: 'd***@givemitz.app', createdAt: new Date().toISOString(), campaigns: cs.length, live: cs.filter((c) => c.state === 'active').length, paidAgorot: s.orders.filter((o) => o.state === 'VERIFIED').reduce((a, o) => a + o.amountAgorot, 0), suspended: false, openRequests: s.requests.filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS').length }], next: null }
  },
  async customer() {
    const [c] = (await demoAdmin.customers({})).items; const s = load()
    return { ...c, email: 'demo@givemitz.app', campaignsList: campaigns().map((x) => ({ id: x.id, name: x.name, status: x.state, plan: x.entitlement.plan, createdAt: '', participants: 0 })), orders: s.orders.map((o) => ({ orderId: o.orderId, campaignId: o.campaignId, plan: o.plan, kind: o.kind, amountAgorot: o.amountAgorot, state: o.state, createdAt: o.createdAt, verifiedAt: o.verifiedAt, redeemed: view(o).redeemed })), requests: s.requests.map((r) => ({ id: r.id, kind: r.kind, status: r.status, createdAt: r.createdAt })) }
  },
  async purchases(v) {
    await wait(); const items = load().orders.map(view).filter((p) => !v.state || (v.state === 'UNREDEEMED' ? p.state === 'VERIFIED' && !p.redeemed : p.state === v.state))
    return { items: items.map((p) => ({ ...p, organizationId: 'demo-org', organizationName: 'הארגון שלי (הדגמה)' })), next: null }
  },
  async exceptions() { await wait(); return [] },
  async resolveException() { throw new RejectedError('ALREADY_RESOLVED') },
  async support(status) {
    await wait(); return load().requests.filter((r) => !status || (status === 'ACTIVE' ? r.status === 'OPEN' || r.status === 'IN_PROGRESS' : r.status === status))
      .map((r) => ({ id: r.id, organizationId: 'demo-org', organizationName: 'הארגון שלי (הדגמה)', campaignId: r.campaignId, campaignName: r.campaignName, orderId: r.orderId, kind: r.kind, message: r.message, status: r.status, reply: r.reply, policyVersion: r.policyVersion, version: r.version, createdAt: r.createdAt }))
  },
  async updateSupport(id, v) {
    await wait(); const s = load(); const r = s.requests.find((x) => x.id === id)
    if (!r || r.version !== v.version || !(r.status === 'OPEN' || r.status === 'IN_PROGRESS')) throw new RejectedError('VERSION_CONFLICT')
    if (v.status !== 'IN_PROGRESS' && !v.reply?.trim()) throw new RejectedError('REPLY_REQUIRED')
    Object.assign(r, { status: v.status, reply: v.reply?.trim() || r.reply, version: r.version + 1, updatedAt: new Date().toISOString() }); save(s)
  },
  async incidents() { await wait(); return load().incidents },
  async saveIncident(v) {
    await wait(); const s = load(); const at = new Date().toISOString()
    let inc = v.id ? s.incidents.find((x) => x.id === v.id) : undefined
    if (v.id && (!inc || inc.version !== v.version)) throw new RejectedError('VERSION_CONFLICT')
    if (!inc) { inc = { id: crypto.randomUUID(), title: v.title, severity: v.severity, status: v.status, note: v.note, version: 1, createdAt: at, updatedAt: at }; s.incidents.unshift(inc) }
    else Object.assign(inc, { title: v.title, severity: v.severity, status: v.status, note: v.note, version: inc.version + 1, updatedAt: at })
    inc.resolvedAt = v.status === 'resolved' ? inc.resolvedAt ?? at : undefined
    save(s); return inc
  },
  async anomalies() { await wait(); return { abandonedOrders: [], activationClosing: [], activationOverdue: [], paymentExceptions: 0, capacityNear: [], submissionBursts: [], snapshotFailing: [], suspendedWithLive: 0 } },
  async coupons() { await wait(); return load().coupons },
  async saveCoupon(v) {
    await wait(); const s = load()
    if (v.id) { const c = s.coupons.find((x) => x.id === v.id); if (!c || c.version !== v.version) throw new RejectedError('VERSION_CONFLICT'); Object.assign(c, { percent: v.percent, appliesTo: v.appliesTo, maxRedemptions: Math.max(c.redeemed, v.maxRedemptions), expiresAt: v.expiresAt, active: v.active, note: v.reason, version: c.version + 1 }) }
    else { const code = (v.code ?? '').trim().toUpperCase(); if (!/^[A-Z0-9]{6,24}$/.test(code) || s.coupons.some((c) => c.code === code)) throw new RejectedError('COUPON_CODE'); s.coupons.unshift({ id: crypto.randomUUID(), code, percent: v.percent, appliesTo: v.appliesTo, maxRedemptions: v.maxRedemptions, redeemed: 0, expiresAt: v.expiresAt, active: v.active, note: v.reason, version: 1 }) }
    save(s)
  },
  async agreements() { await wait(); return [] },
  async saveAgreement() { throw new RejectedError('DEMO_ONLY_ONE_ORG') },
  async entitlements() { await wait(); const s = load(); return { grants: [], agreements: 0, couponsActive: s.coupons.filter((c) => c.active).length, discountsActive: Object.keys(s.discounts).length } },
  async load() { await wait(); return { at: new Date().toISOString(), submissions1h: 0, submissions24h: 0, pendingReports: 0, joins24h: 0, activeRuns: campaigns().filter((c) => c.state === 'active').length, snapshotDue: 0, snapshotLeased: 0, paymentsPending: load().orders.filter((o) => o.state === 'PENDING').length, databaseBytes: (localStorage.getItem(DB_KEY) ?? '').length + (localStorage.getItem(KEY) ?? '').length } },
  async jobs() { await wait(); return { snapshot: [], cron: [], cronState: 'absent' } },
  async status() { await wait(); const s = load(); return { at: new Date().toISOString(), incidents: s.incidents.filter((i) => i.status !== 'resolved'), snapshotFailures: 0, snapshotDue: 0, verifiedUnapplied: s.orders.filter((o) => view(o).activateBy).length, paymentExceptions: 0, supportOpen: s.requests.filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS').length, catalogFunctions: 0 } },
  async capabilities() { return { environment: 'local', flags: { billing_sandbox: false, commerce: true, admin_console: true }, configured: {} } },
  async audit() { await wait(); return [] },
  async savePrice(v) {
    await wait(); const s = load(); const cur = s.prices[v.code] ?? { amountAgorot: CATALOG_AGOROT[v.code], version: 1 }
    if (cur.version !== v.version) throw new RejectedError('VERSION_CONFLICT')
    s.prices[v.code] = { amountAgorot: v.amountAgorot, version: cur.version + 1 }; save(s)
  },
}
