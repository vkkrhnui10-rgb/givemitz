/**
 * City campaigns ("מבצע עירוני", R67; ws-city). Server: candidates/r67_city_campaigns_candidate.sql, routes in
 * campaign-api/_shared/city.mjs (city-admin, city-unit), public board on the CDN (cities/<slug>.json, published by the scheduled
 * snapshot-publisher). Implemented by src/api/live/city.ts (live) and src/api/demoCity.ts (demo, this browser, labelled).
 *
 * A city organiser owns an umbrella campaign; member UNITS are ordinary campaigns of other owners (a school, a youth-movement
 * branch) that join by invitation + the explicit consent of their owner, and can leave at any time. The city sees ONLY per-unit
 * aggregates (participants, approved reports, points, impact), never a name, a group or a report of a participant.
 */
import { liveAccepted } from '../config/accepted'
import { LIVE } from '../config/live'
import { api } from './index'
import { lazyApi } from './lazyApi'
import { UnavailableError } from './contracts'

export type CityMode = 'schools' | 'movements' | 'open' | 'city_goal'
export type CityMetric = 'approved' | 'points' | 'impact'
export type CityNorm = 'none' | 'per_participant' | 'per_capita'
export type UnitKind = 'school' | 'movement' | 'other'
export type CityPhase = 'UPCOMING' | 'RUNNING' | 'ENDED'
export type CityStatus = 'DRAFT' | 'LIVE' | 'ENDED'
export type MemberStatus = 'requested' | 'active' | 'declined' | 'left' | 'removed'

export interface CitySpec {
  name: string; cityName: string; mode: CityMode; metric: CityMetric; impactUnit: string | null; normalization: CityNorm
  minParticipants: number; goalAmount: number | null; description: string; startsAt: string; endsAt: string
}
export interface City extends CitySpec { id: string; slug: string; status: CityStatus; phase: CityPhase; version: number; units?: number; requests?: number }
export interface BoardUnit { key: string; name: string; kind: UnitKind; participants: number; points: number; approved: number; impact: number; value: number; score: number | null; rank: number | null; population: number | null; pending: boolean }
export interface Board {
  units: BoardUnit[]
  totals: { units: number; participants: number; points: number; approved: number; impact: number; value: number }
  goal: { amount: number; value: number; milestones: { pct: number; reached: boolean }[] } | null
}
export interface CityMember { key: string; name: string; kind: UnitKind; status: MemberStatus; population: number | null; consentedAt: string; activatedAt: string | null; endedAt: string | null; invite: string | null }
export interface CityInvite { id: string; label: string; kind: UnitKind; maxUses: number; uses: number; expiresAt: string; revoked: boolean; open: boolean }
export interface CityMessage { id: string; text: string; createdAt: string }
export interface CityState { city: City; board: Board; members: CityMember[]; invites: CityInvite[]; messages: CityMessage[]; publishedAt: string | null; generatedAt: string; demo: boolean }
export interface NewInvite { invite: CityInvite; code: string; link: string }

export interface JoinPreview {
  city: Pick<CitySpec, 'name' | 'cityName' | 'mode' | 'metric' | 'impactUnit' | 'normalization' | 'minParticipants' | 'startsAt' | 'endsAt' | 'description'>
  invite: { kind: UnitKind; needsApproval: boolean; expiresAt: string }
  consentVersion: string
  campaigns: { id: string; name: string; status: string; inCity: boolean }[]
  demo: boolean
}
export interface UnitMembership {
  status: 'requested' | 'active'; kind: UnitKind; displayName: string; population: number | null; consentedAt: string
  city: { name: string; cityName: string; mode: CityMode; slug: string | null; phase: CityPhase; metric: CityMetric; normalization: CityNorm }
}

