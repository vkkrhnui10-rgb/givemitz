/**
 * LIVE participant kit (ws-participant). Mission rules (R59, campaign-api admin-mission-rules / participant-missions),
 * standing (participant-achievements + participant-private-rank, existing routes) and private photo review/policy
 * (campaign-proof read/policy). Every unknown or malformed answer is dropped or refused, never guessed.
 * Gates: rules need the deployment token 'mission-rules' (R59 applied + campaign-api redeployed); photo review needs
 * 'private-proof'. Without a gate the method throws UnavailableError and the UI keeps the control hidden.
 */
import type { MissionProgress, MissionRule, OwnerMissionRule, ParticipantKitApi, ProofPolicy, RuleInput, RuleKind, Standing } from '../participantKit'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError, UncertainError, RateLimitedError } from '../contracts'

type J = Record<string, any>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const KIND: Record<string, RuleKind> = { SOLO: 'solo', GROUP: 'group', SHARED: 'shared' }
const int = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max

export interface LiveKitDeps {
  /** owner call through the scoped runtime (campaign-api), with the adapter's error mapping */
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  /** participant transport (campaign-api, publishable key only) */
  transport(body: J): Promise<{ status: number; data: any }>
  findProfile(campaignId: string, profileId: string): { runId: string; profileId: string; deviceToken: string } | null
  accepted: { missionRules: boolean; privateProof: boolean }
  /** campaign-proof calls (only with privateProof accepted): read a photo, read/set the policy */
  proof?: { read(campaignId: string, submissionId: string): Promise<Blob>; policy(campaignId: string, set?: { deleteOnReject: boolean; version: number }): Promise<J> }
}

function rule(x: J): MissionRule {
  if (!x || !UUID.test(String(x.mission_id)) || !KIND[x.kind] || !int(x.steps, 1, 10) || !(x.target === null || int(x.target, 1, 1_000_000)) || !Array.isArray(x.requires) || x.requires.some((q: unknown) => !UUID.test(String(q))) || !int(x.version ?? 1, 0, 2147483646))
    throw new UncertainError('INVALID_ACK')
  return { taskId: String(x.mission_id).toLowerCase(), kind: KIND[x.kind], steps: x.steps, target: x.target, requires: x.requires.map((q: string) => q.toLowerCase()), version: x.version ?? 0 }
}

