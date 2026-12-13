/**
 * CampaignDraftProvider: the swappable seam between "text" and "structured draft".
 *  - rulesProvider: deterministic Hebrew rules + templates. Zero cost, works offline, labelled "נבנה מתבניות" (never "AI").
 *  - aiProvider: an adapter to the Edge-side AI stub (server flag, OFF). It never runs in the browser with a key; it only
 *    asks campaign-api, and whatever comes back is normalised and validated by the SAME schema as the rules provider.
 * Neither provider writes anything: saving is a separate, explicit manager action (apply.ts).
 */
import type { Blueprint, GenResult } from './types'
import { analyze, answer, questionsFor } from './analyze'
import { buildBlueprint } from './build'
import { refine } from './refine'
import { normalize, validate } from './validate'
import type { GeneratorApi } from '../../api/generator'

export interface DraftContext { today: string }
export interface CampaignDraftProvider {
  id: 'rules' | 'ai'
  /** honest label shown with every draft */
  label: string
  costsMoney: boolean
  available(): Promise<boolean>
  draft(prompt: string, ctx: DraftContext): Promise<GenResult>
  /** answer one of the essential questions (chips) and rebuild */
  answer(prev: GenResult, id: GenResult['questions'][number]['id'], value: string, ctx: DraftContext): Promise<GenResult>
  refine(prev: GenResult, text: string, ctx: DraftContext): Promise<GenResult>
}

export const rulesProvider: CampaignDraftProvider = {
  id: 'rules', label: 'נבנה מתבניות', costsMoney: false,
  available: async () => true,
  async draft(prompt, { today }) {
    const intent = analyze(prompt, today)
    return { blueprint: buildBlueprint(intent, today), intent, questions: questionsFor(intent, today), changes: [] }
  },
  async answer(prev, id, value, { today }) {
    const intent = answer(prev.intent, id, value)
    const rest = prev.questions.filter((q) => q.id !== id)
    return { blueprint: buildBlueprint(intent, today, { source: prev.blueprint.source, templateId: prev.blueprint.templateId }), intent, questions: rest, changes: [] }
  },
  async refine(prev, text, { today }) {
    const r = refine(prev.blueprint, text, today)
    return { ...prev, blueprint: r.blueprint, changes: r.changes, unknown: r.unknown, questions: [] }
  },
}

/** AI adapter. Available only when the server reports `ai` (Edge flag + secrets, owner-approved). Output → normalize → validate. */
export function aiProvider(gen: GeneratorApi | null): CampaignDraftProvider {
  return {
    id: 'ai', label: 'נבנה בעזרת בינה מלאכותית', costsMoney: true,
    available: async () => { try { return !!gen && (await gen.capabilities()).ai } catch { return false } },
    async draft(prompt, ctx) {
      const base = await rulesProvider.draft(prompt, ctx)
      // AI is the default when the server has it; any failure (limit, outage, invalid output) falls back to the rules draft.
      try {
        if (!gen) return base
        const raw = await gen.aiDraft(prompt)
        const blueprint: Blueprint = { ...normalize(raw, ctx.today), source: 'ai' }
        if (!validate(blueprint).ok) return base
        return { ...base, blueprint, intent: base.intent, questions: [] }
      } catch { return base }
    },
    answer: (prev, id, value, ctx) => rulesProvider.answer(prev, id, value, ctx),
    // Follow-up edits stay deterministic (rules): free, reviewable, same validation.
    refine: (prev, text, ctx) => rulesProvider.refine(prev, text, ctx),
  }
}
