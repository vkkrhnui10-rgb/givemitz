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
import { FLYER_TYPES, HISTORY_KEEP, MESSAGE_TYPES, TEMPLATE_MOMENTS, TEMPLATE_NAME_MAX, type ProDoc, type TemplateMeta, type FlyerDraft, type FlyerType, type MessageType, type StudioDoc, type StudioDocMeta, type StudioFont, type StudioHistoryApi, type StudioRevision, type StudioRevisions } from '../../domain/studio'

type Run = <T>(kind: 'read' | 'write', fn: () => Promise<T>) => Promise<T>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const str = (v: unknown, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '')

export function metaFrom(x: unknown): StudioDocMeta {
  const r = x as Record<string, unknown>
  if (!r || typeof r.id !== 'string' || !UUID.test(r.id) || typeof r.name !== 'string' || !Number.isSafeInteger(r.version) || (r.version as number) < 1) throw new UnavailableError('STUDIO_INVALID_ANSWER')
  return { id: r.id.toLowerCase(), name: r.name, version: r.version as number, updatedAt: typeof r.updated_at === 'string' ? r.updated_at : undefined }
}

export function templateFrom(x: unknown): TemplateMeta {
  const r = x as Record<string, unknown>
  if (!r || typeof r.id !== 'string' || !UUID.test(r.id) || typeof r.name !== 'string' || r.name.length > TEMPLATE_NAME_MAX || typeof r.active !== 'boolean' || !(TEMPLATE_MOMENTS as readonly unknown[]).includes(r.moment) || !version(r.version)) throw new UnavailableError('STUDIO_INVALID_ANSWER')
  return { id: r.id.toLowerCase(), name: r.name, moment: r.moment as TemplateMeta['moment'], active: r.active, version: r.version }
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

const version = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= 2147483646
const isoDate = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v))
const docName = (v: unknown): v is string => typeof v === 'string' && v.length <= 100

/** history-list answer → revisions, newest first, each older than the one before (contract: WS_SERVER_CONTRACTS §4). */
export function revisionsFrom(x: unknown, id: string): StudioRevisions {
  const r = x as Record<string, unknown>
  if (!r || typeof r.id !== 'string' || r.id.toLowerCase() !== id || !version(r.current_version) || !Array.isArray(r.revisions) || r.revisions.length > HISTORY_KEEP) throw new UnavailableError('STUDIO_INVALID_ANSWER')
  let upper = r.current_version
  const revisions: StudioRevision[] = (r.revisions as Record<string, unknown>[]).map((v) => {
    if (!v || !version(v.version) || v.version >= upper || !docName(v.name) || !isoDate(v.saved_at)) throw new UnavailableError('STUDIO_INVALID_ANSWER')
    upper = v.version
    return { version: v.version, name: v.name, savedAt: v.saved_at }
  })
  return { id, currentVersion: r.current_version, revisions }
}

/**
 * History answers that mean "no history here" become one calm UnavailableError('FEATURE_NOT_ACCEPTED') the UI hides on:
 * the client gate (FEATURE_NOT_ACCEPTED) and the server kill switch (409 DISABLED). A 403 (42501: not this author or
 * scope, or a document the history does not serve, e.g. deleted in another tab) is about ONE design: STUDIO_NOT_FOUND,
 * so history stays available for the other designs. A version that aged out (409) is STUDIO_NOT_FOUND too.
 * A lapsed session (401) is left to the adapter's mapping, like every other owner call.
 */
export function historyError(e: unknown): unknown {
  const x = e as { code?: string; status?: number } | null
  if (x?.code === 'FEATURE_NOT_ACCEPTED' || x?.code === 'DISABLED') return new UnavailableError('FEATURE_NOT_ACCEPTED')
  if (x?.status === 403 && x.code !== 'UNAUTHENTICATED') return new RejectedError('STUDIO_NOT_FOUND')
  if (x?.status === 409 && x.code === 'LIMIT_OR_CONFLICT') return new RejectedError('STUDIO_NOT_FOUND')
  return e
}

