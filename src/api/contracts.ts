/**
 * The single contract the UI talks to. Today it is implemented by demoAdapter
 * (local, clearly flagged). A Supabase adapter implements the same interface;
 * no screen imports storage, fetch or Supabase directly.
 */
import type { Campaign, CampaignState, FeatureId, FeatureState, PlanId, Profile, Report, Snapshot, Task } from '../domain/app'
import type { ModulesApi } from './modules'
import type { ParticipantKitApi } from './participantKit'
import type { FlyerDraft, FlyerType, MessageOpts, MessageType, StudioBrand, StudioDocMeta, StudioMessage, StudioOptions, StudioDoc, StudioFont, ProDoc, TemplateList, TemplateMeta, StudioHistoryApi } from '../domain/studio'

export interface Account { id: string; name: string; email: string; /** live: activation requires a verified email (server rule) */ emailVerified?: boolean }

export type CampaignInput = Omit<Campaign, 'id' | 'state' | 'entitlement' | 'createdAt' | 'demo' | 'tasks'> & { plan: PlanId; tasks?: Task[] }

export interface ParticipantRow { profileId: string; name: string; groupId?: string; approvedPoints: number; reports: number; lastAt?: number }

/**
 * Outcome of asking to pay for ONE campaign.
 * - demo: settles locally (success / failed), never charges.
 * - live: the server prepares an order and returns the payment provider's hosted page (`redirect`).
 *   Nothing is "paid" until the provider webhook marks the order VERIFIED on the server (`paid`).
 */
export type CheckoutResult =
  | { status: 'success'; entitlementHours: number }
  | { status: 'failed'; reason: string }
  | { status: 'redirect'; url: string; orderId: string; amountAgorot: number }
  | { status: 'paid'; orderId: string }

/** Price the server will charge THIS campaign (list price, campaign discount, final amount). Agorot = 1/100 ILS. */
export interface PriceQuote { code: 'regular' | 'extended' | 'upgrade'; listAgorot: number; discountPercent: number; amountAgorot: number }

export type OrderState = 'PENDING' | 'VERIFIED' | 'REFUNDED' | 'CANCELLED'
export interface OrderStatus { orderId: string; state: OrderState; /** the paid period was applied to the campaign */ activated: boolean; plan: PlanId; amountAgorot: number; /** verified and waiting for the organiser to activate, until this time */ activateBy?: string; /** paid, but the campaign can no longer use it: waits for a refund */ refundDue?: boolean }

/** Details the payment page needs to issue a receipt. Sent to the provider only, never stored by GiveMitz. */
export interface Buyer { name: string; phone: string }
export interface CheckoutOptions { /** demo only: simulate a failed payment */ outcome?: 'success' | 'failed'; /** regular → extended on a running paid campaign (server prices it as an upgrade) */ upgrade?: boolean; buyer?: Buyer }

