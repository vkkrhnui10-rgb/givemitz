import { useCallback, useEffect, useState } from 'react'
import { api, type PublicView } from '../../api'

/**
 * The public page's single data source: one shared snapshot subscription per slug,
 * unsubscribed on unmount. No per-viewer DB reads, no cache-busting.
 */
export function usePublicView(slug: string) {
  const [view, setView] = useState<PublicView>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => api.watchPublic(slug, setView), [slug, tick])
  /** Re-read after an explicit user action (retry button). */
  const retry = useCallback(() => { setView({ status: 'loading' }); setTick((t) => t + 1) }, [])
  return { view, retry }
}
