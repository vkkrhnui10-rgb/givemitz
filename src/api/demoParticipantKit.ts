/**
 * DEMO participant kit: the R59 rules and the private photo flow simulated in this browser, labelled demo by the UI.
 * Rule checks mirror the server (approved reports only; locks per participant; group = own group's approved total;
 * shared = everyone's approved total). Demo photos are small re-encoded JPEG previews kept in this browser only.
 */
import { demoAdapter } from './demoAdapter'
import { RejectedError } from './contracts'
import type { MissionProgress, MissionRule, OwnerMissionRule, ParticipantKitApi, ProofPolicy, RuleInput, Standing } from './participantKit'
import type { Report } from '../domain/app'

type Rules = Record<string, MissionRule>
const rulesKey = (cid: string) => `givemitz:demo:rules:${cid}`
const proofKey = (cid: string) => `givemitz:demo:proofs:${cid}`
const policyKey = (cid: string) => `givemitz:demo:proofpolicy:${cid}`
const read = <T,>(k: string, f: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* quota: ignore */ } }

export const demoRules = (cid: string): Rules => read<Rules>(rulesKey(cid), {})

function complete(rules: Rules, all: Report[], profileId: string, groupId: string | undefined, taskId: string): boolean {
  const r = rules[taskId]
  const ok = all.filter((x) => x.taskId === taskId && x.status === 'approved')
  if (!r || r.kind === 'solo') return ok.filter((x) => x.profileId === profileId).length >= (r?.steps ?? 1)
  if (r.kind === 'group') return !!groupId && ok.filter((x) => x.groupId === groupId).length >= (r.target ?? Infinity)
  return ok.length >= (r.target ?? Infinity)
}

function progress(rules: Rules, all: Report[], profileId: string, groupId: string | undefined): MissionProgress[] {
  return Object.values(rules).map((r) => {
    const mine = all.filter((x) => x.taskId === r.taskId && x.profileId === profileId)
    const ok = all.filter((x) => x.taskId === r.taskId && x.status === 'approved')
    return {
      taskId: r.taskId, kind: r.kind, steps: r.steps, target: r.target, requires: r.requires,
      done: mine.filter((x) => x.status === 'approved').length, pending: mine.filter((x) => x.status === 'pending').length,
      unlocked: (r.kind !== 'group' || !!groupId) && r.requires.every((q) => complete(rules, all, profileId, groupId, q)),
      complete: complete(rules, all, profileId, groupId, r.taskId),
      groupDone: r.kind === 'group' && groupId ? ok.filter((x) => x.groupId === groupId).length : null,
      sharedDone: r.kind === 'shared' ? ok.length : null,
    }
  })
}

/** The demo report path calls this before storing a report: the same refusals the server's R59 trigger makes. */
export function demoRuleRefusal(cid: string, all: Report[], r: { taskId: string; profileId: string; groupId?: string }): string | null {
  const rules = demoRules(cid)
  const rule = rules[r.taskId]
  if (!rule) return null
  const p = progress({ [r.taskId]: rule, ...rules }, all, r.profileId, r.groupId).find((x) => x.taskId === r.taskId)!
  if (!p.unlocked) return 'MISSION_LOCKED'
  if (rule.kind === 'solo' && rule.steps > 1 && p.done + p.pending >= rule.steps) return 'MISSION_COMPLETE'
  if (rule.kind !== 'solo' && p.complete) return 'MISSION_COMPLETE'
  return null
}

/** Demo photo storage (this browser only). Used by the demo proof API and the demo reviewer. */
export const demoProofs = {
  put(cid: string, reportId: string, dataUrl: string) { const m = read<Record<string, string>>(proofKey(cid), {}); m[reportId] = dataUrl; write(proofKey(cid), m) },
  get(cid: string, reportId: string): string | null { return read<Record<string, string>>(proofKey(cid), {})[reportId] ?? null },
  has(cid: string, reportId: string) { return !!demoProofs.get(cid, reportId) },
  drop(cid: string, reportId: string) { const m = read<Record<string, string>>(proofKey(cid), {}); delete m[reportId]; write(proofKey(cid), m) },
}
export const demoProofPolicy = (cid: string): ProofPolicy => ({ deleteOnReject: false, version: 0, retentionDays: 30, ...read<Partial<ProofPolicy>>(policyKey(cid), {}) })

