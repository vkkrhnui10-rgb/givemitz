import { createContext, useContext } from 'react'
import type { ParticipantRow } from '../../api'
import type { Campaign, Report, Snapshot } from '../../domain/app'
import type { Async } from '../../lib/useAsync'

export type UpgradeReason = 'limit' | 'expiring' | 'expired' | 'upgrade'
export interface DashCtx {
  c: Campaign
  setC: (c: Campaign) => void
  /** persist a patch through the API and refresh local state */
  save: (patch: Partial<Campaign>, msg?: string) => Promise<void>
  /** read the campaign again after something on the server changed it (an import adds groups) */
  refresh: () => void
  reports: Async<Report[]>
  snap: Async<Snapshot>
  people: Async<ParticipantRow[]>
  upgrade: (r: UpgradeReason) => void
  /** opens "how long to continue" (only when canExtend) */
  extend: () => void
  share: () => void
  go: (tab: string) => void
}
export const Ctx = createContext<DashCtx>(null as unknown as DashCtx)
export const useDash = () => useContext(Ctx)

export const isExample = (c: Campaign) => c.id === 'demo'
export const hoursLeft = (c: Campaign) => (c.entitlement.expiresAt ? (Date.parse(c.entitlement.expiresAt) - Date.now()) / 36e5 : null)
/** the package itself is still valid (it can last longer than the campaign) */
export const packageOpen = (c: Campaign, now = Date.now()) => Date.parse(c.entitlement.deadlineAt ?? c.entitlement.expiresAt ?? '') > now
/** The package lasts longer than the campaign, so the owner can continue without paying (at least an hour more). */
export const canExtend = (c: Campaign, now = Date.now()) => {
  const { deadlineAt, expiresAt, datesFixed } = c.entitlement
  return (c.state === 'active' || c.state === 'results') && !datesFixed && !!deadlineAt && !!expiresAt && Date.parse(deadlineAt) - Math.max(now, Date.parse(expiresAt)) >= 36e5
}
/** Something is left to buy: a first package, a bigger one, or another period once this one is over. A raffle that fixed the dates leaves only a bigger package. */
export const canBuy = (c: Campaign, now = Date.now()) => {
  const { plan, paidPending, datesFixed, activatedAt } = c.entitlement
  if (c.state === 'cancelled' || paidPending) return false
  if (datesFixed && activatedAt) return packageOpen(c, now) && (plan === 'regular' || (plan === 'free' && c.state === 'active'))
  return plan !== 'extended' || !packageOpen(c, now)
}
/**
 * A paid purchase waiting for activation. Owner's rule (13.12.2026, R69): it never expires, so it is always 'open'.
 * ('late' / 'closed' are kept in the type for old callers; nothing returns them any more.)
 */
export function creditState(c: Campaign, _now: number): 'open' | 'late' | 'closed' | null {
  return c.entitlement.paidPending ? 'open' : null
}
export const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–')
