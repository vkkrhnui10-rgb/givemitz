/**
 * LIVE tehillim / wheel / tickets on top of campaign-api (routes: _shared/campaign-extras.mjs, server: R73/R74/R75).
 * Owner/staff calls go through the live adapter's scoped runtime; participant calls use the report transport with this device's
 * credential. Every answer is checked; a malformed one is UNCERTAIN, never shown as success.
 */
import type { ExtrasApi, TehillimCounts, TehillimMode, TehillimOwner, WheelOwner, WheelSlice } from '../extras'
import { ForbiddenError, RateLimitedError, RejectedError, UnavailableError, UncertainError } from '../contracts'

type J = Record<string, any>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const bad = (): never => { throw new UncertainError('INVALID_ACK') }
const n = (v: unknown, min = 0, max = 1e9) => (Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : bad())
const MODES: TehillimMode[] = ['site', 'book', 'both']

export interface LiveExtrasDeps {
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  transport(body: J): Promise<{ status: number; data: any; retryAfterMs?: number }>
  findProfile(campaignId: string, profileId: string): { runId: string; profileId: string; deviceToken: string } | null
}

const counts = (x: J): TehillimCounts | { enabled: false } => {
  if (!isObj(x)) return bad()
  if (x.enabled === false && !('round' in x)) return { enabled: false }
  if (typeof x.enabled !== 'boolean' || !MODES.includes(x.mode)) bad()
  return { enabled: x.enabled, mode: x.mode, round: n(x.round, 1), booksDone: n(x.books_done), read: n(x.read, 0, 150), reading: n(x.reading, 0, 150), free: n(x.free, 0, 150) }
}
const ownerView = (x: J): TehillimOwner => {
  if (!isObj(x) || x.configured !== true) return bad()
  const c = counts(x)
  if (!('round' in c)) return bad()
  return { ...c, configured: true, pending: (Array.isArray(x.pending) ? x.pending : []).map((q: J) => ({ id: UUID.test(q?.id) ? q.id : bad(), name: String(q.name ?? ''), chapters: Array.isArray(q.chapters) ? q.chapters.filter((v: unknown) => Number.isSafeInteger(v)) : [], at: typeof q.at === 'string' ? q.at : null })) }
}
const slices = (s: unknown): WheelSlice[] => (Array.isArray(s) ? s.map((v: J) => ({ label: typeof v?.label === 'string' ? v.label : bad(), points: n(v?.points, 0, 100) })) : bad())
const onOff = (x: J): boolean => (isObj(x) && typeof x.enabled === 'boolean' ? x.enabled : bad())
const wheelOwner = (x: J): WheelOwner => (isObj(x) && typeof x.enabled === 'boolean' ? { enabled: x.enabled, slices: slices(x.slices), spunToday: n(x.spun_today) } : bad())

