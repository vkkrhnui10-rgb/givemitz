/**
 * DEMO city campaigns (ws-city): everything stays in this browser and is labelled demo. The same rules as R67: invites carry
 * only a hash, a unit joins with its owner's explicit consent (one-use invite → active; a shared code → the city approves),
 * leaving stops the count at once, the board shows aggregates only (computeBoard = the same ranking rules as gm_r67_board).
 * Unit aggregates come from the demo adapter's own snapshot of each campaign (participants, approved reports, points).
 * The labelled example city (DEMO_CITY_SLUG) is synthetic and read only: its numbers are made up and say so.
 */
import { demoAdapter } from './demoAdapter'
import { RejectedError } from './contracts'
import type { Board, City, CityApi, CityBadge, CityInvite, CityMember, CityPublic, CitySpec, CityState, CityView, JoinPreview, UnitKind, UnitMembership } from './city'
import { CONSENT_VERSION, DEMO_CITY_SLUG, KINDS_FOR, computeBoard, inviteHash, joinLink, newInviteCode, plainOk, toPublic } from './city'

interface DCity extends CitySpec { id: string; slug: string; status: City['status']; version: number; createdAt: string }
interface DInvite { id: string; cityId: string; hash: string; label: string; kind: UnitKind; maxUses: number; uses: number; expiresAt: string; revokedAt: string | null }
interface DMember { key: string; cityId: string; campaignId: string; inviteId: string; kind: UnitKind; name: string; population: number | null; status: CityMember['status']; consentedAt: string; activatedAt: string | null; endedAt: string | null }
interface DMessage { id: string; cityId: string; text: string; createdAt: string; removedAt: string | null }
interface Store { v: 1; cities: DCity[]; invites: DInvite[]; members: DMember[]; messages: DMessage[]; audit: { at: string; action: string; subject: string }[] }
const KEY = 'gm:demo:city:v1'
const EMPTY: Store = { v: 1, cities: [], invites: [], members: [], messages: [], audit: [] }
const load = (): Store => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return x?.v === 1 ? { ...EMPTY, ...x } : structuredClone(EMPTY) } catch { return structuredClone(EMPTY) } }
const save = (s: Store) => { localStorage.setItem(KEY, JSON.stringify(s)); window.dispatchEvent(new Event('gm-demo-city')) }
const uid = () => crypto.randomUUID()
const nowIso = () => new Date().toISOString()
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms))
const audit = (s: Store, action: string, subject: string) => { s.audit.unshift({ at: nowIso(), action, subject }); s.audit = s.audit.slice(0, 200) }
const phase = (c: Pick<DCity, 'status' | 'startsAt' | 'endsAt'>): City['phase'] => (c.status === 'ENDED' || Date.parse(c.endsAt) <= Date.now() ? 'ENDED' : Date.parse(c.startsAt) > Date.now() ? 'UPCOMING' : 'RUNNING')
const slugOf = () => 'city-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')
function cityOf(s: Store, c: DCity): City {
  const { createdAt: _c, ...rest } = c; void _c
  return { ...rest, phase: phase(c), units: s.members.filter((m) => m.cityId === c.id && m.status === 'active').length, requests: s.members.filter((m) => m.cityId === c.id && m.status === 'requested').length }
}
function mine(s: Store, id: string) { const c = s.cities.find((x) => x.id === id); if (!c) throw new RejectedError('FORBIDDEN'); return c }
function check(spec: CitySpec) {
  const ok = plainOk(spec.name, 3, 80) && plainOk(spec.cityName, 2, 40) && (!spec.description || plainOk(spec.description, 2, 400)) && spec.minParticipants >= 1 && spec.minParticipants <= 500
    && Date.parse(spec.endsAt) > Date.parse(spec.startsAt) && Date.parse(spec.endsAt) - Date.parse(spec.startsAt) <= 366 * 864e5
    && (spec.mode !== 'city_goal' || (spec.goalAmount ?? 0) > 0) && (spec.metric !== 'impact' || (!!spec.impactUnit && plainOk(spec.impactUnit, 1, 40)))
  if (!ok) throw new RejectedError('INVALID_INPUT')
}
async function board(s: Store, c: DCity): Promise<Board> {
  const rows = await Promise.all(s.members.filter((m) => m.cityId === c.id && m.status === 'active').map(async (m) => {
    const snap = await demoAdapter.snapshot(m.campaignId).catch(() => null)
    return { key: m.key, name: m.name, kind: m.kind, participants: snap?.participants ?? 0, points: snap?.approvedPoints ?? 0, approved: snap?.approvedReports ?? 0, impact: snap?.goalValue ?? snap?.approvedReports ?? 0, population: m.population, pending: false }
  }))
  return computeBoard(c, rows)
}

