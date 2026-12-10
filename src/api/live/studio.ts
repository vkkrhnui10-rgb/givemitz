/**
 * Live studio: flyer documents through the studio-editor Edge function (S47 gm_s47_document, schema 1),
 * facts and WhatsApp text through campaign-workspace (studio-draft / studio-message). Never requests AI (no paid call).
 * Every answer is checked before the UI trusts it; a malformed answer is "unavailable", never success.
 */
import type { AccountScope, CampaignScope } from 'gm/integration/product-runtime.mjs'
import { validateDocument } from 'gm/studio/editor-model.mjs'
import { validateBrand, validateBrandState } from 'gm/studio/brand-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { validateFontAsset } from 'gm/studio/font-registry.mjs'
import type { StudioApi } from '../contracts'
import { RejectedError, UncertainError, UnavailableError } from '../contracts'
import { FLYER_TYPES, MESSAGE_TYPES, type FlyerDraft, type FlyerType, type MessageType, type StudioDoc, type StudioDocMeta, type StudioFont } from '../../domain/studio'

type Run = <T>(kind: 'read' | 'write', fn: () => Promise<T>) => Promise<T>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const str = (v: unknown, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '')

export function metaFrom(x: unknown): StudioDocMeta {
  const r = x as Record<string, unknown>
  if (!r || typeof r.id !== 'string' || !UUID.test(r.id) || typeof r.name !== 'string' || !Number.isSafeInteger(r.version) || (r.version as number) < 1) throw new UnavailableError('STUDIO_INVALID_ANSWER')
  return { id: r.id.toLowerCase(), name: r.name, version: r.version as number, updatedAt: typeof r.updated_at === 'string' ? r.updated_at : undefined }
}

export function draftFrom(x: unknown, type: FlyerType): FlyerDraft {
  const d = x as Record<string, any>
  if (!d || d.type !== type || d.requires_review !== true || !Array.isArray(d.metrics)) throw new UnavailableError('STUDIO_INVALID_ANSWER')
  return {
    type,
    title: str(d.title, 100),
    headline: str(d.headline, 160),
    metrics: d.metrics.slice(0, 3).map((m: Record<string, unknown>) => ({ value: str(m?.value, 60), label: str(m?.label, 80) })),
    groupScoped: d.group_scoped === true,
    provisional: d.results_provisional === true,
    asOf: typeof d.as_of === 'string' ? d.as_of : new Date().toISOString(),
  }
}

