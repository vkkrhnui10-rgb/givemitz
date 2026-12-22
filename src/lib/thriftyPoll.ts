/**
 * Reads something again only when it is worth a server call. Every reader of a public page is a call, so the page asks
 * rarely, and the caller says when it matters (`next`: milliseconds until the next read, 0 = never).
 *  - a hidden tab never asks; coming back asks once, if the last answer is older than `fresh`;
 *  - a page nobody touched for 10 minutes stops asking until someone touches it.
 */
export const IDLE_MS = 10 * 60_000
export function thriftyPoll<T>(read: () => Promise<T>, onData: (x: T) => void, next: (last: T | undefined) => number, fresh = 60_000): () => void {
  let stop = false, timer: ReturnType<typeof setTimeout> | null = null, last: T | undefined, at = 0, touched = Date.now(), busy = false
  const plan = () => {
    if (timer) clearTimeout(timer)
    timer = null
    const ms = next(last)
    if (!stop && ms > 0) timer = setTimeout(() => { timer = null; if (!document.hidden && Date.now() - touched < IDLE_MS) void run() }, ms)
  }
  const run = async () => {
    if (stop || busy) return
    busy = true; at = Date.now()
    try { last = await read(); if (!stop) onData(last) } catch { /* the last answer stays */ } finally { busy = false }
    plan()
  }
  /** back from a hidden tab or from a long rest */
  const wake = () => {
    if (document.hidden) return
    const rested = Date.now() - touched >= IDLE_MS
    touched = Date.now()
    if ((rested || !timer) && !busy && next(last) > 0) { if (Date.now() - at >= fresh) void run(); else if (!timer) plan() }
  }
  const events = ['pointerdown', 'keydown', 'scroll'] as const
  events.forEach((e) => window.addEventListener(e, wake, { passive: true }))
  document.addEventListener('visibilitychange', wake)
  void run()
  return () => { stop = true; if (timer) clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, wake)); document.removeEventListener('visibilitychange', wake) }
}
