/**
 * Demo studio: the same contract as the live studio, local to this browser and built from the demo campaign's
 * own (marked) numbers. Saved flyers live in localStorage under the campaign id. Never used for a live campaign.
 */
import type { Campaign, Report, Snapshot } from '../domain/app'
import { localDay } from '../lib/localDay'
import type { StudioDoc, FlyerDraft, FlyerType, MessageType, StudioDocMeta, StudioHistoryApi, StudioRevision } from '../domain/studio'
import { HISTORY_KEEP, type ProDoc, type TemplateMeta } from '../domain/studio'
import { validateDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { BUNDLED_FONTS, EXTERNAL_FONTS } from '../domain/studioFonts'
import { NetworkError, RejectedError, type StudioApi } from './contracts'

const wait = (ms = 220 + Math.random() * 260) => new Promise((r) => setTimeout(r, ms))
const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine)
const key = (cid: string) => `givemitz:demo:studio:${cid}`
const TKEY = 'givemitz:demo:studio-templates'
type TRow = TemplateMeta & { document: ProDoc }
const readT = (): TRow[] => { try { const r = JSON.parse(localStorage.getItem(TKEY) ?? '[]'); return Array.isArray(r) ? r : [] } catch { return [] } }
const writeT = (rows: TRow[]) => { try { localStorage.setItem(TKEY, JSON.stringify(rows)) } catch { throw new RejectedError('STUDIO_DEMO_STORAGE_FULL') } }
const bkey = (cid: string) => `givemitz:demo:studio-brand:${cid}`
type Row = StudioDocMeta & { document: StudioDoc }
const read = (cid: string): Row[] => { try { return JSON.parse(localStorage.getItem(key(cid)) ?? '[]') } catch { return [] } }
const write = (cid: string, rows: Row[]) => {
  try { localStorage.setItem(key(cid), JSON.stringify(rows)) } catch { throw new RejectedError('STUDIO_DEMO_STORAGE_FULL') }
}
/*
 * Demo version history: the last HISTORY_KEEP versions of each design, in this browser only (clearly demo,
 * like the designs themselves). Same rule as the server (R28/R53): every save archives the version it replaces.
 * Best effort: when the browser's storage is full the oldest versions go first, and a save never fails for them.
 */
const hkey = (cid: string) => `givemitz:demo:studio-history:${cid}`
type Rev = StudioRevision & { document: StudioDoc }
const readHist = (cid: string): Record<string, Rev[]> => { try { const v = JSON.parse(localStorage.getItem(hkey(cid)) ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} } }
function writeHist(cid: string, h: Record<string, Rev[]>) {
  for (let keep = HISTORY_KEEP; keep >= 0; keep--) {
    const cut = Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v.slice(0, keep)]).filter(([, v]) => v.length))
    try { localStorage.setItem(hkey(cid), JSON.stringify(cut)); return } catch { /* full: keep fewer */ }
  }
  try { localStorage.removeItem(hkey(cid)) } catch { /* ignore */ }
}
function archive(cid: string, old: Row) {
  const h = readHist(cid)
  h[old.id] = [{ version: old.version, name: old.name, savedAt: old.updatedAt ?? new Date().toISOString(), document: old.document }, ...(h[old.id] ?? []).filter((r) => r.version !== old.version)].slice(0, HISTORY_KEEP)
  writeHist(cid, h)
}
/** Save the designs; when the browser is full, older history versions give way first (history never blocks a save). */
function writeMakingRoom(cid: string, rows: Row[]) {
  try { write(cid, rows); return } catch (e) { if (!(e instanceof RejectedError && e.code === 'STUDIO_DEMO_STORAGE_FULL')) throw e }
  const h = readHist(cid)
  for (let keep = HISTORY_KEEP - 1; keep >= 0; keep--) {
    const cut = Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v.slice(0, keep)]).filter(([, v]) => v.length))
    try { if (Object.keys(cut).length) localStorage.setItem(hkey(cid), JSON.stringify(cut)); else localStorage.removeItem(hkey(cid)) } catch { continue }
    try { write(cid, rows); return } catch (e) { if (!(e instanceof RejectedError && e.code === 'STUDIO_DEMO_STORAGE_FULL')) throw e }
  }
  write(cid, rows) // no history left to free: the browser is really full (STUDIO_DEMO_STORAGE_FULL)
}
const fmt = (n: number) => new Intl.NumberFormat('he-IL').format(Math.round(n))

