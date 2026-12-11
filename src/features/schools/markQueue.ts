/**
 * Teacher marks on this device (ws-schools): an outbox that survives a refresh, a dropped connection or a closed tab.
 * A mark waits a few seconds before it is sent (the "ביטול" moment), then goes in batches. The server is idempotent per
 * task / student / day, so sending the same mark again never adds points twice. Only the latest wish per task+student
 * is kept (mark then unmark before sending = nothing is sent). Ops from an earlier day are dropped, never sent as today.
 */
export interface QueuedOp { op: 'mark' | 'unmark'; taskId: string; studentId: string; day: string; at: number }
export const SEND_DELAY_MS = 5000
const key = (cid: string) => `gm:schools:outbox:v1:${cid.toLowerCase()}`

export function readQueue(cid: string, ls: Storage = localStorage): QueuedOp[] {
  try {
    const x = JSON.parse(ls.getItem(key(cid)) ?? '[]')
    return Array.isArray(x) ? x.filter((o) => o && (o.op === 'mark' || o.op === 'unmark') && typeof o.taskId === 'string' && typeof o.studentId === 'string' && typeof o.day === 'string' && Number.isFinite(o.at)) : []
  } catch { return [] }
}
export function writeQueue(cid: string, q: QueuedOp[], ls: Storage = localStorage) {
  if (!q.length) ls.removeItem(key(cid)); else ls.setItem(key(cid), JSON.stringify(q))
}
/** Add a wish; it replaces any queued wish for the same task+student. A mark cancelled before sending disappears. */
export function enqueue(q: QueuedOp[], op: QueuedOp, serverMarked: boolean): QueuedOp[] {
  const rest = q.filter((o) => !(o.taskId === op.taskId && o.studentId === op.studentId))
  const prev = q.find((o) => o.taskId === op.taskId && o.studentId === op.studentId)
  // unmark of a mark that never left this device: nothing to send at all
  if (op.op === 'unmark' && prev?.op === 'mark' && !serverMarked) return rest
  // mark of something the server already has (e.g. undo of a queued unmark): nothing to send
  if (op.op === 'mark' && serverMarked) return rest
  return [...rest, op]
}
/** Split what is due now (older than the delay, same day) from what waits; ops from another day are reported and dropped. */
export function due(q: QueuedOp[], today: string, now: number, delay = SEND_DELAY_MS) {
  const stale = q.filter((o) => o.day !== today)
  const live = q.filter((o) => o.day === today)
  return { ready: live.filter((o) => now - o.at >= delay), waiting: live.filter((o) => now - o.at < delay), stale }
}
/** What the screen shows: the server's marks with this device's pending wishes applied on top. */
export function effectiveMarked(server: Set<string>, q: QueuedOp[], day: string): Set<string> {
  const out = new Set(server)
  for (const o of q) if (o.day === day) { const k = `${o.taskId}:${o.studentId}`; if (o.op === 'mark') out.add(k); else out.delete(k) }
  return out
}
