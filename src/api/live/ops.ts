/**
 * LIVE ops (R58): campaign-api ops-* routes through the live adapter's scoped runtime (same session, same error mapping).
 * Analytics always come from a server aggregate: ops-analytics when this build accepted it (VITE_GM_ACCEPTED ops-analytics)
 * and the server has R58; otherwise the older owner aggregate (admin-campaign-analytics), shown as partial.
 * Never the 200-row pending queue. Automations and the organization view exist only when accepted (else null).
 * Unknown or malformed values are dropped, never guessed.
 */
import { RejectedError, UnavailableError } from '../contracts'
import type { Analytics, Automations, OpsApi, OrgOverview, ParticipantPage, Rule, RuleInput } from '../ops'

type J = Record<string, any>
export interface LiveOpsDeps {
  /** campaign-scoped campaign-api call (adds campaign_id) with the live adapter's error mapping */
  campaign(kind: 'read' | 'write', campaignId: string, action: string, body?: J): Promise<any>
  /** account-level campaign-api call (organization view, transfer acceptance) */
  account(kind: 'read' | 'write', action: string, body?: J): Promise<any>
  accepted: { analytics: boolean; automations: boolean; org: boolean }
  uuid(): string
}
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : 0)
const s = (v: unknown) => (typeof v === 'string' ? v : '')
const arr = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
const locked = (e: unknown) => e instanceof RejectedError && e.code === 'MODULE_LOCKED'

