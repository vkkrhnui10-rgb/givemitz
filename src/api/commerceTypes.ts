/**
 * ws-commerce (R60): the organiser's purchase journeys and the platform admin console.
 * Live: commerce-api / platform-admin Edge functions. Demo: src/api/demoCommerce.ts (local, flagged demo).
 * Nothing here decides that something is paid or what it costs: the server's order ledger and price catalog do.
 */
import type { OrderState } from './contracts'

export interface Purchase {
  orderId: string; campaignId: string; campaignName: string
  plan: 'regular' | 'extended'; kind: 'FULL' | 'UPGRADE'
  listAgorot: number; discountPercent: number; amountAgorot: number
  state: OrderState; createdAt: string; verifiedAt?: string
  /** the paid period was applied to the campaign */
  redeemed: boolean; redemptionKind?: string; deadlineAt?: string
  /** verified, waiting for the organiser to activate: 30-day window, then the late window (R51) */
  activateBy?: string; lateUntil?: string
  /** paid, but the campaign can no longer use it: waits for a refund */
  refundDue?: boolean
  /** the provider's hosted page of an unpaid order (only the configured payment host) */
  payUrl?: string
  /** unpaid for 15+ minutes: may be abandoned so that a different plan can be bought */
  cancellable: boolean
  request?: { id: string; kind: ServiceKind; status: ServiceStatus }
  demo?: boolean
}
export type ServiceKind = 'REFUND' | 'CHARGE' | 'ACTIVATION' | 'PLAN' | 'OTHER'
export type ServiceStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED'
export interface ServiceRequest { id: string; kind: ServiceKind; status: ServiceStatus; message: string; reply?: string; orderId?: string; campaignId?: string; campaignName?: string; createdAt: string; updatedAt: string }
export interface CouponResult { status: 'applied' | 'already' | 'invalid' | 'used_up'; percent?: number; expiresAt?: string }
export interface OrgPlan { organizationId: string; organizationName: string; percent: number; quota: number; claimed: number; expiresAt: string; active: boolean; campaigns: string[] }
export interface CatalogPrice { code: 'regular' | 'extended' | 'upgrade'; amountAgorot: number; version: number }

export interface CommerceApi {
  /** live: VITE_GM_ACCEPTED includes "commerce" (R60 applied + GIVEMITZ_R60_COMMERCE_ENABLED); demo: always */
  available(): boolean
  purchases(before?: string): Promise<{ items: Purchase[]; next: string | null }>
  /** Abandon an unpaid order (15+ minutes old). A late payment of it is recorded for a refund, never applied. */
  cancelPending(orderId: string): Promise<void>
  /** Service / refund request. A retry after an unclear answer reuses the same request id (no duplicates). */
  requestService(v: { kind: ServiceKind; message: string; orderId?: string; campaignId?: string }): Promise<{ id: string; replayed: boolean }>
  requests(): Promise<ServiceRequest[]>
  applyCoupon(campaignId: string, code: string): Promise<CouponResult>
  orgPlans(): Promise<OrgPlan[]>
  claimOrgPlan(campaignId: string): Promise<{ status: 'applied' | 'already'; percent: number }>
  /** The list price catalog (no campaign discount). */
  publicPrices(): Promise<CatalogPrice[]>
}