function participantError(res: { status: number; data: any; retryAfterMs?: number }): Error {
  if (res.status === 403) return new ForbiddenError()
  if (res.status === 409 && res.data?.code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (res.status === 429) return new RateLimitedError((res.retryAfterMs ?? 0) / 1000) // ws-infra (R62)
  if (res.status >= 500) return new NetworkError()
  return new RejectedError(res.data?.code ?? 'REJECTED')
}
const locked = (e: unknown) => (e instanceof RejectedError && e.code === 'MODULE_LOCKED' ? new UnavailableError('MODULE_NOT_CONNECTED') : (e as Error))

export function createLiveParticipantKit(d: LiveKitDeps): ParticipantKitApi {
  const needRules = () => { if (!d.accepted.missionRules) throw new UnavailableError('MODULE_NOT_CONNECTED') }
  const cred = (cid: string, pid: string) => { const p = d.findProfile(cid, pid); if (!p) throw new ForbiddenError(); return p }
  const kit: ParticipantKitApi = {
    mode: 'live',
    async rulesRead(cid) {
      needRules()
      let r
      try { r = await d.owner('read', cid, 'admin-mission-rules', { op: 'read' }) } catch (e) { throw locked(e) }
      const m = r?.mission_rules
      if (!m || !Array.isArray(m.rules) || !int(m.retention_days_after_end, 1, 3650)) throw new NetworkError()
      const rules: OwnerMissionRule[] = m.rules.map((x: J) => ({ ...rule(x), done: int(x.done, 0, 1e9) ? x.done : null, groups: Array.isArray(x.groups) ? x.groups.filter((g: J) => UUID.test(String(g?.group_id)) && int(g.done, 0, 1e9)).map((g: J) => ({ groupId: String(g.group_id).toLowerCase(), done: g.done })) : [] }))
      return { rules, retentionDays: m.retention_days_after_end }
    },
    async rulesSave(cid, taskId, input: RuleInput, version) {
      needRules()
      if (!UUID.test(taskId)) throw new RejectedError('INVALID_ID')
      let r
      try { r = await d.owner('write', cid, 'admin-mission-rules', { op: 'save', mission_id: taskId, expected_version: version, rules: { kind: input.kind.toUpperCase(), steps: input.steps, target: input.target, requires: input.requires } }) }
      catch (e) { throw locked(e) }
      const x = r?.mission_rule
      if (!x || String(x.mission_id).toLowerCase() !== taskId.toLowerCase() || typeof x.configured !== 'boolean') throw new UncertainError('INVALID_ACK')
      return x.configured ? rule(x) : null
    },
    async rulesMine(cid, pid) {
      needRules()
      const p = cred(cid, pid)
      let res
      try { res = await d.transport({ action: 'participant-missions', run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken }) } catch { throw new NetworkError() }
      if (res.status !== 200) throw participantError(res)
      const m = res.data?.missions
      if (!m || !Array.isArray(m.rules)) throw new NetworkError()
      const rules: MissionProgress[] = m.rules.map((x: J) => {
        const b = rule({ ...x, version: 0 })
        if (!int(x.done, 0, 1e7) || !int(x.pending, 0, 1e7) || typeof x.unlocked !== 'boolean' || typeof x.complete !== 'boolean') throw new NetworkError()
        const { version: _v, ...base } = b
        return { ...base, done: x.done, pending: x.pending, unlocked: x.unlocked, complete: x.complete, groupDone: int(x.group_done, 0, 1e9) ? x.group_done : null, sharedDone: int(x.shared_done, 0, 1e9) ? x.shared_done : null }
      })
      return { groupId: UUID.test(String(m.group_id)) ? String(m.group_id).toLowerCase() : null, rules }
    },
    async standing(cid, pid): Promise<Standing> {
      const p = cred(cid, pid)
      const body = { run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken }
      const [a, r] = await Promise.all([
        d.transport({ action: 'participant-achievements', ...body }).catch(() => null),
        d.transport({ action: 'participant-private-rank', ...body }).catch(() => null),
      ])
      if (!a && !r) throw new NetworkError()
      const ach = a?.status === 200 && a.data?.achievements?.available === true ? a.data.achievements : null
      const ins = r?.status === 200 && r.data?.insight?.available === true ? r.data.insight : null
      return {
        points: ach?.levels_enabled && int(ach.approved_points, 0, Number.MAX_SAFE_INTEGER) ? ach.approved_points : ins && int(ins.approved_points, 0, Number.MAX_SAFE_INTEGER) ? ins.approved_points : null,
        streak: ach?.streaks_enabled && int(ach.streak_days, 0, 90) ? ach.streak_days : null,
        place: ins && int(ins.rank, 1, 100000) && int(ins.participants, 1, 100000) && ins.rank <= ins.participants ? { rank: ins.rank, of: ins.participants, tied: int(ins.tied_at_rank, 1, 100000) ? ins.tied_at_rank : 1 } : null,
      }
    },
  }
  if (d.accepted.privateProof && d.proof) {
    const proof = d.proof
    const policy = (x: J): ProofPolicy => {
      const p = x?.policy
      if (!p || typeof p.delete_on_reject !== 'boolean' || !int(p.version, 0, 2147483646) || !int(p.retention_days_after_end, 1, 3650)) throw new UncertainError('INVALID_ACK')
      return { deleteOnReject: p.delete_on_reject, version: p.version, retentionDays: p.retention_days_after_end }
    }
    kit.proofView = async (cid, reportId) => {
      if (!UUID.test(cid) || !UUID.test(reportId)) throw new RejectedError('INVALID_ID')
      try { return await proof.read(cid, reportId) } catch (e) { throw proofError(e, false) }
    }
    kit.proofPolicy = async (cid) => { try { return policy(await proof.policy(cid)) } catch (e) { throw proofError(e, false) } }
    kit.proofSetPolicy = async (cid, deleteOnReject, version) => { try { return policy(await proof.policy(cid, { deleteOnReject, version })) } catch (e) { throw proofError(e, true) } }
  }
  return kit
}

function proofError(e: unknown, write: boolean): Error {
  if (e instanceof UncertainError || e instanceof RejectedError || e instanceof ForbiddenError || e instanceof UnavailableError || e instanceof NetworkError) return e
  const m = (e as Error)?.message ?? ''
  if (m === 'FORBIDDEN' || m === 'UNAUTHENTICATED') return new ForbiddenError()
  if (m === 'PROOF_NOT_CONFIGURED' || m === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (m === 'LIMIT_OR_CONFLICT') return new RejectedError('VERSION_CONFLICT')
  if (m === 'INVALID_INPUT') return new RejectedError('INVALID_INPUT')
  return write ? new UncertainError() : new NetworkError()
}

/** campaign-proof calls for the kit (owner session token). Kept here so the vendored client stays untouched. */
export function liveProofCalls(o: { url: string; publishableKey: string; fetchImpl: typeof fetch; token: () => Promise<string | null> }) {
  const send = async (action: string, campaignId: string, headers: Record<string, string>) => {
    const t = await o.token()
    if (!t) throw new Error('UNAUTHENTICATED')
    let res: Response
    try { res = await o.fetchImpl(o.url, { method: 'POST', headers: { apikey: o.publishableKey, authorization: `Bearer ${t}`, 'x-proof-action': action, 'x-campaign-id': campaignId.toLowerCase(), ...headers }, cache: 'no-store', redirect: 'error', credentials: 'omit' }) }
    catch { throw new Error('NETWORK') }
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(typeof j?.code === 'string' ? j.code : 'UNAVAILABLE') }
    return res
  }
  return {
    async read(campaignId: string, submissionId: string) {
      const r = await send('read', campaignId, { 'x-submission-id': submissionId.toLowerCase() })
      if (r.headers.get('content-type') !== 'image/png') throw new Error('INVALID_ACK')
      const b = await r.blob()
      if (!b.size || b.size > 2 * 1024 * 1024) throw new Error('INVALID_ACK')
      return new Blob([b], { type: 'image/png' })
    },
    async policy(campaignId: string, set?: { deleteOnReject: boolean; version: number }) {
      const r = await send('policy', campaignId, set ? { 'x-delete-on-reject': String(set.deleteOnReject), 'x-policy-version': String(set.version) } : {})
      return r.json()
    },
  }
}
