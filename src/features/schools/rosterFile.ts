/**
 * Roster file reading, entirely in this browser (ws-schools). Nothing is uploaded: only the minimal rows (class, name, and an
 * optional HASH of a student number) are sent after the organiser checked the preview.
 *
 * .xlsx: a minimal own reader (~120 lines) instead of a spreadsheet library. An .xlsx file is a zip of XML parts; we read the
 * zip directory, inflate the three parts we need with the browser's own DecompressionStream('deflate-raw'), and read the cells
 * with DOMParser. A library such as SheetJS (~400 kB minified) would add more code than this whole feature for one table read.
 * Limits: 5 MB file, 40 MB inflated, first sheet only, 2,000 students.
 * .csv: comma / semicolon / tab, quoted cells, UTF-8 (with or without BOM) or Windows-1255 (older Hebrew Excel exports).
 *
 * Sensitive columns (ID number, phone, e-mail, address, birth date, parents) are recognised by their header and DROPPED here:
 * they never reach the network. Unknown columns are ignored and listed so the organiser sees what was not used.
 */
import { studentNumberKey, type RosterRow } from '../../api/schools'

export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_ROWS = 2000
const MAX_INFLATED = 40 * 1024 * 1024

export type Table = string[][]
export type RosterFileCode = 'TOO_BIG' | 'NOT_XLSX' | 'EMPTY' | 'UNSUPPORTED' | 'CORRUPT'
export class RosterFileError extends Error { code: RosterFileCode; constructor(code: RosterFileCode) { super(code); this.code = code } }

// ---------- CSV ----------
export function decodeText(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  // Older Hebrew Excel saves CSV in Windows-1255: invalid UTF-8 turns into U+FFFD.
  if (utf8.includes('�')) { try { return new TextDecoder('windows-1255').decode(bytes) } catch { return utf8 } }
  return utf8.replace(/^﻿/, '')
}
export function parseCsv(text: string): Table {
  const t = text.replace(/^﻿/, '')
  const first = t.split(/\r?\n/, 1)[0] ?? ''
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: Table = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += ch
    } else if (ch === '"' && cell === '') q = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

// ---------- XLSX (minimal reader) ----------
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(data); c.close() } }).pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>)
  const reader = stream.getReader(), parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > MAX_INFLATED) { await reader.cancel(); throw new RosterFileError('TOO_BIG') }
    parts.push(value)
  }
  const out = new Uint8Array(total); let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
interface ZipEntry { name: string; method: number; csize: number; usize: number; offset: number }
function zipEntries(b: Uint8Array): ZipEntry[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let eocd = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new RosterFileError('NOT_XLSX')
  const n = v.getUint16(eocd + 10, true), out: ZipEntry[] = []
  let p = v.getUint32(eocd + 16, true)
  for (let k = 0; k < n; k++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new RosterFileError('CORRUPT')
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true)
    const nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), offset = v.getUint32(p + 42, true)
    out.push({ name: new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)), method, csize, usize, offset })
    p += 46 + nl + el + cl
  }
  return out
}
async function zipRead(b: Uint8Array, e: ZipEntry): Promise<string> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (e.usize > MAX_INFLATED) throw new RosterFileError('TOO_BIG')
  if (v.getUint32(e.offset, true) !== 0x04034b50) throw new RosterFileError('CORRUPT')
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true)
  const raw = b.subarray(start, start + e.csize)
  if (e.method === 0) return new TextDecoder().decode(raw)
  if (e.method === 8) return new TextDecoder().decode(await inflateRaw(raw))
  throw new RosterFileError('UNSUPPORTED')
}
const colIndex = (ref: string) => { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m ? m[1] : 'A') n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1 }
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
const byTag = (d: Document | Element, tag: string) => Array.from(d.getElementsByTagNameNS('*', tag))
export async function parseXlsx(buf: ArrayBuffer): Promise<Table> {
  const b = new Uint8Array(buf)
  const entries = zipEntries(b), find = (n: string) => entries.find((e) => e.name === n)
  // first sheet in workbook order (workbook.xml + its rels), else the first worksheet part
  let sheetPath = 'xl/worksheets/sheet1.xml'
  const wb = find('xl/workbook.xml'), rels = find('xl/_rels/workbook.xml.rels')
  if (wb && rels) {
    const firstId = byTag(xml(await zipRead(b, wb)), 'sheet')[0]?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    const target = byTag(xml(await zipRead(b, rels)), 'Relationship').find((r) => r.getAttribute('Id') === firstId)?.getAttribute('Target')
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')
  }
  const sheet = find(sheetPath) ?? entries.find((e) => /^xl\/worksheets\/[^/]+\.xml$/.test(e.name))
  if (!sheet) throw new RosterFileError('NOT_XLSX')
  const ssEntry = find('xl/sharedStrings.xml')
  const shared = ssEntry ? byTag(xml(await zipRead(b, ssEntry)), 'si').map((si) => byTag(si, 't').map((t) => t.textContent ?? '').join('')) : []
  const rows: Table = []
  for (const r of byTag(xml(await zipRead(b, sheet)), 'row')) {
    const out: string[] = []
    for (const c of byTag(r, 'c')) {
      const t = c.getAttribute('t'), vEl = byTag(c, 'v')[0], val = vEl?.textContent ?? ''
      const text = t === 's' ? shared[Number(val)] ?? '' : t === 'inlineStr' ? byTag(c, 't').map((x) => x.textContent ?? '').join('') : t === 'b' ? (val === '1' ? 'TRUE' : 'FALSE') : val
      out[colIndex(c.getAttribute('r') ?? '')] = text
    }
    const filled = Array.from(out, (x) => x ?? '')
    if (filled.some((x) => x.trim() !== '')) rows.push(filled)
    if (rows.length > MAX_ROWS + 50) break
  }
  return rows
}

