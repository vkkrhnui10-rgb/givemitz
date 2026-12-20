/** R82 live client: control routes raffle-waiting and campaign-view (aal2 on the server). Every answer is checked. */
import type { KindDefault, OperatorCampaignView, OperatorViewApi, RaffleWaiting } from '../operatorView'
import { RejectedError, UncertainError } from '../contracts'

type J = Record<string, any>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const bad = (): never => { throw new UncertainError('INVALID_ACK') }
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : bad())
const str = (v: unknown, max = 300): string => (typeof v === 'string' && v.length <= max ? v : bad())
const opt = (v: unknown, max = 300): string | null => (v == null ? null : str(v, max))
const int = (v: unknown, max = 1e12): number => (Number.isSafeInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Number(v) : bad())
const bool = (v: unknown): boolean => (typeof v === 'boolean' ? v : bad())
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : bad())

export function mapView(x: unknown): OperatorCampaignView {
  const v = obj(x), c = obj(v.campaign), o = obj(v.organization), n = obj(v.counts), rf = obj(v.raffle), r = v.run == null ? null : obj(v.run)
  return {
    campaign: { id: UUID.test(c.id) ? c.id : bad(), name: str(c.name, 200), slug: str(c.slug, 200), status: str(c.status, 40), plan: opt(c.plan, 40), kind: str(c.kind, 40), timezone: str(c.timezone, 64), createdAt: str(c.created_at, 64), competition: str(c.competition, 40), namePrivacy: str(c.name_privacy, 40), publicListing: bool(c.public_listing), goalUnit: opt(c.goal_unit, 80), goalAmount: c.goal_amount == null ? null : Number.isFinite(Number(c.goal_amount)) ? Number(c.goal_amount) : bad() },
    organization: { id: UUID.test(o.id) ? o.id : bad(), name: str(o.name, 200), createdAt: str(o.created_at, 64), suspended: bool(o.suspended) },
    run: r && { mode: str(r.mode, 40), status: str(r.status, 40), startsAt: opt(r.starts_at, 64), endsAt: opt(r.ends_at, 64), limit: r.limit == null ? null : int(r.limit, 1e7) },
    counts: { participants: int(n.participants), pending: int(n.pending), approved: int(n.approved), rejected: int(n.rejected), points: int(n.points, 1e15), staff: Object.fromEntries(Object.entries(obj(n.staff)).map(([k, x2]) => [str(k, 20), int(x2, 1e6)])) },
    tasks: arr(v.tasks, 100).map((t) => { const m = obj(t); return { title: str(m.title, 200), points: int(m.points, 1e7), tickets: int(m.tickets, 1000), active: bool(m.active), repeat: str(m.repeat, 40), verify: str(m.verify, 40), proof: str(m.proof, 40), special: bool(m.special) } }),
    groups: arr(v.groups, 100).map((g) => { const m = obj(g); return { name: str(m.name, 200), participants: int(m.participants), points: int(m.points, 1e15) } }),
    modules: Object.fromEntries(Object.entries(obj(v.modules)).filter(([, x2]) => typeof x2 === 'boolean').map(([k, x2]) => [k.slice(0, 60), x2 as boolean])),
    raffle: { rulesSaved: bool(rf.rules_saved), approved: bool(rf.approved), dailyPlan: bool(rf.daily_plan), finalPlan: bool(rf.final_plan) },
    week: arr(v.week, 10).map((w) => { const m = obj(w); return { day: /^\d{4}-\d{2}-\d{2}$/.test(m.day) ? m.day : bad(), reports: int(m.reports) } }),
  }
}
export function mapWaiting(x: unknown): RaffleWaiting {
  const v = obj(x)
  return { total: int(v.total), rows: arr(v.rows, 50).map((r) => { const m = obj(r); return { campaignId: UUID.test(m.campaign_id) ? m.campaign_id : bad(), name: str(m.name, 200), organization: str(m.organization, 200), savedAt: str(m.saved_at, 64) } }) }
}

const ADDON = /^[a-z-]{2,20}$/
const KIND = /^[a-z]{3,12}$/
function addons(v: unknown): string[] { return arr(v, 6).map((x) => (typeof x === 'string' && ADDON.test(x) ? x : bad())) }
export function mapKindDefaults(x: unknown): KindDefault[] {
  return arr(obj(x).rows, 12).map((r) => { const m = obj(r); return { kind: typeof m.kind === 'string' && KIND.test(m.kind) ? m.kind : bad(), addons: addons(m.addons), updatedAt: opt(m.updated_at, 64) } })
}

export function createLiveOperatorView(d: { control(kind: 'read' | 'write', action: string, body: J): Promise<unknown>; workspace(kind: 'read' | 'write', id: string, action: string, body: J): Promise<unknown> }): OperatorViewApi {
  return {
    async kindDefaults() { const x = await d.control('read', 'kind-defaults', {}); try { return mapKindDefaults(x) } catch { throw new UncertainError('INVALID_ACK') } },
    async setKindDefaults(kind, list, reason) {
      if (!KIND.test(kind) || list.length > 6 || list.some((a) => !ADDON.test(a))) throw new RejectedError('INVALID_INPUT')
      const why = (reason ?? '').trim()
      if (why.length > 300 || /[\u0000-\u001f\u007f]/.test(why)) throw new RejectedError('VIEW_REASON')
      const x = await d.control('write', 'kind-defaults-set', { kind, addons: list, ...(why ? { reason: why } : {}) })
      try { const m = obj(x); return { kind: m.kind === kind ? kind : bad(), addons: addons(m.addons), changed: bool(m.changed) } } catch { throw new UncertainError('INVALID_ACK') }
    },
    async kindFor(campaignId) {
      if (!UUID.test(campaignId)) throw new RejectedError('INVALID_ID')
      const x = await d.workspace('read', campaignId, 'kind-defaults', {})
      try { const m = obj(x); return { kind: typeof m.kind === 'string' && KIND.test(m.kind) ? m.kind : bad(), addons: addons(m.addons) } } catch { throw new UncertainError('INVALID_ACK') }
    },
    async raffleWaiting() { const x = await d.control('read', 'raffle-waiting', {}); try { return mapWaiting(x) } catch { throw new UncertainError('INVALID_ACK') } },
    async view(campaignId, reason) {
      const why = reason.trim()
      if (!UUID.test(campaignId)) throw new RejectedError('INVALID_ID')
      if (why.length < 5 || why.length > 300 || /[\u0000-\u001f\u007f]/.test(why)) throw new RejectedError('VIEW_REASON')
      // the view writes an audit row: a write for retry purposes (never retried automatically)
      const x = await d.control('write', 'campaign-view', { campaign_id: campaignId, reason: why })
      try { return mapView(x) } catch { throw new UncertainError('INVALID_ACK') }
    },
  }
}
