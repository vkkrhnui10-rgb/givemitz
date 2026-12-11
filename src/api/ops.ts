/**
 * Ops API (R58, ws-ops): campaign analytics from SERVER aggregates, the automations center, the organization view and
 * the two-step ownership transfer. Live: campaign-api ops-* routes (backend/unified/supabase/functions/_shared/ops-routes.mjs)
 * on candidates/r58_automations_analytics_candidate.sql. Demo: src/api/demoOps.ts (this browser only, labelled demo).
 *
 * No screen computes a number from a sample of reports: every chart, table, export and recommendation reads `Analytics`.
 * Nothing here sends a message: automations prepare drafts that the organizer copies and sends themselves.
 */
import type { Campaign } from '../domain/app'
import { api } from './index'
import { demoOps } from './demoOps'

export interface DayRow { date: string; reports: number; approved: number; rejected: number; pending: number; active: number; new: number; returning: number }
export interface Analytics {
  available: boolean
  /** live server without R58: a smaller set from the older owner aggregate (no hours/retention). Sections absent = not shown. */
  partial?: boolean
  reason?: string
  demo: boolean
  timezone: string
  scope: { role: string; groupId: string | null }
  startsAt?: string
  endsAt?: string
  totals: { participants: number; activeParticipants: number; reports: number; pending: number; approved: number; rejected: number; points: number; lastReportAt: string | null; dormantParticipants: number }
  goal: { unit: string | null; amount: number | null; progress: number | null; scope: 'campaign' | 'group' }
  impact: { unit: string; amount: number }[]
  byDay: DayRow[]
  byHour?: { hour: number; reports: number; approved: number }[]
  byWeekday?: { dow: number; reports: number }[]
  groups: { id: string; name: string; color: string; participants: number; active: number; reports: number; approved: number; points: number }[]
  tasks: { id: string; title: string; kind: string; active: boolean; reports: number; approved: number; rejected: number; participants: number }[]
  trend?: { days: string[]; series: { groupId: string; name: string; color: string; points: number[] }[] }
  shop?: { enabled: boolean; orders: number; reserved: number; fulfilled: number; cancelled: number; pointsSpent: number; buyers: number; topItems: { name: string; orders: number }[] }
  /** modules that report into analytics later (boxes): null = not present on this server */
  extensions: { boxes: unknown | null }
  generatedAt: string
}
export interface ParticipantStat { profileId: string; alias: string; groupId: string | null; points: number; reports: number; approved: number; rejected: number; pending: number; lastAt: string | null; firstAt: string | null; joinedAt: string | null; rank: number }
export interface ParticipantQuery { filter?: 'all' | 'active' | 'inactive' | 'dormant'; sort?: 'points' | 'reports' | 'last' | 'name'; limit?: number; offset?: number; q?: string; groupId?: string }
export interface ParticipantPage { rows: ParticipantStat[]; total: number; nextOffset: number | null }

