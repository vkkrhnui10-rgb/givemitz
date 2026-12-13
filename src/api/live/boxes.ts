/**
 * LIVE surprise boxes (ws-boxes) on top of campaign-api (routes: _shared/surprise-boxes.mjs, server: R56).
 * Owner/staff calls go through the live adapter's scoped runtime (its error mapping); participant calls use the report transport
 * with this device's stored credential. Every answer is checked; a malformed one is UNCERTAIN, never shown as success.
 * Request ids for grant/open are kept on this device until the server answers, so an explicit retry is the SAME request.
 */
import type { BoxDef, BoxDesign, BoxEvent, BoxGrantRow, BoxInput, BoxReward, BoxesApi, BoxTrigger, MyBox, RevealItem, TriggerKind } from '../boxes'
import { BOX_DESIGNS, boxInputError, cleanInput, grantReqKey, openReqKey, catchConfigError } from '../boxes'
import type { CatchConfig, CatchPhase, CatchState } from '../boxes'
import { ForbiddenError, RejectedError, UnavailableError, UncertainError, RateLimitedError } from '../contracts'

type J = Record<string, any>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const design = (d: unknown): BoxDesign => (BOX_DESIGNS.includes(d as BoxDesign) ? (d as BoxDesign) : 'gift')
const bad = (): never => { throw new UncertainError('INVALID_ACK') }

export interface LiveBoxesDeps {
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  transport(body: J): Promise<{ status: number; data: any }>
  findProfile(campaignId: string, profileId: string): { runId: string; profileId: string; deviceToken: string } | null
  local: Storage
}

const toReward = (r: J): BoxReward => {
  switch (r.kind) {
    case 'points': return { kind: 'points', amount: Number(r.amount) }
    case 'prize': return { kind: 'prize', name: String(r.name) }
    case 'code': return { kind: 'code', label: String(r.label) }
    case 'text': case 'greeting': return { kind: r.kind, text: String(r.text) }
    case 'badge': return { kind: 'badge', name: String(r.name), icon: String(r.icon) }
    case 'content': return { kind: 'content', title: String(r.title), body: String(r.body) }
    case 'unlock_mission': return { kind: 'unlock_mission', missionId: String(r.mission_id) }
    case 'ticket': return { kind: 'ticket', label: String(r.label) }
    // staff see the kinds only: keep the kind, never invent values
    default: return bad()
  }
}
const toBox = (b: J): BoxDef => {
  if (!isObj(b) || !UUID.test(b.id) || !Number.isSafeInteger(b.version) || !Array.isArray(b.rewards) || !isObj(b.trigger)) bad()
  const trigger: BoxTrigger = { kind: b.trigger.kind as TriggerKind, ...(Number.isSafeInteger(b.trigger.value) ? { value: b.trigger.value } : {}), ...(typeof b.trigger.mission_id === 'string' ? { missionId: b.trigger.mission_id } : {}) }
  return {
    id: b.id, version: b.version, design: design(b.design), title: String(b.title), teaser: String(b.teaser ?? ''),
    mode: b.mode === 'draw' ? 'draw' : 'all', ...(Array.isArray(b.weights) ? { weights: b.weights.map(Number) } : {}),
    rewards: b.rewards.map((r: J) => (Object.keys(r).length === 1 ? ({ kind: r.kind } as BoxReward) : toReward(r))), trigger,
    prizeStock: Number.isSafeInteger(b.prize_stock) ? b.prize_stock : null, maxGrants: Number.isSafeInteger(b.max_grants) ? b.max_grants : null, active: b.active === true,
    prizeReserved: b.prize_reserved ?? 0, grantedCount: b.granted_count ?? 0, openedCount: b.opened_count ?? 0, codesTotal: b.codes_total ?? 0, codesLeft: b.codes_left ?? 0,
  }
}
const toInput = (x: BoxInput): J => ({
  design: x.design, mode: x.mode ?? 'all', ...(x.mode === 'draw' ? { weights: x.weights } : {}), title: x.title, teaser: x.teaser, prize_stock: x.prizeStock, max_grants: x.maxGrants, active: x.active,
  rewards: x.rewards.map((r) => (r.kind === 'unlock_mission' ? { kind: r.kind, mission_id: r.missionId } : r)),
  trigger: { kind: x.trigger.kind, ...(x.trigger.value !== undefined && x.trigger.kind !== 'manual' && x.trigger.kind !== 'personal_goal' && x.trigger.kind !== 'special_mission' ? { value: x.trigger.value } : {}), ...(x.trigger.kind === 'special_mission' ? { mission_id: x.trigger.missionId } : {}) },
})
const toReveal = (r: J): RevealItem => {
  switch (r.kind) {
    case 'code': return { kind: 'code', label: String(r.label), code: String(r.code) }
    case 'unlock_mission': return { kind: 'unlock_mission', missionId: String(r.mission_id), title: String(r.title ?? '') }
    case 'ticket': return { kind: 'ticket', label: String(r.label), number: Number(r.number) }
    case 'points': case 'prize': case 'text': case 'greeting': case 'badge': case 'content': return toReward(r) as RevealItem
    default: return bad()
  }
}
const toGrant = (g: J): BoxGrantRow => ({
  grantId: g.grant_id, boxId: g.box_id, title: String(g.title), design: design(g.design), profileId: g.profile_id, alias: String(g.alias), groupId: g.group_id ?? null,
  source: g.source === 'manual' ? 'manual' : 'auto', state: g.state === 'OPENED' ? 'opened' : 'sealed', grantedAt: g.granted_at, openedAt: g.opened_at ?? null,
  points: g.points ?? 0, prizeName: g.prize_name ?? null, prizeState: g.prize_state ?? null,
})