export interface GiveMitzApi {
  mode: 'demo' | 'live'
  /** live: the start page's email form registers a new account (verification e-mail) */
  signUpFirst?: boolean
  auth: {
    current(): Promise<Account | null>
    /** live: redirects to Google and back to `returnTo` (a #/ route) */
    signInWithGoogle(returnTo?: string): Promise<Account>
    signInWithEmail(email: string, password: string): Promise<Account>
    /** live: creates the account; returns null until the email is verified */
    signUpWithEmail?(email: string, password: string, /** the #/ route the verification link opens */ returnTo?: string): Promise<Account | null>
    /** live: mails a link that opens #/reset */
    requestReset?(email: string): Promise<void>
    /** live: a recovery link was just opened in this browser */
    recovering?(): Promise<boolean>
    setPassword?(password: string): Promise<void>
    signOut(): Promise<void>
  }
  campaigns: {
    list(): Promise<Campaign[]>
    get(id: string): Promise<Campaign | null>
    bySlug(slug: string): Promise<Campaign | null>
    slugAvailable(slug: string, exceptId?: string): Promise<boolean>
    create(input: CampaignInput): Promise<Campaign>
    update(id: string, patch: Partial<Campaign>): Promise<Campaign>
    /** `days`: how long a paid package runs from the activation (absent = all of it). 'results' ends the campaign now. */
    setState(id: string, state: CampaignState, opts?: { days?: number }): Promise<Campaign>
    /** Moves the end of the campaign, up to the last day of its package (entitlement.deadlineAt). Also continues a campaign that ended before it. */
    extend(id: string, endsAt: string): Promise<Campaign>
    /** "שעת כפל" (R49): read, start now for one hour, or stop early. Live: refused as unavailable until the server has it. */
    doubleHour(id: string, op: 'read' | 'start' | 'stop'): Promise<DoubleHour>
  }
  snapshot(campaignId: string): Promise<Snapshot>
  /** Subscribe to the public page of a campaign. Returns unsubscribe; call it on unmount. */
  watchPublic(slug: string, listener: (v: PublicView) => void): () => void
  /** Deployment facts the UI needs to stay honest (no secrets). */
  capabilities: { enrollment: boolean; reporting: boolean; checkout: boolean; autoApproval: boolean; featureToggles: boolean; media: boolean; results: boolean; team: boolean }
  reports: {
    /** `more`: ids of further reports of the same task that travel in the same call; each is then settled by its own submit, without another call */
    submit(r: Omit<Report, 'status' | 'id'> & { id: string }, more?: string[]): Promise<Report>
    /** `total`: all of the participant's points (reports, quizzes, bonuses, boxes); absent = add up the approved reports. */
    forProfile(campaignId: string, profileId: string): Promise<Report[] & { total?: number; groupId?: string | null }>
    list(campaignId: string): Promise<Report[]>
    /** Per-item outcome: done (incl. already done), retry (transient: same ids may be sent again), skipped (no longer pending / not allowed). */
    decide(campaignId: string, ids: string[], decision: 'approved' | 'rejected', reason?: string): Promise<DecideResult>
  }
  /** q (2-80 chars): a server-side name search (one bounded page), for campaigns larger than the loaded list */
  participants(campaignId: string, q?: string): Promise<ParticipantRow[]>
  profiles: {
    restore(campaignId: string, code: string): Promise<Profile | null>
    register(campaignId: string, p: Profile, opts?: EnrollOptions): Promise<Profile>
    assign(campaignId: string, profileId: string, groupId: string): Promise<void>
    /** The daily surprise: one raffle ticket a day. `fresh: false` = today's ticket was already taken. Absent = this campaign has no tickets (demo). */
    surprise?(campaignId: string, profileId: string): Promise<{ fresh: boolean }>
    /** The profile's private personal goal. Live: kept on the server (R48), never shown to the organizer or on public pages.
     *  `server: false` means this server cannot store it yet, and the goal stays in this browser only. */
    goal(campaignId: string, profileId: string): Promise<{ server: boolean; enabled: boolean; goal: number | null }>
    setGoal(campaignId: string, profileId: string, goal: number | null): Promise<number | null>
    /** Organizer bonus or correction on one participant (-5000..5000, never 0), with a reason (5..300 chars) kept in the audit log.
     *  Live: the existing server correction (admin-adjust-score). A retry after an uncertain answer is the same request. */
    adjust(campaignId: string, profileId: string, delta: number, reason: string, /** a fixed request id: the same change is made once, whoever repeats it and whenever */ request?: string): Promise<{ points: number; replayed: boolean }>
  }
  features: {
    list(campaignId: string): Promise<FeatureState[]>
    set(campaignId: string, id: FeatureId, enabled: boolean): Promise<FeatureState>
  }
  team: {
    list(campaignId: string): Promise<{ staff: StaffRow[]; invites: InviteRow[] }>
    /** Returns a one-time invite token. It is shown once; the server stores only its hash. */
    invite(campaignId: string, v: { email: string; role: StaffRole; groupId?: string }): Promise<{ token: string }>
    revoke(campaignId: string, userId: string): Promise<void>
    cancelInvite(campaignId: string, inviteId: string): Promise<void>
    /** The signed-in person (verified e-mail must match the invite) joins the campaign team. */
    accept(token: string): Promise<{ campaignId: string; role: StaffRole }>
    /** Campaigns where the signed-in person is on the team (not owner). */
    mine(): Promise<StaffCampaign[]>
    /** Server-scoped view: a group guide sees only their group. */
    overview(campaignId: string): Promise<StaffOverview>
    /** who is in the group (a guide) or in the campaign (others); up to 300, by name */
    people?(campaignId: string): Promise<{ id: string; name: string }[]>
    queue(campaignId: string): Promise<StaffQueueRow[]>
  }
  /** Platform operator console. Live only; every call needs an aal2 (MFA) session and an operator account on the server. */
  control: {
    /** platform emergency switch (R122): the war's name, or '' to turn it off for everybody. Live only. */
    setEmergency?(name: string): Promise<void>
    mfaState(): Promise<MfaState>
    enrollMfa(): Promise<{ factorId: string; qrSvg: string; secret: string }>
    verifyMfa(factorId: string, code: string): Promise<void>
    overview(): Promise<ControlOverview>
    health(): Promise<ControlHealth>
    accounts(offset: number): Promise<{ items: ControlAccount[]; next: number | null }>
    suspend(userId: string, suspended: boolean, reason: string): Promise<void>
    campaigns(): Promise<ControlCampaign[]>
    campaign(id: string): Promise<ControlCampaignDetail>
    extend(id: string, endsAt: string, reason: string): Promise<void>
    prices(): Promise<ControlPrice[]>
    discounts(id: string): Promise<ControlDiscount[]>
    /** version 0 creates; otherwise the current version (optimistic lock). percent 0 removes the discount. */
    saveDiscount(id: string, v: { code: string; percent: number; expiresAt?: string; version: number; reason: string }): Promise<void>
    /** Complimentary plan, activates now. Idempotent: an uncertain retry with the same details reuses the same request id. */
    grant(id: string, v: { plan: 'regular' | 'extended'; days: number; reason: string }): Promise<{ deadlineAt: string; replayed: boolean }>
    /** R114: a payment received outside the site. The campaign does not start: its owner activates it when they want. Same retry rule as grant. */
    /** R127: the number of places of a running package (a city above 350 people) */
    setCapacity(id: string, limit: number, reason: string): Promise<number>
    recordPayment(id: string, v: { plan: 'regular' | 'extended'; amountAgorot: number; method: 'transfer' | 'bit' | 'cash' | 'other'; receipt: string }): Promise<{ replayed: boolean }>
  }
  results: {
    preview(campaignId: string): Promise<ResultsView>
    /** Approves exactly the previewed digest+version. A retry after an uncertain answer reuses the same request id. */
    approve(campaignId: string, v: { digest: string; version: number }): Promise<ResultsView>
  }
  media: {
    /** Public campaign cover/logo. Live: re-encoded to PNG in the browser (drops EXIF/GPS), uploaded via the media service. Returns the public URL to save. */
    upload(campaignId: string, kind: 'cover' | 'logo', file: File): Promise<string>
  }
  /** Flyer / WhatsApp message studio (studio-editor + campaign-workspace studio actions). Facts always come fresh from the server. */
  studio: StudioApi
  /** R54 game modules (live). Demo campaigns use src/api/demoModules.ts through modulesFor(); absent = not connected. */
  modules?: ModulesApi
  // ---- ws-ops ---- R58 analytics, automations, organization view and transfer (src/api/ops.ts). Absent = not connected.
  ops?: import('./ops').OpsApi
  // ---- ws-participant ----
  /** advanced tasks (R59), standing, private photo review/policy. Demo campaigns use participantKitFor(). */
  participantKit?: ParticipantKitApi
  billing: {
    /** Hosted checkout. Never collects card data in this UI. */
    checkout(campaignId: string, plan: PlanId, opts?: CheckoutOptions): Promise<CheckoutResult>
    /** What the server will charge this campaign for each plan (includes an active campaign discount). */
    quote(campaignId: string): Promise<PriceQuote[]>
    /** Server state of an order this account started (after returning from the payment page). `fresh` also asks the payment provider. */
    status(orderId: string, fresh?: boolean): Promise<OrderStatus>
  }
}