/** The public board (CDN in live, this browser in demo). Aggregates only; a unit is keyed by its membership id. */
export interface PublicUnit { key: string; name: string; kind: UnitKind; participants: number; value: number; score: number | null; rank: number | null; population: number | null }
export interface CityPublic {
  slug: string; generatedAt: number
  city: { name: string; cityName: string; mode: CityMode; metric: CityMetric; impactUnit: string | null; normalization: CityNorm; minParticipants: number; description: string; startsAt: string | null; endsAt: string | null; phase: CityPhase }
  totals: { units: number; participants: number; value: number }
  goal: Board['goal']
  units: PublicUnit[]
  messages: { text: string; at: string | null }[]
  demo: boolean
}
export type CityView = { status: 'loading' } | { status: 'ready'; data: CityPublic } | { status: 'unavailable'; code: string }
export interface CityBadge { cityName: string; name: string; slug: string; mode: CityMode; phase: CityPhase; demo: boolean }

export interface CityApi {
  mode: 'demo' | 'live'
  // ---- city organiser
  list(): Promise<City[]>
  create(spec: CitySpec): Promise<City>
  get(cityId: string): Promise<CityState>
  update(cityId: string, version: number, spec: CitySpec): Promise<City>
  publish(cityId: string): Promise<City>
  end(cityId: string): Promise<City>
  /** the invite secret is made here; only its hash goes to the server. The code/link is shown ONCE. */
  invite(cityId: string, o: { label: string; kind: UnitKind; maxUses: number; days: number }): Promise<NewInvite>
  revokeInvite(cityId: string, inviteId: string): Promise<void>
  decide(cityId: string, memberKey: string, d: 'approve' | 'decline' | 'remove'): Promise<void>
  addMessage(cityId: string, text: string): Promise<void>
  removeMessage(cityId: string, messageId: string): Promise<void>
  exportBoard(cityId: string): Promise<{ city: City; board: Board; generatedAt: string }>
  // ---- unit owner
  preview(code: string): Promise<JoinPreview>
  join(code: string, o: { campaignId: string; displayName: string; population: number | null }): Promise<{ status: 'requested' | 'active'; replayed: boolean }>
  status(campaignId: string): Promise<UnitMembership | null>
  leave(campaignId: string): Promise<void>
  // ---- public (no sign-in)
  watchPublic(slug: string, listener: (v: CityView) => void): () => void
  badge(campaignId: string): Promise<CityBadge | null>
}

/** Live city campaigns need the server (R67 + campaign-api routes + publisher flag) AND this build's acceptance token `city`. */
export const liveCityAccepted = () => liveAccepted('city')
export const DEMO_CITY_SLUG = 'city-demo000000'
export const CONSENT_VERSION = 'city-consent-v1'

const METHODS = ['list', 'create', 'get', 'update', 'publish', 'end', 'invite', 'revokeInvite', 'decide', 'addMessage', 'removeMessage', 'exportBoard', 'preview', 'join', 'status', 'leave', 'badge'] as const
let demoMod: Promise<CityApi> | null = null
const loadDemo = () => (demoMod ??= import('./demoCity').then((m) => m.demoCity))
/** Demo: the methods load the demo module on first use; watchPublic is synchronous and subscribes once it is loaded. */
export const demoCityLazy: CityApi = {
  ...lazyApi<CityApi>(loadDemo, METHODS, { mode: 'demo' }),
  watchPublic(slug, listener) {
    let stop: (() => void) | null = null, done = false
    listener({ status: 'loading' })
    void loadDemo().then((d) => { if (!done) stop = d.watchPublic(slug, listener) })
    return () => { done = true; stop?.() }
  },
}

