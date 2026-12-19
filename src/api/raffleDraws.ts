/**
 * Real raffle draws (R29 daily, R36 final, R79 review). Legal order, enforced by the server:
 * the owner writes the raffle plan into the campaign rules before launch; a platform operator (MFA) approves it,
 * which freezes the rules; after launch the owner draws each closed day once, and the final once after the end.
 * Live only (build token "raffle-draws" + GIVEMITZ_ENABLE_RAFFLE_DRAWS on the server). The demo keeps its own card.
 */
import { api } from './index'
import { liveAccepted } from '../config/accepted'
import type { Campaign } from '../domain/app'
import { UnavailableError } from './contracts'

export interface RaffleAward { prize: string; awarded: boolean; winner: string | null; tickets: number | null }
export interface RaffleReview {
  status: string; hasRun: boolean; privateProgress: boolean
  rules: string | null; rulesHash: string | null
  approval: { prize: string; termsHash: string; at: string } | null
  daily: Record<string, string[]> | null
  final: string[] | null
}
export interface RaffleDrawState {
  daily: { schedule: Record<string, string[]> | null; results: Record<string, RaffleAward[]> }
  final: { prizes: string[] | null; closed: boolean; result: RaffleAward[] | null }
}
export interface RaffleDrawsApi {
  /** owner: the plan as approved (or not yet), readable before launch */
  review(cid: string): Promise<RaffleReview>
  /** owner: what was drawn so far in this run */
  state(cid: string, runId: string): Promise<RaffleDrawState>
  /** owner: one closed day, once. The same requestId after an uncertain answer returns the same receipt. */
  drawDay(cid: string, runId: string, day: string, requestId: string): Promise<{ awards: RaffleAward[]; already: boolean }>
  /** owner: the final, once, after the run ended */
  drawFinal(cid: string, runId: string, requestId: string): Promise<{ awards: RaffleAward[]; already: boolean }>
  /** operator (MFA): the saved rules and approvals of any campaign */
  operatorReview(cid: string): Promise<RaffleReview>
  /** operator (MFA): approves exactly what the saved rules say. Final first (it records the rules approval), then the days. */
  operatorApprove(cid: string, plan: { rules: string; prize: string; daily: Record<string, string[]> | null; final: string[] | null }): Promise<RaffleReview>
}

export function raffleDrawsFor(c: Pick<Campaign, 'demo'> | null | undefined): RaffleDrawsApi | null {
  if (!c || c.demo || !liveAccepted('raffleDraws')) return null
  return (api as typeof api & { raffleDraws?: RaffleDrawsApi }).raffleDraws ?? null
}
/** the operator console has no campaign object: a live build that accepted raffle draws */
export function operatorRaffle(): RaffleDrawsApi | null {
  if (!liveAccepted('raffleDraws')) return null
  return (api as typeof api & { raffleDraws?: RaffleDrawsApi }).raffleDraws ?? null
}

export function routedRaffleDraws(ready: Promise<{ raffleDraws?: RaffleDrawsApi }>): RaffleDrawsApi {
  const x = async () => { const r = (await ready).raffleDraws; if (!r) throw new UnavailableError('MODULE_NOT_CONNECTED'); return r }
  return {
    review: async (...a) => (await x()).review(...a),
    state: async (...a) => (await x()).state(...a),
    drawDay: async (...a) => (await x()).drawDay(...a),
    drawFinal: async (...a) => (await x()).drawFinal(...a),
    operatorReview: async (...a) => (await x()).operatorReview(...a),
    operatorApprove: async (...a) => (await x()).operatorApprove(...a),
  }
}