/** A double-hour state from the server. `window` is the open or the next window; at most `max` windows per campaign. */
export interface DoubleHour { active: boolean; window: { startsAt: string; endsAt: string } | null; used: number; max: number }
export interface StudioApi extends StudioHistoryApi {
  /** Which flyer and message types the server allows right now (depends on the campaign phase). */
  options(campaignId: string): Promise<StudioOptions>
  /** Fresh server facts for a flyer type. Never AI (no paid call). */
  draft(campaignId: string, type: FlyerType): Promise<FlyerDraft>
  /** Server-composed WhatsApp text from fresh facts (template only, never AI). */
  message(campaignId: string, type: MessageType, o: MessageOpts): Promise<StudioMessage>
  /** Saved flyers of the signed-in person in this campaign (up to 20). */
  list(campaignId: string): Promise<StudioDocMeta[]>
  get(campaignId: string, id: string): Promise<StudioDocMeta & { document: StudioDoc }>
  /** version 0 creates. A retry with the same id+version+content after an uncertain answer is idempotent. Schema 2 only where `features().proSave`. */
  save(campaignId: string, v: { id: string; version: number; name: string; document: StudioDoc }): Promise<StudioDocMeta>
  remove(campaignId: string, id: string, version: number): Promise<void>
  /** The campaign's brand kit. */
  brand(campaignId: string): Promise<StudioBrand>
  /** Owner only. `version` is the version read; a stale version is LIMIT_OR_CONFLICT. Holds look and pictures only, never numbers. */
  saveBrand(campaignId: string, brand: NonNullable<StudioBrand['brand']>, version: number): Promise<StudioBrand>
  /** Fonts from the approved registry (licensed, hosted with the app). */
  fonts(campaignId: string): Promise<StudioFont[]>
  /** Templates made in the editor. Everyone in the campaign's studio reads the active ones; `canEdit` is the server's answer. */
  templates(campaignId: string): Promise<TemplateList>
  template(campaignId: string, id: string, version: number): Promise<ProDoc>
  /** version 0 creates. document null keeps the stored one (a new name, hiding). Never holds a logo or numbers. */
  saveTemplate(campaignId: string, v: TemplateMeta & { document: ProDoc | null }): Promise<TemplateMeta>
  removeTemplate(campaignId: string, id: string, version: number): Promise<void>
  /** proSave: saving schema-2 (layered) designs is accepted for this campaign's deployment. */
  features(campaignId: string): { proSave: boolean }
}