/** The organiser's and unit owner's API: demo build → demo; live build → only where accepted (otherwise null: no control). */
export function cityApi(): CityApi | null {
  if (!LIVE) return demoCityLazy
  if (!liveCityAccepted()) return null
  return (api as typeof api & { city?: CityApi }).city ?? null
}
/** For one unit campaign: a demo campaign always uses the demo city (codes made in this browser). */
export function cityForCampaign(c: { demo?: boolean } | null | undefined): CityApi | null {
  if (!c) return null
  return c.demo ? demoCityLazy : cityApi()
}
/** Public pages: the labelled demo city is always the demo; any other slug needs the live build's acceptance. */
export const cityForPublic = (slug: string): CityApi | null => (slug === DEMO_CITY_SLUG || !LIVE ? demoCityLazy : cityApi())

export function routedCity(ready: Promise<{ city?: CityApi }>): CityApi {
  const s = async () => { const x = (await ready).city; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const out: Record<string, unknown> = { mode: 'live' }
  for (const k of METHODS) out[k] = async (...a: unknown[]) => { const x = await s(); return (x[k] as unknown as (...y: unknown[]) => unknown).apply(x, a) }
  out.watchPublic = (slug: string, listener: (v: CityView) => void) => {
    let stop: (() => void) | null = null, done = false
    listener({ status: 'loading' })
    ready.then((r) => { if (done) return; if (!r.city) listener({ status: 'unavailable', code: 'MODULE_NOT_CONNECTED' }); else stop = r.city.watchPublic(slug, listener) }, () => listener({ status: 'unavailable', code: 'TEMPORARY' }))
    return () => { done = true; stop?.() }
  }
  return out as unknown as CityApi
}

// ---------- shared helpers (both adapters, the UI and the tests) ----------
/** Invite code alphabet: no 0/O, 1/I/L. 20 characters ≈ 99 bits, shown as XXXXX-XXXXX-XXXXX-XXXXX. */
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function newInviteCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(20))
  const s = Array.from(b, (x) => CODE_ABC[x % CODE_ABC.length]).join('')
  return `${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}-${s.slice(15)}`
}
export const normalizeInviteCode = (x: string) => x.toUpperCase().replace(/[^A-Z2-9]/g, '')
export const validInviteCode = (x: string) => /^[A-HJKMNP-Z2-9]{20}$/.test(normalizeInviteCode(x))
async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}
/** Only this hash is stored on the server; the code itself never leaves the organiser's and the unit owner's browsers. */
export const inviteHash = (code: string) => sha256Hex('givemitz:r67:invite:' + normalizeInviteCode(code))
const publicBase = () => (LIVE?.publicOrigin ? `${LIVE.publicOrigin}/` : `${location.origin}${location.pathname}`)
export const joinLink = (code: string) => `${publicBase()}#/city-join/${normalizeInviteCode(code)}`
export const cityLink = { hub: '#/city', manage: (id: string) => `#/city/${id}`, view: (slug: string) => `#/cv/${slug}`, screen: (slug: string) => `#/cv/${slug}/tv`, join: (code?: string) => (code ? `#/city-join/${normalizeInviteCode(code)}` : '#/city-join') }
export const cityShareUrl = (slug: string) => `${publicBase()}#/cv/${slug}`

