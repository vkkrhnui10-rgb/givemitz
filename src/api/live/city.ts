/**
 * LIVE city campaigns (ws-city) on top of campaign-api (routes: _shared/city.mjs, server: R67) and the public CDN bucket.
 * Organiser and unit-owner calls go through the live adapter's account runtime (its error mapping); every answer is checked and
 * a malformed one is UNCERTAIN, never shown as success. The public board and the unit badge are read ONLY from the CDN
 * (cities/<slug>.json, city-badges/<campaign id>.json, published by the scheduled snapshot-publisher): no database read per viewer.
 */
import { storage404 } from './publicWatch'
import type { Board, City, CityApi, CityBadge, CityInvite, CityMember, CityPublic, CitySpec, CityState, CityView, JoinPreview, UnitMembership } from '../city'
import { CONSENT_VERSION, inviteHash, joinLink, newInviteCode, normalizeInviteCode } from '../city'
import { RejectedError, UnavailableError, UncertainError } from '../contracts'

type J = Record<string, any>
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const bad = (): never => { throw new UncertainError('INVALID_ACK') }
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : bad())
const nn = (v: unknown) => (v === null || v === undefined ? null : n(v))
const s = (v: unknown, max = 400) => (typeof v === 'string' && v.length <= max ? v : bad())
const MODES = ['schools', 'movements', 'open', 'city_goal'], METRICS = ['approved', 'points', 'impact'], NORMS = ['none', 'per_participant', 'per_capita'], KINDS = ['school', 'movement', 'other'], PHASES = ['UPCOMING', 'RUNNING', 'ENDED']
const SLUG = /^city-[a-z0-9]{10}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
/** A locked module (R67 not applied / routes not deployed) is "not connected", never a failure. */
const locked = (e: unknown) => (e instanceof RejectedError && e.code === 'MODULE_LOCKED' ? new UnavailableError('MODULE_NOT_CONNECTED') : (e as Error))

export function cityFrom(c: J): City {
  if (!isObj(c) || !UUID.test(c.id) || !SLUG.test(c.slug) || !MODES.includes(c.mode) || !METRICS.includes(c.metric) || !NORMS.includes(c.normalization) || !['DRAFT', 'LIVE', 'ENDED'].includes(c.status) || !PHASES.includes(c.phase)) bad()
  return { id: c.id, slug: c.slug, name: s(c.name, 80), cityName: s(c.city_name, 40), mode: c.mode, metric: c.metric, impactUnit: c.impact_unit ?? null, normalization: c.normalization, minParticipants: n(c.min_participants),
    goalAmount: nn(c.goal_amount), description: s(c.description ?? ''), startsAt: s(c.starts_at, 40), endsAt: s(c.ends_at, 40), status: c.status, phase: c.phase, version: n(c.version),
    ...(c.units !== undefined ? { units: n(c.units), requests: n(c.requests) } : {}) }
}
export function boardFrom(b: J): Board {
  if (!isObj(b) || !Array.isArray(b.units) || !isObj(b.totals)) bad()
  return {
    units: b.units.map((u: J) => ({ key: s(u.key, 40), name: s(u.name, 60), kind: KINDS.includes(u.kind) ? u.kind : bad(), participants: n(u.participants), points: n(u.points), approved: n(u.approved), impact: n(u.impact), value: n(u.value), score: nn(u.score), rank: nn(u.rank), population: nn(u.population), pending: u.pending === true })),
    totals: { units: n(b.totals.units), participants: n(b.totals.participants), points: n(b.totals.points), approved: n(b.totals.approved), impact: n(b.totals.impact), value: n(b.totals.value) },
    goal: b.goal == null ? null : { amount: n(b.goal.amount), value: n(b.goal.value), milestones: (Array.isArray(b.goal.milestones) ? b.goal.milestones : bad()).map((m: J) => ({ pct: n(m.pct), reached: m.reached === true })) },
  }
}
const inviteFrom = (i: J): CityInvite => ({ id: s(i.id, 40), label: s(i.label, 60), kind: KINDS.includes(i.kind) ? i.kind : bad(), maxUses: n(i.max_uses), uses: n(i.uses), expiresAt: s(i.expires_at, 40), revoked: i.revoked === true, open: i.open === true })
const specWire = (x: CitySpec) => ({ name: x.name.trim(), city_name: x.cityName.trim(), mode: x.mode, metric: x.metric, ...(x.metric === 'impact' ? { impact_unit: (x.impactUnit ?? '').trim() } : {}), normalization: x.normalization,
  min_participants: x.minParticipants, goal_amount: x.goalAmount, description: x.description.trim(), starts_at: new Date(x.startsAt).toISOString(), ends_at: new Date(x.endsAt).toISOString() })