export function createLiveStudio(deps: { run: Run; scopeFor: (id: string) => Promise<CampaignScope>; acct: () => Promise<AccountScope>; proSave?: boolean }): StudioApi & StudioHistoryApi {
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
    history: (campaignId, id) => run('read', async () => {
      need(id)
      const key = id.toLowerCase()
      let r: unknown
      try { r = await editor(campaignId, 'history-list', { id: key }) } catch (e) { throw historyError(e) }
      return revisionsFrom(r, key)
    }),
    historyGet: (campaignId, id, v) => run('read', async () => {
      need(id)
      if (!version(v)) throw new RejectedError('INVALID_INPUT')
      const key = id.toLowerCase()
      let r: Record<string, any>
      try { r = await editor(campaignId, 'history-get', { id: key, version: v }) } catch (e) { throw historyError(e) }
      if (!r || typeof r.id !== 'string' || r.id.toLowerCase() !== key || r.version !== v || !version(r.current_version) || r.current_version <= v || !docName(r.name)) throw new UnavailableError('STUDIO_INVALID_ANSWER')
      // Same rule as get: a layered (schema 2) version opens only where this deployment saves them.
      if (r.document?.schema !== 1 && !(r.document?.schema === 2 && proSave)) throw new UnavailableError('STUDIO_NEWER_FORMAT')
      let document: StudioDoc
      try { document = checked(r.document) } catch (e) { throw e instanceof UnavailableError ? e : new UnavailableError('STUDIO_INVALID_ANSWER') }
      return { id: key, version: v, name: r.name, savedAt: isoDate(r.saved_at) ? r.saved_at : '', currentVersion: r.current_version, document }
    }),
    brand: (campaignId) => run('read', async () => {
      const s = validateBrandState(await editor(campaignId, 'brand-get'))
      return { brand: s.brand, version: s.version, canEdit: s.can_edit }
    }),
    templates: (campaignId) => run('read', async () => {
      const r = await editor(campaignId, 'template-list')
      if (typeof r?.can_edit !== 'boolean' || !Array.isArray(r.items)) throw new UnavailableError('STUDIO_INVALID_ANSWER')
      return { canEdit: r.can_edit, items: r.items.map(templateFrom) }
    }),
    template: (campaignId, id, v) => run('read', async () => {
      need(id)
      const r = await editor(campaignId, 'template-get', { id: id.toLowerCase() })
      // A template that was saved again meanwhile is read as it is now: the picture on the card follows at the next opening.
      if (String(r?.id).toLowerCase() !== id.toLowerCase() || !version(r.version) || r.version < v) throw new UnavailableError('STUDIO_INVALID_ANSWER')
      try { return validatePro(r.document) as ProDoc } catch { throw new UnavailableError('STUDIO_INVALID_ANSWER') }
    }),
    saveTemplate: (campaignId, v) => run('write', async () => {
      need(v.id)
      const name = v.name.trim()
      if (!name || name.length > TEMPLATE_NAME_MAX || !Number.isSafeInteger(v.version) || v.version < 0) throw new RejectedError('STUDIO_INVALID_SAVE')
      if (v.document) { try { validatePro(v.document) } catch { throw new RejectedError('STUDIO_INVALID_DESIGN') } }
      const m = templateFrom(await editor(campaignId, 'template-save', { id: v.id.toLowerCase(), version: v.version, name, moment: v.moment, active: v.active, document: v.document }))
      if (m.id !== v.id.toLowerCase() || m.version !== v.version + 1) throw new UncertainError('SAVE_UNCONFIRMED')
      return m
    }),
    removeTemplate: (campaignId, id, v) => run('write', async () => {
      need(id)
      const r = await editor(campaignId, 'template-delete', { id: id.toLowerCase(), version: v })
      if (r?.deleted !== true) throw new UncertainError('DELETE_UNCONFIRMED')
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