export class NetworkError extends Error { constructor() { super('network') } }
export class ForbiddenError extends Error { constructor() { super('forbidden') } }
/** The capability exists in the product but is not connected or not accepted in this deployment. Never shown as success. */
export class UnavailableError extends Error { code: string; constructor(code = 'UNAVAILABLE') { super(code); this.code = code } }
/** A write may have reached the server. Retry only by an explicit user action, with the same request id. */
export class UncertainError extends Error { code: string; constructor(code = 'UNCERTAIN') { super(code); this.code = code } }
/** Server-side rule refused the action (validation, limit, permission). `code` is a stable server code. */
export class RejectedError extends Error { code: string; constructor(code: string, message?: string) { super(message ?? code); this.code = code } }

/** Public campaign page state, fed by ONE shared CDN snapshot per campaign (live) or the local demo store. */
export type PublicView =
  | { status: 'loading' }
  | { status: 'ready'; campaign: Campaign; snapshot: Snapshot; features: FeatureState[]; generatedAt: number; delayed: boolean; provisional: boolean }
  | { status: 'unavailable'; code: string }

/** Server-certified historical summary of a finished campaign (R21). Never "final winners" (public_final is always false). */
export interface ResultsView {
  eligible: boolean
  pending: number
  approved: number
  participants: number
  points: number
  groups: { id: string; name: string; points: number; participants: number }[]
  /** group ids tied at the top score (more than one = a tie, shown as such) */
  leaders: string[]
  version: number
  digest: string | null
  certificate: { version: number; digest: string; approvedAt: string } | null
  /** true when the current data is exactly what was approved */
  currentMatches: boolean
}

