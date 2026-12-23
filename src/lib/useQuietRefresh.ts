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
 * (the public snapshot after an approval): the first read right after the write may still be the old one, and the
 * snapshot file is kept by the browser for up to 90 s (cache-control from snapshot-publisher), hence the last read.
 */
export function readAgainSoon(read: (() => void) | undefined, afterMs: number[] = [3000, 30_000, 95_000]) {
  if (!read) return
  for (const ms of afterMs) setTimeout(read, ms)
}
