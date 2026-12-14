/** Demo raffle store (localStorage, per campaign), shared by the owner card and the public campaign page. */
import { useEffect, useState } from 'react'

export type Ticket = { id: string; name: string }
export type Hist = { at: number; kind: 'daily' | 'final'; winner: string; pool: number }
export type Store = { on: boolean; used: string[]; banked: Ticket[]; hist: Hist[] }
const key = (cid: string) => `givemitz:demo:raffle:${cid}`
export const readRaffle = (cid: string): Store => { try { const s = JSON.parse(localStorage.getItem(key(cid)) || 'null'); if (s && Array.isArray(s.used)) return { on: !!s.on, used: s.used, banked: s.banked ?? [], hist: s.hist ?? [] } } catch { /* ignore */ } return { on: false, used: [], banked: [], hist: [] } }
export const saveRaffle = (cid: string, s: Store) => { try { localStorage.setItem(key(cid), JSON.stringify(s)); window.dispatchEvent(new Event('givemitz-raffle')) } catch { /* ignore */ } }
export const pickIdx = (n: number) => { const b = new Uint32Array(1); crypto.getRandomValues(b); return b[0] % n }
/** The store follows other tabs/frames too (the dashboard preview and the campaign page share it). */
export function useRaffleStore(cid: string): [Store, (s: Store) => void] {
  const [st, setSt] = useState<Store>(() => readRaffle(cid))
  useEffect(() => {
    const on = () => setSt(readRaffle(cid))
    window.addEventListener('storage', on); window.addEventListener('givemitz-raffle', on)
    return () => { window.removeEventListener('storage', on); window.removeEventListener('givemitz-raffle', on) }
  }, [cid])
  return [st, (n) => { saveRaffle(cid, n); setSt(n) }]
}
