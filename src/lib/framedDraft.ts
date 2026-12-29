/** A page of ours inside one of our previews is dressed by the page around it (same origin only): it says it is ready, and gets a look. */
import { useEffect, useState } from 'react'

export const framed = () => window.parent !== window
export function useFramedDraft<T extends object>(): T | null {
  const [d, setD] = useState<T | null>(null)
  useEffect(() => {
    if (!framed()) return
    const on = (e: MessageEvent) => { if (e.origin === window.location.origin && e.source === window.parent && e.data?.t === 'gm-draft' && typeof e.data.draft === 'object') setD(e.data.draft) }
    window.addEventListener('message', on)
    window.parent.postMessage({ t: 'gm-ready' }, window.location.origin)
    return () => window.removeEventListener('message', on)
  }, [])
  return d
}
