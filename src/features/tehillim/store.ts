/** Demo Tehillim store (localStorage, per campaign). reads[i] = how many times chapter i+1 was read. A "book" is complete when every chapter was read. */
import { useEffect, useState } from 'react'
import psalms from './psalms.json'

export const CHAPTERS = psalms as string[][]
export type Store = { on: boolean; reads: number[]; mine: number }
const key = (cid: string) => `givemitz:demo:tehillim:${cid}`
const empty = (): Store => ({ on: false, reads: Array(150).fill(0), mine: 0 })
export const readTehillim = (cid: string): Store => { try { const s = JSON.parse(localStorage.getItem(key(cid)) || 'null'); if (s && Array.isArray(s.reads) && s.reads.length === 150) return { on: !!s.on, reads: s.reads, mine: s.mine | 0 } } catch { /* ignore */ } return empty() }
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
/** Next chapter to read: the first one not yet read in the current book. */
export const nextChapter = (r: number[]) => { const d = booksDone(r); const i = r.findIndex((x) => x === d); return i < 0 ? 1 : i + 1 }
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