export type TriggerKind = 'campaign_start' | 'campaign_end' | 'specific_time' | 'specific_day' | 'goal_reached' | 'level_reached' | 'new_record' | 'participant_joined' | 'activity_drop' | 'task_completed' | 'ranking_change' | 'special_event'
export type ActionKind = 'open_task' | 'open_challenge' | 'show_banner' | 'grant_bonus' | 'grant_box' | 'double_hour' | 'prepare_flyer' | 'prepare_whatsapp' | 'prepare_certificates' | 'publish_message'
export interface Rule { id: string; name: string; trigger: TriggerKind; triggerParams: Record<string, unknown>; action: ActionKind; actionParams: Record<string, unknown>; active: boolean; version: number; firedCount: number; lastFiredAt: string | null; createdAt: string }
export interface RuleInput { id?: string; version?: number; name: string; trigger: TriggerKind; triggerParams: Record<string, unknown>; action: ActionKind; actionParams: Record<string, unknown> }
export interface RunRow { id: string; ruleId: string; ruleName: string; key: string; trigger: TriggerKind; action: ActionKind; status: 'done' | 'skipped' | 'failed'; code: string; via: 'tick' | 'manual'; at: string; detail?: Record<string, unknown> }
export interface Draft { id: string; kind: 'flyer' | 'whatsapp' | 'certificates'; title: string; body: string; data: Record<string, unknown>; at: string }
export interface Automations {
  demo: boolean
  role: 'owner' | 'manager'
  timezone: string
  rules: Rule[]
  upcoming: { ruleId: string; key: string; kind: 'fire' | 'watch'; dueAt: string }[]
  runs: RunRow[]
  drafts: Draft[]
  doubleHour: { used: number; max: number }
  caps: { grantBox: boolean; ownerActions: boolean; levels: number; goal: boolean; groups: boolean }
  /** the last time the shared scheduler ran (null: never on this server, so only "run now" executes due items) */
  schedulerAt: string | null
}
export interface OrgCampaign { id: string; name: string; slug: string; status: string; startsAt: string | null; endsAt: string | null; goal: { unit: string | null; amount: number | null; progress: number | null }; totals: Analytics['totals'] | null }
export interface OrgGoal { id: string; name: string; unit: string; amount: number; version: number; parts: { campaignId: string; name: string; amount: number }[] }
export interface OrgOverview { demo: boolean; name: string | null; campaigns: OrgCampaign[]; goals: OrgGoal[] }
/** Why a transfer cannot start now (money is never moved silently: settle these first). */
export type TransferBlock = 'PAYMENT_PENDING' | 'PAID_NOT_ACTIVATED' | 'PAYMENT_EXCEPTION_OPEN'
export interface PausedStaff { userId: string; role: string; email: string | null }
export interface TransferState {
  pending: { email: string; expiresAt: string } | null
  /** null/absent: nothing blocks a transfer */
  blocked?: TransferBlock | null
  /** staff the last accepted transfer paused; the (new) owner confirms or drops each one */
  pausedStaff?: PausedStaff[]
}
/** A receipt the previous owner paid for a campaign their organization handed over (read only). */
export interface PastReceipt { orderId: string; campaignName: string; plan: string; amountAgorot: number; state: string; paidAt: string | null; transferredAt: string | null; reference: string | null }

export interface OpsApi {
  mode: 'demo' | 'live'
  analytics(campaignId: string, days?: number): Promise<Analytics>
  participants(campaignId: string, q: ParticipantQuery): Promise<ParticipantPage>
  /** null: this deployment has no automations center (live server without R58 or not accepted) */
  automations: null | {
    read(campaignId: string): Promise<Automations>
    save(campaignId: string, op: 'save' | 'pause' | 'resume' | 'archive', rule: RuleInput | { id: string; version: number }): Promise<Rule>
    /** special event: `requestId` makes a retry the same occurrence */
    fire(campaignId: string, ruleId: string, requestId: string): Promise<{ status: string; code: string | null; replayed: boolean }>
    /** run the due items of this campaign now (works without the shared scheduler) */
    runDue(campaignId: string): Promise<{ processed: number; done: number }>
    dismissDraft(campaignId: string, draftId: string): Promise<void>
  }
  /** null: no organization view on this deployment */
  org: null | {
    overview(): Promise<OrgOverview>
    saveGoal(goal: { id?: string; version?: number; name: string; unit: string; amount: number; campaignIds: string[] }): Promise<void>
    removeGoal(id: string, version: number): Promise<void>
    transferStatus(campaignId: string): Promise<TransferState>
    /** returns the one-time link token (shown once; the server keeps only its hash) */
    startTransfer(campaignId: string, email: string, confirmName: string): Promise<{ token: string; expiresAt: string }>
    cancelTransfer(campaignId: string): Promise<void>
    acceptTransfer(token: string): Promise<{ campaignId: string }>
    declineTransfer(token: string): Promise<void>
    /** new owner: confirm (reactivate) or drop a staff membership the transfer paused */
    decideStaff(campaignId: string, userId: string, decision: 'confirm' | 'drop'): Promise<void>
    /** previous owner: receipts of campaigns they handed over */
    pastReceipts(): Promise<PastReceipt[]>
  }
}

/** The ops API for this campaign: demo campaigns use the local store; live campaigns the live adapter's (when present). */
export function opsFor(c: Pick<Campaign, 'demo'> | null | undefined): OpsApi | null {
  if (!c) return null
  if (c.demo) return demoOps
  return (api as typeof api & { ops?: OpsApi }).ops ?? null
}
/** Account-level ops (organization view, transfer acceptance): the live adapter's in a live build, else the demo store. */
export function opsAccount(): OpsApi { return (api.mode === 'live' ? (api as typeof api & { ops?: OpsApi }).ops : null) ?? demoOps }