/** The public city object (rebuilt here too: a field the client does not know is dropped; stale or foreign = unavailable). */
export function cityPublicFrom(d: J, slug: string, now = Date.now()): CityPublic | null {
  const at = Date.parse(d?.generated_at)
  if (!isObj(d) || d.version !== 1 || d.slug !== slug || !Number.isFinite(at) || at > now + 5000 || !isObj(d.city) || !MODES.includes(d.city.mode) || !NORMS.includes(d.city.normalization) || !METRICS.includes(d.city.metric) || !PHASES.includes(d.city.phase)) return null
  // an ended board stays readable for a week; a running one must be fresh (the publisher refreshes it at least every 15 minutes)
  if (now - at > (d.city.phase === 'ENDED' ? 7 * 864e5 : 30 * 60_000)) return null
  if (!Array.isArray(d.units) || d.units.length > 200 || !Array.isArray(d.messages) || d.messages.length > 5 || !isObj(d.totals)) return null
  try {
    return {
      slug, generatedAt: at, demo: false,
      city: { name: s(d.city.name, 80), cityName: s(d.city.city_name, 40), mode: d.city.mode, metric: d.city.metric, impactUnit: d.city.impact_unit ?? null, normalization: d.city.normalization, minParticipants: n(d.city.min_participants), description: s(d.city.description ?? ''), startsAt: d.city.starts_at ?? null, endsAt: d.city.ends_at ?? null, phase: d.city.phase },
      totals: { units: n(d.totals.units), participants: n(d.totals.participants), value: n(d.totals.value) },
      goal: d.goal == null ? null : { amount: n(d.goal.amount), value: n(d.goal.value), milestones: (Array.isArray(d.goal.milestones) ? d.goal.milestones : []).map((m: J) => ({ pct: n(m.pct), reached: m.reached === true })) },
      units: d.units.map((u: J) => ({ key: s(u.key, 40), name: s(u.name, 60), kind: KINDS.includes(u.kind) ? u.kind : 'other', participants: n(u.participants), value: n(u.value), score: nn(u.score), rank: nn(u.rank), population: nn(u.population) })),
      messages: d.messages.map((m: J) => ({ text: s(m.text, 200), at: typeof m.at === 'string' ? m.at : null })),
    }
  } catch { return null }
}

export interface LiveCityDeps {
  account(kind: 'read' | 'write', action: 'city-admin' | 'city-unit', body: J): Promise<any>
  /** the public bucket origin (project URL) */
  projectUrl: string
  fetchImpl: typeof fetch
  now?: () => number
  random?: () => number
}

const MAX_BYTES = 125_000
async function readJson(res: Response): Promise<J | null> {
  if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) return null
  const t = await res.text()
  if (t.length > MAX_BYTES) return null
  try { return JSON.parse(t) } catch { return null }
}

