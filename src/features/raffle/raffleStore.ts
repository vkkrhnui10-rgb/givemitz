/** Demo raffle store (localStorage, per campaign), shared by the owner card and the public campaign page. */
import { useEffect, useState } from 'react'

export type Ticket = { id: string; name: string }
export type Hist = { at: number; kind: 'daily' | 'final'; winner: string; pool: number }
/** Demo: tickets the manager gave by hand (R78 on the server). They count in the final draw only. */
export type Grant = { id: string; name: string; n: number; reason: string }
export type Store = { on: boolean; used: string[]; banked: Ticket[]; hist: Hist[]; grants: Grant[] }
/** Demo: an approved report gives the tickets its task is set to (default 1), as separate tickets with their own ids. */
export const expandFeed = (feed: { id: string; name: string; tickets?: number }[]): Ticket[] =>
  feed.flatMap((f) => Array.from({ length: Math.max(0, Math.min(20, Math.round(f.tickets ?? 1))) }, (_, k) => ({ id: `${f.id}#${k}`, name: f.name })))
export const grantTickets = (grants: Grant[]): Ticket[] => grants.flatMap((g) => Array.from({ length: g.n }, (_, k) => ({ id: `g:${g.id}#${k}`, name: g.name })))
const key = (cid: string) => `givemitz:demo:raffle:${cid}`
export const readRaffle = (cid: string): Store => { try { const s = JSON.parse(localStorage.getItem(key(cid)) || 'null'); if (s && Array.isArray(s.used)) return { on: !!s.on, used: s.used, banked: s.banked ?? [], hist: s.hist ?? [], grants: Array.isArray(s.grants) ? s.grants.filter((g: Grant) => g && typeof g.id === 'string' && typeof g.name === 'string' && Number.isInteger(g.n) && g.n >= 1 && g.n <= 100 && typeof g.reason === 'string') : [] } } catch { /* ignore */ } return { on: false, used: [], banked: [], hist: [], grants: [] } }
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
