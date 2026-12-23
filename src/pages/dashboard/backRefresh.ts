import { useEffect, useRef } from 'react'

/**
 * The dashboard reads reports, participants and the snapshot once. A manager who shares the link, goes to WhatsApp and
 * comes back used to see "0 waiting" until they refreshed by hand. Coming back to the tab or the window reads them again:
 * no timer and no call while the tab is hidden, and at most one round in `gap` ms (so it adds a few calls per return).
 */
export function useBackRefresh(reloads: (() => void)[], gap = 30_000) {
  const fns = useRef(reloads)
  fns.current = reloads
  useEffect(() => {
    let at = Date.now()
    const back = () => {
      if (document.hidden || Date.now() - at < gap) return
      at = Date.now()
      for (const f of fns.current) f()
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back) }
  }, [gap])
}
