import { useEffect, useRef } from 'react'

/**
 * Keeps an open screen current without a reload: runs the given background reads every `everyMs` while the tab is visible,
 * and once when the tab becomes visible again. Nothing runs in a hidden tab.
 */
export function useQuietRefresh(reads: (() => void)[], everyMs: number, on = true) {
  const ref = useRef(reads); ref.current = reads
  useEffect(() => {
    if (!on) return
    const run = () => { if (!document.hidden) for (const r of ref.current) r() }
    const t = setInterval(run, everyMs)
    const vis = () => { if (!document.hidden) run() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [everyMs, on])
}

/**
 * The same read again a few times after a write whose result the server publishes a moment later
 * (the public snapshot after an approval): the first read right after the write may still be the old one. The caller also
 * asks the snapshot reads to skip the browser's 90 s copy for a while (api/live/snapshotFreshness).
 */
export function readAgainSoon(read: (() => void) | undefined, afterMs: number[] = [2500, 8000, 30_000]) {
  if (!read) return
  for (const ms of afterMs) setTimeout(read, ms)
}
