/**
 * Live R60 clients (ws-commerce): commerce-api (organiser) and platform-admin (operator).
 * Closed unless this deployment accepted them (VITE_GM_ACCEPTED "commerce" / "admin-console"); the Edge functions are
 * closed too until their GIVEMITZ_R60_* switch is on, and every rule (owner, operator, MFA, prices) is the server's.
 */
import type { LiveConfig } from '../../config/live'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError, UncertainError, type OrderState, RateLimitedError, retryAfterSeconds } from '../contracts'
import type { AdminApi, AdminCoupon, CommerceApi, Purchase, ServiceKind, ServiceStatus } from '../commerceTypes'
import { dayStartIso } from '../../lib/localDay'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const STATES: OrderState[] = ['PENDING', 'VERIFIED', 'REFUNDED', 'CANCELLED']
const KINDS: ServiceKind[] = ['REFUND', 'CHARGE', 'ACTIVATION', 'PLAN', 'OTHER']
const SSTATES: ServiceStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED']
const str = (x: unknown) => (typeof x === 'string' ? x : undefined)
const n = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0)
const needUuid = (id: string) => { if (!UUID.test(id)) throw new RejectedError('INVALID_ID') }

type Kind = 'read' | 'write'
export interface R60Deps {
  cfg: LiveConfig
  fetchImpl: typeof fetch
  readToken: () => Promise<string | null>
  /** per-tab storage: request ids for explicit retries after an unclear answer */
  tab: Storage
}

/** One POST to an R60 Edge function, with honest error mapping (a failed write is uncertain, never "failed"). */
export function r60Call(d: R60Deps, fn: 'commerce-api' | 'platform-admin', gate: () => boolean, gateCode: string) {
  const url = new URL(`/functions/v1/${fn}`, d.cfg.projectUrl).href
  return async (kind: Kind, action: string, fields: Record<string, unknown> = {}, auth = true): Promise<any> => {
    if (!gate()) throw new UnavailableError(gateCode)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw kind === 'write' ? new UncertainError('OFFLINE') : new NetworkError()
    const token = auth ? await d.readToken() : null
    if (auth && !token) throw new ForbiddenError()
    let res: Response
    try {
      res = await d.fetchImpl(url, {
        method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit',
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), apikey: d.cfg.publishableKey, 'content-type': 'application/json' },
        body: JSON.stringify({ ...fields, action }), signal: AbortSignal.timeout(20000),
      })
    } catch { throw kind === 'write' ? new UncertainError() : new NetworkError() }
    let data: any = null
    try { data = await res.json() } catch { /* handled below */ }
    if (res.ok) return data
    const code = typeof data?.code === 'string' ? data.code : ''
    if (res.status === 401) throw new ForbiddenError()
    if (res.status === 403) { if (code === 'REAUTH_REQUIRED' || code === 'MFA_REQUIRED') throw new RejectedError(code); throw new ForbiddenError() }
    if (res.status === 429) throw new RateLimitedError(retryAfterSeconds(res.headers.get('retry-after'))) // ws-infra (R62)
    if (res.status === 409 && code === 'DISABLED') throw new UnavailableError(gateCode)
    if (res.status === 409 || res.status === 400 || res.status === 413) throw new RejectedError(code || 'REJECTED')
    throw kind === 'write' ? new UncertainError(code || 'UNAVAILABLE') : new NetworkError()
  }
}

/** A request id that survives an explicit retry of the same write (same tab), and is dropped after a clear answer. */
function requestId(tab: Storage, key: string) {
  let id = tab.getItem(key)
  if (!id || !UUID.test(id)) { id = crypto.randomUUID(); try { tab.setItem(key, id) } catch { /* private mode */ } }
  return id
}

