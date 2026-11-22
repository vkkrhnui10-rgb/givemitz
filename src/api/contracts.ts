/**
 * The single contract the UI talks to. Today it is implemented by demoAdapter
 * (local, clearly flagged). A Supabase adapter implements the same interface;
 * no screen imports storage, fetch or Supabase directly.
 */
import type { Campaign, CampaignState, FeatureId, FeatureState, PlanId, Profile, Report, Snapshot, Task } from '../domain/app'

export interface Account { id: string; name: string; email: string }

export type CampaignInput = Omit<Campaign, 'id' | 'state' | 'entitlement' | 'createdAt' | 'demo' | 'tasks'> & { plan: PlanId; tasks?: Task[] }

export interface ParticipantRow { profileId: string; name: string; groupId?: string; approvedPoints: number; reports: number; lastAt?: number }

export type CheckoutResult = { status: 'success'; entitlementHours: number } | { status: 'failed'; reason: string }

export interface GiveMitzApi {
  mode: 'demo' | 'live'
  auth: {
    current(): Promise<Account | null>
    signInWithGoogle(): Promise<Account>
    signInWithEmail(email: string, password: string): Promise<Account>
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
  reports: {
    submit(r: Omit<Report, 'status' | 'id'> & { id: string }): Promise<Report>
    forProfile(campaignId: string, profileId: string): Promise<Report[]>
    list(campaignId: string): Promise<Report[]>
    decide(ids: string[], decision: 'approved' | 'rejected', reason?: string): Promise<void>
  }
  participants(campaignId: string): Promise<ParticipantRow[]>
  profiles: {
    restore(campaignId: string, code: string): Promise<Profile | null>
    register(campaignId: string, p: Profile): Promise<Profile>
    assign(campaignId: string, profileId: string, groupId: string): Promise<void>
  }
  features: {
    list(campaignId: string): Promise<FeatureState[]>
    set(campaignId: string, id: FeatureId, enabled: boolean): Promise<FeatureState>
  }
  billing: {
    /** Hosted checkout. Never collects card data in this UI. */
    checkout(campaignId: string, plan: PlanId, outcome?: 'success' | 'failed'): Promise<CheckoutResult>
  }
}

export class NetworkError extends Error { constructor() { super('network') } }
export class ForbiddenError extends Error { constructor() { super('forbidden') } }
