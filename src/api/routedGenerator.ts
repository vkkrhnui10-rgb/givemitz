/** The generator store (plans, my templates, advanced duplication; R57) for the live build: every call waits for the lazily loaded live adapter. */
import { UnavailableError } from './contracts'
import { NO_CAPS, type GeneratorApi } from './generator'

export function routedGenerator(ready: Promise<{ generator?: GeneratorApi }>): GeneratorApi {
  const g = async () => { const x = (await ready).generator; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  return {
    mode: 'live',
    capabilities: async () => (await ready).generator?.capabilities() ?? NO_CAPS,
    readPlan: async (c) => (await g()).readPlan(c),
    savePlan: async (c, p, v) => (await g()).savePlan(c, p, v),
    listTemplates: async () => (await g()).listTemplates(),
    getTemplate: async (i) => (await g()).getTemplate(i),
    saveTemplate: async (v) => (await g()).saveTemplate(v),
    deleteTemplate: async (i, v) => (await g()).deleteTemplate(i, v),
    templateFromCampaign: async (c, n, i) => (await g()).templateFromCampaign(c, n, i),
    duplicatePreview: async (c) => (await g()).duplicatePreview(c),
    duplicate: async (c, o, r) => (await g()).duplicate(c, o, r),
    aiDraft: async (p) => (await g()).aiDraft(p),
    aiAssist: async (m, d) => (await g()).aiAssist(m, d),
  }
}