function phase(c: Campaign): 'prelaunch' | 'active' | 'ended' {
  if (c.state === 'results' || c.state === 'cancelled') return 'ended'
  return Date.parse(c.startsAt) > Date.now() || c.state === 'draft' || c.state === 'ready' ? (c.id === 'demo' ? 'active' : 'prelaunch') : 'active'
}
function types(c: Campaign): { flyer: FlyerType[]; message: MessageType[] } {
  const p = phase(c)
  if (p === 'prelaunch') return { flyer: ['teaser'], message: ['teaser'] }
  if (p === 'ended') return { flyer: ['achievement', 'thanks'], message: ['final-results', 'thanks'] }
  const base: FlyerType[] = ['launch', 'encourage', 'daily-summary', 'achievement', 'countdown']
  if (c.goal?.target) base.push('goal')
  return { flyer: base, message: [...base, 'participants'] }
}
const HEAD: Record<MessageType, string> = {
  teaser: 'משהו טוב מתחיל בקרוב', launch: 'יוצאים לדרך!', encourage: 'ממשיכים ביחד', 'daily-summary': 'מה עשינו היום', achievement: 'תראו כמה כבר עשינו',
  countdown: 'הזמן כמעט נגמר', goal: 'מתקרבים ליעד', participants: 'כל כך הרבה הצטרפו', thanks: 'תודה לכולם!', 'final-results': 'זה מה שעשינו ביחד',
}
function metrics(c: Campaign, s: Snapshot, t: MessageType, today: { points: number; reports: number }) {
  const end = Date.parse(c.startsAt) + c.durationHours * 36e5
  if (t === 'countdown') { const h = Math.max(0, Math.floor((end - Date.now()) / 36e5)); return [{ value: String(h), label: h === 1 ? 'שעה לסיום (בקירוב)' : 'שעות לסיום (בקירוב)' }] }
  if (t === 'goal' && c.goal) { const v = s.goalValue ?? s.approvedReports; return [{ value: `${Math.floor((v / c.goal.target) * 100)}%`, label: 'מהיעד' }, { value: `${fmt(v)} מתוך ${fmt(c.goal.target)}`, label: c.goal.label }] }
  if (t === 'participants') return [{ value: fmt(s.participants), label: 'משתתפים רשומים' }]
  if (t === 'daily-summary') return [{ value: fmt(today.points), label: 'נקודות מאושרות היום' }, { value: fmt(today.reports), label: 'מעשים טובים שאושרו היום' }]
  if (['achievement', 'final-results', 'thanks'].includes(t)) return [{ value: fmt(s.approvedPoints), label: 'נקודות מאושרות' }, { value: fmt(s.approvedReports), label: 'מעשים טובים שאושרו' }, { value: fmt(s.participants), label: 'משתתפים' }]
  return []
}

