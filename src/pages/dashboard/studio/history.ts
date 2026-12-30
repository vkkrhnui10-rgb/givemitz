/**
 * Version history of saved designs (D1). The server (R28/R53) keeps the last 5 versions of each design for its
 * author; the demo store keeps the same in this browser. Shown only where the server says it serves history
 * (owner record `capabilities.studio_history_v1 === true`) or on the marked demo campaign.
 * A restore never deletes anything: it saves the old document as a new version on top of the current one.
 */
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { factsFor } from 'gm/studio/editor-model.mjs'
import { api, RejectedError, UnavailableError } from '../../../api'
import type { StudioApi } from '../../../api'
import type { Campaign } from '../../../domain/app'
import { modulesOf } from '../../../domain/modules'
import { liveAccepted } from '../../../config/accepted'
import { historyOf, type ProDoc, type StudioDoc, type StudioDocMeta, type StudioFont, type StudioHistoryApi } from '../../../domain/studio'
import { compose } from './compose'
import { lineFonts, loadFlyerFace, loadLineFaces } from './fonts'
import type { ProResources } from './proRender'
import { FLYER_FONT, isCode, loadFlyerFont } from './util'

/**
 * The history api for this campaign, or null when the panel must stay hidden.
 * Live: only `capabilities.studio_history_v1 === true` (read as `caps.studioHistory` once the integrator maps it;
 * until then nothing reports it and the panel stays hidden, never guessed). Demo campaign: always (local, marked).
 */
export function historyFor(c: Campaign, studio: object = api.studio, accepted: boolean = liveAccepted('studioHistory')): StudioHistoryApi | null {
  const h = historyOf(studio)
  if (!h) return null
  if (c.demo === true) return h
  const caps = modulesOf(c)?.caps as { studioHistory?: unknown } | undefined
  // Live also needs this build to have accepted 'studio-history' (the runtime gate); otherwise the button stays hidden.
  return caps?.studioHistory === true && accepted ? h : null
}

/**
 * Restore `version` of design `id`, which the screen knows at `known` (its current version).
 * Reads that version, checks nobody saved in between (else VERSION_CONFLICT: the screen reloads), then SAVES the old
 * document and name as the next version. The replaced version goes into the history like any other save.
 */
export async function restoreRevision(studio: Pick<StudioApi, 'save'>, h: StudioHistoryApi, cid: string, id: string, known: number, version: number): Promise<{ meta: StudioDocMeta; document: StudioDoc }> {
  const r = await h.historyGet(cid, id, version)
  if (r.currentVersion !== known) throw new RejectedError('VERSION_CONFLICT')
  const meta = await studio.save(cid, { id, version: known, name: r.name, document: r.document })
  return { meta, document: r.document }
}

export type HistoryFailure = 'off' | 'conflict' | 'gone' | 'other'
/** How the panel reacts to an error: hide calmly, reload, drop one version, or show the message. */
export function historyFailure(e: unknown): HistoryFailure {
  if (e instanceof UnavailableError && e.code === 'FEATURE_NOT_ACCEPTED') return 'off'
  if (isCode(e, 'DISABLED')) return 'off'
  if (isCode(e, 'VERSION_CONFLICT') || isCode(e, 'LIMIT_OR_CONFLICT')) return 'conflict'
  // reading one version: it aged out of the last 5 (or the design went away; the list read then says so)
  if (isCode(e, 'STUDIO_NOT_FOUND')) return 'gone'
  return 'other'
}

/** A small picture of a stored version, with fresh numbers (the numbers are never stored in a design). */
export async function previewOf(cid: string, d: StudioDoc, fonts: StudioFont[]): Promise<{ doc: ProDoc; facts: Record<string, unknown>; res: ProResources }> {
  const type = d.schema === 2 ? d.base.type : d.type
  const facts = await api.studio.draft(cid, type).then((x) => factsFor({ metrics: x.metrics, group_scoped: x.groupScoped }), () => ({} as Record<string, unknown>))
  const doc = d.schema === 2 ? d : compose(d, { value: !!facts.value, unit: !!facts.unit, second: !!facts.second, third: !!facts.third })
  const byId = (id: string | null) => fonts.find((f) => f.id === id) ?? null
  await loadFlyerFont()
  const [font, numberFont] = await Promise.all([loadFlyerFace(byId(doc.base.fontId)), loadFlyerFace(byId(doc.base.numberFontId)), loadLineFaces(lineFonts(doc), fonts)])
  const list: [string, string | null][] = [['background', doc.base.background], ['logo', doc.base.logo], ...doc.assets.map((a) => [a.id, a.data] as [string, string])]
  const imgs = Object.fromEntries(await Promise.all(list.map(async ([k, s]) => [k, await decodeImage(s).catch(() => null)] as const)))
  return { doc, facts, res: { font: font ?? FLYER_FONT, numberFont: numberFont ?? FLYER_FONT, imgs } }
}