export function createLiveCity(d: LiveCityDeps): CityApi {
  const now = d.now ?? Date.now, random = d.random ?? Math.random
  const call = async (kind: 'read' | 'write', action: 'city-admin' | 'city-unit', op: string, args: J = {}) => { try { return await d.account(kind, action, { op, args }) } catch (e) { throw locked(e) } }
  const admin = (kind: 'read' | 'write', op: string, args: J = {}) => call(kind, 'city-admin', op, args)
  const unit = (kind: 'read' | 'write', op: string, args: J = {}) => call(kind, 'city-unit', op, args)
  const pub = (path: string) => new URL(`/storage/v1/object/public/givemitz-public-snapshots/${path}`, d.projectUrl).href
  const okDone = (x: J) => { if (x?.ok !== true) bad() }

  const badges = new Map<string, Promise<CityBadge | null>>()
  const readBadge = async (campaignId: string): Promise<CityBadge | null> => {
      if (!UUID.test(campaignId)) return null
      // one CDN read per campaign per 10 minutes in this tab (most campaigns have no badge: a 404 is remembered too)
      const k = `gm:city:badge:v1:${campaignId.toLowerCase()}`
      try { const c = JSON.parse(sessionStorage.getItem(k) ?? 'null'); if (c && now() - c.at < 600_000) return c.badge as CityBadge | null } catch { /* no cache */ }
      const keep = (badge: CityBadge | null) => { try { sessionStorage.setItem(k, JSON.stringify({ at: now(), badge })) } catch { /* private mode */ } return badge }
      try {
        const res = await d.fetchImpl(pub(`city-badges/${campaignId.toLowerCase()}.json`), { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'default' })
        if (!res.ok) return keep(null)
        const x = await readJson(res)
        const c = x?.city
        if (x?.version !== 1 || x.campaign_id !== campaignId.toLowerCase() || !isObj(c) || !SLUG.test(c.slug) || !MODES.includes(c.mode) || !PHASES.includes(c.phase) || typeof c.name !== 'string' || typeof c.city_name !== 'string') return keep(null)
        return keep({ cityName: c.city_name.slice(0, 40), name: c.name.slice(0, 80), slug: c.slug, mode: c.mode, phase: c.phase, demo: false } satisfies CityBadge)
      } catch { return null }
  }
  return {
    mode: 'live',
    async list() { const x = await admin('read', 'list'); if (!Array.isArray(x?.cities)) bad(); return x.cities.map(cityFrom) },
    async create(spec) { return cityFrom((await admin('write', 'create', specWire(spec)))?.city) },
    async get(id) {
      const x = await admin('read', 'get', { city_id: id })
      if (!isObj(x) || !Array.isArray(x.members) || !Array.isArray(x.invites) || !Array.isArray(x.messages)) bad()
      return {
        city: cityFrom(x.city), board: boardFrom(x.board), demo: false, publishedAt: x.published_at ?? null, generatedAt: s(x.generated_at, 40),
        members: x.members.map((m: J): CityMember => ({ key: s(m.key, 40), name: s(m.name, 60), kind: m.kind, status: m.status, population: nn(m.population), consentedAt: s(m.consented_at, 40), activatedAt: m.activated_at ?? null, endedAt: m.ended_at ?? null, invite: m.invite ?? null })),
        invites: x.invites.map(inviteFrom), messages: x.messages.map((m: J) => ({ id: s(m.id, 40), text: s(m.text, 200), createdAt: s(m.created_at, 40) })),
      } satisfies CityState
    },
    async update(id, version, spec) { return cityFrom((await admin('write', 'update', { city_id: id, version, ...specWire(spec) }))?.city) },
    async publish(id) { return cityFrom((await admin('write', 'publish', { city_id: id }))?.city) },
    async end(id) { return cityFrom((await admin('write', 'end', { city_id: id }))?.city) },
    async invite(id, o) {
      const code = newInviteCode()
      const x = await admin('write', 'invite', { city_id: id, token_hash: await inviteHash(code), label: o.label.trim(), kind: o.kind, max_uses: o.maxUses, days: o.days })
      if (!isObj(x?.invite)) bad()
      return { invite: inviteFrom(x.invite), code, link: joinLink(code) }
    },
    async revokeInvite(id, inviteId) { okDone(await admin('write', 'invite-revoke', { city_id: id, invite_id: inviteId })) },
    async decide(id, key, dd) { okDone(await admin('write', `member-${dd}`, { city_id: id, member_id: key })) },
    async addMessage(id, text) { const x = await admin('write', 'message-add', { city_id: id, text: text.trim() }); if (typeof x?.id !== 'string') bad() },
    async removeMessage(id, mid) { okDone(await admin('write', 'message-remove', { city_id: id, message_id: mid })) },
    async exportBoard(id) { const x = await admin('read', 'export', { city_id: id }); return { city: cityFrom(x?.city), board: boardFrom(x?.board), generatedAt: s(x?.generated_at, 40) } },

    async preview(code) {
      const x = await unit('read', 'preview', { token_hash: await inviteHash(code) })
      const c = x?.city
      if (!isObj(c) || !MODES.includes(c.mode) || !Array.isArray(x.campaigns) || x.consent_version !== CONSENT_VERSION) bad()
      return {
        city: { name: s(c.name, 80), cityName: s(c.city_name, 40), mode: c.mode, metric: c.metric, impactUnit: c.impact_unit ?? null, normalization: c.normalization, minParticipants: n(c.min_participants), startsAt: s(c.starts_at, 40), endsAt: s(c.ends_at, 40), description: s(c.description ?? '') },
        invite: { kind: KINDS.includes(x.invite?.kind) ? x.invite.kind : bad(), needsApproval: x.invite.needs_approval === true, expiresAt: s(x.invite.expires_at, 40) },
        consentVersion: CONSENT_VERSION, demo: false,
        campaigns: x.campaigns.map((k: J) => ({ id: s(k.id, 40), name: s(k.name, 100), status: s(k.status, 20), inCity: k.in_city === true })),
      } satisfies JoinPreview
    },
    async join(code, o) {
      const x = await unit('write', 'join', { token_hash: await inviteHash(normalizeInviteCode(code)), campaign_id: o.campaignId, consent: true, consent_version: CONSENT_VERSION,
        ...(o.displayName.trim() ? { display_name: o.displayName.trim() } : {}), ...(o.population ? { population: o.population } : {}) })
      if (!['requested', 'active'].includes(x?.status)) bad()
      return { status: x.status, replayed: x.replayed === true }
    },
    async status(campaignId) {
      const x = await unit('read', 'status', { campaign_id: campaignId })
      if (!isObj(x) || !('membership' in x)) bad()
      const m = x.membership
      if (m === null) return null
      if (!isObj(m) || !isObj(m.city)) bad()
      return { status: m.status, kind: m.kind, displayName: s(m.display_name, 60), population: nn(m.population), consentedAt: s(m.consented_at, 40),
        city: { name: s(m.city.name, 80), cityName: s(m.city.city_name, 40), mode: m.city.mode, slug: m.city.slug ?? null, phase: m.city.phase, metric: m.city.metric, normalization: m.city.normalization } } satisfies UnitMembership
    },
    async leave(campaignId) { const x = await unit('write', 'leave', { campaign_id: campaignId }); if (x?.ok !== true) bad() },

    watchPublic(slug, listener) {
      if (!/^city-[a-z0-9]{10}$/.test(slug)) { listener({ status: 'unavailable', code: 'NOT_AVAILABLE' }); return () => {} }
      let alive = true, timer: number | null = null, last = -Infinity, failures = 0, shown: CityPublic | null = null
      const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
      const schedule = (ms: number) => { if (timer !== null) window.clearTimeout(timer); timer = window.setTimeout(load, ms) }
      async function load() {
        if (!alive) return
        if (!visible()) { schedule(30_000); return }
        let v: CityView
        try {
          const res = await storage404(d.fetchImpl)(pub(`cities/${slug}.json`), { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'default' })
          if ([403, 404, 410].includes(res.status)) v = { status: 'unavailable', code: 'NOT_AVAILABLE' }
          else if (!res.ok) throw new Error('TEMPORARY')
          else {
            const data = cityPublicFrom((await readJson(res)) ?? {}, slug, now())
            // an older object (a CDN edge behind another) never replaces a newer one already shown
            v = !data ? { status: 'unavailable', code: 'INVALID_OR_EXPIRED' } : { status: 'ready', data: data.generatedAt >= last ? data : shown ?? data }
            if (data && data.generatedAt >= last) { last = data.generatedAt; shown = data }
            failures = 0
          }
        } catch { failures = Math.min(5, failures + 1); v = { status: 'unavailable', code: 'TEMPORARY' } }
        if (!alive) return
        listener(v)
        // the same cadence as the campaign snapshots: never more often than the CDN object is refreshed
        schedule(v.status === 'ready' ? 90_000 + Math.floor(random() * 30_000) : Math.min(300_000, 15_000 * 2 ** failures) + Math.floor(random() * 15_000))
      }
      listener({ status: 'loading' }); void load()
      return () => { alive = false; if (timer !== null) window.clearTimeout(timer) }
    },
    badge(campaignId) {
      // the page's first settling and the badge itself ask at the same moment: one read answers both
      const going = badges.get(campaignId) ?? readBadge(campaignId).finally(() => badges.delete(campaignId))
      badges.set(campaignId, going)
      return going
    },
  }
}
