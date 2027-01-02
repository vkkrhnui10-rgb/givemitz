/**
 * R52–R54 game modules in the UI domain (contract: backend/unified/docs/WS_SERVER_CONTRACTS.md).
 * Owner rule: a control opens only when the server reports its field. Every value here is optional on purpose:
 * undefined means "this server does not report it", and the UI then hides the control or shows "בקרוב".
 * Nothing here scores, grades or decides: points, multipliers and quiz grading are the server's.
 */
import type { Campaign, Task } from './app'
import { dayNumber, localDay } from '../lib/localDay'

/** Owner record `capabilities` (R54). raffles/wheel are always false (legal lock, P2302). */
export interface ModuleCaps { dailyChallenge: boolean; flashTasks: boolean; quiz: boolean; rewardShop: boolean; raffles: false; wheel: false; /** studio-editor history (R53 + GIVEMITZ_R28_STUDIO_HISTORY_ENABLED) */ studioHistory?: boolean }
export interface DailyChallengeDay { missionId: string; startsAt: string; endsAt: string }
/** Public `campaign.daily_challenge`: today's and the next campaign-local days. */
export interface DailyChallenge { multiplier: 2; days: DailyChallengeDay[] }

export interface CampaignModules {
  /** owner only: what this deployment can do (R54). Absent = every new module unavailable. */
  caps?: ModuleCaps
  /** owner only: `daily_challenge_enabled` */
  dailyChallengeOn?: boolean
  /** owner `reward_shop_enabled` or public `campaign.reward_shop` */
  rewardShop?: boolean
  /** public only: `campaign.daily_challenge` (null = off or no eligible task) */
  dailyChallenge?: DailyChallenge | null
}

/** The module fields of a campaign. Works before and after the integrator adds `modules` to Campaign. */
export const modulesOf = (c: Campaign | null | undefined): CampaignModules | undefined => (c as (Campaign & { modules?: CampaignModules }) | null | undefined)?.modules

/** Demo only (the local demo store, clearly labelled): every module except raffles/wheel can be tried. */
export const DEMO_CAPS: ModuleCaps = { dailyChallenge: true, flashTasks: true, quiz: true, rewardShop: false, raffles: false, wheel: false }

/** Capabilities to gate owner controls with. Demo campaigns use the demo set; live ones only what the server reported. */
export function capsOf(c: Campaign): ModuleCaps | undefined {
  return c.demo ? DEMO_CAPS : modulesOf(c)?.caps
}

/**
 * Today's daily challenge.
 * - live: the server's list; the entry whose [startsAt, endsAt) covers now (never a guessed rotation).
 * - demo: the same rule the server uses (special tasks, one per local day), computed here and labelled demo.
 */
export function todaysChallenge(c: Campaign, opts: { demoOn: boolean; now?: number }): { task: Task; endsAt?: string; multiplier: 2; demo: boolean } | null {
  const now = opts.now ?? Date.now()
  const open = (t: Task) => t.active && (!t.scheduledFrom || Date.parse(t.scheduledFrom) <= now) && (!t.availableUntil || Date.parse(t.availableUntil) > now)
  if (c.demo) {
    if (!opts.demoOn) return null
    const pool = c.tasks.filter((t) => t.special && open(t) && !t.quiz)
    if (!pool.length) return null
    const day = dayNumber(localDay(now))
    return { task: pool[((day % pool.length) + pool.length) % pool.length], multiplier: 2, demo: true }
  }
  const dc = modulesOf(c)?.dailyChallenge
  if (!dc) return null
  const day = dc.days.find((d) => Date.parse(d.startsAt) <= now && now < Date.parse(d.endsAt))
  const task = day && c.tasks.find((t) => t.id === day.missionId)
  return task && open(task) ? { task, endsAt: day!.endsAt, multiplier: 2, demo: false } : null
}