export function purchaseFrom(x: any): Purchase | null {
  if (!x || !UUID.test(x.order_id ?? '') || !UUID.test(x.campaign_id ?? '') || !STATES.includes(x.state)) return null
  const bp = n(x.discount_basis_points)
  return {
    orderId: x.order_id, campaignId: x.campaign_id, campaignName: String(x.campaign_name ?? ''), plan: x.plan_code === 'extended' ? 'extended' : 'regular', kind: x.kind === 'UPGRADE' ? 'UPGRADE' : 'FULL',
    listAgorot: n(x.list_price_agorot), discountPercent: bp / 100, amountAgorot: n(x.amount_agorot), state: x.state, createdAt: String(x.created_at ?? ''), verifiedAt: str(x.verified_at),
    redeemed: x.redeemed === true, redemptionKind: str(x.redemption_kind), deadlineAt: str(x.deadline_at), activateBy: str(x.activate_by), lateUntil: str(x.late_until), ...(x.refund_due === true ? { refundDue: true } : {}),
    payUrl: str(x.pay_url)?.startsWith('https://') ? x.pay_url : undefined, cancellable: x.cancellable === true,
    request: x.request && UUID.test(x.request.id ?? '') && KINDS.includes(x.request.kind) && SSTATES.includes(x.request.status) ? { id: x.request.id, kind: x.request.kind, status: x.request.status } : undefined,
  }
}

export function createLiveCommerce(d: R60Deps): CommerceApi {
  const on = () => !!d.cfg.accepted?.commerce
  const call = r60Call(d, 'commerce-api', on, 'COMMERCE_NOT_ACCEPTED')
  return {
    available: on,
    async purchases(before) {
      const r = await call('read', 'purchases', { limit: 30, ...(before ? { before } : {}) })
      const items = (Array.isArray(r?.items) ? r.items : []).map(purchaseFrom)
      if (items.some((x: Purchase | null) => !x)) throw new UnavailableError('COMMERCE_BAD_ANSWER')
      return { items, next: str(r?.next_before) ?? null }
    },
    async cancelPending(orderId) {
      needUuid(orderId)
      const r = await call('write', 'cancel-pending', { order_id: orderId })
      if (r?.state !== 'CANCELLED') throw new UncertainError('INVALID_ACK')
    },
    async requestService(v) {
      const message = v.message.trim()
      if (message.length < 10 || message.length > 1000) throw new RejectedError('REQUEST_MESSAGE')
      if (!KINDS.includes(v.kind)) throw new RejectedError('INVALID_INPUT')
      if (v.orderId) needUuid(v.orderId)
      if (v.campaignId) needUuid(v.campaignId)
      const { REFUND_POLICY } = await import('../../config/refundPolicy')
      const key = `gm:live:service:v1:${v.kind}:${v.orderId ?? v.campaignId ?? '-'}:${message.length}:${message.slice(0, 40)}`
      const id = requestId(d.tab, key)
      const r = await call('write', 'service-request', { request_id: id, kind: v.kind, message, policy_version: REFUND_POLICY.version, ...(v.orderId ? { order_id: v.orderId } : {}), ...(v.campaignId ? { campaign_id: v.campaignId } : {}) })
      if (r?.request_id !== id) throw new UncertainError('INVALID_ACK')
      try { d.tab.removeItem(key) } catch { /* ignore */ }
      return { id, replayed: r.replayed === true }
    },
    async requests() {
      const r = await call('read', 'service-requests')
      return (Array.isArray(r) ? r : []).filter((x: any) => UUID.test(x?.id ?? '') && KINDS.includes(x.kind) && SSTATES.includes(x.status)).map((x: any) => ({
        id: x.id, kind: x.kind, status: x.status, message: String(x.message ?? ''), reply: str(x.reply), orderId: str(x.order_id), campaignId: str(x.campaign_id), campaignName: str(x.campaign_name), createdAt: String(x.created_at ?? ''), updatedAt: String(x.updated_at ?? ''),
      }))
    },
    async applyCoupon(campaignId, code) {
      needUuid(campaignId)
      const c = code.replace(/[\s-]/g, '').toUpperCase()
      if (!/^[A-Z0-9]{1,40}$/.test(c)) return { status: 'invalid' }
      const r = await call('write', 'coupon-apply', { campaign_id: campaignId, code: c })
      if (!['applied', 'already', 'invalid', 'used_up'].includes(r?.status)) throw new UncertainError('INVALID_ACK')
      return { status: r.status, percent: r.basis_points ? n(r.basis_points) / 100 : undefined, expiresAt: str(r.expires_at) }
    },
    async orgPlans() {
      const r = await call('read', 'org-plan')
      return (Array.isArray(r) ? r : []).filter((x: any) => UUID.test(x?.organization_id ?? '')).map((x: any) => ({
        organizationId: x.organization_id, organizationName: String(x.organization_name ?? ''), percent: n(x.basis_points) / 100, quota: n(x.campaign_quota), claimed: n(x.claimed), expiresAt: String(x.expires_at ?? ''), active: x.active === true,
        campaigns: Array.isArray(x.campaigns) ? x.campaigns.filter((c: unknown) => typeof c === 'string') : [],
      }))
    },
    async claimOrgPlan(campaignId) {
      needUuid(campaignId)
      const r = await call('write', 'org-claim', { campaign_id: campaignId })
      if (!['applied', 'already'].includes(r?.status)) throw new UncertainError('INVALID_ACK')
      return { status: r.status, percent: n(r.basis_points) / 100 }
    },
    async publicPrices() {
      const r = await call('read', 'public-prices', {}, false)
      const p = (Array.isArray(r?.prices) ? r.prices : []).filter((x: any) => ['regular', 'extended', 'upgrade'].includes(x?.code) && Number.isSafeInteger(x.amount_agorot) && x.amount_agorot >= 100)
      if (p.length !== 3) throw new UnavailableError('COMMERCE_BAD_ANSWER')
      return p.map((x: any) => ({ code: x.code, amountAgorot: x.amount_agorot, version: n(x.version) }))
    },
  }
}

