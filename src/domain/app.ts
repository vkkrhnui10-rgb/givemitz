import type { CampaignModules } from './modules'
/**
 * App data model (wizard, public campaign page, participant, dashboard).
 * Shapes are server-shaped: anything authoritative (approved points, entitlement,
 * permissions, draw results) is READ from the API, never computed in the UI.
 */

export type OrgKind = 'youth' | 'school' | 'nonprofit' | 'community' | 'family' | 'other'
export type TemplateId = 'branch' | 'happy' | 'luxury' | 'night' | 'garden' | 'goodday' | 'blank'
export type TaskKind = 'tehillim' | 'torah' | 'good-deed' | 'volunteer' | 'quiz' | 'group' | 'event' | 'custom'
export type Competition = 'none' | 'group' | 'personal' | 'both'
export type PlanId = 'free' | 'regular' | 'extended' | 'org'
export type CampaignState = 'draft' | 'ready' | 'active' | 'results' | 'cancelled'
export type ApprovalMode = 'auto' | 'manual'
export type Color = 'spark' | 'sky' | 'coral' | 'sun'

/** Local life-cycle of a report on this device. Only `approved` counts as points. */
export type ReportStatus = 'queued' | 'sending' | 'pending' | 'approved' | 'rejected' | 'failed'

export interface Group { id: string; name: string; color: Color }

export interface Task {
  id: string
  kind: TaskKind
  title: string
  description?: string
  points: number
  repeat: 'once' | 'daily' | 'unlimited'
  /** the teacher marks it; a participant sees that and cannot report it (from the public data, R125) */
  marker?: 'teacher'
  /** reported only between these hours, Israel time ("08:00", "14:30") */
  hours?: { from: string; to: string }
  dailyLimit?: number
  approval: ApprovalMode
  scheduledFrom?: string
  active: boolean
  special?: boolean
  /** Raffle tickets an approved report of this task gives (0 to 20). Set by the campaign manager. Absent = the server does not report it. */
  tickets?: number
  /** R52: only the proof TYPE the task requires (never any proof detail). Absent = server does not report it. */
  proof?: 'none' | 'optional' | 'required'
  /** R54 flash task: reports close at this time (scheduledFrom is the start). */
  availableUntil?: string
  /** R54 quiz: answers are graded on the server; options come from field_schema 'answer'. */
  quiz?: boolean
  quizOptions?: string[]
}

export interface Entitlement {
  plan: PlanId
  maxParticipants: number
  /** hours of activity included */
  hours: number
  activatedAt?: string
  /** when the campaign ends */
  expiresAt?: string
  /** the last moment of the package (free: 72 hours, paid: 30 days per period). The campaign may end earlier and be continued until then. */
  deadlineAt?: string
  /** an approved raffle fixed the campaign's dates: nobody can move the end */
  datesFixed?: boolean
  /**
   * A verified purchase that is waiting to be activated (owner's rule, R69: whenever the organiser chooses, with no last
   * day; the paid 30 days count from activation). Read from the server.
   */
  paidPending?: { orderId: string; plan: PlanId; activateBy: string }
}

export interface Campaign {
  id: string
  slug: string
  name: string
  orgKind: OrgKind
  template: TemplateId
  description: string
  taskKinds: TaskKind[]
  tasks: Task[]
  goal?: { label: string; target: number; /** optional stretch goal past 100% */ bonus?: number }
  groups: Group[]
  competition: Competition
  startsAt: string
  durationHours: number
  state: CampaignState
  entitlement: Entitlement
  announcement?: string
  /** how names appear on public boards */
  privacy?: 'full' | 'initials' | 'hidden'
  coverUrl?: string
  logoUrl?: string
  /** owner-defined ranks for personal progress (default ranks when absent; live backend support pending) */
  levels?: Level[]
  /** owner opted in to appear in Google search (default off; live backend support pending, see docs/R44) */
  searchable?: boolean
  /** What Google shows, when the owner wants it different from the campaign name and description (empty = built automatically). */
  seoTitle?: string
  seoDescription?: string
  /** "שעת כפל": the open or next double-hour window from the public snapshot (R49). Reports SENT inside it count x2 once approved. */
  doubleHour?: { startsAt: string; endsAt: string } | null
  /** R113: whether this campaign has any live quiz (absent on an older server) */
  hasQuiz?: boolean
  /** organizer lets participants set a private personal goal (default on). undefined on live = the server has no switch yet (R48), so the switch stays locked */
  personalGoal?: boolean
  rules?: string
  /** what the winners get; shown on the public page when the 'prizes' feature is on */
  prizes?: { title: string; desc: string }[]
  createdAt: string
  /** true when this object came from the demo adapter, not a real backend */
  demo: true | false
  /** live only: server config revision for optimistic updates (never edited by the UI) */
  serverVersion?: number
  /** live only: current run id (needed to join) */
  runId?: string
  /** live only: the projection this object came from. 'public' never carries private fields. */
  source?: 'owner' | 'public'
  /** R54 modules (capabilities, daily challenge, reward shop). Absent = the server reports none: controls stay hidden / "בקרוב". */
  modules?: CampaignModules
}

export interface Profile { id: string; name: string; groupId?: string; color: Color; restoreCode: string }

