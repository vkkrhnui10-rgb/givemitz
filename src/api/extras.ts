/**
 * Tehillim (R73), daily wheel (R74) and raffle tickets (R75) for LIVE campaigns. Demo campaigns keep their own local stores
 * (features/tehillim/store, features/wheel/wheelStore), so this API is only for live campaigns where the build accepted 'extras'.
 */
import type { Campaign } from '../domain/app'
import { liveAccepted } from '../config/accepted'
import { UnavailableError } from './contracts'
import { api } from './index'

export type TehillimMode = 'site' | 'book' | 'both'
export interface TehillimCounts { enabled: boolean; mode: TehillimMode; round: number; booksDone: number; read: number; reading: number; free: number }
export interface TehillimMine extends TehillimCounts { mine: number | null; myPending: number; freeChapters: number[] }
export interface TehillimOwner extends TehillimCounts { configured: boolean; pending: { id: string; name: string; chapters: number[]; at: string | null }[] }
export interface WheelSlice { label: string; points: number }
export interface WheelState { enabled: boolean; slices: WheelSlice[]; mine: { slice: number; label: string; points: number } | null; recent: { name: string; label: string }[] }
export interface WheelOwner { enabled: boolean; slices: WheelSlice[]; spunToday: number }
/** R78: a ticket comes from the daily surprise, from approved tasks (the manager sets tickets per task) or from the manager as a reward. */
export interface MyTickets {
  daily: number; tasks: number; manager: number; total: number
  /** true when the approved raffle rules count task + manager tickets in the final draw (daily tickets always count) */
  countsInFinal: boolean; finalTickets: number; finalPool: number; chancePct: number
  grants: { tickets: number; reason: string; at: string | null }[]
  /** prizes this person won (day: null for the final draw) */
  wins?: { prize: string; day: string | null }[]
}
export interface TicketRow { profileId: string; name: string; daily: number; tasks: number; manager: number; total: number }
export interface TicketTable { people: number; tickets: number; countsInFinal: boolean; rows: TicketRow[] }
/** R80: a guide's or teacher's own group, their manual tickets in the run, and what the giver has left today. */
export interface StaffTicketView { enabled: boolean; groupId: string; givenToday: number; leftToday: number; perStudentDay: number; perGrant: number; rows: { profileId: string; name: string; manual: number; mineToday: number }[] }

export interface ExtrasApi {
  tehillimPublic(cid: string): Promise<TehillimCounts | { enabled: false }>
  tehillimMine(cid: string, pid: string): Promise<TehillimMine | { enabled: false }>
  tehillimClaim(cid: string, pid: string): Promise<{ state: 'off' | 'claimed' | 'all_taken'; chapter?: number }>
  tehillimRelease(cid: string, pid: string, chapter: number): Promise<void>
  tehillimDone(cid: string, pid: string, chapter: number): Promise<{ counted: boolean; bookCompleted: boolean }>
  tehillimBook(cid: string, pid: string, chapters: number[]): Promise<{ pending: number }>
  tehillimOwner(cid: string): Promise<TehillimOwner | { configured: false }>
  tehillimSave(cid: string, v: { enabled: boolean; mode: TehillimMode }): Promise<TehillimOwner>
  tehillimDecide(cid: string, requestId: string, approve: boolean): Promise<TehillimOwner>
  wheelState(cid: string, pid: string): Promise<WheelState>
  wheelSpin(cid: string, pid: string): Promise<{ slice: number; label: string; points: number; again: boolean }>
  wheelOwner(cid: string): Promise<WheelOwner>
  wheelSave(cid: string, v: { enabled: boolean; slices: WheelSlice[] }): Promise<WheelOwner>
  myTickets(cid: string, pid: string): Promise<MyTickets>
  /** Everyone in the run (top 200 by tickets). `q` = name starts with (max 40 characters). */
  ticketTable(cid: string, runId: string, q?: string): Promise<TicketTable>
  /** The manager gives 1..100 tickets to one participant with a short reason. `requestId` makes a retry safe (same id = same grant). */
  grantTickets(cid: string, v: { runId: string; profileId: string; tickets: number; reason: string; requestId: string }): Promise<{ tickets: number; manualTotal: number; alreadyGranted: boolean }>
  /** R80 owner/co-manager switch: guides and teachers may give a few tickets to their own group (off by default). */
  staffTicketsOn(cid: string): Promise<boolean>
  setStaffTickets(cid: string, enabled: boolean): Promise<boolean>
  /** R80 guide/teacher screen: their group only (the server decides the group). */
  staffTickets(cid: string, runId: string): Promise<StaffTicketView>
  /** R80: 1..5 tickets to one person of the giver's group; 5 a day per person per giver, 30 a day per giver. */
  staffGrant(cid: string, v: { runId: string; profileId: string; tickets: number; reason: string; requestId: string }): Promise<{ tickets: number; leftToday: number; alreadyGranted: boolean }>
}

/** Live extras need the server (R73/R74/R75 + campaign-api routes) AND this build's acceptance token `extras`. */
export const liveExtrasAccepted = () => liveAccepted('extras')
/** The live extras API for a live campaign (null for demo campaigns, which use their local stores, and before acceptance). */
export function extrasFor(c: Pick<Campaign, 'demo'> | null | undefined): ExtrasApi | null {
  if (!c || c.demo || !liveExtrasAccepted()) return null
  return (api as typeof api & { extras?: ExtrasApi }).extras ?? null
}

/** Routed (live build) entry: waits for the lazily loaded live adapter. */
export function routedExtras(ready: Promise<{ extras?: ExtrasApi }>): ExtrasApi {
  const x = async () => { const e = (await ready).extras; if (!e) throw new UnavailableError('MODULE_NOT_CONNECTED'); return e }
  const keys: (keyof ExtrasApi)[] = ['tehillimPublic', 'tehillimMine', 'tehillimClaim', 'tehillimRelease', 'tehillimDone', 'tehillimBook', 'tehillimOwner', 'tehillimSave', 'tehillimDecide', 'wheelState', 'wheelSpin', 'wheelOwner', 'wheelSave', 'myTickets', 'grantTickets', 'ticketTable', 'staffTicketsOn', 'setStaffTickets', 'staffTickets', 'staffGrant']
  return Object.fromEntries(keys.map((k) => [k, async (...a: unknown[]) => ((await x())[k] as (...v: unknown[]) => unknown)(...a)])) as unknown as ExtrasApi
}