export function createDemoStudio(src: { get: (id: string) => Promise<Campaign | null>; snap: (id: string) => Promise<Snapshot>; reports?: (id: string) => Promise<Report[]> }): StudioApi & StudioHistoryApi {
  const facts = async (cid: string): Promise<[Campaign, Snapshot]> => {
    if (!online()) throw new NetworkError()
    await wait()
    const [c, s] = await Promise.all([src.get(cid), src.snap(cid)])
    if (!c) throw new RejectedError('STUDIO_NOT_FOUND')
    return [c, s]
  }
  // "what we did today" shows today's numbers only (Israel time), as the server does
  const todayOf = async (cid: string) => { const day = localDay(Date.now()); const l = (await src.reports?.(cid) ?? []).filter((r) => r.status === 'approved' && localDay(r.createdAt) === day); return { points: l.reduce((a, r) => a + r.points, 0), reports: l.length } }
  return {
    async options(cid) { const [c] = await facts(cid); return { ...types(c), groupScoped: false } },
    async draft(cid, type) {
      const [c, s] = await facts(cid)
      if (!types(c).flyer.includes(type)) throw new RejectedError('MESSAGE_UNAVAILABLE')
      const d: FlyerDraft = { type, title: c.name, headline: HEAD[type], metrics: metrics(c, s, type, await todayOf(cid)), groupScoped: false, provisional: false, asOf: new Date().toISOString() }
      return d
    },
    async message(cid, type, o) {
      const [c, s] = await facts(cid)
      if (!types(c).message.includes(type)) throw new RejectedError('MESSAGE_UNAVAILABLE')
      const m = metrics(c, s, type, await todayOf(cid))
      const head = HEAD[type] + (o.emoji ? ' 🙌' : '')
      const greet = o.tone === 'formal' ? 'שלום לכולם,' : o.tone === 'energetic' ? 'היי חברים!!' : 'היי לכולם,'
      const lines = [`*${head}*`, c.name]
      if (o.length !== 'short') lines.push(greet)
      lines.push(type === 'teaser' ? 'עוד מעט מתחילים, ואנחנו רוצים שתהיו חלק מזה.' : 'רצינו לעדכן איפה הקמפיין עומד.')
      if (m.length) lines.push(...m.map((x) => `${x.value} ${x.label}`))
      if (o.length === 'long') lines.push('כל מעשה קטן מצטרף לתמונה גדולה. תודה שאתם חלק מזה.')
      lines.push(type === 'thanks' || type === 'final-results' ? 'תודה ענקית לכל מי שלקח חלק!' : 'ממשיכים ביחד, כל מעשה נחשב.')
      return { type, text: lines.join('\n\n'), headline: head, groupScoped: false, provisional: false, asOf: new Date().toISOString() }
    },
    async list(cid) { if (!online()) throw new NetworkError(); await wait(120); return read(cid).map(({ document: _d, ...m }) => m).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) },
    async get(cid, id) { await wait(120); const r = read(cid).find((x) => x.id === id); if (!r) throw new RejectedError('STUDIO_NOT_FOUND'); return structuredClone(r) },
    async save(cid, v) {
      if (!online()) throw new NetworkError()
      await wait()
      const rows = read(cid), cur = rows.find((x) => x.id === v.id)
      if ((cur ? cur.version : 0) !== v.version) throw new RejectedError('LIMIT_OR_CONFLICT')
      if (!cur && rows.length >= 20) throw new RejectedError('LIMIT_OR_CONFLICT')
      try { if (v.document.schema === 2) validatePro(v.document); else validateDocument(v.document) } catch { throw new RejectedError('STUDIO_INVALID_DESIGN') }
      const row: Row = { id: v.id, name: v.name.trim(), version: v.version + 1, updatedAt: new Date().toISOString(), document: structuredClone(v.document) }
      writeMakingRoom(cid, [row, ...rows.filter((x) => x.id !== v.id)])
      if (cur) archive(cid, cur)
      return { id: row.id, name: row.name, version: row.version, updatedAt: row.updatedAt }
    },
    async remove(cid, id, version) {
      await wait()
      const rows = read(cid), cur = rows.find((x) => x.id === id)
      if (!cur || cur.version !== version) throw new RejectedError('LIMIT_OR_CONFLICT')
      write(cid, rows.filter((x) => x.id !== id))
      const h = readHist(cid); delete h[id]; writeHist(cid, h)
    },
    async history(cid, id) {
      if (!online()) throw new NetworkError()
      await wait(120)
      const cur = read(cid).find((x) => x.id === id)
      if (!cur) throw new RejectedError('STUDIO_NOT_FOUND')
      const revisions = (readHist(cid)[id] ?? []).filter((r) => r.version < cur.version).slice(0, HISTORY_KEEP).map(({ document: _d, ...r }) => r)
      return { id, currentVersion: cur.version, revisions }
    },
    async historyGet(cid, id, version) {
      if (!online()) throw new NetworkError()
      await wait(120)
      const cur = read(cid).find((x) => x.id === id)
      if (!cur) throw new RejectedError('STUDIO_NOT_FOUND')
      if (!Number.isSafeInteger(version) || version < 1 || version >= cur.version) throw new RejectedError('INVALID_INPUT')
      const r = (readHist(cid)[id] ?? []).find((x) => x.version === version)
      if (!r) throw new RejectedError('STUDIO_NOT_FOUND')
      return { id, currentVersion: cur.version, ...structuredClone(r) }
    },
    async templates() { if (!online()) throw new NetworkError(); await wait(80); return { canEdit: true, items: readT().map(({ document: _d, ...m }) => m) } },
    async template(_cid, id) { await wait(80); const r = readT().find((x) => x.id === id); if (!r) throw new RejectedError('STUDIO_NOT_FOUND'); return structuredClone(r.document) },
    async saveTemplate(_cid, v) {
      if (!online()) throw new NetworkError()
      await wait()
      const rows = readT(), cur = rows.find((x) => x.id === v.id), document = v.document ?? cur?.document
      if ((cur?.version ?? 0) !== v.version) throw new RejectedError('LIMIT_OR_CONFLICT')
      if (!document) throw new RejectedError('STUDIO_INVALID_DESIGN')
      try { validatePro(document) } catch { throw new RejectedError('STUDIO_INVALID_DESIGN') }
      const { document: _d, ...meta } = v, m: TemplateMeta = { ...meta, name: v.name.trim(), version: v.version + 1 }
      writeT(cur ? rows.map((x) => (x.id === v.id ? { ...m, document } : x)) : [{ ...m, document }, ...rows])
      return m
    },
    async removeTemplate(_cid, id, version) {
      await wait()
      const rows = readT(), cur = rows.find((x) => x.id === id)
      if (!cur || cur.version !== version) throw new RejectedError('LIMIT_OR_CONFLICT')
      writeT(rows.filter((x) => x.id !== id))
    },
    features: () => ({ proSave: true }),
    async fonts() { await wait(60); return [...EXTERNAL_FONTS, ...BUNDLED_FONTS.map(({ note: _n, ...f }) => f)] },
    async brand(cid) {
      await wait(120)
      try { const s = JSON.parse(localStorage.getItem(bkey(cid)) ?? 'null'); if (s && Number.isInteger(s.version)) return { brand: s.brand, version: s.version, canEdit: true } } catch { /* ignore */ }
      return { brand: null, version: 0, canEdit: true }
    },
    async saveBrand(cid, brand, version) {
      await wait()
      if (!online()) throw new NetworkError()
      const cur = await this.brand(cid)
      if (cur.version !== version) throw new RejectedError('LIMIT_OR_CONFLICT')
      const next = { brand: structuredClone(brand), version: version + 1 }
      try { localStorage.setItem(bkey(cid), JSON.stringify(next)) } catch { throw new RejectedError('STUDIO_DEMO_STORAGE_FULL') }
      return { ...next, canEdit: true }
    },
  }
}
