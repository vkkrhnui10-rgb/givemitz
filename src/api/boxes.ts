/**
 * Surprise boxes API (R56; ws-boxes). Server: candidates/r56_surprise_boxes_candidate.sql, routes in
 * campaign-api/_shared/surprise-boxes.mjs. Implemented by src/api/live/boxes.ts (live) and src/api/demoBoxes.ts (demo, local).
 *
 * Rules the UI relies on (the server enforces them): boxes are earned or granted, never sold; rewards are fixed when the box
 * is granted (no random choice: legally locked); points go through the one scoring engine; a sealed box carries no content;
 * opening is idempotent per request id; codes are shown only to their participant after opening.
 */
import { count } from '../lib/count'
import type { Campaign } from '../domain/app'
import { liveAccepted } from '../config/accepted'
import { api } from './index'
import { lazyApi } from './lazyApi' // ws-infra: the demo store loads on first use, not with the entry chunk
import { UnavailableError } from './contracts'

export type BoxDesign = 'gift' | 'treasure' | 'gold' | 'parcel' | 'trophy' | 'hanukkah' | 'festive' | 'brand'
export const BOX_DESIGNS: BoxDesign[] = ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand']
export const DESIGN_LABEL: Record<BoxDesign, string> = { gift: 'מתנה עם סרט', treasure: 'תיבת אוצר', gold: 'קופסת זהב', parcel: 'חבילה עטופה', trophy: 'כיפת שיא', hanukkah: 'סביבון חנוכה', festive: 'תוף חגיגי', brand: 'מגירת הקמפיין' }

export type BoxReward =
  | { kind: 'points'; amount: number }
  | { kind: 'prize'; name: string }
  | { kind: 'code'; label: string }
  | { kind: 'text'; text: string }
  | { kind: 'greeting'; text: string }
  | { kind: 'badge'; name: string; icon: string }
  | { kind: 'content'; title: string; body: string }
  | { kind: 'unlock_mission'; missionId: string }
  | { kind: 'ticket'; label: string }
export type RewardKind = BoxReward['kind']
export const REWARD_LABEL: Record<RewardKind, string> = { points: 'נקודות למשתתף', prize: 'פרס פיזי', code: 'קוד מימוש', text: 'טקסט הפתעה', greeting: 'ברכה אישית', badge: 'תג מיוחד', content: 'תוכן שנפתח', unlock_mission: 'משימת בונוס', ticket: 'כרטיס הגרלה' }

export type TriggerKind = 'manual' | 'level' | 'points' | 'approved_reports' | 'special_mission' | 'missions_completed' | 'personal_goal' | 'group_goal' | 'streak' | 'campaign_points'
export interface BoxTrigger { kind: TriggerKind; value?: number; missionId?: string }
export const TRIGGER_LABEL: Record<TriggerKind, string> = {
  manual: 'רק כשמעניקים ידנית', level: 'הגעה לדרגה', points: 'סף נקודות', approved_reports: 'מספר דיווחים מאושרים', special_mission: 'השלמת משימה מסוימת',
  missions_completed: 'מספר משימות שונות', personal_goal: 'עמידה ביעד האישי', group_goal: 'הקבוצה הגיעה לנקודות', streak: 'רצף ימים פעילים', campaign_points: 'אבן דרך של כל הקמפיין',
}
/** Value limits per trigger (same as the server). */
export const TRIGGER_RANGE: Partial<Record<TriggerKind, [number, number]>> = { level: [1, 7], points: [1, 1e9], approved_reports: [1, 1e5], missions_completed: [1, 1000], group_goal: [1, 1e9], streak: [2, 60], campaign_points: [1, 1e9] }

