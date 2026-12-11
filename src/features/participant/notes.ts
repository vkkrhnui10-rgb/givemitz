/**
 * ws-participant: in-app notifications (no push service, no external cost). A small per-device list per campaign and
 * profile, kept in this browser. `optIn` is the participant's own choice to get a short pop-up (toast) for new notes;
 * when it is off, notes still collect quietly in the personal area. A note's `key` makes it appear once.
 */
export interface Note { key: string; text: string; at: number; read?: boolean }
type Listener = (n: Note & { toast: boolean }) => void
const listKey = (cid: string, pid: string) => `givemitz:notes:${cid}:${pid}`
const optKey = (cid: string) => `givemitz:notes:optin:${cid}`
const listeners = new Set<Listener>()
const read = <T,>(k: string, f: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

export const notesOf = (cid: string, pid: string): Note[] => read<Note[]>(listKey(cid, pid), [])
export const unreadCount = (cid: string, pid: string) => notesOf(cid, pid).filter((n) => !n.read).length
export function markAllRead(cid: string, pid: string) { write(listKey(cid, pid), notesOf(cid, pid).map((n) => ({ ...n, read: true }))) }
/** Pop-ups for new notes: the participant's choice (default on: they are in-app only and carry no personal data). */
export const notesOptIn = (cid: string) => read<boolean>(optKey(cid), true)
export const setNotesOptIn = (cid: string, on: boolean) => write(optKey(cid), on)

export function pushNote(cid: string, pid: string, n: { key: string; text: string; toast: boolean }) {
  const list = notesOf(cid, pid)
  if (list.some((x) => x.key === n.key)) return false
  const note: Note = { key: n.key, text: n.text, at: Date.now() }
  write(listKey(cid, pid), [note, ...list].slice(0, 30))
  const toast = n.toast && notesOptIn(cid)
  listeners.forEach((l) => l({ ...note, toast }))
  return true
}
export function onNote(l: Listener) { listeners.add(l); return () => { listeners.delete(l) } }
