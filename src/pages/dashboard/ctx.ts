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
  reports: Async<Report[]>
  snap: Async<Snapshot>
  people: Async<ParticipantRow[]>
  upgrade: (r: UpgradeReason) => void
  share: () => void
  go: (tab: string) => void
}
export const Ctx = createContext<DashCtx>(null as unknown as DashCtx)
export const useDash = () => useContext(Ctx)

export const isExample = (c: Campaign) => c.id === 'demo'
export const hoursLeft = (c: Campaign) => (c.entitlement.expiresAt ? (Date.parse(c.entitlement.expiresAt) - Date.now()) / 36e5 : null)
export const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–')
