/**
 * Add-ons tell the dashboard whether they are on and, in one short line, how they stand ("3 requests waiting").
 * The big add-on cards call useReportAddon inside the add-ons tab; outside it (anywhere else) the hook does nothing.
 * The "פועלות אצלי" list is built from these reports, so it always matches what each card itself shows.
 */
import { createContext, useContext, useEffect, type ReactNode } from 'react'

export type AddonKey = 'live-quiz' | 'boxes' | 'tehillim' | 'raffle' | 'wheel'
export interface AddonReport { key: AddonKey; on: boolean; status?: string; /** things waiting for the manager (approvals, prizes to hand) */ todo?: number }
const Ctx = createContext<((r: AddonReport) => void) | null>(null)

export function AddonReports({ onReport, children }: { onReport: (r: AddonReport) => void; children: ReactNode }) {
  return <Ctx.Provider value={onReport}>{children}</Ctx.Provider>
}

/** Report this add-on's state (null = not known yet). Re-sends only when something changed. */
export function useReportAddon(r: AddonReport | null) {
  const send = useContext(Ctx)
  const key = r ? `${r.key}|${r.on}|${r.status ?? ''}|${r.todo ?? 0}` : ''
  useEffect(() => { if (send && r) send(r) }, [send, key]) // eslint-disable-line react-hooks/exhaustive-deps
}