/** 'all': every reward is given. 'draw': ONE reward is drawn on the server when the box is granted, by `weights` (whole percents, sum 100, same order as `rewards`). */
export type BoxMode = 'all' | 'draw'
export interface BoxInput { design: BoxDesign; title: string; teaser: string; rewards: BoxReward[]; mode?: BoxMode; weights?: number[]; trigger: BoxTrigger; prizeStock: number | null; maxGrants: number | null; active: boolean }
export interface BoxDef extends BoxInput { id: string; version: number; prizeReserved: number; grantedCount: number; openedCount: number; codesTotal: number; codesLeft: number }
export interface OwnerBoxes { role: string; canManage: boolean; editable: boolean; boxes: BoxDef[]; hiddenMissions: string[]; levels: number[]; demo: boolean }
export interface BoxGrantRow { grantId: string; boxId: string; title: string; design: BoxDesign; profileId: string; alias: string; groupId: string | null; source: 'auto' | 'manual'; state: 'sealed' | 'opened'; grantedAt: string; openedAt: string | null; points: number; prizeName: string | null; prizeState: 'PENDING' | 'REDEEMED' | 'CANCELLED' | null }
export interface BoxEvent { id: string; action: string; subjectId: string | null; actor: 'owner' | 'staff' | 'system'; metadata: Record<string, unknown>; at: string }

export type RevealItem =
  | { kind: 'points'; amount: number }
  | { kind: 'prize'; name: string }
  | { kind: 'code'; label: string; code: string }
  | { kind: 'text' | 'greeting'; text: string }
  | { kind: 'badge'; name: string; icon: string }
  | { kind: 'content'; title: string; body: string }
  | { kind: 'unlock_mission'; missionId: string; title: string }
  | { kind: 'ticket'; label: string; number: number }
export interface MyBox { grantId: string; design: BoxDesign; title: string; teaser: string; state: 'sealed' | 'opened'; grantedAt: string; openedAt: string | null; content: RevealItem[] | null; prizeState: BoxGrantRow['prizeState'] }
export interface UnlockedMission { id: string; title: string; description: string; points: number }
export interface MyBoxes { boxes: MyBox[]; ownPoints: number; next: { design: BoxDesign; title: string; teaser: string; kind: 'level' | 'points'; at: number; level: number | null }[]; missions: UnlockedMission[]; streak: { current: number; best: number }; demo: boolean }
export interface OpenResult { grantId: string; design: BoxDesign; title: string; content: RevealItem[]; prizeState: BoxGrantRow['prizeState']; replayed: boolean }

/** R71 daily catch: one button or flying fruit a day, at a server-chosen minute inside the owner's window; the first to claim wins the chosen box. */
export type CatchKind = 'button' | 'fruit'
export interface CatchConfig { configured: boolean; enabled: boolean; kind: CatchKind; startHour: number; endHour: number; boxId: string | null; todayWinner: string | null }
export type CatchPhase = 'off' | 'before' | 'waiting' | 'live' | 'missed' | 'taken'
export interface CatchState { phase: CatchPhase; kind: CatchKind; startHour: number; endHour: number; winner?: string; youWon?: boolean }
export const CATCH_DEFAULT: CatchConfig = { configured: false, enabled: false, kind: 'button', startHour: 9, endHour: 18, boxId: null, todayWinner: null }
export function catchConfigError(c: Pick<CatchConfig, 'enabled' | 'startHour' | 'endHour' | 'boxId'>): string | null {
  if (!Number.isInteger(c.startHour) || !Number.isInteger(c.endHour) || c.startHour < 0 || c.startHour > 23 || c.endHour < 1 || c.endHour > 24) return 'שעות: התחלה 0 עד 23, סיום 1 עד 24.'
  if (c.endHour <= c.startHour) return 'שעת הסיום חייבת להיות אחרי שעת ההתחלה.'
  if (c.enabled && !c.boxId) return 'בחרו איזו קופסה הזוכה מקבל.'
  return null
}
/** Same rule as the server (demo store only): the appearance minute is stable for the day. */
export function demoCatchOpensAt(campaignId: string, day: string, startHour: number, endHour: number): number {
  let h = 71
  for (const ch of campaignId + day) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0
  const w = (endHour - startHour) * 60
  return startHour * 60 + (h % Math.max(w - 1, 1))
}