export type StaffRole = 'manager' | 'guide' | 'viewer'
export interface StaffRow { userId: string; /** R112: who it is (absent on an older server) */ email?: string; role: StaffRole; groupId?: string; permissions: string[]; active: boolean }
export interface DecideResult { done: string[]; retry: string[]; skipped: string[] }
export interface StaffCampaign { id: string; name: string; slug: string; role: StaffRole; groupId?: string; permissions: string[] }
export interface StaffOverview extends StaffCampaign { /** R81: the run the counts use (absent before R81 on the server) */ runId?: string; /** the guide's own group (R126) */ groupName?: string; orgKind?: string; status: string; startsAt?: string; endsAt?: string; participants: number; pending: number; points: number; impact: Record<string, number> }
export interface StaffQueueRow { id: string; task: string; alias: string; groupId?: string; quantity: number; at: string; /** ws-participant: R3 queue flag (metadata only) */ hasProof?: boolean }
export interface ControlOverview { campaigns: number; active: number; organizations: number; verifiedAgorot: number; pendingReports: number }
export interface ControlHealth { snapshotDue: number; snapshotFailures: number; paymentPending: number; verifiedUnapplied: number; suspendedAccounts: number; grants: number }
export interface ControlAccount { id: string; ownerId: string; name: string; createdAt: string; suspended: boolean }
export interface ControlCampaign { id: string; name: string; status: string; plan: string; createdAt: string }
export interface ControlCampaignDetail extends ControlCampaign { slug: string; endsAt?: string; deadlineAt?: string; capacity?: number; pending: number; staff: number; paidAgorot: number }
export interface ControlPrice { code: string; amountAgorot: number; version: number }
export interface ControlDiscount { code: string; percent: number; expiresAt?: string; version: number }
/** The second step is the operator's choice: `optional` = none is set up, and the console opens without one. */
export type MfaState = { status: 'ok'; optional?: true } | { status: 'enroll' } | { status: 'verify'; factorId: string }
export interface InviteRow { id: string; email: string; role: StaffRole; groupId?: string; expiresAt: string }

export interface EnrollOptions { /** fresh human-verification token for THIS attempt (live only) */ challenge?: string }

// ---- ws-boxes ----
/** R56 surprise boxes (live). Demo campaigns use src/api/demoBoxes.ts through boxesFor(); absent = not connected. */
export interface GiveMitzApi { boxes?: import('./boxes').BoxesApi; quiz?: import('./quiz').QuizApi }
// ---- ws-generator ----
import type { GeneratorApi } from './generator'
/** R57 generator (plan, owner templates, duplication, AI adapter off). Absent = not connected: controls stay hidden. */
export interface GiveMitzApi { generator?: GeneratorApi }
// ---- ws-commerce ----
// Purchase journeys (commerce-api) and the platform admin console (platform-admin), R60. Types in commerceTypes.ts.
import type { AdminApi, CommerceApi } from './commerceTypes'
export interface GiveMitzApi { commerce?: CommerceApi; admin?: AdminApi }
export type * from './commerceTypes'
// ---- ws-mcp ----
/** R66 drafts prepared by Claude (MCP connector) for the manager's inbox. Absent = not connected: the inbox stays hidden. */
export interface GiveMitzApi { mcpDrafts?: import('./mcpDrafts').McpDraftsApi }
// ---- ws-infra ----
/** R62: the server refused for now (too many requests from this network or credential). Nothing was written.
 *  `retryAfterSeconds` comes from the Retry-After header (0 = not given). */
export class RateLimitedError extends RejectedError {
  retryAfterSeconds: number
  constructor(retryAfterSeconds = 0) { super('RATE_LIMITED'); this.retryAfterSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.min(3600, Math.ceil(retryAfterSeconds)) : 0 }
}
/** Retry-After (seconds, or an HTTP date) → whole seconds; anything else → 0. */
export function retryAfterSeconds(header: string | null | undefined, now = Date.now()): number {
  if (!header) return 0
  if (/^\d{1,6}$/.test(header.trim())) return Number(header.trim())
  const at = Date.parse(header)
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - now) / 1000)) : 0
}
// ---- ws-schools ----
/** R63 schools / remote learning (teacher marking, bonus, roster import, claim). Absent = not connected: controls stay hidden. */
export interface GiveMitzApi { schools?: import('./schools').SchoolsApi }
// ---- ws-city ----
/** R67 city campaigns (organiser, unit consent, public board). Absent = not connected: controls stay hidden. */
export interface GiveMitzApi { city?: import('./city').CityApi }
// ---- R73/R74/R75 extras ----
/** Live tehillim, daily wheel and raffle tickets (campaign-api). Absent = not connected: the demo screens stay. */
export interface GiveMitzApi { extras?: import('./extras').ExtrasApi }
export interface GiveMitzApi { raffleDraws?: import('./raffleDraws').RaffleDrawsApi } // R29/R36/R79
export interface GiveMitzApi { operatorView?: import('./operatorView').OperatorViewApi; account?: import('./account').AccountApi } // R82, R102
