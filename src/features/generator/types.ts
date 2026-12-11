/**
 * Smart campaign generator: the structured draft ("blueprint"). It is campaign DATA, not advice text:
 * every field maps either to the normal wizard/create path (CampaignInput) or to a server-stored plan section (R57).
 * Points here are configuration for the ONE scoring engine on the server; nothing in this folder scores anything.
 */
import type { ApprovalMode, Color, Competition, Level, OrgKind, TaskKind, TemplateId } from '../../domain/app'
import type { FlyerType } from '../../domain/studio'

export type Occasion =
  | 'none' | 'hanukkah' | 'purim' | 'pesach' | 'omer' | 'lag-baomer' | 'shavuot' | 'tishrei' | 'elul' | 'tu-bishvat'
  | 'summer' | 'school-year' | 'memorial' | 'sick' | 'emergency' | 'good-deeds-day'
export type Audience = 'kids' | 'youth' | 'teens' | 'adults' | 'family' | 'mixed'
export type Topic = 'torah' | 'prayer' | 'good-deeds' | 'tehillim' | 'reading' | 'volunteering' | 'chesed' | 'shmirat-halashon' | 'kibud-horim' | 'holiday' | /* ws-schools */ 'remote-learning'

export interface BlueprintTask {
  /** stable key inside the draft (t1, t2…), used by follow-up edits and the apply step */
  key: string
  kind: TaskKind
  title: string
  description?: string
  points: number
  repeat: 'once' | 'daily' | 'unlimited'
  dailyLimit?: number
  approval: ApprovalMode
  special?: boolean
  topic?: Topic
  /** scheduled task: opens on this day of the campaign (0 = first day) */
  dayOffset?: number
  /** flash task (R54): open on `dayOffset` from `startHour` local time for `hours` */
  flash?: { startHour: number; hours: number }
  /** quiz (R54): the answer key is saved by the owner-only quiz API, never shown to participants */
  quiz?: { question: string; options: string[]; correct: string }
}

/** Surprise boxes: STRUCTURE only. Worker A owns the capability; this maps boxes to levels and is applied later. */
export interface BoxPlan {
  schema: 1
  /** ws-glue: true once real boxes were created from this plan (R56 owner API or the demo store), with their ids */
  applied: boolean
  boxIds?: string[]
  unlockBy: 'level'
  /** fixed content chosen by the manager. Never random, never bought (no chance mechanics with minors). */
  items: { level: number; levelName: string; title: string; reveal: 'message' | 'badge' | 'bonus-task'; content: string }[]
}

export interface DayPlan { day: number; challenge: string; surprise?: string; flash?: string; doubleHour?: string }
export interface MessagePack { opening: string; reminder: string; closing: string; daily: { day: number; text: string }[] }
export interface FlyerBrief { kind: 'opening' | 'mid' | 'closing'; type: FlyerType; day: number; headline: string; sub: string; badge: string; palette: Palette; mood: 'festive' | 'calm' | 'warm' | 'energetic' }
export interface Palette { bg: string; accent: string; ink: string }
export interface Certificate { title: string; body: string; groupTitle: string; groupBody: string; signature: string }

export interface Blueprint {
  schema: 1
  source: 'rules' | 'template' | 'ai' | 'clone'
  templateId?: string
  name: string
  description: string
  occasion: Occasion
  audience: Audience
  orgKind: OrgKind
  theme: TemplateId
  palette: Palette
  competition: Competition
  /** singular word for a group: שבט / כיתה / קבוצה … */
  groupWord: string
  groups: { name: string; color: Color }[]
  goal: { label: string; target: number } | null
  personalGoal: boolean
  /** desired length in days (a free draft runs at most 3 days; longer needs the normal paid flow) */
  days: number
  /** YYYY-MM-DD, local. Not stored in templates. */
  startDate?: string
  tasks: BlueprintTask[]
  reporting: { approval: 'auto' | 'manual' | 'mixed'; note: string }
  levels: Level[]
  boxes: BoxPlan | null
  daily: DayPlan[]
  /** planned double hours (R33/R49), as day offset + local start hour; 1 hour each */
  doubleHours: { day: number; hour: number }[]
  prizes: { title: string; desc: string }[]
  rules: string
  messages: MessagePack
  flyers: FlyerBrief[]
  certificate: Certificate
  /** honest notes for the manager (limits, what needs their action) */
  notes: string[]
  modules: { dailyChallenge: boolean }
}

/** What the analyzer understood from the free text (shown to the manager as "מה הבנו"). */
export interface Intent {
  prompt: string
  occasion: Occasion
  audience: Audience | null
  orgKind: OrgKind | null
  topics: Topic[]
  groupWord: string | null
  groupCount: number | null
  groupNames: string[]
  competition: Competition | null
  days: number | null
  startDate: string | null
  features: { levels: number | null; boxes: 'none' | 'every' | 'every-2' | 'some' | null; dailyTasks: boolean; dailySurprise: boolean; prize: string | null; flyers: boolean; quiz: boolean; flash: boolean; doubleHour: boolean; messagesDaily: boolean; certificate: boolean; personalGoal: boolean | null }
  approval: 'auto' | 'manual' | null
  goalTarget: number | null
  name: string | null
  memorialName: string | null
  /** parts of the text we recognised, for the "what we understood" chips */
  understood: string[]
}

export interface Question { id: 'audience' | 'days' | 'competition' | 'start'; text: string; options: { label: string; value: string }[]; defaultValue: string }

export interface GenResult {
  blueprint: Blueprint
  intent: Intent
  questions: Question[]
  /** human summary of what changed (follow-up edits) */
  changes: string[]
  /** follow-up text we could not map to an edit */
  unknown?: boolean
}
