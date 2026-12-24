import { useCallback, useEffect, useRef, useState } from 'react'

/** refresh: reads again in the background, without a loading state (no skeleton flash) and keeping the old data on failure */
export type Async<T> = { data: T | undefined; error: unknown; loading: boolean; reload: () => void; refresh: () => void; set: (v: T) => void }

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): Async<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const fnRef = useRef(fn); fnRef.current = fn
  // every load or new deps starts a new generation: a background read that belongs to an older one is dropped
  const gen = useRef(0)
  // a background read asked for after the screen closed (a timer that outlived it) is not sent at all
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    let live = true
    const g = ++gen.current
    setLoading(true); setError(null)
    fn().then((v) => live && setData(v)).catch((e) => live && setError(e)).finally(() => live && setLoading(false))
    return () => { live = false; if (gen.current === g) gen.current++ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const refresh = useCallback(() => {
    if (!alive.current) return
    const g = gen.current
    fnRef.current().then((v) => { if (gen.current === g) { setData(v); setError(null) } }, () => { /* keep what is shown */ })
  }, [])
  return { data, error, loading, reload, refresh, set: setData }
}