export const demoParticipantKit: ParticipantKitApi = {
  mode: 'demo',
  async rulesRead(cid) {
    const rules = demoRules(cid), all = await demoAdapter.reports.list(cid)
    const c = await demoAdapter.campaigns.get(cid)
    const out: OwnerMissionRule[] = Object.values(rules).map((r) => {
      const ok = all.filter((x) => x.taskId === r.taskId && x.status === 'approved')
      return { ...r, done: r.kind === 'solo' ? null : ok.length, groups: r.kind === 'group' ? (c?.groups ?? []).map((g) => ({ groupId: g.id, done: ok.filter((x) => x.groupId === g.id).length })) : [] }
    })
    return { rules: out, retentionDays: 30 }
  },
  async rulesSave(cid, taskId, rule: RuleInput, version) {
    const rules = demoRules(cid)
    const cur = rules[taskId]
    if ((cur?.version ?? 0) !== version) throw new RejectedError('VERSION_CONFLICT')
    // no cycle (same rule as the server)
    const seen = new Set<string>(), walk = (ids: string[]): boolean => ids.some((id) => id === taskId || (!seen.has(id) && (seen.add(id), walk(rules[id]?.requires ?? []))))
    if (walk(rule.requires)) throw new RejectedError('INVALID_INPUT', 'משימות שתלויות זו בזו יוצרות מעגל.')
    if (rule.kind === 'solo' && rule.steps === 1 && rule.requires.length === 0) { delete rules[taskId]; write(rulesKey(cid), rules); return null }
    const next: MissionRule = { ...rule, taskId, version: version + 1 }
    write(rulesKey(cid), { ...rules, [taskId]: next })
    return next
  },
  async rulesMine(cid, pid) {
    const all = await demoAdapter.reports.list(cid)
    const me = (await demoAdapter.participants(cid)).find((p) => p.profileId === pid)
    const groupId = me?.groupId ?? all.find((r) => r.profileId === pid)?.groupId
    return { groupId: groupId ?? null, rules: progress(demoRules(cid), all, pid, groupId) }
  },
  async standing(cid, pid): Promise<Standing> {
    const all = (await demoAdapter.reports.list(cid)).filter((r) => r.status === 'approved')
    const mine = all.filter((r) => r.profileId === pid)
    const points = mine.reduce((s, r) => s + r.points, 0)
    const days = new Set(mine.map((r) => new Date(r.createdAt).toDateString()))
    let streak = 0
    for (let d = new Date(); days.has(d.toDateString()); d = new Date(d.getTime() - 864e5)) streak++
    const people = await demoAdapter.participants(cid)
    const sorted = people.map((p) => p.approvedPoints).sort((a, b) => b - a)
    const rank = sorted.findIndex((v) => v <= points) + 1 || sorted.length + 1
    return { points, streak, place: people.length ? { rank, of: Math.max(people.length, rank), tied: sorted.filter((v) => v === points).length || 1 } : null }
  },
  async proofView(cid, reportId) {
    const url = demoProofs.get(cid, reportId)
    if (!url) throw new RejectedError('NOT_FOUND')
    return (await fetch(url)).blob()
  },
  async proofPolicy(cid) { return demoProofPolicy(cid) },
  async proofSetPolicy(cid, deleteOnReject, version) {
    const cur = demoProofPolicy(cid)
    if (cur.version !== version) throw new RejectedError('VERSION_CONFLICT')
    const next = { ...cur, deleteOnReject, version: version + 1 }
    write(policyKey(cid), next)
    return next
  },
}