export interface Report {
  id: string
  campaignId: string
  taskId: string
  profileId: string
  profileName: string
  groupId?: string
  createdAt: number
  status: ReportStatus
  /** points the task is worth; counted only once status === 'approved' */
  points: number
  /** live: mission title as the server stored it (queues/history) */
  taskTitle?: string
  reason?: string
  /** ws-participant: the report carries a private photo (owner/guide queue only; never public) */
  hasProof?: boolean
}

/** Periodic public snapshot (CDN). Feed items are real events with their real time. */
export interface Snapshot {
  campaignId: string
  generatedAt: number
  participants: number
  approvedPoints: number
  approvedReports: number
  /** members: how many people are in the group now (live) */
  groups: { id: string; points: number; members?: number }[]
  people: { name: string; groupId?: string; points: number }[]
  feed: { id: string; name: string; groupId?: string; task: string; points: number; at: number; /** raffle tickets this report gives (demo: the task's setting, default 1) */ tickets?: number }[]
  /** progress toward the goal in the goal's own unit (server-computed). Falls back to approvedReports. */
  goalValue?: number
  demo: boolean
}

/** A school's imported classes stand next to the ones the wizard suggested. A class nobody is in does not belong on a board once
 *  at least two real ones are there (the join form still offers it). Other kinds of campaign keep every group: a tribe at 0 is an invitation. */
export function emptyClasses(c: Pick<Campaign, 'orgKind'>, s: Pick<Snapshot, 'groups'>): Set<string> {
  if (c.orgKind !== 'school' || s.groups.filter((g) => (g.members ?? 0) > 0).length < 2) return new Set()
  return new Set(s.groups.filter((g) => g.members === 0 && g.points === 0).map((g) => g.id))
}

export type FeatureId =
  | 'avatars' | 'daily-challenge' | 'surprise-button' | 'bonus' | 'flash' | 'quiz' | 'achievements' | 'milestones'
  | 'prizes' | 'raffle-tickets' | 'wheel' | 'draw' | 'hall-of-fame' | 'group-alerts' | 'announcements' | 'goals'
  | 'streak' // ws-participant: server module `streaks`

export interface FeatureState { id: FeatureId; enabled: boolean; /** set by the server only */ legalApproved?: boolean; /** live: false when the server has no module for it yet (shown as 'coming soon', never toggled) */ available?: boolean }

export const ORG_LABEL: Record<OrgKind, string> = { youth: 'תנועת נוער', school: 'בית ספר', nonprofit: 'עמותה', community: 'קהילה', family: 'משפחה וחברים', other: 'אחר' }
export const TASK_LABEL: Record<TaskKind, string> = { tehillim: 'אמירת תהילים', torah: 'לימוד תורה', 'good-deed': 'מעשים טובים', volunteer: 'התנדבות', quiz: 'חידונים ושאלונים', group: 'משימות קבוצתיות', event: 'השתתפות באירועים', custom: 'משימה משלכם' }
export const TEMPLATE_LABEL: Record<TemplateId, string> = { branch: 'סניף', happy: 'שמח', luxury: 'יוקרתי', night: 'לילה', garden: 'טבע', goodday: 'יום המעשים הטובים', blank: 'נקי' }
export const TEMPLATES: TemplateId[] = ['branch', 'happy', 'night', 'luxury', 'garden', 'goodday', 'blank']
export const STATE_LABEL: Record<CampaignState, string> = { draft: 'טיוטה', ready: 'מוכן להפעלה', active: 'פעיל', results: 'תצוגת תוצאות', cancelled: 'בוטל' }
export const COLORS: Color[] = ['spark', 'sky', 'coral', 'sun']

export interface Level { at: number; name: string; icon: string }
export const DEFAULT_LEVELS: Level[] = [
  { at: 0, name: 'מתחיל', icon: '🌱' },
  { at: 50, name: 'מתמיד', icon: '⭐' },
  { at: 150, name: 'מוביל', icon: '🔥' },
  { at: 300, name: 'אלוף', icon: '🏆' },
  { at: 600, name: 'אגדה', icon: '👑' },
]
/** What campaigns opened before 2.1.2027 were given by default. A campaign nobody changed follows the new names; points stay the same. */
const OLD_NAMES = 'מתחיל,ארד,כסף,זהב,יהלום'
export const LEVELS_MAX = 8
/** Always returns a usable ladder: 2 to 8 ranks, sorted, strictly increasing, starting at 0, trimmed names. Falls back to the defaults. */
/** Trim, drop markup/control characters (the server refuses them) and cut by code points, never inside an emoji. */
const clipChars = (v: unknown, n: number) => [...String(v ?? '').replace(/[<>\u0000-\u001f\u007f]/g, '').trim()].slice(0, n).join('').trim()

export function normalizeLevels(input?: Level[] | null): Level[] {
  if (!Array.isArray(input) || input.length < 2) return DEFAULT_LEVELS
  const rows = input.slice(0, LEVELS_MAX).map((l) => ({ at: Math.max(0, Math.min(1_000_000, Math.round(Number(l.at) || 0))), name: clipChars(l.name, 16), icon: clipChars(l.icon, 4) }))
    .filter((l) => l.name).sort((a, b) => a.at - b.at)
  const out: Level[] = []
  for (const l of rows) if (!out.length || l.at > out[out.length - 1].at) out.push(l)
  if (out.length < 2) return DEFAULT_LEVELS
  if (out.map((l) => l.name).join() === OLD_NAMES) return out.map((l, i) => ({ ...DEFAULT_LEVELS[i], at: i ? l.at : 0 }))
  out[0] = { ...out[0], at: 0 }
  return out
}