export interface BoxesApi {
  mode: 'demo' | 'live'
  /** owner/staff: boxes of a campaign (staff see reward kinds only and cannot manage) */
  list(campaignId: string): Promise<OwnerBoxes>
  /** owner: create (no `existing`) or update a box (optimistic version) */
  save(campaignId: string, input: BoxInput, existing?: { id: string; version: number }): Promise<BoxDef>
  /** owner: add redemption codes (each handed out once) */
  addCodes(campaignId: string, boxId: string, codes: string[]): Promise<{ added: number; total: number; left: number }>
  /** owner or reviewing staff (their group): give a box to a participant. Idempotent per pending request. */
  grant(campaignId: string, boxId: string, profileId: string): Promise<{ grantId: string; replayed: boolean; points: number }>
  grants(campaignId: string, filter: 'all' | 'pending', cursor?: { before: string; beforeId: string } | null): Promise<{ grants: BoxGrantRow[]; next: { before: string; beforeId: string } | null }>
  redeem(campaignId: string, grantId: string, state: 'REDEEMED' | 'CANCELLED'): Promise<{ prizeState: 'REDEEMED' | 'CANCELLED'; changed: boolean }>
  history(campaignId: string): Promise<BoxEvent[]>
  setHidden(campaignId: string, missionId: string, hidden: boolean): Promise<{ hidden: boolean; changed: boolean }>
  /** participant: this profile's boxes (sealed ones carry no content) */
  mine(campaignId: string, profileId: string): Promise<MyBoxes>
  /** participant: open (idempotent; a retry after an unknown outcome reuses the same request id) */
  open(campaignId: string, profileId: string, grantId: string): Promise<OpenResult>
  /** owner: daily catch settings (R71). */
  catchGet(campaignId: string): Promise<CatchConfig>
  catchSave(campaignId: string, c: Pick<CatchConfig, 'enabled' | 'kind' | 'startHour' | 'endHour' | 'boxId'>): Promise<CatchConfig>
  /** participant: the phase of today's catch (never the exact minute before it arrives) and, after a win, the winner's alias. */
  catchState(campaignId: string, profileId: string): Promise<CatchState>
  /** participant: claim it. The server decides who was first; `won` is true only for that one claim. */
  catchClaim(campaignId: string, profileId: string): Promise<{ won: boolean; phase: CatchPhase }>
}

/** Live boxes need the server (R56 + campaign-api routes) AND this build's acceptance token `surprise-boxes`. */
export const liveBoxesAccepted = () => liveAccepted('surpriseBoxes')

/** The boxes API for this campaign: demo store for demo campaigns, the live adapter's when accepted, else null. */
export function boxesFor(c: Pick<Campaign, 'demo'> | null | undefined): BoxesApi | null {
  if (!c) return null
  if (c.demo) return demoBoxesLazy
  if (!liveBoxesAccepted()) return null
  return (api as typeof api & { boxes?: BoxesApi }).boxes ?? null
}

const demoBoxesLazy: BoxesApi = lazyApi<BoxesApi>(() => import('./demoBoxes').then((m) => m.demoBoxes),
  ['list', 'save', 'addCodes', 'grant', 'grants', 'redeem', 'history', 'setHidden', 'mine', 'open', 'catchGet', 'catchSave', 'catchState', 'catchClaim'], { mode: 'demo' })