export type FlashState = { kind: 'none' } | { kind: 'soon'; startsAt: number } | { kind: 'open'; left: number; endsAt: number } | { kind: 'closed' }
/** Flash task window (R54): start = scheduledFrom, end = availableUntil. Only a task with availableUntil is a flash task. */
export function flashState(t: Task, now = Date.now()): FlashState {
  if (!t.availableUntil) return { kind: 'none' }
  const end = Date.parse(t.availableUntil)
  if (!Number.isFinite(end)) return { kind: 'none' }
  const start = t.scheduledFrom ? Date.parse(t.scheduledFrom) : NaN
  if (Number.isFinite(start) && now < start) return { kind: 'soon', startsAt: start }
  return now < end ? { kind: 'open', left: end - now, endsAt: end } : { kind: 'closed' }
}

/** mm:ss / h:mm:ss for a countdown (never negative). */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60
  const p = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`
}

/**
 * A name as a public board may show it. `hidden` → null (render no name at all). `initials` → initials only, even if
 * a longer name reached the client. `full` → the name as the snapshot carries it.
 */
export function boardName(name: string, privacy: Campaign['privacy']): string | null {
  const n = (name ?? '').trim()
  if (!n || privacy !== 'full' && privacy !== 'initials') return null
  if (privacy === 'initials') {
    const parts = n.split(/\s+/).filter(Boolean)
    // already initials (e.g. "י.כ." or "יוסף מ.") are kept short; anything longer is cut to first letters
    return parts.map((w) => [...w.replace(/[.'"׳״]/g, '')][0] ?? '').filter(Boolean).map((ch) => `${ch}.`).join(' ') || null
  }
  return n
}

/** The campaign's name privacy. Live always carries it (the server defaults to hidden); an older demo campaign may not. */
export const privacyOf = (c: Campaign): NonNullable<Campaign['privacy']> => c.privacy ?? (c.demo ? 'full' : 'hidden')

/** Quiz options a participant may see. The correct answer is never part of any client model. */
/** A riddle with no question written yet: there is nothing to answer, so nobody is asked to press "done" on it. */
export const noQuestion = (t: Task) => t.kind === 'quiz' && !t.quiz && t.marker !== 'teacher'
export const quizChoices = (t: Task): string[] => (t.quiz && Array.isArray(t.quizOptions) ? t.quizOptions.filter((o) => typeof o === 'string' && o.length > 0).slice(0, 6) : [])

/** A copy of the campaign with module fields patched (for local state after a confirmed server write). */
export function withModules(c: Campaign, patch: Partial<CampaignModules>): Campaign {
  return Object.assign({}, c, { modules: { ...modulesOf(c), ...patch } })
}

/** This person already did all this task allows for now: 'once' for good, 'today' until tomorrow (Israel day, as the server).
 *  A refused report leaves the button open; the server has the last word either way. */
export function taskDone(t: Pick<Task, 'id' | 'repeat' | 'dailyLimit'>, mine: { taskId: string; status: string; createdAt: number }[], now = Date.now()): 'once' | 'today' | null {
  if (t.repeat === 'unlimited') return null
  const did = mine.filter((r) => r.taskId === t.id && r.status !== 'rejected' && r.status !== 'failed')
  if (t.repeat === 'once') return did.length ? 'once' : null
  const day = localDay(now)
  return did.filter((r) => localDay(r.createdAt) === day).length >= (t.dailyLimit ?? 1) ? 'today' : null
}

/** What one report gives at this moment (display only): the day's challenge and a double hour count twice, together still twice. */
export function worthNow(c: Campaign, t: Task, now = Date.now()): number {
  const w = c.doubleHour, hour = !!w && now >= Date.parse(w.startsAt) && now < Date.parse(w.endsAt)
  return t.points * (hour || todaysChallenge(c, { demoOn: false, now })?.task.id === t.id ? 2 : 1)
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** Is it now inside the task's report hours? A task without hours is always open. */
export function inHours(t: Pick<Task, 'hours'>, now = Date.now()): boolean {
  if (!t.hours) return true
  const at = clock.format(now), { from, to } = t.hours
  return from <= to ? at >= from && at < to : at >= from || at < to
}
