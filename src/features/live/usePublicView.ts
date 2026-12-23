import { useCallback, useEffect, useState } from 'react'
import { api, type PublicView } from '../../api'

/**
 * The public page's single data source: one shared snapshot subscription per slug,
 * unsubscribed on unmount. No per-viewer DB reads, no cache-busting.
 */
export function usePublicView(slug: string) {
  const [view, setView] = useState<PublicView>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  // a page that is already shown never goes back to its loading screen: it keeps what it has until the new data is here
  useEffect(() => api.watchPublic(slug, (v) => setView((prev) => (v.status === 'loading' && prev.status === 'ready' ? prev : v))), [slug, tick])
  /** Re-read after an explicit user action (retry button). */
  const retry = useCallback(() => { setView({ status: 'loading' }); setTick((t) => t + 1) }, [])
  /** Re-read quietly after the person's own report: nothing jumps, only the numbers that changed move. */
  const refresh = useCallback(() => setTick((t) => t + 1), [])
  return { view, retry, refresh }
}
