/**
 * LIVE generator API on campaign-api (R57 actions). Owner = the verified session (the Edge takes it from the token).
 * Gated twice: the build must accept 'generator' (VITE_GM_ACCEPTED) and the server must report the capability.
 * Without either, capabilities() is all false and no other call is made. Acknowledgments are checked strictly.
 */
import type { CampaignPlan, DuplicatePreview, DuplicateResult, GeneratorApi, GeneratorCaps, TemplateMeta } from '../generator'
import { NO_CAPS } from '../generator'
import { RejectedError, UnavailableError } from '../contracts'

type J = Record<string, unknown>
type Call = (kind: 'read' | 'write', action: string, body: J) => Promise<J>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const int = (v: unknown) => (Number.isSafeInteger(v) ? (v as number) : NaN)
const bad = (what: string): never => { throw new RejectedError('INVALID_ACK', what) }

export function createLiveGenerator(deps: { call: Call; accepted: boolean }): GeneratorApi {
  let caps: Promise<GeneratorCaps> | null = null
  const need = async (k: keyof Omit<GeneratorCaps, 'templateLimit'>) => { if (!(await api.capabilities())[k]) throw new UnavailableError('GENERATOR_' + k.toUpperCase() + '_NOT_AVAILABLE') }
  const meta = (x: J): TemplateMeta => ({ id: String(x.id), name: String(x.name ?? ''), description: String(x.description ?? ''), version: int(x.version), updatedAt: String(x.updated_at ?? ''), tasks: Number(x.tasks ?? 0) || 0, sourceKind: x.source_kind === 'campaign' ? 'campaign' : 'generator' })
  const api: GeneratorApi = {
    mode: 'live',
    capabilities: () => {
      if (!deps.accepted) return Promise.resolve(NO_CAPS)
      caps ??= deps.call('read', 'generator-capabilities', {}).then((x) => ({ plan: x.plan === true, templates: x.templates === true, duplicate: x.duplicate === true, ai: x.ai === true, templateLimit: int(x.template_limit) || 50 }))
        .catch((e) => { caps = null; throw e })
      return caps
    },
    async readPlan(campaignId) {
      await need('plan')
      const x = await deps.call('read', 'plan-read', { campaign_id: campaignId })
      if (String(x.campaign_id) !== campaignId.toLowerCase() || !Number.isSafeInteger(x.version)) bad('plan')
      return { version: int(x.version), plan: isObj(x.plan) ? (x.plan as unknown as CampaignPlan) : null }
    },
    async savePlan(campaignId, plan, version) {
      await need('plan')
      const x = await deps.call('write', 'plan-save', { campaign_id: campaignId, expected_version: version, plan: plan as unknown as J })
      if (String(x.campaign_id) !== campaignId.toLowerCase() || !Number.isSafeInteger(x.version)) bad('plan-save')
      const dh = ['none', 'applied', 'frozen', 'unchanged'].includes(String(x.double_hours)) ? (x.double_hours as 'none') : 'none'
      return { version: int(x.version), doubleHours: dh }
    },
    async listTemplates() {
      await need('templates')
      const x = await deps.call('read', 'template-list', {})
      if (!Array.isArray(x.templates)) bad('templates')
      return (x.templates as J[]).filter((t) => isObj(t) && UUID.test(String(t.id))).map(meta)
    },
    async getTemplate(id) {
      await need('templates')
      const x = await deps.call('read', 'template-get', { template_id: id })
      if (String(x.id) !== id.toLowerCase() || !isObj(x.blueprint)) bad('template')
      return { ...meta(x), blueprint: x.blueprint }
    },
    async saveTemplate(v) {
      await need('templates')
      const x = await deps.call('write', 'template-save', { template_id: v.id, expected_version: v.version, name: v.name, description: v.description, blueprint: v.blueprint as J })
      if (String(x.id) !== v.id.toLowerCase() || !Number.isSafeInteger(x.version)) bad('template-save')
      return { id: String(x.id), version: int(x.version) }
    },
    async deleteTemplate(id, version) {
      await need('templates')
      const x = await deps.call('write', 'template-delete', { template_id: id, expected_version: version })
      if (String(x.id) !== id.toLowerCase()) bad('template-delete')
    },
    async templateFromCampaign(campaignId, name, id = crypto.randomUUID()) {
      await need('templates')
      const x = await deps.call('write', 'template-from-campaign', { campaign_id: campaignId, template_id: id, name })
      if (String(x.id) !== id.toLowerCase() || !Number.isSafeInteger(x.version)) bad('template-from-campaign')
      return { id: String(x.id), version: int(x.version) }
    },
    async duplicatePreview(campaignId) {
      await need('duplicate')
      const x = await deps.call('read', 'duplicate-preview', { campaign_id: campaignId })
      if (String(x.campaign_id) !== campaignId.toLowerCase() || !isObj(x.components)) bad('preview')
      const c = x.components as Record<string, J>
      const n = (k: string, f = 'count') => (isObj(c[k]) ? Number(c[k][f] ?? 0) || 0 : 0)
      const p = (k: string) => isObj(c[k]) && c[k].present === true
      const out: DuplicatePreview = {
        campaignId, name: String(x.name ?? ''), sourceStart: typeof x.source_start === 'string' ? x.source_start : null,
        neverCopied: Array.isArray(x.never_copied) ? (x.never_copied as unknown[]).map(String) : [],
        components: {
          tasks: { available: n('tasks') > 0, count: n('tasks') }, points: { available: p('points') }, groups: { available: n('groups') > 0, count: n('groups') },
          rules: { available: p('rules') }, levels: { available: n('levels') > 0, count: n('levels') }, goals: { available: p('goals') },
          gamification: { available: p('gamification'), count: n('gamification', 'double_hours') }, prizes: { available: n('prizes') > 0, count: n('prizes') },
          shop: { available: n('shop') > 0, count: n('shop') }, design: { available: true }, flyers: { available: n('flyers') > 0, count: n('flyers') },
          messages: { available: p('messages') }, boxes: { available: p('boxes'), count: n('boxes') }, automations: { available: p('automations'), count: n('automations') },
          mission_rules: { available: p('mission_rules'), count: n('mission_rules') },
        },
      }
      return out
    },
    async duplicate(campaignId, options, requestId) {
      await need('duplicate')
      const x = await deps.call('write', 'duplicate-campaign', { campaign_id: campaignId, client_request_id: requestId, options: options as unknown as J })
      if (!UUID.test(String(x.campaign_id)) || typeof x.replayed !== 'boolean') bad('duplicate')
      const r: DuplicateResult = { campaignId: String(x.campaign_id), replayed: x.replayed as boolean, copied: isObj(x.copied) ? x.copied : {},
        skipped: Array.isArray(x.skipped) ? (x.skipped as J[]).filter(isObj).map((s) => ({ component: String(s.component ?? ''), item: s.item ? String(s.item) : undefined, reason: String(s.reason ?? '') })) : [] }
      return r
    },
    async aiDraft(prompt) {
      await need('ai')
      const x = await deps.call('write', 'generator-ai-draft', { prompt })
      if (!isObj(x.blueprint)) bad('ai')
      return x.blueprint
    },
    async aiAssist(message, draft) {
      await need('ai')
      const x = await deps.call('write', 'generator-ai-assist', { message, draft })
      if (typeof x.reply !== 'string') bad('ai')
      return { reply: x.reply as string, ideas: Array.isArray(x.ideas) ? (x.ideas as unknown[]).filter((i): i is string => typeof i === 'string') : [],
        features: Array.isArray(x.features) ? (x.features as unknown[]).filter(isObj).map((f) => ({ id: String(f.id), why: String(f.why ?? '') })) : [] }
    },
  }
  return api
}