/** Owner-side: the routes are missing (old campaign-api) or R56 is not applied -> "not connected yet", never a failure. */
function ownerError(e: unknown): Error {
  if (e instanceof RejectedError && e.code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  return e as Error
}
function participantError(res: { status: number; data: any; retryAfterMs?: number }): Error {
  const code = typeof res.data?.code === 'string' ? res.data.code : ''
  if (res.status === 403) return new ForbiddenError()
  if (res.status === 409 && code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  // our requests are validated before sending: a 400 here means this campaign-api has no box routes yet
  if (res.status === 400) return new UnavailableError('MODULE_NOT_CONNECTED')
  if (res.status === 429) return new RateLimitedError((res.retryAfterMs ?? 0) / 1000) // ws-infra (R62)
  if (res.status >= 500) return new UncertainError(code || 'UNAVAILABLE')
  return new RejectedError(code || 'REJECTED')
}

const PHASES: CatchPhase[] = ['off', 'before', 'waiting', 'live', 'missed', 'taken']
const toCatch = (x: J): CatchConfig => {
  if (!isObj(x) || typeof x.configured !== 'boolean') bad()
  if (!x.configured) return { configured: false, enabled: false, kind: 'button', startHour: 9, endHour: 18, boxId: null, todayWinner: null }
  return { configured: true, enabled: x.enabled === true, kind: x.kind === 'fruit' ? 'fruit' : 'button', startHour: Number(x.start_hour), endHour: Number(x.end_hour), boxId: typeof x.box_id === 'string' && UUID.test(x.box_id) ? x.box_id : null, todayWinner: typeof x.today_winner === 'string' ? x.today_winner : null }
}

export function createLiveBoxes(d: LiveBoxesDeps): BoxesApi {
  const need = (...ids: string[]) => { if (ids.some((i) => !UUID.test(i))) throw new RejectedError('INVALID_ID') }
  const owner = async <T,>(kind: 'read' | 'write', cid: string, action: string, body: J, map: (x: any) => T): Promise<T> => {
    let x: any
    try { x = await d.owner(kind, cid, action, body) } catch (e) { throw action === 'admin-boxes' && e instanceof RejectedError && e.code === 'INVALID_INPUT' ? new UnavailableError('MODULE_NOT_CONNECTED') : ownerError(e) }
    try { return map(x) } catch { throw kind === 'write' ? new UncertainError('INVALID_ACK') : new UncertainError('INVALID_ACK') }
  }
  const cred = (cid: string, pid: string) => { const p = d.findProfile(cid, pid); if (!p) throw new ForbiddenError(); return p }
  const slot = (k: string) => { const v = d.local.getItem(k); if (v && UUID.test(v)) return v; const n = crypto.randomUUID(); d.local.setItem(k, n); return n }

  return {
    mode: 'live',
    async list(cid) {
      need(cid)
      // an older campaign-api answers 400 (unknown action) for the list: that is "not connected yet", never a failure
      return owner('read', cid, 'admin-boxes', {}, (x) => {
        if (!Array.isArray(x?.boxes)) bad()
        return { role: String(x.role), canManage: x.can_manage === true, editable: x.editable === true, boxes: x.boxes.map(toBox), hiddenMissions: (x.hidden_missions ?? []).filter((m: unknown) => typeof m === 'string'), levels: (x.levels ?? []).filter(Number.isSafeInteger), demo: false }
      })
    },
    async save(cid, input, existing) {
      need(cid); if (existing) need(existing.id)
      const err = boxInputError(input)
      if (err) throw new RejectedError('INVALID_BOX', err)
      return owner('write', cid, 'admin-box-save', { box: toInput(cleanInput(input)), ...(existing ? { box_id: existing.id, expected_version: existing.version } : {}) }, (x) => toBox(x?.box))
    },
    async addCodes(cid, boxId, codes) {
      need(cid, boxId)
      const list = [...new Set(codes.map((c) => c.trim()).filter(Boolean))]
      if (!list.length || list.length > 200 || list.some((c) => c.length > 64 || /[<>\s\u0000-\u001f\u007f]/.test(c))) throw new RejectedError('INVALID_CODES', 'קודים: עד 200 בכל פעם, כל קוד עד 64 תווים בלי רווחים.')
      return owner('write', cid, 'admin-box-codes', { box_id: boxId, codes: list }, (x) => { if (!Number.isSafeInteger(x?.added)) bad(); return { added: x.added, total: x.total, left: x.left } })
    },
    async grant(cid, boxId, profileId) {
      need(cid, boxId, profileId)
      const k = grantReqKey(cid, boxId, profileId)
      const r = await owner('write', cid, 'admin-box-grant', { box_id: boxId, profile_id: profileId, request_id: slot(k) }, (x) => { if (!UUID.test(x?.grant_id) || typeof x?.replayed !== 'boolean') bad(); return { grantId: x.grant_id as string, replayed: x.replayed as boolean, points: Number(x.points) || 0 } })
      d.local.removeItem(k)
      return r
    },
    async grants(cid, filter, cursor) {
      need(cid)
      return owner('read', cid, 'admin-box-grants', { filter, limit: 50, ...(cursor ? { before: cursor.before, before_id: cursor.beforeId } : {}) }, (x) => {
        if (!Array.isArray(x?.grants)) bad()
        return { grants: x.grants.map(toGrant), next: x.next ? { before: x.next.before, beforeId: x.next.before_id } : null }
      })
    },
    async redeem(cid, grantId, state) {
      need(cid, grantId)
      return owner('write', cid, 'admin-box-redeem', { grant_id: grantId, state }, (x) => { if (x?.prize_state !== state || typeof x?.changed !== 'boolean') bad(); return { prizeState: state, changed: x.changed as boolean } })
    },
    async history(cid) {
      need(cid)
      return owner('read', cid, 'admin-box-history', { limit: 100 }, (x) => {
        if (!Array.isArray(x?.events)) bad()
        return x.events.map((e: J): BoxEvent => ({ id: e.id, action: String(e.action), subjectId: e.subject_id ?? null, actor: e.actor, metadata: isObj(e.metadata) ? e.metadata : {}, at: e.at }))
      })
    },
    async setHidden(cid, missionId, hidden) {
      need(cid, missionId)
      return owner('write', cid, 'admin-box-hidden', { mission_id: missionId, hidden }, (x) => { if (x?.hidden !== hidden || typeof x?.changed !== 'boolean') bad(); return { hidden, changed: x.changed as boolean } })
    },
    async mine(cid, pid) {
      need(cid, pid)
      const p = cred(cid, pid)
      let res: { status: number; data: any }
      try { res = await d.transport({ action: 'participant-boxes', campaign_id: cid, run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken }) } catch { throw new UncertainError() }
      if (res.status !== 200) throw participantError(res)
      const x = res.data
      if (!Array.isArray(x?.boxes) || !Array.isArray(x?.next) || !Array.isArray(x?.missions) || !isObj(x?.streak)) bad()
      return {
        boxes: x.boxes.map((b: J): MyBox => ({ grantId: b.grant_id, design: design(b.design), title: String(b.title), teaser: String(b.teaser ?? ''), state: b.state === 'OPENED' ? 'opened' : 'sealed', grantedAt: b.granted_at, openedAt: b.opened_at ?? null,
          content: b.state === 'OPENED' && Array.isArray(b.content) ? b.content.map(toReveal) : null, prizeState: b.prize_state ?? null })),
        ownPoints: Number(x.own_points) || 0,
        next: x.next.map((n: J) => ({ design: design(n.design), title: String(n.title), teaser: String(n.teaser ?? ''), kind: n.kind === 'level' ? 'level' as const : 'points' as const, at: Number(n.at), level: Number.isSafeInteger(n.level) ? n.level : null })),
        missions: x.missions.map((m: J) => ({ id: String(m.id), title: String(m.title), description: String(m.description ?? ''), points: Number(m.points_per_step) || 0 })),
        streak: { current: Number(x.streak.current) || 0, best: Number(x.streak.best) || 0 }, demo: false,
      }
    },
    async catchGet(cid) { need(cid); return owner('read', cid, 'admin-box-catch-get', {}, toCatch) },
    async catchSave(cid, c) {
      need(cid); if (c.boxId) need(c.boxId)
      const err = catchConfigError(c)
      if (err) throw new RejectedError('INVALID_CATCH', err)
      return owner('write', cid, 'admin-box-catch-save', { catch: { enabled: c.enabled, kind: c.kind, start_hour: c.startHour, end_hour: c.endHour, box_id: c.boxId } }, toCatch)
    },
    async catchState(cid, pid): Promise<CatchState> {
      need(cid, pid)
      const p = cred(cid, pid)
      let res: { status: number; data: any }
      try { res = await d.transport({ action: 'participant-box-catch-state', campaign_id: cid, run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken }) } catch { throw new UncertainError() }
      if (res.status !== 200) throw participantError(res)
      const x = res.data
      if (!isObj(x) || !PHASES.includes(x.phase)) bad()
      return { phase: x.phase, kind: x.kind === 'fruit' ? 'fruit' : 'button', startHour: Number(x.start_hour) || 0, endHour: Number(x.end_hour) || 0, ...(typeof x.winner === 'string' ? { winner: x.winner } : {}), ...(x.phase === 'taken' ? { youWon: x.you_won === true } : {}) }
    },
    async catchClaim(cid, pid) {
      need(cid, pid)
      const p = cred(cid, pid)
      let res: { status: number; data: any }
      try { res = await d.transport({ action: 'participant-box-catch-claim', campaign_id: cid, run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken }) } catch { throw new UncertainError() }
      if (res.status !== 200) throw participantError(res)
      if (typeof res.data?.won !== 'boolean' || !PHASES.includes(res.data?.phase)) bad()
      return { won: res.data.won, phase: res.data.phase }
    },
    async open(cid, pid, grantId) {
      need(cid, pid, grantId)
      const p = cred(cid, pid)
      const k = openReqKey(cid, pid, grantId)
      let res: { status: number; data: any }
      try { res = await d.transport({ action: 'participant-box-open', campaign_id: cid, run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken, grant_id: grantId, request_id: slot(k) }) } catch { throw new UncertainError() }
      if (res.status !== 200) throw participantError(res)
      const x = res.data
      if (String(x?.grant_id).toLowerCase() !== grantId.toLowerCase() || x?.state !== 'OPENED' || !Array.isArray(x?.content) || typeof x?.replayed !== 'boolean') bad()
      d.local.removeItem(k)
      return { grantId, design: design(x.design), title: String(x.title), content: x.content.map(toReveal), prizeState: x.prize_state ?? null, replayed: x.replayed }
    },
  }
}