function participantError(res: { status: number; data: any; retryAfterMs?: number }): Error {
  const code = typeof res.data?.code === 'string' ? res.data.code : ''
  if (res.status === 403) return new ForbiddenError()
  if (res.status === 409 && code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (res.status === 400) return new UnavailableError('MODULE_NOT_CONNECTED') // our requests are checked before sending
  if (res.status === 429) return new RateLimitedError((res.retryAfterMs ?? 0) / 1000)
  if (res.status >= 500) return new UncertainError(code || 'UNAVAILABLE')
  return new RejectedError(code || 'REJECTED')
}

export function createLiveExtras(d: LiveExtrasDeps): ExtrasApi {
  const need = (...ids: string[]) => { if (ids.some((i) => !UUID.test(i))) throw new RejectedError('INVALID_ID') }
  const own = async <T,>(kind: 'read' | 'write', cid: string, action: string, body: J, map: (x: any) => T): Promise<T> => {
    need(cid)
    let x: any
    try { x = await d.owner(kind, cid, action, body) } catch (e) { throw e instanceof RejectedError && e.code === 'MODULE_LOCKED' ? new UnavailableError('MODULE_NOT_CONNECTED') : e }
    try { return map(x) } catch { throw new UncertainError('INVALID_ACK') }
  }
  const part = async <T,>(cid: string, pid: string, action: string, extra: J, map: (x: any) => T): Promise<T> => {
    need(cid, pid)
    const p = d.findProfile(cid, pid)
    if (!p) throw new ForbiddenError()
    let res: { status: number; data: any; retryAfterMs?: number }
    try { res = await d.transport({ action, campaign_id: cid, run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken, ...extra }) } catch { throw new UncertainError() }
    if (res.status !== 200) throw participantError(res)
    try { return map(res.data) } catch { throw new UncertainError('INVALID_ACK') }
  }
  const chapter = (c: number) => { if (!Number.isSafeInteger(c) || c < 1 || c > 150) throw new RejectedError('INVALID_CHAPTER') }
  return {
    async tehillimPublic(cid) {
      need(cid)
      let res: { status: number; data: any; retryAfterMs?: number }
      try { res = await d.transport({ action: 'public-tehillim', campaign_id: cid }) } catch { throw new UncertainError() }
      if (res.status !== 200) throw participantError(res)
      return counts(res.data)
    },
    tehillimMine: (cid, pid) => part(cid, pid, 'participant-tehillim-state', {}, (x) => {
      const c = counts(x)
      if (!('round' in c)) return c
      return { ...c, mine: Number.isSafeInteger(x.mine) ? x.mine : null, myPending: Number(x.my_pending) || 0, freeChapters: Array.isArray(x.free_chapters) ? x.free_chapters.filter((v: unknown) => Number.isSafeInteger(v)) : [] }
    }),
    tehillimClaim: (cid, pid) => part(cid, pid, 'participant-tehillim-claim', {}, (x) => (['off', 'claimed', 'all_taken'].includes(x?.state) ? { state: x.state, ...(x.state === 'claimed' ? { chapter: n(x.chapter, 1, 150) } : {}) } : bad())),
    async tehillimRelease(cid, pid, c) { chapter(c); await part(cid, pid, 'participant-tehillim-release', { chapter: c }, () => undefined) },
    async tehillimDone(cid, pid, c) { chapter(c); return part(cid, pid, 'participant-tehillim-done', { chapter: c }, (x) => ({ counted: x?.counted === true, bookCompleted: x?.book_completed === true })) },
    async tehillimBook(cid, pid, chapters) {
      if (!chapters.length || chapters.length > 150 || new Set(chapters).size !== chapters.length) throw new RejectedError('INVALID_CHAPTER')
      chapters.forEach(chapter)
      return part(cid, pid, 'participant-tehillim-book', { chapters }, (x) => ({ pending: n(x?.pending, 1, 150) }))
    },
    tehillimOwner: (cid) => own('read', cid, 'admin-tehillim-get', {}, (x) => (x?.configured === false ? { configured: false as const } : ownerView(x))),
    tehillimSave: (cid, v) => own('write', cid, 'admin-tehillim-save', { tehillim: { enabled: v.enabled, mode: v.mode } }, ownerView),
    async tehillimDecide(cid, requestId, approve) { need(requestId); return own('write', cid, 'admin-tehillim-decide', { request_id: requestId, approve }, ownerView) },
    wheelState: (cid, pid) => part(cid, pid, 'participant-wheel-state', {}, (x) => (x?.enabled !== true ? { enabled: false, slices: [], mine: null, recent: [] } : {
      enabled: true, slices: slices(x.slices), mine: isObj(x.mine) ? { slice: n(x.mine.slice, 0, 11), label: String(x.mine.label), points: n(x.mine.points, 0, 100) } : null,
      recent: Array.isArray(x.recent) ? x.recent.map((r: J) => ({ name: String(r.name), label: String(r.label) })) : [],
    })),
    wheelSpin: (cid, pid) => part(cid, pid, 'participant-wheel-spin', {}, (x) => ({ slice: n(x?.slice, 0, 11), label: typeof x?.label === 'string' ? x.label : bad(), points: n(x?.points, 0, 100), again: x?.again === true })),
    wheelOwner: (cid) => own('read', cid, 'admin-wheel-get', {}, wheelOwner),
    async wheelSave(cid, v) {
      if (v.slices.length < 2 || v.slices.length > 12 || v.slices.some((s) => !s.label.trim() || s.label.trim().length > 14 || !Number.isSafeInteger(s.points) || s.points < 0 || s.points > 100)) throw new RejectedError('INVALID_WHEEL')
      return own('write', cid, 'admin-wheel-save', { wheel: { enabled: v.enabled, slices: v.slices.map((s) => ({ label: s.label.trim(), points: s.points })) } }, wheelOwner)
    },
    myTickets: (cid, pid) => part(cid, pid, 'participant-tickets', {}, (x) => {
      if (!isObj(x) || typeof x.counts_in_final !== 'boolean') return bad()
      return {
        daily: n(x.daily, 0, 1e7), tasks: n(x.tasks, 0, 1e10), manager: n(x.manager, 0, 1e6), total: n(x.total, 0, 1e10), countsInFinal: x.counts_in_final,
        finalTickets: n(x.final_tickets, 0, 1e10), finalPool: n(x.final_pool, 0, 1e10), chancePct: Math.max(0, Math.min(100, Number(x.chance_pct) || 0)),
        grants: Array.isArray(x.grants) ? x.grants.slice(0, 20).map((g: J) => ({ tickets: n(g.tickets, 1, 100), reason: String(g.reason).slice(0, 120), at: typeof g.at === 'string' ? g.at : null })) : [],
        wins: Array.isArray(x.wins) ? x.wins.slice(0, 40).map((w: J) => ({ prize: String(w.prize).slice(0, 200), day: typeof w.day === 'string' ? w.day : null })) : [],
      }
    }),
    async ticketTable(cid, runId, q) {
      need(runId)
      const query = (q ?? '').trim().slice(0, 40)
      return own('read', cid, 'admin-tickets', { run_id: runId, ...(query ? { q: query } : {}) }, (x) => {
        if (!isObj(x) || !Array.isArray(x.rows) || typeof x.counts_in_final !== 'boolean') return bad()
        return {
          people: n(x.people), tickets: n(x.tickets, 0, 1e10), countsInFinal: x.counts_in_final,
          rows: x.rows.map((r: J) => ({ profileId: String(r.profile_id), name: String(r.name), daily: n(r.daily), tasks: n(r.tasks, 0, 1e10), manager: n(r.manager, 0, 1e6), total: n(r.total, 0, 1e10) })),
        }
      })
    },
    async grantTickets(cid, v) {
      need(v.runId); need(v.profileId); need(v.requestId)
      const reason = v.reason.trim()
      if (!Number.isSafeInteger(v.tickets) || v.tickets < 1 || v.tickets > 100 || reason.length < 1 || reason.length > 120) throw new RejectedError('INVALID_GRANT')
      return own('write', cid, 'admin-tickets-grant', { run_id: v.runId, profile_id: v.profileId, request_id: v.requestId, tickets: v.tickets, reason }, (x) => ({ tickets: n(x?.tickets, 1, 100), manualTotal: n(x?.manual_total, 0, 1000), alreadyGranted: x?.already_granted === true }))
    },
    // R80: owner switch + the guide/teacher screen (the database checks the role and the group)
    staffTicketsOn: (cid) => own('read', cid, 'admin-tickets-staff-state', {}, onOff),
    setStaffTickets: (cid, enabled) => own('write', cid, 'admin-tickets-staff-set', { enabled: enabled === true }, onOff),
    async staffTickets(cid, runId) {
      need(runId)
      return own('read', cid, 'staff-tickets', { run_id: runId }, (x) => {
        if (!isObj(x) || typeof x.enabled !== 'boolean' || !UUID.test(x.group_id) || !Array.isArray(x.rows) || x.rows.length > 500) return bad()
        return {
          enabled: x.enabled, groupId: x.group_id, givenToday: n(x.given_today, 0, 1000), leftToday: n(x.left_today, 0, 30), perStudentDay: n(x.per_student_day, 1, 5), perGrant: n(x.per_grant, 1, 5),
          rows: x.rows.map((r: J) => ({ profileId: UUID.test(r?.profile_id) ? r.profile_id : bad(), name: typeof r.name === 'string' ? r.name.slice(0, 80) : bad(), manual: n(r.manual, 0, 1000), mineToday: n(r.mine_today, 0, 5) })),
        }
      })
    },
    async staffGrant(cid, v) {
      need(v.runId); need(v.profileId); need(v.requestId)
      const reason = v.reason.trim()
      if (!Number.isSafeInteger(v.tickets) || v.tickets < 1 || v.tickets > 5 || reason.length < 1 || reason.length > 120) throw new RejectedError('INVALID_STAFF_GRANT')
      return own('write', cid, 'staff-tickets-grant', { run_id: v.runId, profile_id: v.profileId, request_id: v.requestId, tickets: v.tickets, reason }, (x) => ({ tickets: n(x?.tickets, 1, 5), leftToday: n(x?.left_today, 0, 30), alreadyGranted: typeof x?.already_granted === 'boolean' ? x.already_granted : bad() }))
    },
  }
}