// ---- shared input rules (owner form and both adapters; the server validates again) ----
export const PARTICIPANT_TRIGGERS: TriggerKind[] = ['participant_joined', 'task_completed', 'level_reached']
export const PARTICIPANT_ACTIONS: ActionKind[] = ['grant_bonus', 'grant_box']
export const OWNER_ONLY_ACTIONS: ActionKind[] = ['grant_bonus', 'grant_box', 'double_hour', 'open_challenge']
const plain = (s: string, max: number) => s.trim().length >= 1 && [...s.trim()].length <= max && !/[<>]/.test(s) && !/(https?:\/\/|www\.)/i.test(s) && !/[\u0000-\u001f\u007f]/.test(s)

/** Hebrew error for a rule that the server would refuse, or null. */
export function ruleInputError(r: RuleInput, now = Date.now()): string | null {
  if (!r.name.trim() || [...r.name.trim()].length > 60 || /[<>]/.test(r.name)) return 'תנו לאוטומציה שם קצר (עד 60 תווים).'
  if (PARTICIPANT_TRIGGERS.includes(r.trigger) !== PARTICIPANT_ACTIONS.includes(r.action)) return PARTICIPANT_TRIGGERS.includes(r.trigger) ? 'כשמשהו קורה למשתתף אחד, אפשר לתת לו בונוס או קופסה.' : 'בונוס וקופסה ניתנים למשתתף אחד: בחרו "משתתף הצטרף", "השלים משימה" או "עלה דרגה".'
  const tp = r.triggerParams, ap = r.actionParams
  if (r.trigger === 'specific_time') { const t = Date.parse(String(tp.at ?? '')); if (!Number.isFinite(t) || t <= now) return 'בחרו מועד עתידי.'; if (t > now + 400 * 864e5) return 'אפשר לתזמן עד 400 יום קדימה.' }
  if (r.trigger === 'specific_day') { const d = tp.weekdays as number[] | undefined; if (!Array.isArray(d) || !d.length) return 'בחרו לפחות יום אחד בשבוע.'; if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(tp.time ?? ''))) return 'בחרו שעה.' }
  if ((r.trigger === 'campaign_start' || r.trigger === 'campaign_end')) { const m = Number(tp[r.trigger === 'campaign_start' ? 'after_minutes' : 'before_minutes'] ?? 0); if (!Number.isInteger(m) || m < 0 || m > 10080) return 'אפשר לבחור עד שבוע (10,080 דקות).' }
  if (r.trigger === 'goal_reached' && ![25, 50, 75, 100].includes(Number(tp.percent ?? 100))) return 'בחרו 25%, 50%, 75% או 100% מהיעד.'
  if (r.trigger === 'level_reached' && !(Number(tp.level) >= 1)) return 'בחרו דרגה.'
  if (r.trigger === 'activity_drop') { const p = Number(tp.percent ?? 50); if (!(p >= 20 && p <= 90)) return 'ירידה בין 20% ל-90%.' }
  if (r.action === 'show_banner' || r.action === 'publish_message') { if (!plain(String(ap.text ?? ''), 220)) return 'כתבו הודעה קצרה (עד 220 תווים), בלי קישורים ובלי < >.'; if (r.action === 'show_banner') { const h = Number(ap.hours ?? 24); if (!(h >= 1 && h <= 72)) return 'באנר מוצג בין שעה ל-72 שעות.' } }
  if (r.action === 'grant_bonus') { const p = Number(ap.points); if (!Number.isInteger(p) || p < 1 || p > 500) return 'בונוס בין 1 ל-500 נקודות.' }
  if (r.action === 'open_task' && !ap.mission_id) return 'בחרו איזו משימה לפתוח.'
  if (r.action === 'grant_box' && !ap.box_id) return 'בחרו איזו קופסה לתת.' // ws-glue: R58 gives the box through R56
  if (r.action === 'prepare_whatsapp') { const t = String(ap.template ?? ''); if ([...t].length > 600 || /[<>]/.test(t) || /(https?:\/\/|www\.)/i.test(t)) return 'נוסח עד 600 תווים, בלי קישורים (הקישור לקמפיין נכנס לבד במקום {קישור}).' }
  if (r.action === 'prepare_certificates') { const n = Number(ap.top ?? 10); if (!(n >= 1 && n <= 50)) return 'בין 1 ל-50 מצטיינים.' }
  return null
}

/** Placeholders the server fills in a message (campaign-level facts only; never a participant's name). */
export const PLACEHOLDERS = ['{קמפיין}', '{משתתפים}', '{דיווחים}', '{קבוצה_מובילה}', '{יעד}', '{ימים}'] as const
export { opsAcceptedFrom as opsAccepted } from './opsAccepted'
