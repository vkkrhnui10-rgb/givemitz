/**
 * Reports of this device that the server did not confirm yet, one list per campaign. The list in the browser's storage is the truth:
 * every change reads it, changes only its own report and writes it back in one go, so two open tabs never erase each other's
 * reports. Where nothing can be stored, the list lives in this page.
 */
import type { Report } from '../../domain/app'
import { safeLocal } from '../../lib/safeStorage'

const key = (cid: string) => `givemitz:outbox:${cid}`
/** reports that could not be written (a full or blocked storage), kept beside what is stored */
const unsaved = new Map<string, Report[]>()

export function readOutbox(cid: string): Report[] {
  const extra = unsaved.get(cid)
  if (extra) return extra
  try { const l = JSON.parse(safeLocal().getItem(key(cid)) ?? '[]'); return Array.isArray(l) ? l : [] } catch { return [] }
}
export function changeOutbox(cid: string, fn: (l: Report[]) => Report[]): Report[] {
  const next = fn(readOutbox(cid))
  try { safeLocal().setItem(key(cid), JSON.stringify(next)); unsaved.delete(cid) } catch { unsaved.set(cid, next) }
  return next
}
/** another tab changed the list */
export function watchOutbox(cid: string, on: (l: Report[]) => void): () => void {
  const f = (e: StorageEvent) => { if (e.key === key(cid) || e.key === null) on(readOutbox(cid)) }
  window.addEventListener('storage', f)
  return () => window.removeEventListener('storage', f)
}
