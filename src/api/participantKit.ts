/**
 * ws-participant: participant-area and advanced-task API (R59) + private photo review/policy (R3/R59).
 * - Mission rules: multi-step tasks, tasks unlocked by other tasks, group tasks and campaign-wide shared challenges.
 *   The server (R59) enforces every rule inside the one report path; the client only shows the state it reads.
 * - Standing: level/streak/private place from the server (live: participant-achievements / participant-private-rank).
 * - Photo proof review (owner/guide of that group) and the campaign's deletion choice. Never public.
 * Demo campaigns use the local demo store (src/api/demoParticipantKit.ts), clearly labelled; live campaigns use the
 * live adapter's implementation once the deployment accepted it, otherwise null (controls stay hidden).
 */
import type { Campaign } from '../domain/app'
import { api } from './index'
import { demoParticipantKit } from './demoParticipantKit'

export type RuleKind = 'solo' | 'group' | 'shared'
export interface RuleInput { kind: RuleKind; steps: number; target: number | null; requires: string[] }
export interface MissionRule extends RuleInput { taskId: string; version: number }
export interface OwnerMissionRule extends MissionRule { /** shared: campaign total; group: null (see groups) */ done: number | null; groups: { groupId: string; done: number }[] }
export interface MissionProgress extends RuleInput {
  taskId: string
  /** own approved reports of this task (pending never counts) */
  done: number
  pending: number
  unlocked: boolean
  complete: boolean
  /** group task: the participant's group approved total */
  groupDone: number | null
  /** shared challenge: campaign approved total */
  sharedDone: number | null
}
export interface Standing {
  /** server-approved points (never computed from local reports in live) */
  points: number | null
  /** consecutive active days, when the campaign shows streaks */
  streak: number | null
  /** private place among participants (only to this participant), when the campaign shows it */
  place: { rank: number; of: number; tied: number } | null
}
export interface ProofPolicy { deleteOnReject: boolean; version: number; retentionDays: number }

export interface ParticipantKitApi {
  mode: 'demo' | 'live'
  /** owner: all rules with progress (and the photo retention days) */
  rulesRead(campaignId: string): Promise<{ rules: OwnerMissionRule[]; retentionDays: number }>
  /** owner: set (or clear, with a plain rule) one task's rules. `version` is the rule version read (0 = none). Returns null when cleared. */
  rulesSave(campaignId: string, taskId: string, rule: RuleInput, version: number): Promise<MissionRule | null>
  /** participant: own progress on every task that has rules */
  rulesMine(campaignId: string, profileId: string): Promise<{ groupId: string | null; rules: MissionProgress[] }>
  standing(campaignId: string, profileId: string): Promise<Standing>
  /** owner/guide: a private photo of one report. The caller revokes the object URL when done. */
  proofView?(campaignId: string, reportId: string): Promise<Blob>
  proofPolicy?(campaignId: string): Promise<ProofPolicy>
  proofSetPolicy?(campaignId: string, deleteOnReject: boolean, version: number): Promise<ProofPolicy>
}

/** Days a photo is kept after the campaign ends (server constant gm_r59_proof_policy; shown to participants). */
export const PROOF_RETENTION_DAYS = 30

/** The kit for a campaign: demo store for demo campaigns, the live one once wired and accepted, else null. */
export function participantKitFor(c: Pick<Campaign, 'demo'> | null | undefined): ParticipantKitApi | null {
  if (!c) return null
  if (c.demo) return demoParticipantKit
  return (api as typeof api & { participantKit?: ParticipantKitApi }).participantKit ?? null
}

export const PLAIN_RULE: RuleInput = { kind: 'solo', steps: 1, target: null, requires: [] }
export const isPlain = (r: RuleInput) => r.kind === 'solo' && r.steps === 1 && r.requires.length === 0

/** Same limits the server checks (R59). Returns Hebrew text or null. */
export function ruleInputError(r: RuleInput, o: { taskId: string; repeatOnce: boolean; quiz: boolean; groups: number; taskIds: string[] }): string | null {
  if (!['solo', 'group', 'shared'].includes(r.kind)) return 'סוג משימה לא מוכר.'
  if (!Number.isSafeInteger(r.steps) || r.steps < 1 || r.steps > 10) return 'אפשר בין 1 ל-10 שלבים.'
  if (r.kind !== 'solo' && r.steps !== 1) return 'משימה קבוצתית או משותפת היא בלי שלבים.'
  if (r.kind === 'solo' && r.target !== null) return 'יעד מספרי שייך רק למשימה קבוצתית או משותפת.'
  if (r.kind !== 'solo' && (r.target === null || !Number.isSafeInteger(r.target) || r.target < 1 || r.target > (r.kind === 'group' ? 100000 : 1000000))) return 'הגדירו יעד (מספר דיווחים מאושרים).'
  if (r.kind === 'group' && o.groups === 0) return 'אין קבוצות בקמפיין, ולכן אי אפשר משימה קבוצתית.'
  if (r.requires.length > 3) return 'אפשר עד 3 משימות שצריך לסיים קודם.'
  if (new Set(r.requires).size !== r.requires.length || r.requires.includes(o.taskId) || r.requires.some((id) => !o.taskIds.includes(id))) return 'בחירת המשימות הקודמות לא תקינה.'
  if (o.quiz && (r.kind !== 'solo' || r.steps > 1)) return 'חידון הוא תשובה אחת: בלי שלבים ובלי יעד משותף.'
  if (r.steps > 1 && o.repeatOnce) return 'משימה עם שלבים צריכה לאפשר יותר מדיווח אחד.'
  return null
}

/** Hebrew explanation of why a task cannot be reported right now, or null. Uses the server's state only. */
export function lockText(p: MissionProgress | undefined, titleOf: (id: string) => string): string | null {
  if (!p) return null
  if (!p.unlocked) {
    if (p.kind === 'group' && p.groupDone === null) return 'משימה קבוצתית: צריך להיות בקבוצה.'
    const names = p.requires.map(titleOf).filter(Boolean)
    return names.length ? `ייפתח אחרי ש"${names.join('", "')}" תאושר` : 'עוד לא נפתחה'
  }
  if (p.complete) return p.kind === 'group' ? 'הקבוצה שלך השלימה את המשימה!' : p.kind === 'shared' ? 'כל הקמפיין השלים את האתגר!' : p.steps > 1 ? 'השלמת את כל השלבים!' : 'השלמת את המשימה!'
  if (p.kind === 'solo' && p.steps > 1 && p.done + p.pending >= p.steps) return 'כל השלבים נשלחו. מחכים לאישור.'
  return null
}

/** "2 מתוך 5" style progress of a task with rules (approved only). */
export function progressOf(p: MissionProgress): { value: number; max: number; label: string } | null {
  if (p.kind === 'group' && p.target) return { value: Math.min(p.groupDone ?? 0, p.target), max: p.target, label: 'הקבוצה שלך' }
  if (p.kind === 'shared' && p.target) return { value: Math.min(p.sharedDone ?? 0, p.target), max: p.target, label: 'כל הקמפיין יחד' }
  if (p.steps > 1) return { value: Math.min(p.done, p.steps), max: p.steps, label: 'שלבים' }
  return null
}