export const MODE_LABEL: Record<CityMode, string> = { schools: 'תחרות בין בתי ספר', movements: 'תחרות בין תנועות נוער וסניפים', open: 'תחרות פתוחה בין כל המשתתפים בעיר', city_goal: 'כל העיר יחד ליעד אחד' }
export const MODE_SHORT: Record<CityMode, string> = { schools: 'בין בתי ספר', movements: 'בין תנועות נוער', open: 'תחרות פתוחה', city_goal: 'יעד עירוני משותף' }
export const KIND_LABEL: Record<UnitKind, string> = { school: 'בית ספר', movement: 'תנועת נוער / סניף', other: 'ארגון אחר' }
export const KINDS_FOR: Record<CityMode, UnitKind[]> = { schools: ['school'], movements: ['movement'], open: ['school', 'movement', 'other'], city_goal: ['school', 'movement', 'other'] }
export const METRIC_LABEL: Record<CityMetric, string> = { approved: 'דיווחים מאושרים', points: 'נקודות', impact: 'יחידות השפעה' }
export const NORM_LABEL: Record<CityNorm, string> = { none: 'סכום כולל', per_participant: 'ממוצע למשתתף', per_capita: 'לכל תלמיד/חניך רשום' }
export const metricName = (c: { metric: CityMetric; impactUnit: string | null }) => (c.metric === 'impact' && c.impactUnit ? c.impactUnit : METRIC_LABEL[c.metric])
/** One honest sentence that explains how the board is computed (shown on every board, public and private). */
export function fairnessLine(c: { mode: CityMode; metric: CityMetric; impactUnit: string | null; normalization: CityNorm; minParticipants: number }): string {
  const m = metricName(c)
  if (c.mode === 'city_goal') return `כל העיר יחד ליעד אחד: ${m} מכל היחידות נספרים ביחד. אין דירוג ואין מנצחים.`
  if (c.normalization === 'none') return `הדירוג לפי הסכום הכולל של כל יחידה: ${m}.`
  if (c.normalization === 'per_participant') return `הדירוג לפי ${m} למשתתף, כדי שיחידה קטנה תוכל לנצח יחידה גדולה. ${c.minParticipants > 1 ? `יחידה עם פחות מ־${c.minParticipants} משתתפים` : 'יחידה שעוד אין בה משתתפים'} מוצגת אבל עוד לא מדורגת.`
  return `הדירוג לפי ${m} לכל תלמיד או חניך רשום ביחידה (המספר שהיחידה מסרה כשהצטרפה).`
}

/** Board computation used by the DEMO adapter. Same rules as gm_r67_board (rank with ties; null score = not ranked). */
export function computeBoard(c: Pick<CitySpec, 'mode' | 'metric' | 'normalization' | 'minParticipants' | 'goalAmount'>, rows: Omit<BoardUnit, 'value' | 'score' | 'rank'>[]): Board {
  const r2 = (x: number) => Math.round(x * 100) / 100
  const units = rows.map((u) => {
    const value = c.metric === 'points' ? u.points : c.metric === 'approved' ? u.approved : u.impact
    const score = c.normalization === 'none' ? value : c.normalization === 'per_participant' ? (u.participants >= c.minParticipants && u.participants > 0 ? r2(value / u.participants) : null) : (u.population ? r2(value / u.population) : null)
    return { ...u, value, score, rank: null as number | null }
  })
  if (c.mode !== 'city_goal') {
    const ranked = units.filter((u) => u.score !== null).sort((a, b) => b.score! - a.score!)
    ranked.forEach((u, i) => { u.rank = i > 0 && ranked[i - 1].score === u.score ? ranked[i - 1].rank : i + 1 })
  }
  units.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.value - a.value || a.name.localeCompare(b.name, 'he'))
  const sum = (k: 'participants' | 'points' | 'approved' | 'impact' | 'value') => units.reduce((s, u) => s + u[k], 0)
  const value = sum('value')
  return {
    units,
    totals: { units: units.length, participants: sum('participants'), points: sum('points'), approved: sum('approved'), impact: sum('impact'), value },
    goal: c.goalAmount ? { amount: c.goalAmount, value, milestones: [25, 50, 75, 100].map((pct) => ({ pct, reached: value >= (c.goalAmount! * pct) / 100 })) } : null,
  }
}
export const toPublic = (b: Board, normalization: CityNorm): PublicUnit[] => b.units.map((u) => ({ key: u.key, name: u.name, kind: u.kind, participants: u.participants, value: u.value, score: u.score, rank: u.rank, population: normalization === 'per_capita' ? u.population : null }))
/** Plain short text (same rule as the server): no markup, no e-mail, no long digit runs (ID / phone numbers). */
export const plainOk = (x: string, min: number, max: number) => x.trim().length >= min && x.trim().length <= max && !/[<>@]|[\u0000-\u001f\u007f]|\d{5,}/.test(x)