// ---- platform admin ----
export interface AdminCustomer { organizationId: string; name: string; ownerId: string; email?: string; createdAt: string; campaigns: number; live: number; paidAgorot: number; suspended: boolean; openRequests: number; agreementPercent?: number }
export interface AdminCustomerDetail extends AdminCustomer {
  campaignsList: { id: string; name: string; status: string; plan: string; createdAt: string; participants: number }[]
  orders: { orderId: string; campaignId: string; plan: string; kind: string; amountAgorot: number; state: OrderState; createdAt: string; verifiedAt?: string; redeemed: boolean }[]
  requests: { id: string; kind: ServiceKind; status: ServiceStatus; createdAt: string }[]
  agreement?: { percent: number; quota: number; claimed: number; expiresAt: string; version: number }
}
export interface AdminPurchase { orderId: string; campaignId: string; campaignName: string; organizationId: string; organizationName: string; plan: string; kind: string; listAgorot: number; discountPercent: number; amountAgorot: number; state: OrderState; createdAt: string; verifiedAt?: string; redeemed: boolean; deadlineAt?: string; activateBy?: string }
export type ExceptionReason = 'ORDER_NOT_PAYABLE' | 'DUPLICATE_PAYMENT' | 'AMOUNT_MISMATCH' | 'LINK_MISMATCH' | 'ORDER_UNKNOWN' | 'PLAN_NOT_APPLIED'
export interface AdminException { id: string; reason: ExceptionReason; status: 'OPEN' | 'REFUNDED' | 'DISMISSED'; orderId?: string; campaignId?: string; amountAgorot: number; providerReference: string; note?: string; createdAt: string; resolvedAt?: string }
export interface AdminSupport { id: string; organizationId: string; organizationName: string; campaignId?: string; campaignName?: string; orderId?: string; kind: ServiceKind; message: string; status: ServiceStatus; reply?: string; policyVersion: string; version: number; createdAt: string; order?: { state: OrderState; amountAgorot: number; plan: string; redeemed: boolean } }
export type Severity = 'minor' | 'major' | 'critical'
export type IncidentStatus = 'investigating' | 'monitoring' | 'resolved'
export interface AdminIncident { id: string; title: string; severity: Severity; status: IncidentStatus; note: string; version: number; createdAt: string; updatedAt: string; resolvedAt?: string }
export interface AdminCoupon { id: string; code: string; percent: number; appliesTo: ('regular' | 'extended' | 'upgrade')[]; maxRedemptions: number; redeemed: number; expiresAt: string; active: boolean; note: string; version: number }
export interface AdminAgreement { organizationId: string; organizationName: string; percent: number; quota: number; claimed: number; expiresAt: string; note: string; version: number }
export interface AdminAnomalies {
  abandonedOrders: { orderId: string; campaignId: string; createdAt: string; amountAgorot: number }[]
  activationClosing: { orderId: string; campaignId: string; activateBy: string }[]
  activationOverdue: { orderId: string; campaignId: string; lateUntil: string }[]
  paymentExceptions: number
  capacityNear: { campaignId: string; participants: number; limit: number }[]
  submissionBursts: { campaignId: string; lastHour: number }[]
  snapshotFailing: { campaignId: string; failures: number }[]
  suspendedWithLive: number
}
export interface AdminLoad { at: string; submissions1h: number; submissions24h: number; pendingReports: number; joins24h: number; activeRuns: number; snapshotDue: number; snapshotLeased: number; paymentsPending: number; databaseBytes: number }
export interface AdminJobs { snapshot: { campaignId: string; campaignName: string; failures: number; nextDueAt?: string; publishedAt?: string; updatedAt?: string }[]; cron: { job: string; status: string; startTime?: string; message: string }[]; cronState: 'read' | 'unreadable' | 'absent' }
export interface AdminStatus { at: string; incidents: { id: string; title: string; severity: Severity; status: IncidentStatus; updatedAt: string }[]; snapshotFailures: number; snapshotDue: number; verifiedUnapplied: number; paymentExceptions: number; supportOpen: number; catalogFunctions: number }
export interface AdminEntitlements { grants: { campaignId: string; campaignName: string; plan: string; days: number; deadlineAt: string; reason: string; createdAt: string }[]; agreements: number; couponsActive: number; discountsActive: number }
export interface AdminCapabilities { environment: 'local' | 'staging' | 'production' | 'unknown'; flags: Record<string, boolean>; configured: Record<string, boolean> }
export interface AdminAudit { id: string; actorId: string; action: string; metadata: Record<string, unknown>; createdAt: string }

export interface AdminApi {
  /** live: VITE_GM_ACCEPTED includes "admin-console"; demo: a local, clearly marked demo console */
  available(): boolean
  demo: boolean
  /** Fresh second-factor check (TOTP) before a sensitive action. Live: refreshes the session's amr. */
  reauth(code: string): Promise<void>
  customers(v: { q?: string; offset?: number }): Promise<{ items: AdminCustomer[]; next: number | null }>
  customer(organizationId: string): Promise<AdminCustomerDetail>
  purchases(v: { state?: OrderState | 'UNREDEEMED'; offset?: number }): Promise<{ items: AdminPurchase[]; next: number | null }>
  exceptions(open: boolean): Promise<AdminException[]>
  resolveException(id: string, status: 'REFUNDED' | 'DISMISSED', reason: string): Promise<void>
  support(status?: ServiceStatus | 'ACTIVE'): Promise<AdminSupport[]>
  updateSupport(id: string, v: { status: 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED'; reply?: string; version: number }): Promise<void>
  incidents(): Promise<AdminIncident[]>
  saveIncident(v: { id?: string; version?: number; title: string; severity: Severity; status: IncidentStatus; note: string }): Promise<AdminIncident>
  anomalies(): Promise<AdminAnomalies>
  coupons(): Promise<AdminCoupon[]>
  saveCoupon(v: { id?: string; version?: number; code?: string; percent: number; appliesTo: AdminCoupon['appliesTo']; maxRedemptions: number; expiresAt: string; active: boolean; reason: string }): Promise<void>
  agreements(): Promise<AdminAgreement[]>
  saveAgreement(v: { organizationId: string; version: number; percent: number; quota: number; expiresAt: string; reason: string }): Promise<void>
  entitlements(): Promise<AdminEntitlements>
  load(): Promise<AdminLoad>
  jobs(): Promise<AdminJobs>
  status(): Promise<AdminStatus>
  capabilities(): Promise<AdminCapabilities>
  audit(before?: string): Promise<AdminAudit[]>
  savePrice(v: { code: 'regular' | 'extended' | 'upgrade'; amountAgorot: number; version: number; reason: string }): Promise<void>
}