export async function readRosterFile(file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }): Promise<Table> {
  if (file.size > MAX_FILE_BYTES) throw new RosterFileError('TOO_BIG')
  const buf = await file.arrayBuffer()
  const isZip = buf.byteLength > 4 && new DataView(buf).getUint32(0, true) === 0x04034b50
  if (/\.xls$/i.test(file.name) && !isZip) throw new RosterFileError('UNSUPPORTED')
  const t = isZip ? await parseXlsx(buf) : parseCsv(decodeText(buf))
  if (!t.length) throw new RosterFileError('EMPTY')
  return t
}

// ---------- columns ----------
export type Role = 'name' | 'first' | 'last' | 'class' | 'grade' | 'number' | 'sensitive' | 'ignore'
const norm = (h: string) => h.trim().toLowerCase().replace(/["'׳״`.\-_:]/g, '').replace(/\s+/g, ' ')
const HEAD: [Role, RegExp][] = [
  ['sensitive', /^(תז|ת ז|תעודת זהות|מספר זהות|מס זהות|זהות|id|id number|national id|passport|דרכון)$/],
  ['sensitive', /(טלפון|נייד|פלאפון|סלולרי|phone|mobile|tel|אימייל|מייל|דואל|דואר אלקטרוני|email|e mail|כתובת|רחוב|עיר|ישוב|יישוב|address|city|street|לידה|birth|dob|הורה|הורים|אבא|אמא|שם האב|שם האם|parent|guardian|מין|gender)/],
  ['number', /^(מספר תלמיד|מס תלמיד|מספר תלמידה|קוד תלמיד|student number|student no|student id|student code)$/],
  ['first', /^(שם פרטי|first name|first|given name)$/],
  ['last', /^(שם משפחה|last name|last|surname|family name)$/],
  ['name', /^(שם|שם מלא|שם התלמיד|שם התלמידה|שם תלמיד|תלמיד|תלמידה|name|full name|student|student name)$/],
  ['grade', /^(שכבה|grade|year)$/],
  ['class', /^(כיתה|כתה|קבוצה|class|group|homeroom|כיתה ומספר|כיתת אם)$/],
]
export function guessRole(h: string): Role { const n = norm(h); return HEAD.find(([, re]) => re.test(n))?.[0] ?? 'ignore' }
export interface Mapping { header: boolean; roles: Role[] }
export function guessMapping(t: Table): Mapping {
  const roles = (t[0] ?? []).map((h) => guessRole(String(h ?? '')))
  const header = roles.some((r) => r === 'name' || r === 'first' || r === 'class')
  if (header) return { header, roles }
  // no header row: two columns = class, name (the usual short export); otherwise nothing is guessed
  const w = Math.max(0, ...t.slice(0, 5).map((r) => r.length))
  return { header: false, roles: w === 2 ? ['class', 'name'] : Array.from({ length: w }, () => 'ignore' as Role) }
}

// ---------- rows, validation ----------
export type Problem = 'NO_NAME' | 'NO_CLASS' | 'NAME_DIGITS' | 'NAME_EMAIL' | 'NAME_LONG' | 'CLASS_LONG' | 'UNSAFE' | 'DUPLICATE'
export const PROBLEM_TEXT: Record<Problem, string> = {
  NO_NAME: 'חסר שם', NO_CLASS: 'חסרה כיתה', NAME_DIGITS: 'בשם יש מספר ארוך (אולי ת"ז או טלפון). השורה לא תיובא.', NAME_EMAIL: 'בשם יש כתובת אימייל', NAME_LONG: 'שם ארוך מ-50 תווים',
  CLASS_LONG: 'שם כיתה ארוך מ-80 תווים', UNSAFE: 'תווים לא מותרים (< או >)', DUPLICATE: 'תלמיד שכבר מופיע בקובץ',
}
export interface PreviewRow { line: number; className: string; name: string; number: string | null; problem: Problem | null }
export interface RosterPreview { rows: PreviewRow[]; ok: PreviewRow[]; bad: PreviewRow[]; classes: { name: string; count: number }[]; dropped: string[]; ignored: string[]; tooMany: boolean; hasNumber: boolean }
const clean = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

/** "ד", "כיתה ד׳" and "כתה ד'" are one class; "ד1" and "ד׳ 1" too. */
export const classKey = (s: string) => clean(s).toLowerCase().replace(/["'׳״`.\-_]/g, '').replace(/^(כיתה|כתה|כיתת|class)\s+/, '').replace(/\s+/g, '')

/** `existing`: the campaign's classes. A class in the file that is written a little differently takes the existing name, so it is not created twice. */
export function buildPreview(t: Table, m: Mapping, existing: string[] = []): RosterPreview {
  const known = new Map<string, string>()
  for (const g of existing) { const k = classKey(g); if (k && !known.has(k)) known.set(k, g) }
  const head = m.header ? t[0] : []
  const body = (m.header ? t.slice(1) : t)
  const col = (r: Role) => m.roles.indexOf(r)
  const iN = col('name'), iF = col('first'), iL = col('last'), iC = col('class'), iG = col('grade'), iNum = col('number')
  const seen = new Set<string>()
  const rows: PreviewRow[] = body.slice(0, MAX_ROWS + 1).map((r, k) => {
    const name = iN >= 0 ? clean(r[iN]) : clean([iF >= 0 ? r[iF] : '', iL >= 0 ? r[iL] : ''].join(' '))
    let cls = iC >= 0 ? clean(r[iC]) : ''
    const grade = iG >= 0 ? clean(r[iG]) : ''
    if (grade && (!cls || /^\d{1,2}$/.test(cls))) cls = (grade + cls).trim()
    if (cls && !existing.includes(cls)) { const k = classKey(cls); cls = known.get(k) ?? cls; if (k && !known.has(k)) known.set(k, cls) }
    const number = iNum >= 0 ? clean(r[iNum]).replace(/\D/g, '') || null : null
    let problem: Problem | null = null
    if (!name) problem = 'NO_NAME'
    else if (!cls) problem = 'NO_CLASS'
    else if (/\d{5,}/.test(name)) problem = 'NAME_DIGITS'
    else if (/@/.test(name)) problem = 'NAME_EMAIL'
    else if (/[<>]/.test(name + cls)) problem = 'UNSAFE'
    else if (name.length > 50) problem = 'NAME_LONG'
    else if (cls.length > 80 || /\d{5,}/.test(cls)) problem = 'CLASS_LONG'
    if (!problem) {
      const k = number ? 'n:' + number : 'c:' + cls.toLowerCase() + ':' + name.toLowerCase()
      if (seen.has(k)) problem = 'DUPLICATE'; else seen.add(k)
    }
    return { line: k + (m.header ? 2 : 1), className: cls, name, number, problem }
  })
  const ok = rows.filter((r) => !r.problem), bad = rows.filter((r) => r.problem)
  const classes = [...ok.reduce((a, r) => a.set(r.className, (a.get(r.className) ?? 0) + 1), new Map<string, number>())].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'he'))
  const label = (i: number) => clean(head[i]) || `עמודה ${i + 1}`
  return {
    rows, ok, bad, classes, tooMany: body.length > MAX_ROWS, hasNumber: iNum >= 0,
    dropped: m.roles.flatMap((r, i) => (r === 'sensitive' ? [label(i)] : [])),
    ignored: m.header ? m.roles.flatMap((r, i) => (r === 'ignore' && clean(head[i]) ? [label(i)] : [])) : [],
  }
}

/** The ONLY thing sent: class, name and (when there is a number) its hash made here. */
export async function toWireRows(campaignId: string, ok: PreviewRow[]): Promise<RosterRow[]> {
  return Promise.all(ok.map(async (r) => (r.number ? { className: r.className, name: r.name, key: await studentNumberKey(campaignId, r.number) } : { className: r.className, name: r.name })))
}
