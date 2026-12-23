import { useEffect } from 'react'

type Lock = { release(): Promise<void> }
/** Keeps the screen on while `on`. A phone lets go of it when the page is hidden, so it is asked for again on coming back. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    const api = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<Lock> } }).wakeLock
    if (!on || !api) return
    let lock: Lock | null = null, stop = false
    const ask = () => {
      if (stop || document.hidden) return
      api.request('screen').then((l) => { if (stop) void l.release().catch(() => {}); else lock = l }, () => { /* low battery, or not allowed: the screen dims as usual */ })
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => { stop = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => {}) }
  }, [on])
}
