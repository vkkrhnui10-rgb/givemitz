/** Demo Tehillim store (localStorage, per campaign). reads[i] = how many times chapter i+1 was read. A "book" is complete when every chapter was read. */
import { useEffect, useState } from 'react'

// The text of the book (176 KB) is a chunk of its own, loaded the first time a chapter is shown: a campaign without
// tehillim never downloads it (FINISH_REPORT P3).
let book: Promise<string[][]> | null = null
export const loadChapters = (): Promise<string[][]> => {
  book ??= import('./psalms.json').then((m) => m.default as string[][]).catch((e) => { book = null; throw e })
  return book
}
/** The verses of chapter n (1..150), or null while they load or when they could not load. */
export function useChapter(n: number): string[] | null {
  const [verses, setVerses] = useState<string[] | null>(null)
  useEffect(() => {
    let on = true
    setVerses(null)
    if (n >= 1 && n <= 150) loadChapters().then((a) => { if (on) setVerses(a[n - 1] ?? null) }, () => {})
    return () => { on = false }
  }, [n])
  return verses
}
export type Claim = { c: number; name: string; mine: boolean }
export type Pending = { id: string; name: string; chapters: number[]; at: number }
export type Mode = 'site' | 'book' | 'both'
export type Store = { on: boolean; mode: Mode; reads: number[]; mine: number; claims: Claim[]; pending: Pending[] }
const key = (cid: string) => `givemitz:demo:tehillim:${cid}`
export const emptyTehillim = (): Store => ({ on: false, mode: 'both', reads: Array(150).fill(0), mine: 0, claims: [], pending: [] })
const empty = emptyTehillim
export const readTehillim = (cid: string): Store => { try { const s = JSON.parse(localStorage.getItem(key(cid)) || 'null'); if (s && Array.isArray(s.reads) && s.reads.length === 150) return { on: !!s.on, mode: s.mode === 'site' || s.mode === 'book' ? s.mode : 'both', reads: s.reads, mine: s.mine | 0, claims: Array.isArray(s.claims) ? s.claims : [], pending: Array.isArray(s.pending) ? s.pending : [] } } catch { /* ignore */ } return empty() }
export const saveTehillim = (cid: string, s: Store) => { try { localStorage.setItem(key(cid), JSON.stringify(s)); window.dispatchEvent(new Event('givemitz-tehillim')) } catch { /* ignore */ } }
export function useTehillim(cid: string): [Store, (s: Store) => void] {
  const [st, setSt] = useState<Store>(() => readTehillim(cid))
  useEffect(() => {
    const on = () => setSt(readTehillim(cid))
    window.addEventListener('storage', on); window.addEventListener('givemitz-tehillim', on)
    return () => { window.removeEventListener('storage', on); window.removeEventListener('givemitz-tehillim', on) }
  }, [cid])
  return [st, (n) => { saveTehillim(cid, n); setSt(n) }]
}
export const booksDone = (r: number[]) => Math.min(...r)
/** Chapters read in the book that is in progress. */
export const inProgress = (r: number[]) => { const d = booksDone(r); return r.filter((x) => x > d).length }
/** Chapters nobody read yet in the current book and nobody is reading right now. */
export const freeChapters = (st: Store) => { const d = booksDone(st.reads); const taken = new Set(st.claims.map((c) => c.c)); const out: number[] = []; st.reads.forEach((x, i) => { if (x === d && !taken.has(i + 1)) out.push(i + 1) }); return out }
/** Chapters someone sent for approval (from a printed book) that are not yet counted. */
export const pendingSet = (st: Store) => new Set(st.pending.flatMap((p) => p.chapters))
/** Count chapters as read (only those still unread in the current book). Returns the new store. */
export function markRead(st: Store, chapters: number[]): Store {
  const d = booksDone(st.reads); const reads = [...st.reads]
  chapters.forEach((c) => { if (reads[c - 1] === d) reads[c - 1] += 1 })
  return { ...st, reads, claims: st.claims.filter((k) => !chapters.includes(k.c)) }
}
export const FIVE = [[1, 41, 'ספר ראשון'], [42, 72, 'ספר שני'], [73, 89, 'ספר שלישי'], [90, 106, 'ספר רביעי'], [107, 150, 'ספר חמישי']] as const
const U = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], T = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], H = ['', 'ק']
export function gem(n: number): string {
  if (n === 15) return 'טו'
  if (n === 16) return 'טז'
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10
  let s = (h ? H[h] : '') + T[t] + U[u]
  if ((n % 100) === 15) s = (h ? H[h] : '') + 'טו'
  if ((n % 100) === 16) s = (h ? H[h] : '') + 'טז'
  return s
}