export function createLiveStudio(deps: { run: Run; scopeFor: (id: string) => Promise<CampaignScope>; acct: () => Promise<AccountScope>; proSave?: boolean }): StudioApi {
  const { run, scopeFor, acct } = deps
  const proSave = deps.proSave === true
  /** Schema 1 always; schema 2 only where this deployment accepted it. Throws on anything the server would refuse. */
  const checked = (d: unknown): StudioDoc => ((d as { schema?: number })?.schema === 2 ? (proSave ? validatePro(d) : (() => { throw new UnavailableError('STUDIO_NEWER_FORMAT') })()) : validateDocument(d))
  const need = (id: string) => { if (!UUID.test(id)) throw new RejectedError('INVALID_ID') }
  const editor = async (campaignId: string, action: string, fields: Record<string, unknown> = {}) => {
    need(campaignId)
    // Opening the campaign scope first keeps one session check per campaign, like every other owner call.
    await scopeFor(campaignId)
    return (await acct()).api.studioEditor(action, { ...fields, campaign_id: campaignId.toLowerCase() })
  }
  return {
    options: (campaignId) => run('read', async () => {
      need(campaignId)
      const sc = await scopeFor(campaignId)
      const [f, m] = await Promise.all([sc.api.workspace('studio-draft-options'), sc.api.workspace('studio-message-options')])
      const flyer = (Array.isArray(f?.types) ? f.types : []).filter((t: string) => (FLYER_TYPES as readonly string[]).includes(t)) as FlyerType[]
      const message = (Array.isArray(m?.types) ? m.types : []).filter((t: string) => (MESSAGE_TYPES as readonly string[]).includes(t)) as MessageType[]
      return { flyer, message, groupScoped: f?.group_scoped === true || m?.group_scoped === true }
    }),
    draft: (campaignId, type) => run('read', async () => {
      need(campaignId)
      return draftFrom(await (await scopeFor(campaignId)).api.workspace('studio-draft', { type }), type)
    }),
    message: (campaignId, type, o) => run('read', async () => {
      need(campaignId)
      const r = await (await scopeFor(campaignId)).api.workspace('studio-message', { type, tone: o.tone, length: o.length, emoji: o.emoji })
      if (!r || typeof r.text !== 'string' || r.requires_review !== true) throw new UnavailableError('STUDIO_INVALID_ANSWER')
      return { type, text: r.text.slice(0, 4000), headline: str(r.headline, 200), groupScoped: r.group_scoped === true, provisional: r.results_provisional === true, asOf: typeof r.as_of === 'string' ? r.as_of : new Date().toISOString() }
    }),
    list: (campaignId) => run('read', async () => {
      const r = await editor(campaignId, 'list')
      if (!Array.isArray(r)) throw new UnavailableError('STUDIO_INVALID_ANSWER')
      return r.map(metaFrom)
    }),
    get: (campaignId, id) => run('read', async () => {
      need(id)
      const r = await editor(campaignId, 'get', { id: id.toLowerCase() })
      const meta = metaFrom(r)
      if (meta.id !== id.toLowerCase()) throw new UnavailableError('STUDIO_INVALID_ANSWER')
      // A layered (schema 2) design opens only where this deployment saves them; otherwise say so instead of guessing.
      if (r?.document?.schema !== 1 && !(r?.document?.schema === 2 && proSave)) throw new UnavailableError('STUDIO_NEWER_FORMAT')
      return { ...meta, document: checked(r.document) }
    }),
    save: (campaignId, v) => run('write', async () => {
      need(v.id)
      const name = v.name.trim()
      if (!name || name.length > 100 || !Number.isSafeInteger(v.version) || v.version < 0) throw new RejectedError('STUDIO_INVALID_SAVE')
      let document
      if (v.document.schema === 2 && !proSave) throw new UnavailableError('STUDIO_NEWER_FORMAT')
      try { document = checked(v.document) } catch { throw new RejectedError('STUDIO_INVALID_DESIGN') }
      const r = await editor(campaignId, 'save', { id: v.id.toLowerCase(), version: v.version, name, document })
      const meta = metaFrom(r)
      // The receipt must be for exactly this save; anything else is not a confirmed save.
      if (meta.id !== v.id.toLowerCase() || meta.version !== v.version + 1) throw new UncertainError('SAVE_UNCONFIRMED')
      return meta
    }),
    remove: (campaignId, id, version) => run('write', async () => {
      need(id)
      const r = await editor(campaignId, 'delete', { id: id.toLowerCase(), version })
      if (r?.deleted !== true || String(r.id).toLowerCase() !== id.toLowerCase()) throw new UncertainError('DELETE_UNCONFIRMED')
    }),
    brand: (campaignId) => run('read', async () => {
      const s = validateBrandState(await editor(campaignId, 'brand-get'))
      return { brand: s.brand, version: s.version, canEdit: s.can_edit }
    }),
    features: () => ({ proSave }),
    fonts: (campaignId) => run('read', async () => {
      need(campaignId)
      const r = await (await scopeFor(campaignId)).api.workspace('studio-assets')
      const rows: unknown[] = Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []
      const out: StudioFont[] = []
      for (const a of rows as Record<string, any>[]) {
        // Only registry entries the vendor check accepts: licensed, redistribution approved, hosted with the app.
        try { validateFontAsset(a, location.origin) } catch { continue }
        if (typeof a.id !== 'string' || !UUID.test(a.id)) continue
        out.push({ id: a.id.toLowerCase(), family: a.spec.family, name: str(a.name, 100) || a.spec.family, path: a.spec.path, sha256: a.spec.sha256, license: str(a.spec.license, 500) })
      }
      return out
    }),
    saveBrand: (campaignId, brand, version) => run('write', async () => {
      let b: unknown
      try { b = validateBrand(brand) } catch { throw new RejectedError('STUDIO_INVALID_DESIGN') }
      const s = validateBrandState(await editor(campaignId, 'brand-save', { version, brand: b }))
      // Only a receipt for exactly this write counts as saved.
      if (s.version !== version + 1) throw new UncertainError('SAVE_UNCONFIRMED')
      return { brand: s.brand, version: s.version, canEdit: s.can_edit }
    }),
  }
}
