/**
 * Live numbers from the campaign on a flyer: the group leaderboard, how many take part, points, the goal, time left,
 * and, for a flyer per group, that group's name, points and place.
 *
 * A live part is a text layer whose id starts with "u-live-<kind>-". The saved design keeps only a label ("Group
 * leaderboard"); the words with the numbers are written from fresh campaign data every time the flyer is drawn,
 * and read again from the server right before sharing. So, like the server facts, numbers are never typed in
 * or saved, and a saved design always shows today's numbers.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import type { Campaign, Snapshot } from '../../../domain/app'
import type { ProDoc, ProLayer, ProText, StudioFormat } from '../../../domain/studio'
import { text } from './compose'

export type LiveKind = 'rank' | 'participants' | 'points' | 'goal' | 'time' | 'gname' | 'gpoints' | 'grank'
export const LIVE: { kind: LiveKind; label: string; hint: string; group?: boolean }[] = [
  { kind: 'rank', label: 'טבלת הקבוצות המובילות', hint: 'שלוש הראשונות, עם הנקודות' },
  { kind: 'participants', label: 'כמה משתתפים', hint: 'מספר המשתתפים הרשומים' },
  { kind: 'points', label: 'סך הנקודות', hint: 'הנקודות שאושרו בכל המבצע' },
  { kind: 'goal', label: 'אחוז מהיעד', hint: 'כמה מהיעד כבר עשינו' },
  { kind: 'time', label: 'זמן שנותר', hint: 'עד סוף המבצע' },
  { kind: 'gname', label: 'שם הקבוצה', hint: 'בפלייר לכל קבוצה, כל קבוצה עם השם שלה', group: true },
  { kind: 'gpoints', label: 'הנקודות של הקבוצה', hint: 'בפלייר לכל קבוצה', group: true },
  { kind: 'grank', label: 'המקום של הקבוצה', hint: 'בפלייר לכל קבוצה', group: true },
]
const LABEL = Object.fromEntries(LIVE.map((l) => [l.kind, l.label])) as Record<LiveKind, string>

export const isLive = (l: ProLayer | undefined): l is ProText => !!l && l.kind === 'text' && l.id.startsWith('u-live-')
export const liveKind = (l: ProLayer): LiveKind | null => (isLive(l) ? (l.id.split('-')[2] as LiveKind) : null)
export const liveLabel = (k: LiveKind) => LABEL[k]

export interface LiveGroup { id: string; name: string; points: number; place: number }
export interface LiveData {
  groups: LiveGroup[]
  participants: number
  points: number
  goal: { pct: number; label: string } | null
  endsAt: number
  now: number
  /** The group a per-group flyer is drawn for (in the editor: the group picked for the preview). */
  group?: LiveGroup | null
}

const fmt = (n: number) => n.toLocaleString('he-IL')

/** Campaign data → live numbers. Groups are ranked by approved points, ties share a place. */
export function liveFrom(c: Campaign, s: Snapshot, now = Date.now()): LiveData {
  const pts = new Map(s.groups.map((g) => [g.id, g.points]))
  const sorted = c.groups.map((g) => ({ id: g.id, name: g.name, points: pts.get(g.id) ?? 0 })).sort((a, b) => b.points - a.points)
  const groups = sorted.map((g) => ({ ...g, place: 1 + sorted.filter((x) => x.points > g.points).length }))
  const goal = c.goal && c.goal.target > 0 ? { pct: Math.floor(((s.goalValue ?? s.approvedReports) / c.goal.target) * 100), label: c.goal.label } : null
  return { groups, participants: s.participants, points: s.approvedPoints, goal, endsAt: Date.parse(c.startsAt) + c.durationHours * 36e5, now }
}

function timeLeft(d: LiveData): string {
  const h = Math.floor((d.endsAt - d.now) / 36e5)
  if (!Number.isFinite(h) || d.endsAt <= d.now) return 'המבצע הסתיים'
  if (h < 1) return 'פחות משעה לסיום'
  if (h < 48) return h === 1 ? 'נשארה שעה אחת' : `נשארו ${h} שעות`
  return `נשארו ${Math.floor(h / 24)} ימים`
}
const MEDAL = ['🥇', '🥈', '🥉']

/** The words a live part shows now. Without data (still loading, or no groups) it says what it will show. */
export function liveText(k: LiveKind, d: LiveData | null | undefined): string {
  if (!d) return LABEL[k]
  switch (k) {
    case 'rank': return d.groups.length ? d.groups.slice(0, 3).map((g) => `${MEDAL[g.place - 1] ?? `${g.place}.`} ${g.name} · ${fmt(g.points)}`).join('\n') : 'עוד אין קבוצות'
    case 'participants': return `${fmt(d.participants)} משתתפים`
    case 'points': return `${fmt(d.points)} נקודות`
    case 'goal': return d.goal ? `${d.goal.pct}% מהיעד` : 'אין יעד במבצע'
    case 'time': return timeLeft(d)
    case 'gname': return d.group?.name ?? LABEL[k]
    case 'gpoints': return d.group ? `${fmt(d.group.points)} נקודות` : LABEL[k]
    case 'grank': return d.group ? `מקום ${d.group.place} מתוך ${d.groups.length}` : LABEL[k]
  }
}

/** The design with every live part written out for this moment (only for drawing; never saved). */
export function withLive(d: ProDoc, data: LiveData | null | undefined): ProDoc {
  if (!d.scene.some(isLive)) return d
  return { ...d, scene: d.scene.map((l) => { const k = liveKind(l); return k ? { ...(l as ProText), text: liveText(k, data) } : l }) }
}
/** Before saving: live parts keep only their label, so no number is stored in the design. */
export const labelsOnly = (d: ProDoc): ProDoc => withLive(d, null)

/** A new live part in the middle of the flyer. */
export function liveLayer(k: LiveKind, format: StudioFormat): ProText {
  const [W, H] = formats[format], ar = W / H
  const id = `u-live-${k}-${Math.random().toString(36).slice(2, 8)}`
  const base = { x: 0.5, y: 0.5, direction: 'rtl' as const, color: '@fg', font: 'brand' as const }
  if (k === 'rank') return text(id, { ...base, w: 0.8, h: 0.24 * Math.min(1, ar * 1.1), text: LABEL[k], size: 64, weight: 700, lineHeight: 1.35 })
  if (k === 'gname') return text(id, { ...base, w: 0.8, h: 0.1, text: LABEL[k], size: 96, weight: 900 })
  return text(id, { ...base, w: 0.7, h: 0.08, text: LABEL[k], size: 70, weight: 900, color: k === 'gpoints' || k === 'points' ? '@highlight' : '@fg' })
}

/** QR codes that change with the group in a flyer per group are pictures whose id starts with this. */
export const GROUP_QR = 'a-qrg-'