// ---------- the labelled example city (synthetic; grows slowly with the clock so the TV screen moves) ----------
const EXAMPLE_UNITS: [string, UnitKind, number, number][] = [
  ['בית ספר אורות (לדוגמה)', 'school', 412, 1.9], ['תלמוד תורה נחלת (לדוגמה)', 'school', 260, 2.4], ['אולפנת הדר (לדוגמה)', 'school', 318, 2.1],
  ['בית ספר הגפן (לדוגמה)', 'school', 175, 2.8], ['בית ספר שקד (לדוגמה)', 'school', 520, 1.5], ['בית ספר רמות (לדוגמה)', 'school', 94, 3.1], ['בית ספר נוף (לדוגמה)', 'school', 3, 4],
]
export function exampleCity(now = Date.now()): CityPublic {
  const start = new Date(now - 3 * 864e5).toISOString(), end = new Date(now + 4 * 864e5).toISOString()
  const t = Math.floor(now / 90_000) % 100_000 // changes once per refresh window
  const spec = { mode: 'schools' as const, metric: 'approved' as const, normalization: 'per_participant' as const, minParticipants: 5, goalAmount: 12000 }
  const b = computeBoard(spec, EXAMPLE_UNITS.map(([name, kind, n, rate], i) => {
    const approved = Math.round(n * rate * 3 + ((t * (i + 3)) % 37))
    return { key: `00000000-0000-4000-8000-00000000000${i}`, name, kind, participants: n, points: approved * 5, approved, impact: approved, population: null, pending: false }
  }))
  return {
    slug: DEMO_CITY_SLUG, generatedAt: now, demo: true,
    city: { name: 'מבצע חנוכה העירוני (לדוגמה)', cityName: 'עיר לדוגמה', mode: 'schools', metric: 'approved', impactUnit: null, normalization: 'per_participant', minParticipants: 5, description: 'כל בתי הספר בעיר מוסיפים אור: לימוד, חסד ותפילה. כל המספרים כאן לדוגמה בלבד.', startsAt: start, endsAt: end, phase: 'RUNNING' },
    totals: { units: b.totals.units, participants: b.totals.participants, value: b.totals.value }, goal: b.goal, units: toPublic(b, 'per_participant'),
    messages: [{ text: 'ביום חמישי בשש: הדלקת נרות עירונית בכיכר, וכל בתי הספר מוזמנים. (הודעה לדוגמה)', at: start }],
  }
}

async function publicOf(slug: string): Promise<CityPublic | null> {
  if (slug === DEMO_CITY_SLUG) return exampleCity()
  const s = load(), c = s.cities.find((x) => x.slug === slug && x.status !== 'DRAFT')
  if (!c) return null
  const b = await board(s, c)
  return {
    slug, generatedAt: Date.now(), demo: true,
    city: { name: c.name, cityName: c.cityName, mode: c.mode, metric: c.metric, impactUnit: c.impactUnit, normalization: c.normalization, minParticipants: c.minParticipants, description: c.description, startsAt: c.startsAt, endsAt: c.endsAt, phase: phase(c) },
    totals: { units: b.totals.units, participants: b.totals.participants, value: b.totals.value }, goal: b.goal, units: toPublic(b, c.normalization),
    messages: s.messages.filter((m) => m.cityId === c.id && !m.removedAt).slice(0, 5).map((m) => ({ text: m.text, at: m.createdAt })),
  }
}