export interface MfaDeps { verifiedTotp(): Promise<string[]>; verify(factorId: string, code: string): Promise<void> }

const iso = (x: unknown) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : undefined)
const bpToPct = (x: unknown) => n(x) / 100
const pctToBp = (p: number) => {
  const bp = Math.round(p * 100)
  if (!Number.isSafeInteger(bp) || bp < 0 || bp > 9000) throw new RejectedError('DISCOUNT_RANGE')
  return bp
}

export function createLiveAdmin(d: R60Deps & { mfa: MfaDeps }): AdminApi {
  const on = () => !!d.cfg.accepted?.adminConsole
  const call = r60Call(d, 'platform-admin', on, 'ADMIN_NOT_ACCEPTED')
  const list = (x: unknown) => (Array.isArray(x) ? x : [])
  return {
    available: on,
    demo: false,
    async reauth(code) {
      if (!/^\d{6}$/.test(code)) throw new RejectedError('MFA_CODE')
      const f = await d.mfa.verifiedTotp()
      if (!f.length) throw new RejectedError('MFA_REQUIRED')
      try { await d.mfa.verify(f[0], code) } catch { throw new RejectedError('MFA_CODE') }
    },
    async customers(v) {
      const r = await call('read', 'customers', { offset: v.offset ?? 0, ...(v.q?.trim() ? { q: v.q.trim().slice(0, 60) } : {}) })
      return { items: list(r?.items).map(customerFrom), next: Number.isSafeInteger(r?.next_offset) ? r.next_offset : null }
    },
    async customer(id) {
      needUuid(id)
      const x = await call('read', 'customer', { organization_id: id })
      if (x?.organization_id !== id.toLowerCase()) throw new UncertainError('INVALID_ACK')
      const a = x.agreement
      // The single-customer answer has the lists but not the list row's totals (paid_agorot, live, open_requests):
      // count them from the lists with the same rules gm_r60_admin 'customers' uses, so the card never shows ₪0 paid.
      const sumOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
      const paid = sumOrNull(x.paid_agorot) ?? list(x.orders).filter((o: any) => o?.state === 'VERIFIED').reduce((t: number, o: any) => t + n(o.amount_agorot), 0)
      const live = sumOrNull(x.live) ?? list(x.campaigns).filter((c: any) => ['LIVE', 'FREE_ACTIVE'].includes(c?.status)).length
      const open = sumOrNull(x.open_requests) ?? list(x.requests).filter((q: any) => ['OPEN', 'IN_PROGRESS'].includes(q?.status)).length
      return {
        ...customerFrom(x), paidAgorot: paid, live, openRequests: open, email: str(x.email),
        campaignsList: list(x.campaigns).map((c: any) => ({ id: String(c.id), name: String(c.name ?? ''), status: String(c.status ?? ''), plan: String(c.plan_code ?? ''), createdAt: String(c.created_at ?? ''), participants: n(c.participants) })),
        orders: list(x.orders).filter((o: any) => STATES.includes(o?.state)).map((o: any) => ({ orderId: String(o.order_id), campaignId: String(o.campaign_id), plan: String(o.plan_code), kind: String(o.kind), amountAgorot: n(o.amount_agorot), state: o.state, createdAt: String(o.created_at ?? ''), verifiedAt: str(o.verified_at), redeemed: o.redeemed === true })),
        requests: list(x.requests).filter((q: any) => KINDS.includes(q?.kind) && SSTATES.includes(q?.status)).map((q: any) => ({ id: String(q.id), kind: q.kind, status: q.status, createdAt: String(q.created_at ?? '') })),
        agreement: a ? { percent: bpToPct(a.basis_points), quota: n(a.campaign_quota), claimed: n(a.claimed), expiresAt: String(a.expires_at ?? ''), version: n(a.version) } : undefined,
      }
    },
    async purchases(v) {
      const r = await call('read', 'purchases', { offset: v.offset ?? 0, ...(v.state ? { state: v.state } : {}) })
      return {
        items: list(r?.items).filter((x: any) => STATES.includes(x?.state)).map((x: any) => ({ orderId: String(x.order_id), campaignId: String(x.campaign_id), campaignName: String(x.campaign_name ?? ''), organizationId: String(x.organization_id), organizationName: String(x.organization_name ?? ''), plan: String(x.plan_code), kind: String(x.kind), listAgorot: n(x.list_price_agorot), discountPercent: bpToPct(x.discount_basis_points), amountAgorot: n(x.amount_agorot), state: x.state, createdAt: String(x.created_at ?? ''), verifiedAt: str(x.verified_at), redeemed: x.redeemed === true, deadlineAt: str(x.deadline_at), activateBy: str(x.activate_by) })),
        next: Number.isSafeInteger(r?.next_offset) ? r.next_offset : null,
      }
    },
    async exceptions(open) {
      const r = await call('read', 'exceptions', open ? { open: true } : {})
      return list(r).map((x: any) => ({ id: String(x.id), reason: x.reason, status: x.status, orderId: str(x.order_id), campaignId: str(x.campaign_id), amountAgorot: n(x.amount_agorot), providerReference: String(x.provider_reference ?? ''), note: str(x.note), createdAt: String(x.created_at ?? ''), resolvedAt: str(x.resolved_at) }))
    },
    async resolveException(id, status, reason) { needUuid(id); await call('write', 'exception-resolve', { id, status, reason: reason.trim() }) },
    async support(status) {
      const r = await call('read', 'support', status ? { status } : {})
      return list(r).filter((x: any) => KINDS.includes(x?.kind) && SSTATES.includes(x?.status)).map((x: any) => ({ id: String(x.id), organizationId: String(x.organization_id), organizationName: String(x.organization_name ?? ''), campaignId: str(x.campaign_id), campaignName: str(x.campaign_name), orderId: str(x.order_id), kind: x.kind, message: String(x.message ?? ''), status: x.status, reply: str(x.reply), policyVersion: String(x.policy_version ?? ''), version: n(x.version), createdAt: String(x.created_at ?? ''), order: x.order ? { state: x.order.state, amountAgorot: n(x.order.amount_agorot), plan: String(x.order.plan_code), redeemed: x.order.redeemed === true } : undefined }))
    },
    async updateSupport(id, v) { needUuid(id); await call('write', 'support-update', { id, status: v.status, version: v.version, ...(v.reply?.trim() ? { reply: v.reply.trim() } : {}) }) },
    async incidents() { return list(await call('read', 'incidents')).map(incidentFrom) },
    async saveIncident(v) {
      const r = await call('write', 'incident-save', { title: v.title.trim(), severity: v.severity, status: v.status, note: v.note.trim(), ...(v.id ? { id: v.id, version: v.version } : {}) })
      if (!UUID.test(r?.id ?? '')) throw new UncertainError('INVALID_ACK')
      return incidentFrom(r)
    },
    async anomalies() {
      const r = await call('read', 'anomalies')
      return {
        abandonedOrders: list(r?.abandoned_orders).map((x: any) => ({ orderId: String(x.order_id), campaignId: String(x.campaign_id), createdAt: String(x.created_at), amountAgorot: n(x.amount_agorot) })),
        activationClosing: list(r?.activation_closing).map((x: any) => ({ orderId: String(x.order_id), campaignId: String(x.campaign_id), activateBy: String(x.activate_by) })),
        activationOverdue: list(r?.activation_overdue).map((x: any) => ({ orderId: String(x.order_id), campaignId: String(x.campaign_id), lateUntil: String(x.late_until) })),
        paymentExceptions: n(r?.payment_exceptions),
        capacityNear: list(r?.capacity_near).map((x: any) => ({ campaignId: String(x.campaign_id), participants: n(x.participants), limit: n(x.limit) })),
        submissionBursts: list(r?.submission_bursts).map((x: any) => ({ campaignId: String(x.campaign_id), lastHour: n(x.last_hour) })),
        snapshotFailing: list(r?.snapshot_failing).map((x: any) => ({ campaignId: String(x.campaign_id), failures: n(x.failures) })),
        suspendedWithLive: n(r?.suspended_with_live),
      }
    },
    async coupons() { return list(await call('read', 'coupons')).map(couponFrom) },
    async saveCoupon(v) {
      await call('write', 'coupon-save', { basis_points: pctToBp(v.percent), applies_to: v.appliesTo, max_redemptions: v.maxRedemptions, expires_at: dayStartIso(v.expiresAt), active: v.active, reason: v.reason.trim(), ...(v.id ? { id: v.id, version: v.version } : { code: (v.code ?? '').trim().toUpperCase() }) })
    },
    async agreements() {
      return list(await call('read', 'agreements')).map((x: any) => ({ organizationId: String(x.organization_id), organizationName: String(x.organization_name ?? ''), percent: bpToPct(x.basis_points), quota: n(x.campaign_quota), claimed: n(x.claimed), expiresAt: String(x.expires_at ?? ''), note: String(x.note ?? ''), version: n(x.version) }))
    },
    async saveAgreement(v) { needUuid(v.organizationId); await call('write', 'agreement-save', { organization_id: v.organizationId, version: v.version, basis_points: pctToBp(v.percent), campaign_quota: v.quota, expires_at: dayStartIso(v.expiresAt), reason: v.reason.trim() }) },
    async entitlements() {
      const r = await call('read', 'entitlements')
      return { grants: list(r?.grants).map((g: any) => ({ campaignId: String(g.campaign_id), campaignName: String(g.campaign_name ?? ''), plan: String(g.plan_code), days: n(g.days), deadlineAt: String(g.deadline_at), reason: String(g.reason ?? ''), createdAt: String(g.created_at) })), agreements: n(r?.agreements), couponsActive: n(r?.coupons_active), discountsActive: n(r?.discounts_active) }
    },
    async load() {
      const r = await call('read', 'load')
      return { at: String(r?.at ?? ''), submissions1h: n(r?.submissions_1h), submissions24h: n(r?.submissions_24h), pendingReports: n(r?.pending_reports), joins24h: n(r?.joins_24h), activeRuns: n(r?.active_runs), snapshotDue: n(r?.snapshot_due), snapshotLeased: n(r?.snapshot_leased), paymentsPending: n(r?.payments_pending), databaseBytes: n(r?.database_bytes) }
    },
    async jobs() {
      const r = await call('read', 'jobs')
      return { snapshot: list(r?.snapshot).map((j: any) => ({ campaignId: String(j.campaign_id), campaignName: String(j.campaign_name ?? ''), failures: n(j.failures), nextDueAt: iso(j.next_due_at), publishedAt: iso(j.published_at), updatedAt: iso(j.updated_at) })), cron: list(r?.cron).map((c: any) => ({ job: String(c.job ?? ''), status: String(c.status ?? ''), startTime: iso(c.start_time), message: String(c.message ?? '') })), cronState: ['read', 'unreadable', 'absent'].includes(r?.cron_state) ? r.cron_state : 'absent' }
    },
    async status() {
      const r = await call('read', 'status')
      return { at: String(r?.at ?? ''), incidents: list(r?.incidents).map((i: any) => ({ id: String(i.id), title: String(i.title ?? ''), severity: i.severity, status: i.status, updatedAt: String(i.updated_at ?? '') })), snapshotFailures: n(r?.snapshot_failures), snapshotDue: n(r?.snapshot_due), verifiedUnapplied: n(r?.verified_unapplied), paymentExceptions: n(r?.payment_exceptions), supportOpen: n(r?.support_open), catalogFunctions: n(r?.catalog_functions) }
    },
    async capabilities() {
      const r = await call('read', 'capabilities')
      const bools = (o: unknown) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean>
      return { environment: ['local', 'staging', 'production'].includes(r?.environment) ? r.environment : 'unknown', flags: bools(r?.flags), configured: bools(r?.configured) }
    },
    async audit(before) {
      const r = await call('read', 'audit', { limit: 50, ...(before ? { before } : {}) })
      return list(r).map((a: any) => ({ id: String(a.id), actorId: String(a.actor_id), action: String(a.action ?? ''), metadata: a.metadata && typeof a.metadata === 'object' ? a.metadata : {}, createdAt: String(a.created_at ?? '') }))
    },
    async savePrice(v) {
      if (!Number.isSafeInteger(v.amountAgorot) || v.amountAgorot < 100) throw new RejectedError('PRICE_RANGE')
      await call('write', 'price-save', { code: v.code, amount_agorot: v.amountAgorot, version: v.version, reason: v.reason.trim() })
    },
  }
}