function totals(t: J | null | undefined): Analytics['totals'] {
  return { participants: n(t?.participants), activeParticipants: n(t?.active_participants), reports: n(t?.reports), pending: n(t?.pending), approved: n(t?.approved), rejected: n(t?.rejected), points: n(t?.points), lastReportAt: typeof t?.last_report_at === 'string' ? t.last_report_at : null, dormantParticipants: n(t?.dormant_participants) }
}
/** ops-analytics (R58) → Analytics. */
export function analyticsFromServer(d: J): Analytics {
  return {
    available: d.available === true, reason: typeof d.reason === 'string' ? d.reason : undefined, demo: false, timezone: s(d.timezone) || 'Asia/Jerusalem',
    scope: { role: s(d.scope?.role), groupId: typeof d.scope?.group_id === 'string' ? d.scope.group_id : null },
    startsAt: typeof d.starts_at === 'string' ? d.starts_at : undefined, endsAt: typeof d.ends_at === 'string' ? d.ends_at : undefined,
    totals: totals(d.totals),
    goal: { unit: typeof d.goal?.unit === 'string' ? d.goal.unit : null, amount: d.goal?.amount == null ? null : n(d.goal.amount), progress: d.goal?.progress == null ? null : n(d.goal.progress), scope: d.goal?.scope === 'group' ? 'group' : 'campaign' },
    impact: arr(d.impact_by_unit).map((x) => ({ unit: s(x.unit), amount: n(x.amount) })),
    byDay: arr(d.by_day).map((x) => ({ date: s(x.date), reports: n(x.reports), approved: n(x.approved), rejected: n(x.rejected), pending: n(x.pending), active: n(x.active), new: n(x.new), returning: n(x.returning) })),
    byHour: arr(d.by_hour).map((x) => ({ hour: n(x.hour), reports: n(x.reports), approved: n(x.approved) })),
    byWeekday: arr(d.by_weekday).map((x) => ({ dow: n(x.dow), reports: n(x.reports) })),
    groups: arr(d.groups).map((x) => ({ id: s(x.id), name: s(x.name), color: s(x.color), participants: n(x.participants), active: n(x.active), reports: n(x.reports), approved: n(x.approved), points: n(x.points) })),
    tasks: arr(d.tasks).map((x) => ({ id: s(x.id), title: s(x.title), kind: s(x.kind), active: x.active === true, reports: n(x.reports), approved: n(x.approved), rejected: n(x.rejected), participants: n(x.participants) })),
    trend: d.ranking_trend ? { days: (Array.isArray(d.ranking_trend.days) ? d.ranking_trend.days : []).map(s), series: arr(d.ranking_trend.series).map((x) => ({ groupId: s(x.group_id), name: s(x.name), color: s(x.color), points: (Array.isArray(x.points) ? x.points : []).map(n) })) } : undefined,
    shop: d.shop ? { enabled: d.shop.enabled === true, orders: n(d.shop.orders), reserved: n(d.shop.reserved), fulfilled: n(d.shop.fulfilled), cancelled: n(d.shop.cancelled), pointsSpent: n(d.shop.points_spent), buyers: n(d.shop.buyers), topItems: arr(d.shop.top_items).map((x) => ({ name: s(x.name), orders: n(x.orders) })) } : undefined,
    extensions: { boxes: d.extensions?.boxes ?? null }, generatedAt: s(d.generated_at) || new Date().toISOString(),
  }
}
/** admin-campaign-analytics (pre-R58 owner aggregate) → partial Analytics: approvals by day (31), top tasks, groups. */
export function analyticsFromLegacy(d: J): Analytics {
  const r = d.reports ?? {}, l = d.ledgers ?? {}
  const groups = arr(d.groups).map((x) => ({ id: s(x.id), name: s(x.name), color: s(x.color), participants: n(x.participants), active: 0, reports: 0, approved: 0, points: n(x.points) }))
  return {
    available: d.available === true, partial: true, reason: typeof d.reason === 'string' ? d.reason : undefined, demo: false, timezone: 'Asia/Jerusalem', scope: { role: 'owner', groupId: null },
    totals: { participants: n(l.participants), activeParticipants: 0, reports: n(r.submitted), pending: n(r.pending), approved: n(r.approved), rejected: n(r.rejected), points: n(l.approved_points), lastReportAt: null, dormantParticipants: 0 },
    goal: { unit: null, amount: null, progress: null, scope: 'campaign' }, impact: arr(d.impact_by_unit).map((x) => ({ unit: s(x.unit), amount: n(x.amount) })),
    byDay: arr(d.daily_approved).map((x) => ({ date: s(x.date), reports: n(x.approved), approved: n(x.approved), rejected: 0, pending: 0, active: 0, new: 0, returning: 0 })).sort((a, b) => a.date.localeCompare(b.date)),
    groups, tasks: arr(d.top_missions).map((x) => ({ id: s(x.mission_id), title: s(x.title), kind: '', active: true, reports: n(x.approved), approved: n(x.approved), rejected: 0, participants: 0 })),
    extensions: { boxes: null }, generatedAt: s(d.generated_at) || new Date().toISOString(),
  }
}
const ruleOf = (x: J): Rule => ({ id: s(x.id), name: s(x.name), trigger: x.trigger, triggerParams: x.trigger_params ?? {}, action: x.action, actionParams: x.action_params ?? {}, active: x.active === true, version: n(x.version), firedCount: n(x.fired_count), lastFiredAt: typeof x.last_fired_at === 'string' ? x.last_fired_at : null, createdAt: s(x.created_at) })
export function automationsFromServer(d: J): Automations {
  return {
    demo: false, role: d.role === 'owner' ? 'owner' : 'manager', timezone: s(d.timezone) || 'Asia/Jerusalem', rules: arr(d.rules).map(ruleOf),
    upcoming: arr(d.upcoming).map((x) => ({ ruleId: s(x.rule_id), key: s(x.key), kind: x.kind === 'watch' ? 'watch' : 'fire', dueAt: s(x.due_at) })),
    runs: arr(d.runs).map((x) => ({ id: s(x.id), ruleId: s(x.rule_id), ruleName: s(x.rule_name), key: s(x.key), trigger: x.trigger, action: x.action, status: x.status, code: s(x.code), via: x.via === 'manual' ? 'manual' : 'tick', at: s(x.at), detail: x.detail ?? undefined })),
    drafts: arr(d.drafts).map((x) => ({ id: s(x.id), kind: x.kind, title: s(x.title), body: s(x.body), data: x.data ?? {}, at: s(x.at) })),
    doubleHour: { used: n(d.double_hour?.used), max: n(d.double_hour?.max) || 5 },
    caps: { grantBox: d.capabilities?.grant_box === true, ownerActions: d.capabilities?.owner_actions === true, levels: n(d.capabilities?.levels), goal: d.capabilities?.goal === true, groups: d.capabilities?.groups === true },
    schedulerAt: typeof d.scheduler?.last_tick_at === 'string' ? d.scheduler.last_tick_at : null,
  }
}
export function orgFromServer(d: J): OrgOverview {
  return {
    demo: false, name: typeof d.organization?.name === 'string' ? d.organization.name : null,
    campaigns: arr(d.campaigns).map((x) => ({ id: s(x.id), name: s(x.name), slug: s(x.slug), status: s(x.status), startsAt: typeof x.starts_at === 'string' ? x.starts_at : null, endsAt: typeof x.ends_at === 'string' ? x.ends_at : null, goal: { unit: x.goal?.unit ?? null, amount: x.goal?.amount == null ? null : n(x.goal.amount), progress: x.goal?.progress == null ? null : n(x.goal.progress) }, totals: x.totals ? totals(x.totals) : null })),
    goals: arr(d.goals).map((g) => ({ id: s(g.id), name: s(g.name), unit: s(g.unit), amount: n(g.amount), version: n(g.version), parts: arr(g.parts).map((p) => ({ campaignId: s(p.campaign_id), name: s(p.name), amount: n(p.amount) })) })),
  }
}
const ruleBody = (r: RuleInput | { id: string; version: number }) => ('trigger' in r ? { ...(r.id ? { id: r.id, version: r.version } : {}), name: r.name.trim(), trigger: r.trigger, trigger_params: r.triggerParams, action: r.action, action_params: r.actionParams } : { id: r.id, version: r.version })

