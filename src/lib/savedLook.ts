/**
 * The public page is a shared copy that follows a save within about three minutes. The person who just saved sees the new look at
 * once: this browser keeps it for that short while and dresses the public page with it. Nobody else is told anything by it.
 */
import { useEffect, useState } from 'react'
import { framed } from './framedDraft'

const KEY = 'gm:saved-look:', FOR = 4 * 60_000
type Kept<T> = { at: number; look: T }

export function keepLook(campaignId: string, look: object) {
  try { localStorage.setItem(KEY + campaignId, JSON.stringify({ at: Date.now(), look })) } catch { /* private mode: the page follows by itself */ }
}
function read<T>(id: string): Kept<T> | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY + id) ?? 'null') as Kept<T> | null
    if (!v || typeof v.look !== 'object' || !v.look || !(Date.now() - v.at >= 0 && Date.now() - v.at < FOR)) { if (v) localStorage.removeItem(KEY + id); return null }
    return v
  } catch { return null }
}
/** The look this browser saved for the campaign a moment ago; also when it is saved in another tab while the page is open. */
export function useSavedLook<T extends object>(id: string | null): T | null {
  const [kept, setKept] = useState<Kept<T> | null>(null)
  useEffect(() => {
    if (!id || framed()) return
    const look = () => setKept(read<T>(id))
    look()
    const on = (e: StorageEvent) => { if (e.key === KEY + id) look() }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [id])
  useEffect(() => {
    if (!kept) return
    const t = setTimeout(() => setKept(null), Math.max(0, kept.at + FOR - Date.now()))
    return () => clearTimeout(t)
  }, [kept])
  return kept?.look ?? null
}