function customerFrom(x: any) {
  return { organizationId: String(x?.organization_id), name: String(x?.name ?? ''), ownerId: String(x?.owner_id ?? ''), email: str(x?.email), createdAt: String(x?.created_at ?? ''), campaigns: n(x?.campaigns && !Array.isArray(x.campaigns) ? x.campaigns : Array.isArray(x?.campaigns) ? x.campaigns.length : 0), live: n(x?.live), paidAgorot: n(x?.paid_agorot), suspended: x?.suspended === true, openRequests: n(x?.open_requests), agreementPercent: x?.agreement_bp == null ? undefined : bpToPct(x.agreement_bp) }
}
function incidentFrom(x: any) {
  return { id: String(x.id), title: String(x.title ?? ''), severity: x.severity, status: x.status, note: String(x.note ?? ''), version: n(x.version), createdAt: String(x.created_at ?? ''), updatedAt: String(x.updated_at ?? ''), resolvedAt: str(x.resolved_at) }
}
function couponFrom(x: any): AdminCoupon {
  return { id: String(x.id), code: String(x.code ?? ''), percent: bpToPct(x.basis_points), appliesTo: list2(x.applies_to), maxRedemptions: n(x.max_redemptions), redeemed: n(x.redeemed), expiresAt: String(x.expires_at ?? ''), active: x.active === true, note: String(x.note ?? ''), version: n(x.version) }
}
const list2 = (x: unknown) => (Array.isArray(x) ? x.filter((c): c is 'regular' | 'extended' | 'upgrade' => ['regular', 'extended', 'upgrade'].includes(c)) : [])
