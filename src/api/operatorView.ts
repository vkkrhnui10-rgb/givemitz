/**
 * R82: what the operator console reads about customer campaigns, beyond the control routes: the raffles waiting for the
 * operator's approval, and a read-only, audited view of one campaign for support. Live only, and only where this build
 * accepted 'operator-view' (R82 applied + campaign-workspace redeployed).
 */
import { liveAccepted } from '../config/accepted'
import { UnavailableError } from './contracts'
import { api } from './index'

export interface RaffleWaiting { total: number; rows: { campaignId: string; name: string; organization: string; savedAt: string }[] }
export interface OperatorCampaignView {
  campaign: { id: string; name: string; slug: string; status: string; plan: string | null; kind: string; timezone: string; createdAt: string; competition: string; namePrivacy: string; publicListing: boolean; goalUnit: string | null; goalAmount: number | null }
  organization: { id: string; name: string; createdAt: string; suspended: boolean }
  run: { mode: string; status: string; startsAt: string | null; endsAt: string | null; limit: number | null } | null
  counts: { participants: number; pending: number; approved: number; rejected: number; points: number; staff: Record<string, number> }
  tasks: { title: string; points: number; tickets: number; active: boolean; repeat: string; verify: string; proof: string; special: boolean }[]
  groups: { name: string; participants: number; points: number }[]
  modules: Record<string, boolean>
  raffle: { rulesSaved: boolean; approved: boolean; dailyPlan: boolean; finalPlan: boolean }
  week: { day: string; reports: number }[]
}
export interface OperatorViewApi {
  raffleWaiting(): Promise<RaffleWaiting>
  /** Writes one operator audit row with the reason (5..300 characters). */
  view(campaignId: string, reason: string): Promise<OperatorCampaignView>
}

export function operatorView(): OperatorViewApi | null {
  if (!liveAccepted('operatorView')) return null
  return (api as typeof api & { operatorView?: OperatorViewApi }).operatorView ?? null
}

export function routedOperatorView(ready: Promise<{ operatorView?: OperatorViewApi }>): OperatorViewApi {
  const x = async () => { const r = (await ready).operatorView; if (!r) throw new UnavailableError('MODULE_NOT_CONNECTED'); return r }
  return { raffleWaiting: async () => (await x()).raffleWaiting(), view: async (...a) => (await x()).view(...a) }
}
