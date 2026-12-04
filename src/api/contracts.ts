/**
 * The single contract the UI talks to. Today it is implemented by demoAdapter
 * (local, clearly flagged). A Supabase adapter implements the same interface;
 * no screen imports storage, fetch or Supabase directly.
 */
import type { Campaign, CampaignState, FeatureId, FeatureState, PlanId, Profile, Report, Snapshot, Task } from '../domain/app'

export interface Account { id: string; name: string; email: string; /** live: activation requires a verified email (server rule) */ emailVerified?: boolean }

export type CampaignInput = Omit<Campaign, 'id' | 'state' | 'entitlement' | 'createdAt' | 'demo' | 'tasks'> & { plan: PlanId; tasks?: Task[] }

export interface ParticipantRow { profileId: string; name: string; groupId?: string; approvedPoints: number; reports: number; lastAt?: number }

export type CheckoutResult = { status: 'success'; entitlementHours: number } | { status: 'failed'; reason: string }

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
    signUpWithEmail?(email: string, password: string): Promise<Account | null>
    signOut(): Promise<void>
  }
  campaigns: {
    list(): Promise<Campaign[]>
    get(id: string): Promise<Campaign | null>
    bySlug(slug: string): Promise<Campaign | null>
    slugAvailable(slug: string, exceptId?: string): Promise<boolean>
    create(input: CampaignInput): Promise<Campaign>
    update(id: string, patch: Partial<Campaign>): Promise<Campaign>
    setState(id: string, state: CampaignState): Promise<Campaign>
  }
  snapshot(campaignId: string): Promise<Snapshot>
  /** Subscribe to the public page of a campaign. Returns unsubscribe; call it on unmount. */
  watchPublic(slug: string, listener: (v: PublicView) => void): () => void
  /** Deployment facts the UI needs to stay honest (no secrets). */
  capabilities: { enrollment: boolean; reporting: boolean; checkout: boolean; autoApproval: boolean; featureToggles: boolean; media: boolean }
  reports: {
    submit(r: Omit<Report, 'status' | 'id'> & { id: string }): Promise<Report>
    forProfile(campaignId: string, profileId: string): Promise<Report[]>
    list(campaignId: string): Promise<Report[]>
    decide(campaignId: string, ids: string[], decision: 'approved' | 'rejected', reason?: string): Promise<void>
  }
  participants(campaignId: string): Promise<ParticipantRow[]>
  profiles: {
    restore(campaignId: string, code: string): Promise<Profile | null>
    register(campaignId: string, p: Profile, opts?: EnrollOptions): Promise<Profile>
    assign(campaignId: string, profileId: string, groupId: string): Promise<void>
  }
  features: {
    list(campaignId: string): Promise<FeatureState[]>
    set(campaignId: string, id: FeatureId, enabled: boolean): Promise<FeatureState>
  }
  media: {
    /** Public campaign cover/logo. Live: re-encoded to PNG in the browser (drops EXIF/GPS), uploaded via the media service. Returns the public URL to save. */
    upload(campaignId: string, kind: 'cover' | 'logo', file: File): Promise<string>
  }
  billing: {
    /** Hosted checkout. Never collects card data in this UI. */
    checkout(campaignId: string, plan: PlanId, outcome?: 'success' | 'failed'): Promise<CheckoutResult>
  }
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

export interface EnrollOptions { /** fresh human-verification token for THIS attempt (live only) */ challenge?: string }
