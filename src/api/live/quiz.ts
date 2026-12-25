/**
 * LIVE GiveMitz Live (quizzes) on campaign-api (routes: _shared/live-quiz.mjs, server: R72).
 * Owner/host calls go through the scoped runtime (its auth and error mapping); participant and public calls use the
 * report transport. Answers carry no score: the server judges them; views are rebuilt by the same engine code.
 */
import type { MediaServer } from '../../features/quiz/media'
import type { HostAction, HostView, MyView, PublicView, Quiz, RunReport } from '../../features/quiz/engine'
import type { Channel, CodeLookup, PhoneLine, PlayerState, QuizApi, QuizDraft, QuizTeaser, RunSummary } from '../quiz'
import { ForbiddenError, RateLimitedError, RejectedError, UnavailableError, UncertainError } from '../contracts'

type J = Record<string, any>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const need = (...ids: string[]) => { for (const i of ids) if (!UUID.test(i)) throw new RejectedError('INVALID_ID') }
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const bad = (): never => { throw new UncertainError('INVALID_ACK') }

export interface LiveQuizDeps {
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  transport(body: J): Promise<{ status: number; data: any; retryAfterMs?: number }>
  findProfile(campaignId: string, profileId: string): { runId: string; profileId: string; deviceToken: string } | null
  hostName(): string
  /** public campaign media; absent when this build did not accept it */
  uploadImage?(campaignId: string, file: File): Promise<{ url: string }>
}

