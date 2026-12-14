/** Daily wheel (demo store, this browser): owner sets the slices; each participant spins once a day. */
import { useEffect, useState } from 'react'

export type Slice = { label: string; points: number }
export type WheelStore = { on: boolean; slices: Slice[]; spins: { name: string; day: string; label: string; points: number; at: number }[] }
export const DEFAULT_SLICES: Slice[] = [
  { label: '5 נקודות', points: 5 }, { label: '10 נקודות', points: 10 }, { label: 'מילה טובה', points: 0 }, { label: '15 נקודות', points: 15 },
  { label: '5 נקודות', points: 5 }, { label: '20 נקודות', points: 20 }, { label: 'נסו מחר', points: 0 }, { label: '50 נקודות!', points: 50 },
]
const key = (cid: string) => `givemitz:demo:wheel:${cid}`
const empty = (): WheelStore => ({ on: false, slices: DEFAULT_SLICES, spins: [] })
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
export function readWheel(cid: string): WheelStore {
  try { const v = JSON.parse(localStorage.getItem(key(cid)) ?? 'null'); if (v && Array.isArray(v.slices)) return { ...empty(), ...v } } catch { /* ignore */ }
  return empty()
}
export function saveWheel(cid: string, s: WheelStore) {
  try { localStorage.setItem(key(cid), JSON.stringify(s)) } catch { /* ignore */ }
  window.dispatchEvent(new Event('givemitz-wheel'))
}
export function useWheel(cid: string): [WheelStore, (s: WheelStore) => void] {
  const [st, setSt] = useState(() => readWheel(cid))
  useEffect(() => {
    const on = () => setSt(readWheel(cid))
    window.addEventListener('storage', on); window.addEventListener('givemitz-wheel', on)
    return () => { window.removeEventListener('storage', on); window.removeEventListener('givemitz-wheel', on) }
  }, [cid])
  return [st, (n) => { saveWheel(cid, n); setSt(n) }]
}
/** Fair pick: every slice has the same chance (crypto when available). */
export function pickSlice(n: number): number {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n } catch { return Math.floor(Math.random() * n) }
}