/** Routed (live build) entry: waits for the lazily loaded live adapter. */
export function routedBoxes(ready: Promise<{ boxes?: BoxesApi }>): BoxesApi {
  const b = async () => { const x = (await ready).boxes; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  return {
    mode: 'live',
    list: async (c) => (await b()).list(c),
    save: async (c, i, e) => (await b()).save(c, i, e),
    addCodes: async (c, x, k) => (await b()).addCodes(c, x, k),
    grant: async (c, x, p) => (await b()).grant(c, x, p),
    grants: async (c, f, k) => (await b()).grants(c, f, k),
    redeem: async (c, g, s) => (await b()).redeem(c, g, s),
    history: async (c) => (await b()).history(c),
    setHidden: async (c, m, h) => (await b()).setHidden(c, m, h),
    mine: async (c, p) => (await b()).mine(c, p),
    open: async (c, p, g) => (await b()).open(c, p, g),
    catchGet: async (c) => (await b()).catchGet(c),
    catchSave: async (c, x) => (await b()).catchSave(c, x),
    catchState: async (c, p) => (await b()).catchState(c, p),
    catchClaim: async (c, p) => (await b()).catchClaim(c, p),
  }
}

const unsafe = (s: string, multi = false) => (multi ? /[<>]|[\u0000-\u0009\u000b-\u001f\u007f]/ : /[<>\u0000-\u001f\u007f]/).test(s)
/** Owner form rules (same limits as the server). Returns a Hebrew message, or null when valid. */
export function boxInputError(x: BoxInput): string | null {
  const t = x.title.trim()
  if (!t || t.length > 40 || unsafe(t)) return 'שם הקופסה: 1 עד 40 תווים, בלי < או >.'
  if (x.teaser.trim().length > 120 || unsafe(x.teaser)) return 'הטקסט שלפני הפתיחה: עד 120 תווים.'
  if (!x.rewards.length) return 'הוסיפו לפחות פרס אחד לקופסה.'
  if (x.rewards.length > 8) return 'עד 8 פרסים בקופסה.'
  const draw = x.mode === 'draw'
  if (!draw && new Set(x.rewards.map((r) => r.kind)).size !== x.rewards.length) return 'כל סוג פרס יכול להופיע פעם אחת בקופסה.'
  if (draw) {
    if (x.rewards.length < 2) return 'בהגרלה צריך לפחות שני פרסים.'
    const w = x.weights ?? []
    if (w.length !== x.rewards.length || !w.every((v) => Number.isInteger(v) && v >= 1 && v <= 99)) return 'אחוז לכל פרס: מספר שלם בין 1 ל-99.'
    if (w.reduce((a, b) => a + b, 0) !== 100) return `סכום האחוזים חייב להיות 100 (עכשיו ${w.reduce((a, b) => a + b, 0)}).`
  }
  for (const r of x.rewards) {
    if (r.kind === 'points' && !(Number.isInteger(r.amount) && r.amount >= 1 && r.amount <= 5000)) return 'נקודות בקופסה: בין 1 ל-5,000.'
    if (r.kind === 'prize' && (!r.name.trim() || r.name.trim().length > 60 || unsafe(r.name))) return 'שם הפרס: 1 עד 60 תווים.'
    if (r.kind === 'code' && (!r.label.trim() || r.label.trim().length > 40 || unsafe(r.label))) return 'כותרת הקוד: 1 עד 40 תווים.'
    if ((r.kind === 'text' || r.kind === 'greeting') && (!r.text.trim() || r.text.trim().length > 300 || unsafe(r.text, true))) return 'הטקסט: 1 עד 300 תווים.'
    if (r.kind === 'badge' && (!r.name.trim() || r.name.trim().length > 24 || !r.icon.trim() || [...r.icon.trim()].length > 8 || unsafe(r.name + r.icon))) return 'תג: שם עד 24 תווים וסמל.'
    if (r.kind === 'content' && (!r.title.trim() || r.title.trim().length > 60 || !r.body.trim() || r.body.trim().length > 600 || unsafe(r.title) || unsafe(r.body, true))) return 'תוכן: כותרת עד 60 תווים וגוף עד 600.'
    if (r.kind === 'unlock_mission' && !r.missionId) return 'בחרו איזו משימת בונוס נפתחת.'
    if (r.kind === 'ticket' && (!r.label.trim() || r.label.trim().length > 40 || unsafe(r.label))) return 'שם ההגרלה בכרטיס: 1 עד 40 תווים.'
  }
  const range = TRIGGER_RANGE[x.trigger.kind]
  if (range && !(Number.isInteger(x.trigger.value) && x.trigger.value! >= range[0] && x.trigger.value! <= range[1])) return `ערך התנאי: בין ${range[0]} ל-${range[1].toLocaleString('he-IL')}.`
  if (x.trigger.kind === 'special_mission' && !x.trigger.missionId) return 'בחרו את המשימה שמזכה בקופסה.'
  if (x.prizeStock !== null && !(Number.isInteger(x.prizeStock) && x.prizeStock >= 0 && x.prizeStock <= 100000)) return 'מלאי: מספר שלם עד 100,000.'
  if (x.prizeStock !== null && !x.rewards.some((r) => r.kind === 'prize')) return 'מלאי קיים רק לקופסה עם פרס פיזי.'
  if (x.maxGrants !== null && !(Number.isInteger(x.maxGrants) && x.maxGrants >= 1 && x.maxGrants <= 100000)) return 'מספר הקופסאות המרבי: 1 עד 100,000.'
  return null
}

/** Normalised copy of a form input (trimmed texts) — what both adapters send. */
export const cleanInput = (x: BoxInput): BoxInput => ({
  ...x, title: x.title.trim(), teaser: x.teaser.trim(),
  rewards: x.rewards.map((r) => {
    switch (r.kind) {
      case 'prize': return { ...r, name: r.name.trim() }
      case 'code': case 'ticket': return { ...r, label: r.label.trim() }
      case 'text': case 'greeting': return { ...r, text: r.text.trim() }
      case 'badge': return { ...r, name: r.name.trim(), icon: r.icon.trim() }
      case 'content': return { ...r, title: r.title.trim(), body: r.body.trim() }
      default: return r
    }
  }),
})

/** One draw: the index picked by `weights` (whole percents) for a uniform r in [0,1). The server does the real draw; the demo uses this. */
export function pickWeighted(weights: number[], r: number): number {
  const total = weights.reduce((a, b) => a + b, 0) || 1
  let acc = 0
  for (let i = 0; i < weights.length; i++) { acc += weights[i]; if (r * total < acc) return i }
  return weights.length - 1
}

/** Device-storage keys (no secrets: pending request ids only). */
export const openReqKey = (cid: string, pid: string, gid: string) => `gm:boxes:open:v1:${cid}:${pid}:${gid}`.toLowerCase()
export const grantReqKey = (cid: string, box: string, pid: string) => `gm:boxes:grant:v1:${cid}:${box}:${pid}`.toLowerCase()

/** Human line for a trigger (owner list + participant "next box"). */
export function triggerText(t: BoxTrigger, levelName?: (i: number) => string | undefined, missionTitle?: (id: string) => string | undefined): string {
  const n = (v?: number) => (v ?? 0).toLocaleString('he-IL')
  switch (t.kind) {
    case 'manual': return 'מוענקת ידנית בלבד'
    case 'level': return `בהגעה לדרגה ${levelName?.(t.value ?? 0) ?? n(t.value)}`
    case 'points': return `ב-${count(t.value ?? 0, 'נקודה אחת', 'נקודות')}`
    case 'approved_reports': return `אחרי ${count(t.value ?? 0, 'דיווח מאושר אחד', 'דיווחים מאושרים')}`
    case 'special_mission': return `בהשלמת ${missionTitle?.(t.missionId ?? '') ?? 'המשימה המיוחדת'}`
    case 'missions_completed': return `אחרי ${count(t.value ?? 0, 'משימה אחת', 'משימות שונות')}`
    case 'personal_goal': return 'כשעומדים ביעד האישי (לפחות כמו הדרגה הראשונה)'
    case 'group_goal': return `כשהקבוצה מגיעה ל-${count(t.value ?? 0, 'נקודה אחת', 'נקודות')}`
    case 'streak': return `אחרי ${count(t.value ?? 0, 'יום אחד', 'ימים ברצף')}`
    case 'campaign_points': return `כשכל הקמפיין מגיע ל-${count(t.value ?? 0, 'נקודה אחת', 'נקודות')}`
  }
}
