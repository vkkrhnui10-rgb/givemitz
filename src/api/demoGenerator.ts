/**
 * DEMO generator store (this browser only, clearly labelled demo): plans, owner templates and advanced duplication.
 * Same contract and the same rules as the server (R57): owner's own campaigns only (the demo has one owner),
 * duplication copies configuration only, re-bases the schedule by whole days, never copies participants, reports,
 * points, staff or invites, and the copy starts as a free draft. Nothing here scores.
 */
import type { Campaign, Task } from '../domain/app'
import type { GiveMitzApi } from './contracts'
import { ForbiddenError, RejectedError } from './contracts'
import { demoHiddenTaskIds } from './demoHiddenTasks'
import type { CampaignPlan, ComponentId, DuplicateOptions, DuplicatePreview, DuplicateResult, GeneratorApi, TemplateMeta } from './generator'
import { localDay, zonedTime } from '../lib/localDay'

const KEY = 'givemitz:demo-generator:v1'
interface Store { plans: Record<string, { version: number; plan: CampaignPlan }>; templates: (TemplateMeta & { blueprint: unknown })[]; receipts: Record<string, { hash: string; campaignId: string }> }
const BAD = /[<>]|https?:|www\.|javascript:|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i
const read = (): Store => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (s && s.plans && s.templates && s.receipts) return s } catch { /* ignore */ } return { plans: {}, templates: [], receipts: {} } }
const write = (s: Store) => localStorage.setItem(KEY, JSON.stringify(s))
const day = (iso: string) => localDay(iso) // the campaign's Israel day, not the UTC day
const shiftDays = (iso: string | undefined, delta: number) => (iso ? new Date(Date.parse(iso) + delta * 864e5).toISOString() : undefined)
/** Hidden bonus tasks of the demo boxes store: they never become visible tasks in a copy or template. */
const demoHidden = demoHiddenTaskIds
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5)
const has = (c: Campaign) => ({
  tasks: c.tasks.filter((t) => t.active && !demoHidden(c.id).has(t.id)).length, groups: c.groups.length, levels: c.levels?.length ?? 0, prizes: c.prizes?.length ?? 0,
})