function pErr(res: { status: number; data: any; retryAfterMs?: number }): Error {
  const code = typeof res.data?.code === 'string' ? res.data.code : ''
  if (res.status === 403) return code === 'REMOVED' || code === 'NOT_PLAYER' ? new RejectedError(code) : new ForbiddenError()
  if (res.status === 409 && code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (res.status === 404) return new RejectedError('NOT_FOUND')
  if (res.status === 429) return new RateLimitedError((res.retryAfterMs ?? 0) / 1000)
  if (res.status >= 500) return new UncertainError(code || 'UNAVAILABLE')
  return new RejectedError(code || 'REJECTED')
}
const oErr = (e: unknown): never => { if (e instanceof RejectedError && e.code === 'MODULE_LOCKED') throw new UnavailableError('MODULE_NOT_CONNECTED'); throw e }
const view = (v: unknown): PublicView => { if (!isObj(v) || typeof v.version !== 'number' || typeof v.state !== 'string') bad(); return v as PublicView }
const channel = (c: unknown): Channel | null => (isObj(c) && typeof c.topic === 'string' && typeof c.token === 'string' && typeof c.url === 'string' ? (c as Channel) : null)

const phone = (p: unknown): PhoneLine | null => (isObj(p) && typeof p.number === 'string' ? { number: p.number, enabled: p.enabled === true, callers: Number(p.callers) || 0 } : null)

export function createLiveQuiz(d: LiveQuizDeps): QuizApi {
  const own = (kind: 'read' | 'write', cid: string, action: string, body: J) => d.owner(kind, cid, action, body).catch(oErr)
  const cred = (cid: string, pid: string) => { const p = d.findProfile(cid, pid); if (!p) throw new RejectedError('NOT_PARTICIPANT'); return p }
  const part = async (cid: string, pid: string, rid: string, action: string, extra: J = {}) => {
    need(cid, pid, rid)
    const p = cred(cid, pid)
    let res: { status: number; data: any; retryAfterMs?: number }
    try { res = await d.transport({ action, campaign_id: cid, run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken, live_run_id: rid, ...extra }) } catch { throw new UncertainError() }
    if (res.status !== 200) throw pErr(res)
    return res.data
  }
  const pub = async (body: J) => {
    let res: { status: number; data: any; retryAfterMs?: number }
    try { res = await d.transport(body) } catch { throw new UncertainError() }
    if (res.status === 404) return null
    if (res.status !== 200) throw pErr(res)
    return res.data
  }
  // M1: the server binds each listening session to this player with a signed handle; answer/close send it back
  const mediaHandles = new Map<string, string>()
  const codes = new Map<string, { at: number; found: CodeLookup }>()
  const state = (x: J): PlayerState => ({ view: view(x.view), me: x.me as MyView, channel: channel(x.channel) })
  const toDraft = (q: QuizDraft): J => ({ ...(q.id ? { id: q.id, version: q.version } : {}), title: q.title, description: q.description, cover_emoji: q.coverEmoji, scheduled_at: q.scheduledAt, settings: q.settings, questions: q.questions })
  return {
    mode: 'live',
    async list(cid) { need(cid); const x = await own('read', cid, 'admin-live-list', {}); if (!Array.isArray(x?.quizzes)) bad(); return { quizzes: x.quizzes as Quiz[], runs: x.runs as RunSummary[], phone: phone(x.phone) } },
    async setPhone(cid, enabled) { need(cid); return phone((await own('write', cid, 'admin-live-phone', { enabled }))?.phone) ?? bad() },
    async save(cid, q) { need(cid); return (await own('write', cid, 'admin-live-save', { quiz: toDraft(q) })) as Quiz },
    ...(d.uploadImage ? { uploadImage: async (cid: string, file: File) => { need(cid); return (await d.uploadImage!(cid, file)).url } } : {}),
    async archive(cid, qid) { need(cid, qid); await own('write', cid, 'admin-live-archive', { quiz_id: qid }) },
    async duplicate(cid, qid) { need(cid, qid); return (await own('write', cid, 'admin-live-duplicate', { quiz_id: qid })) as Quiz },
    async startRun(cid, qid, practice) {
      need(cid, qid)
      const x = await own('write', cid, 'admin-live-start', { quiz_id: qid, practice, host_name: d.hostName() })
      if (!isObj(x) || !UUID.test(x.runId) || !/^[1-8][0-9]{5}$/.test(x.code)) bad()
      return { runId: x.runId, code: x.code }
    },
    async host(cid, rid) { need(cid, rid); const x = await own('read', cid, 'admin-live-host', { run_id: rid }); return { view: view(x.view) as HostView, channel: channel(x.channel), ...(typeof x.screenKey === 'string' ? { screenKey: x.screenKey } : {}) } },
    async act(cid, rid, a: HostAction, expected, requestId) { need(cid, rid, requestId); return view(await own('write', cid, 'admin-live-act', { run_id: rid, a, expected, request_id: requestId })) as HostView },
    async report(cid, rid) { need(cid, rid); return (await own('read', cid, 'admin-live-report', { run_id: rid })) as RunReport },
    async lookup(code): Promise<CodeLookup | null> { 
      // joining asks for the same code on the code screen, in the game and in the campaign's join: one call answers them all
      const old = codes.get(code); if (old && Date.now() - old.at < 120_000) return old.found
      const x = await pub({ action: 'public-live-lookup', code })
      if (!x || !UUID.test(x.runId)) return null
      codes.set(code, { at: Date.now(), found: x as CodeLookup }); return x as CodeLookup
    },
    async screen(code, key) { const x = await pub({ action: 'public-live-screen', code, ...(key ? { key } : {}) }); if (!x) throw new RejectedError('NOT_FOUND'); return { view: view(x.view), channel: channel(x.channel) } },
    async teasers(cid): Promise<QuizTeaser[]> { need(cid); const x = await pub({ action: 'public-live-teasers', campaign_id: cid }); return Array.isArray(x) ? x : [] },
    async join(cid, pid, rid, avatar) { return state(await part(cid, pid, rid, 'participant-live-join', { avatar })) },
    async state(cid, pid, rid) { const x = await part(cid, pid, rid, 'participant-live-state'); return state({ ...x, channel: null }) },
    async renew(cid, pid, rid) { const x = await part(cid, pid, rid, 'participant-live-state', { renew: true }); return channel(x?.channel) },
    async answer(cid, pid, rid, q, choice) { const x = await part(cid, pid, rid, 'participant-live-answer', { q, choice }); if (x?.accepted !== true) bad(); return { accepted: true } },
    hostMedia(cid, rid): MediaServer {
      return {
        async publish(offer, tracks) { need(cid, rid); const x = await own('write', cid, 'admin-live-media', { run_id: rid, op: 'publish', offer, tracks: tracks.map((t) => ({ mid: t.mid, kind: t.kind })) }); if (typeof x?.answer !== 'string') bad(); return { answerSdp: x.answer } },
        async listen() { throw new UnavailableError('MEDIA_OFF') },
        async answer() { throw new UnavailableError('MEDIA_OFF') },
        async closeTracks() { /* host side: nothing to close */ },
        async stop() { await own('write', cid, 'admin-live-media', { run_id: rid, op: 'stop' }) },
      }
    },
    listenMedia(cid, pid, rid): MediaServer {
      return {
        async publish() { throw new ForbiddenError() },
        async listen(withVideo) { const x = await part(cid, pid, rid, 'participant-live-media', { op: 'listen', video: withVideo }); if (typeof x?.handle === 'string') mediaHandles.set(String(x.sessionId), x.handle); return { sessionId: String(x.sessionId), offerSdp: typeof x.offer === 'string' ? x.offer : null, mids: isObj(x.mids) ? x.mids : {} } },
        async answer(session, sdp) { await part(cid, pid, rid, 'participant-live-media', { op: 'answer', session, handle: mediaHandles.get(session), answer: sdp }) },
        async closeTracks(session, mids) { await part(cid, pid, rid, 'participant-live-media', { op: 'close', session, handle: mediaHandles.get(session), mids }) },
        async stop() { /* listener: closing the peer connection is enough */ },
      }
    },
  }
}