/** Server conflict codes are shared with other features; ops screens get their own Hebrew. */
const opsCode = (e: unknown) => (e instanceof RejectedError && (e.code === 'CONFLICT' || e.code === 'VERSION_CONFLICT') ? new RejectedError(e.code === 'CONFLICT' ? 'OPS_CONFLICT' : 'OPS_VERSION_CONFLICT') : e)

export function createLiveOps(deps: LiveOpsDeps): OpsApi {
  const d: LiveOpsDeps = { ...deps, campaign: (k, c, a, b) => deps.campaign(k, c, a, b).catch((e) => { throw opsCode(e) }), account: (k, a, b) => deps.account(k, a, b).catch((e) => { throw opsCode(e) }) }
  const legacy = async (cid: string) => analyticsFromLegacy((await d.campaign('read', cid, 'admin-campaign-analytics'))?.analytics ?? {})
  return {
    mode: 'live',
    async analytics(cid, days = 31) {
      if (!d.accepted.analytics) return legacy(cid)
      try { return analyticsFromServer((await d.campaign('read', cid, 'ops-analytics', { days }))?.analytics ?? {}) } catch (e) { if (locked(e)) return legacy(cid); throw e }
    },
    async participants(cid, q): Promise<ParticipantPage> {
      if (!d.accepted.analytics) throw new UnavailableError('MODULE_NOT_CONNECTED')
      let res
      try { res = (await d.campaign('read', cid, 'ops-participants', { filter: q.filter ?? 'all', sort: q.sort ?? 'points', limit: q.limit ?? 50, offset: q.offset ?? 0, ...(q.q ? { q: q.q } : {}), ...(q.groupId ? { group_id: q.groupId } : {}) }))?.participants } catch (e) { if (locked(e)) throw new UnavailableError('MODULE_NOT_CONNECTED'); throw e }
      return { rows: arr(res?.rows).map((x) => ({ profileId: s(x.profile_id), alias: s(x.alias), groupId: typeof x.group_id === 'string' ? x.group_id : null, points: n(x.points), reports: n(x.reports), approved: n(x.approved), rejected: n(x.rejected), pending: n(x.pending), lastAt: x.last_at ?? null, firstAt: x.first_at ?? null, joinedAt: x.joined_at ?? null, rank: n(x.rank) })), total: n(res?.total), nextOffset: typeof res?.next_offset === 'number' ? res.next_offset : null }
    },
    automations: !d.accepted.automations ? null : {
      read: async (cid) => automationsFromServer((await d.campaign('read', cid, 'ops-automations'))?.automations ?? {}),
      save: async (cid, op, r) => ruleOf((await d.campaign('write', cid, 'ops-rule', { op, rule: ruleBody(r) }))?.rule ?? {}),
      async fire(cid, ruleId, requestId) { const x = (await d.campaign('write', cid, 'ops-rule-fire', { rule_id: ruleId, request_id: requestId }))?.fire ?? {}; return { status: s(x.status), code: typeof x.code === 'string' ? x.code : null, replayed: x.replayed === true } },
      async runDue(cid) { const x = (await d.campaign('write', cid, 'ops-run-due'))?.run ?? {}; return { processed: n(x.processed), done: n(x.done) } },
      async dismissDraft(cid, id) { await d.campaign('write', cid, 'ops-draft-dismiss', { draft_id: id }) },
    },
    org: !d.accepted.org ? null : {
      overview: async () => orgFromServer((await d.account('read', 'ops-org'))?.org ?? {}),
      async saveGoal(g) { await d.account('write', 'ops-org-goal', { op: 'save', goal: { ...(g.id ? { id: g.id, version: g.version } : {}), name: g.name.trim(), unit: g.unit.trim(), amount: g.amount, campaign_ids: g.campaignIds } }) },
      async removeGoal(id, version) { await d.account('write', 'ops-org-goal', { op: 'remove', goal: { id, version } }) },
      async transferStatus(cid) {
        const x = (await d.campaign('read', cid, 'ops-transfer', { op: 'status' }))?.transfer ?? {}
        const blocked = ['PAYMENT_PENDING', 'PAID_NOT_ACTIVATED', 'PAYMENT_EXCEPTION_OPEN'].includes(x.blocked) ? x.blocked : null
        const pausedStaff = Array.isArray(x.paused_staff) ? x.paused_staff.slice(0, 50).filter((p: Record<string, unknown>) => p && typeof p.user_id === 'string')
          .map((p: Record<string, unknown>) => ({ userId: s(p.user_id), role: s(p.role), email: typeof p.email === 'string' ? p.email : null })) : []
        return { pending: x.pending ? { email: s(x.pending.email), expiresAt: s(x.pending.expires_at) } : null, blocked, pausedStaff }
      },
      async startTransfer(cid, email, confirmName) { const x = (await d.campaign('write', cid, 'ops-transfer', { op: 'start', email, confirm_name: confirmName }))?.transfer ?? {}; if (typeof x.token !== 'string') throw new RejectedError('OPS_INVALID_ACK'); return { token: x.token, expiresAt: s(x.expires_at) } },
      async cancelTransfer(cid) { await d.campaign('write', cid, 'ops-transfer', { op: 'cancel' }) },
      async acceptTransfer(token) { const x = (await d.account('write', 'ops-transfer', { op: 'accept', token }))?.transfer ?? {}; return { campaignId: s(x.campaign_id) } },
      async declineTransfer(token) { await d.account('write', 'ops-transfer', { op: 'decline', token }) },
      async decideStaff(cid, userId, decision) { await d.campaign('write', cid, 'ops-transfer', { op: decision === 'confirm' ? 'staff-confirm' : 'staff-drop', user_id: userId }) },
      async pastReceipts() {
        const x = (await d.account('read', 'ops-transfer', { op: 'past-receipts' }))?.transfer ?? {}
        return (Array.isArray(x.receipts) ? x.receipts.slice(0, 100) : []).filter((r: Record<string, unknown>) => r && typeof r.order_id === 'string').map((r: Record<string, unknown>) => ({
          orderId: s(r.order_id), campaignName: s(r.campaign_name), plan: s(r.plan), amountAgorot: n(r.amount_agorot), state: s(r.state),
          paidAt: typeof r.paid_at === 'string' ? r.paid_at : null, transferredAt: typeof r.transferred_at === 'string' ? r.transferred_at : null,
          reference: typeof r.provider_reference === 'string' ? r.provider_reference : null,
        }))
      },
    },
  }
}