export function createDemoGenerator(getApi: () => GiveMitzApi): GeneratorApi {
  const owned = async (id: string) => { const c = await getApi().campaigns.get(id); if (!c) throw new ForbiddenError(); return c }
  const api: GeneratorApi = {
    mode: 'demo',
    capabilities: async () => ({ plan: true, templates: true, duplicate: true, ai: false, templateLimit: 50 }),
    async readPlan(campaignId) { const p = read().plans[campaignId]; return p ? { version: p.version, plan: p.plan } : { version: 0, plan: null } },
    async savePlan(campaignId, plan, version) {
      await owned(campaignId)
      if (plan?.schema !== 1 || BAD.test(JSON.stringify(plan))) throw new RejectedError('INVALID_INPUT')
      const s = read(); const cur = s.plans[campaignId]
      if ((cur?.version ?? 0) !== version) throw new RejectedError('VERSION_CONFLICT')
      s.plans[campaignId] = { version: version + 1, plan }; write(s)
      return { version: version + 1, doubleHours: plan.double_hours?.length ? 'applied' : 'none' }
    },
    async listTemplates() { return read().templates.map(({ blueprint: _b, ...m }) => m).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) },
    async getTemplate(id) { const t = read().templates.find((x) => x.id === id); if (!t) throw new ForbiddenError(); return t },
    async saveTemplate(v) {
      const s = read(); const i = s.templates.findIndex((x) => x.id === v.id)
      const json = JSON.stringify(v.blueprint ?? null)
      if (v.name.trim().length < 2 || v.name.length > 60 || BAD.test(json) || BAD.test(v.name) || /"startDate"/.test(json) || json.length > 48000) throw new RejectedError('INVALID_INPUT')
      const now = new Date().toISOString(), tasks = Array.isArray((v.blueprint as { tasks?: unknown[] })?.tasks) ? (v.blueprint as { tasks: unknown[] }).tasks.length : 0
      if (v.version === 0) {
        if (i >= 0) throw new RejectedError('VERSION_CONFLICT')
        if (s.templates.length >= 50) throw new RejectedError('TEMPLATE_LIMIT')
        s.templates.push({ id: v.id, name: v.name.trim(), description: v.description.trim(), version: 1, updatedAt: now, tasks, sourceKind: 'generator', blueprint: v.blueprint }); write(s); return { id: v.id, version: 1 }
      }
      if (i < 0 || s.templates[i].version !== v.version) throw new RejectedError('VERSION_CONFLICT')
      s.templates[i] = { ...s.templates[i], name: v.name.trim(), description: v.description.trim(), version: v.version + 1, updatedAt: now, tasks, blueprint: v.blueprint }; write(s)
      return { id: v.id, version: v.version + 1 }
    },
    async deleteTemplate(id, version) {
      const s = read(); const t = s.templates.find((x) => x.id === id)
      if (t && t.version !== version) throw new RejectedError('VERSION_CONFLICT')
      s.templates = s.templates.filter((x) => x.id !== id); write(s)
    },
    async templateFromCampaign(campaignId, name, id = crypto.randomUUID()) {
      const c = await owned(campaignId)
      const start = day(c.startsAt)
      const blueprint = {
        schema: 1, source: 'clone', name: c.name, description: c.description, orgKind: c.orgKind, theme: c.template, competition: c.competition, groupWord: 'קבוצה',
        groups: c.groups.map((g) => ({ name: g.name, color: g.color })), goal: c.goal ? { label: c.goal.label, target: c.goal.target } : null, personalGoal: c.personalGoal !== false,
        days: Math.max(1, Math.round(c.durationHours / 24)), levels: c.levels ?? [], rules: c.rules ?? '', prizes: (c.prizes ?? []).map((p) => ({ title: p.title, desc: p.desc })),
        tasks: c.tasks.filter((t) => t.active && !demoHidden(campaignId).has(t.id)).map((t, k) => ({ key: `t${k + 1}`, kind: t.kind, title: t.title, description: t.description, points: t.points, repeat: t.repeat, dailyLimit: t.dailyLimit, approval: t.approval, special: t.special, ...(t.scheduledFrom ? { dayOffset: Math.max(0, daysBetween(start, day(t.scheduledFrom))) } : {}) })),
        ...(read().plans[campaignId]?.plan ? (({ messages, flyers, certificate, boxes, daily, occasion, audience, palette }) => ({ messages, flyers, certificate, boxes, daily, occasion, audience, palette }))(read().plans[campaignId].plan as CampaignPlan & Record<string, unknown>) : {}),
      }
      const clean = JSON.parse(JSON.stringify(blueprint))
      if (BAD.test(JSON.stringify(clean))) throw new RejectedError('CAMPAIGN_CANNOT_BE_TEMPLATE')
      return api.saveTemplate({ id, version: 0, name, description: '', blueprint: clean })
    },
    async duplicatePreview(campaignId): Promise<DuplicatePreview> {
      const c = await owned(campaignId); const n = has(c); const plan = read().plans[campaignId]?.plan
      return {
        campaignId, name: c.name, sourceStart: c.startsAt, neverCopied: ['participants', 'reports', 'scores', 'entitlements', 'runs', 'staff', 'invites', 'media'],
        components: {
          tasks: { available: n.tasks > 0, count: n.tasks }, points: { available: n.tasks > 0 }, groups: { available: n.groups > 0, count: n.groups }, rules: { available: !!c.rules?.trim() },
          levels: { available: n.levels > 0, count: n.levels }, goals: { available: !!c.goal || c.personalGoal === true }, prizes: { available: n.prizes > 0, count: n.prizes },
          design: { available: true }, flyers: { available: !!plan?.flyers?.length, count: plan?.flyers?.length ?? 0 }, messages: { available: !!plan?.messages || !!plan?.certificate },
          boxes: { available: !!plan?.boxes }, gamification: { available: false }, shop: { available: false }, automations: { available: false }, mission_rules: { available: false },
        },
      }
    },
    async duplicate(campaignId, o: DuplicateOptions, requestId): Promise<DuplicateResult> {
      const s0 = read(); const hash = JSON.stringify([campaignId, o])
      const prior = s0.receipts[requestId]
      if (prior) { if (prior.hash !== hash) throw new RejectedError('IDEMPOTENCY_CONFLICT'); return { campaignId: prior.campaignId, replayed: true, copied: {}, skipped: [] } }
      const c = await owned(campaignId)
      const on = (k: ComponentId) => o.components[k] !== false
      const today = localDay()
      const start = !o.start || o.start === 'now' ? today : o.start
      if (start < today) throw new RejectedError('INVALID_START')
      const delta = daysBetween(day(c.startsAt), start)
      const groups = on('groups') ? c.groups.map((g, k) => ({ id: `g${k + 1}`, name: g.name, color: g.color })) : []
      const competition = groups.length >= 2 ? c.competition : c.competition === 'both' ? 'personal' : c.competition === 'group' ? 'none' : c.competition
      const skipped: DuplicateResult['skipped'] = []
      const hidden = demoHidden(campaignId)
      for (const t of c.tasks) if (on('tasks') && t.active && hidden.has(t.id)) skipped.push({ component: 'tasks', item: t.title, reason: 'hidden_bonus_task_needs_boxes' })
      const tasks: Task[] = on('tasks') ? c.tasks.filter((t) => t.active && !hidden.has(t.id)).map((t, k) => {
        const from = shiftDays(t.scheduledFrom, delta), until = shiftDays(t.availableUntil, delta)
        const flashOk = !until || Date.parse(until) > Date.now()
        if (!flashOk) skipped.push({ component: 'tasks', item: t.title, reason: 'flash_window_out_of_range' })
        return { ...t, id: `t${k + 1}`, points: on('points') ? t.points : 10, scheduledFrom: flashOk ? from : undefined, availableUntil: flashOk ? until : undefined }
      }) : [{ id: 't1', kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'unlimited', approval: 'auto', active: true }]
      const name = (o.name?.trim() || `${c.name} (עותק)`).slice(0, 100)
      const api0 = getApi()
      const created = await api0.campaigns.create({
        slug: `c-${Date.now().toString(36)}`, name, orgKind: c.orgKind, template: on('design') ? c.template : 'branch', description: on('design') ? c.description : '',
        taskKinds: [...new Set(tasks.map((t) => t.kind))], tasks, goal: on('goals') ? c.goal : undefined, groups, competition,
        startsAt: start === today ? new Date().toISOString() : zonedTime(start).toISOString(), durationHours: Math.min(72, c.durationHours || 72), plan: 'free', privacy: c.privacy,
      })
      const patch: Partial<Campaign> = {}
      if (on('levels') && c.levels?.length) patch.levels = c.levels
      if (on('rules') && c.rules) patch.rules = c.rules
      if (on('prizes') && c.prizes?.length) patch.prizes = c.prizes
      if (on('goals') && typeof c.personalGoal === 'boolean') patch.personalGoal = c.personalGoal
      if (Object.keys(patch).length) await api0.campaigns.update(created.id, patch)
      if (c.coverUrl || c.logoUrl) skipped.push({ component: 'design', reason: 'pictures_not_copied' })
      const s = read(); const plan = s.plans[campaignId]?.plan
      if (plan) {
        const np: CampaignPlan = { schema: 1, source: 'clone', occasion: plan.occasion, audience: plan.audience, palette: plan.palette, daily: plan.daily, notes: plan.notes,
          ...(on('flyers') && plan.flyers ? { flyers: plan.flyers } : {}), ...(on('messages') && plan.messages ? { messages: plan.messages } : {}), ...(on('messages') && plan.certificate ? { certificate: plan.certificate } : {}), ...(on('boxes') && plan.boxes ? { boxes: plan.boxes } : {}) }
        s.plans[created.id] = { version: 1, plan: JSON.parse(JSON.stringify(np)) }
      }
      s.receipts[requestId] = { hash, campaignId: created.id }; write(s)
      return { campaignId: created.id, replayed: false, copied: { tasks: tasks.length, groups: groups.length, ...patch && { levels: patch.levels?.length ?? 0 } }, skipped }
    },
    async aiDraft() { throw new RejectedError('MODULE_LOCKED') },
    async aiAssist() { throw new RejectedError('MODULE_LOCKED') },
  }
  return api
}
