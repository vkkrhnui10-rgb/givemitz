/** Live raffle draws: campaign-workspace raffle-review / raffle-daily-* / raffle-final-* and the operator control-* approvals. */
import type { RaffleAward, RaffleDrawsApi, RaffleReview } from '../raffleDraws'
import { RejectedError, UnavailableError, UncertainError } from '../contracts'
import { createDailyRaffleClient, approveDailyRaffles } from 'gm/integration/daily-raffle-client.mjs'
import { createFinalRaffleClient, approveFinalRaffle } from 'gm/integration/final-raffle-client.mjs'
import { approveRaffle } from 'gm/integration/raffle-client.mjs'
import { raffleReview } from 'gm/supabase/functions/campaign-workspace/raffle-review.mjs'

type J = Record<string, unknown>
export interface LiveRaffleDeps {
  workspace(kind: 'read' | 'write', cid: string, action: string, body: J): Promise<any>
  control(kind: 'read' | 'write', action: string, body: J): Promise<any>
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const award = (a: any): RaffleAward => ({ prize: String(a.prize), awarded: a.state === 'AWARDED', winner: a.state === 'AWARDED' ? (a.winner_alias ?? null) : null, tickets: Number.isSafeInteger(a.eligible_tickets) ? a.eligible_tickets : null })
const review = (r: any): RaffleReview => ({ status: r.status, hasRun: r.has_run, privateProgress: r.private_progress, rules: r.rules_text, rulesHash: r.rules_sha256, approval: r.approval ? { prize: r.approval.prize_name, termsHash: r.approval.terms_sha256, at: r.approval.approved_at } : null, daily: r.daily, final: r.final })
/** server gate off / client gate closed = not connected; a broken receipt = uncertain; 409 = the server refused (not closed yet, already drawn, not approved) */
function mapped(e: unknown, write: boolean): Error {
  const m = (e as Error)?.message ?? ''
  if (e instanceof RejectedError && (e.code === 'DISABLED' || e.code === 'MODULE_LOCKED')) return new UnavailableError('MODULE_NOT_CONNECTED')
  if (m === 'FEATURE_NOT_ACCEPTED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (/^INVALID_(DAILY|FINAL)_RAFFLE$|^INVALID_RAFFLE_REVIEW$|^APPROVAL_UNCONFIRMED$/.test(m)) return write ? new UncertainError('INVALID_ACK') : new RejectedError('RAFFLE_BAD_ANSWER')
  if (e instanceof RejectedError && (e.code === 'LIMIT_OR_CONFLICT' || e.code === 'CONFLICT')) return new RejectedError('RAFFLE_REFUSED')
  return e as Error
}
const guard = <T>(write: boolean, f: () => Promise<T>) => f().catch((e) => { throw mapped(e, write) })

export function createLiveRaffleDraws(d: LiveRaffleDeps): RaffleDrawsApi {
  const daily = (cid: string, kind: 'read' | 'write') => createDailyRaffleClient({ enabled: true, campaignId: cid, call: (a: string, b: J) => d.workspace(kind, cid, a, b) })
  const final = (cid: string, kind: 'read' | 'write') => createFinalRaffleClient({ enabled: true, campaignId: cid, call: (a: string, b: J) => d.workspace(kind, cid, a, b) })
  const optional = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p } catch (e) { const x = mapped(e, false); if (x instanceof UnavailableError) return null; throw x } }
  return {
    review: (cid) => guard(false, async () => review(raffleReview(await d.workspace('read', cid, 'raffle-review', {}), cid.toLowerCase()))),
    state: (cid, runId) => guard(false, async () => {
      // each half has its own server switch: a closed half reads as "no plan", never as an error
      const [dy, fn] = await Promise.all([optional(daily(cid, 'read').status(runId)), optional(final(cid, 'read').status(runId))]) as [any, any]
      const results: Record<string, RaffleAward[]> = {}
      for (const r of dy?.results ?? []) results[r.day] = r.awards.map(award)
      return { daily: { schedule: dy?.schedule ?? null, results }, final: { prizes: fn?.prizes ?? null, closed: !!fn?.closed, result: fn?.result ? fn.result.awards.map(award) : null } }
    }),
    drawDay: (cid, runId, day, requestId) => guard(true, async () => { const r = await daily(cid, 'write').draw({ runId, day, requestId, confirmed: true }); return { awards: r.awards.map(award), already: r.already_drawn } }),
    drawFinal: (cid, runId, requestId) => guard(true, async () => { const r = await final(cid, 'write').draw({ runId, requestId, confirmed: true }); return { awards: r.awards.map(award), already: r.already_drawn } }),
    operatorReview: (cid) => guard(false, async () => review(raffleReview(await d.control('read', 'raffle-review', { campaign_id: cid.toLowerCase() }), cid.toLowerCase()))),
    operatorApprove: (cid, plan) => guard(true, async () => {
      const call = (a: string, b: J) => d.control('write', a, b)
      // the final approval records the rules approval itself (its first prize is the raffle prize); without a final, approve the rules directly
      if (plan.final) await approveFinalRaffle({ enabled: true, call, options: { confirmed: true, campaignId: cid, prizes: plan.final, termsText: plan.rules } })
      else await approveRaffle({ enabled: true, call, options: { confirmed: true, campaignId: cid, prizeName: plan.prize, termsText: plan.rules } })
      if (plan.daily) await approveDailyRaffles({ enabled: true, call, options: { confirmed: true, campaignId: cid, schedule: plan.daily } })
      return review(raffleReview(await d.control('read', 'raffle-review', { campaign_id: cid.toLowerCase() }), cid.toLowerCase()))
    }),
  }
}