export const demoCity: CityApi = {
  mode: 'demo',
  async list() { await wait(); const s = load(); return s.cities.map((c) => cityOf(s, c)) },
  async create(spec) {
    await wait(300); check(spec); const s = load()
    if (s.cities.filter((c) => c.status !== 'ENDED').length >= 5) throw new RejectedError('CITY_LIMIT')
    const c: DCity = { ...spec, name: spec.name.trim(), cityName: spec.cityName.trim(), description: spec.description.trim(), id: uid(), slug: slugOf(), status: 'DRAFT', version: 1, createdAt: nowIso() }
    s.cities.unshift(c); audit(s, 'city.created', c.id); save(s); return cityOf(s, c)
  },
  async get(id) {
    await wait(); const s = load(), c = mine(s, id)
    return {
      city: cityOf(s, c), board: await board(s, c), demo: true, publishedAt: c.status === 'DRAFT' ? null : nowIso(), generatedAt: nowIso(),
      members: s.members.filter((m) => m.cityId === id).map((m) => ({ key: m.key, name: m.name, kind: m.kind, status: m.status, population: m.population, consentedAt: m.consentedAt, activatedAt: m.activatedAt, endedAt: m.endedAt, invite: s.invites.find((i) => i.id === m.inviteId)?.label ?? null })),
      invites: s.invites.filter((i) => i.cityId === id).map((i): CityInvite => ({ id: i.id, label: i.label, kind: i.kind, maxUses: i.maxUses, uses: i.uses, expiresAt: i.expiresAt, revoked: !!i.revokedAt, open: !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && i.uses < i.maxUses })),
      messages: s.messages.filter((m) => m.cityId === id && !m.removedAt).map((m) => ({ id: m.id, text: m.text, createdAt: m.createdAt })),
    } satisfies CityState
  },
  async update(id, version, spec) {
    await wait(); check(spec); const s = load(), c = mine(s, id)
    if (c.version !== version) throw new RejectedError('VERSION_CONFLICT')
    if (c.status === 'ENDED') throw new RejectedError('CITY_ENDED')
    if (spec.mode !== c.mode && s.members.some((m) => m.cityId === id && ['requested', 'active'].includes(m.status))) throw new RejectedError('MODE_LOCKED')
    Object.assign(c, { ...spec, version: c.version + 1 }); audit(s, 'city.updated', id); save(s); return cityOf(s, c)
  },
  async publish(id) { await wait(); const s = load(), c = mine(s, id); if (c.status === 'DRAFT') { c.status = 'LIVE'; c.version++; audit(s, 'city.published', id); save(s) } return cityOf(s, c) },
  async end(id) {
    await wait(); const s = load(), c = mine(s, id)
    if (c.status !== 'ENDED') {
      c.status = 'ENDED'; c.endsAt = new Date(Math.max(Date.parse(c.startsAt) + 1000, Math.min(Date.parse(c.endsAt), Date.now()))).toISOString(); c.version++
      s.invites.filter((i) => i.cityId === id && !i.revokedAt).forEach((i) => { i.revokedAt = nowIso() })
      s.members.filter((m) => m.cityId === id && m.status === 'requested').forEach((m) => { m.status = 'declined'; m.endedAt = nowIso() })
      audit(s, 'city.ended', id); save(s)
    }
    return cityOf(s, c)
  },
  async invite(id, o) {
    await wait(); const s = load(), c = mine(s, id)
    if (c.status === 'ENDED') throw new RejectedError('CITY_ENDED')
    if (!plainOk(o.label, 1, 60) || !KINDS_FOR[c.mode].includes(o.kind) || o.maxUses < 1 || o.maxUses > 200 || o.days < 1 || o.days > 60) throw new RejectedError('INVALID_INPUT')
    const code = newInviteCode()
    const i: DInvite = { id: uid(), cityId: id, hash: await inviteHash(code), label: o.label.trim(), kind: o.kind, maxUses: o.maxUses, uses: 0, expiresAt: new Date(Date.now() + o.days * 864e5).toISOString(), revokedAt: null }
    s.invites.unshift(i); audit(s, 'city.invite.created', i.id); save(s)
    return { code, link: joinLink(code), invite: { id: i.id, label: i.label, kind: i.kind, maxUses: i.maxUses, uses: 0, expiresAt: i.expiresAt, revoked: false, open: true } }
  },
  async revokeInvite(id, inviteId) { await wait(); const s = load(); mine(s, id); const i = s.invites.find((x) => x.id === inviteId && x.cityId === id); if (!i) throw new RejectedError('FORBIDDEN'); i.revokedAt ??= nowIso(); audit(s, 'city.invite.revoked', inviteId); save(s) },
  async decide(id, key, d) {
    await wait(); const s = load(), c = mine(s, id), m = s.members.find((x) => x.key === key && x.cityId === id)
    if (!m) throw new RejectedError('FORBIDDEN')
    if (d === 'approve') { if (m.status !== 'requested' || c.status === 'ENDED') throw new RejectedError('NOT_PENDING'); m.status = 'active'; m.activatedAt = nowIso() }
    else if (d === 'decline') { if (m.status !== 'requested') throw new RejectedError('NOT_PENDING'); m.status = 'declined'; m.endedAt = nowIso() }
    else if (['active', 'requested'].includes(m.status)) { m.status = 'removed'; m.endedAt = nowIso() }
    audit(s, `city.member.${d}`, key); save(s)
  },
  async addMessage(id, text) { await wait(); const s = load(); mine(s, id); if (!plainOk(text, 2, 200)) throw new RejectedError('INVALID_INPUT'); if (s.messages.filter((m) => m.cityId === id && !m.removedAt).length >= 5) throw new RejectedError('MESSAGE_LIMIT'); s.messages.unshift({ id: uid(), cityId: id, text: text.trim(), createdAt: nowIso(), removedAt: null }); save(s) },
  async removeMessage(id, mid) { await wait(); const s = load(); mine(s, id); const m = s.messages.find((x) => x.id === mid && x.cityId === id); if (m) { m.removedAt = nowIso(); save(s) } },
  async exportBoard(id) { const s = load(), c = mine(s, id); return { city: cityOf(s, c), board: await board(s, c), generatedAt: nowIso() } },

  // ---- unit owner (the demo account owns every demo campaign in this browser)
  async preview(code) {
    await wait(); const s = load(), h = await inviteHash(code), i = s.invites.find((x) => x.hash === h)
    const c = i && s.cities.find((x) => x.id === i.cityId)
    if (!i || !c || i.revokedAt || Date.parse(i.expiresAt) <= Date.now() || i.uses >= i.maxUses || c.status === 'ENDED') throw new RejectedError('INVITE_UNAVAILABLE')
    const mineList = (await demoAdapter.campaigns.list()).filter((x) => x.state !== 'cancelled').slice(0, 50)
    return {
      city: { name: c.name, cityName: c.cityName, mode: c.mode, metric: c.metric, impactUnit: c.impactUnit, normalization: c.normalization, minParticipants: c.minParticipants, startsAt: c.startsAt, endsAt: c.endsAt, description: c.description },
      invite: { kind: i.kind, needsApproval: i.maxUses > 1, expiresAt: i.expiresAt }, consentVersion: CONSENT_VERSION, demo: true,
      campaigns: mineList.map((x) => ({ id: x.id, name: x.name, status: x.state, inCity: s.members.some((m) => m.campaignId === x.id && ['requested', 'active'].includes(m.status)) })),
    } satisfies JoinPreview
  },
  async join(code, o) {
    await wait(300); const s = load(), h = await inviteHash(code), i = s.invites.find((x) => x.hash === h)
    const c = i && s.cities.find((x) => x.id === i.cityId)
    if (!i || !c || i.revokedAt || Date.parse(i.expiresAt) <= Date.now() || i.uses >= i.maxUses || c.status === 'ENDED') throw new RejectedError('INVITE_UNAVAILABLE')
    const camp = await demoAdapter.campaigns.get(o.campaignId)
    if (!camp) throw new RejectedError('FORBIDDEN')
    const open = s.members.find((m) => m.campaignId === o.campaignId && ['requested', 'active'].includes(m.status))
    if (open) { if (open.cityId === c.id) return { status: open.status as 'requested' | 'active', replayed: true }; throw new RejectedError('ALREADY_IN_CITY') }
    const name = (o.displayName || camp.name).trim()
    if (!plainOk(name, 2, 60) || (o.population !== null && (o.population < 1 || o.population > 200000))) throw new RejectedError('INVALID_INPUT')
    if (c.normalization === 'per_capita' && !o.population) throw new RejectedError('POPULATION_REQUIRED')
    const m: DMember = { key: uid(), cityId: c.id, campaignId: o.campaignId, inviteId: i.id, kind: i.kind, name, population: o.population, status: i.maxUses > 1 ? 'requested' : 'active', consentedAt: nowIso(), activatedAt: i.maxUses > 1 ? null : nowIso(), endedAt: null }
    s.members.unshift(m); i.uses++; audit(s, 'city.unit.consented', o.campaignId); save(s)
    return { status: m.status as 'requested' | 'active', replayed: false }
  },
  async status(campaignId) {
    await wait(); const s = load(), m = s.members.find((x) => x.campaignId === campaignId && ['requested', 'active'].includes(x.status))
    const c = m && s.cities.find((x) => x.id === m.cityId)
    if (!m || !c) return null
    return { status: m.status as 'requested' | 'active', kind: m.kind, displayName: m.name, population: m.population, consentedAt: m.consentedAt, city: { name: c.name, cityName: c.cityName, mode: c.mode, slug: c.status === 'DRAFT' ? null : c.slug, phase: phase(c), metric: c.metric, normalization: c.normalization } } satisfies UnitMembership
  },
  async leave(campaignId) { await wait(); const s = load(), m = s.members.find((x) => x.campaignId === campaignId && ['requested', 'active'].includes(x.status)); if (m) { m.status = 'left'; m.endedAt = nowIso(); audit(s, 'city.unit.left', campaignId); save(s) } },

  // ---- public
  watchPublic(slug, listener) {
    let alive = true
    const read = async () => { const d = await publicOf(slug).catch(() => null); if (!alive) return; listener(d ? { status: 'ready', data: d } satisfies CityView : { status: 'unavailable', code: 'NOT_AVAILABLE' }) }
    listener({ status: 'loading' }); void read()
    const t = window.setInterval(read, 30_000)
    const on = () => void read()
    window.addEventListener('gm-demo-city', on); window.addEventListener('storage', on)
    return () => { alive = false; window.clearInterval(t); window.removeEventListener('gm-demo-city', on); window.removeEventListener('storage', on) }
  },
  async badge(campaignId) {
    if (campaignId === 'demo') return { cityName: 'עיר לדוגמה', name: 'מבצע חנוכה העירוני (לדוגמה)', slug: DEMO_CITY_SLUG, mode: 'schools', phase: 'RUNNING', demo: true } satisfies CityBadge
    const s = load(), m = s.members.find((x) => x.campaignId === campaignId && x.status === 'active'), c = m && s.cities.find((x) => x.id === m.cityId && x.status !== 'DRAFT')
    return c ? { cityName: c.cityName, name: c.name, slug: c.slug, mode: c.mode, phase: phase(c), demo: true } : null
  },
}
