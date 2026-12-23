/**
 * One analytics read per campaign, shared by every chart on the dashboard (Overview charts + the insights tab).
 * The source is always a server aggregate (live) or the full local store (demo): never the pending-reports list.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Campaign } from '../../domain/app'
import { opsFor, type Analytics } from '../../api/ops'

type Entry = { at: number; p: Promise<Analytics> }
const cache = new Map<string, Entry>()
const subs = new Map<string, Set<() => void>>()
const FRESH_MS = 60_000

function read(c: Campaign, force = false): Promise<Analytics> {
  const e = cache.get(c.id)
  if (e && !force && Date.now() - e.at < (c.demo ? 1500 : FRESH_MS)) return e.p // the demo is local: always current
  const ops = opsFor(c)
  const p = ops ? ops.analytics(c.id, 31) : Promise.reject(new Error('NO_OPS'))
  cache.set(c.id, { at: Date.now(), p })
  p.catch(() => { if (cache.get(c.id)?.p === p) cache.delete(c.id) })
  return p
}
/** Drop the cached aggregate (after a decision, a bonus or an automation run) and tell every reader. */
export function invalidateAnalytics(id: string) { cache.delete(id); subs.get(id)?.forEach((f) => f()) }

/** After approving or giving points: one refresh of the charts, a few seconds after the last action (not one per report). */
const soon = new Map<string, ReturnType<typeof setTimeout>>()
export function analyticsSoon(id: string) { clearTimeout(soon.get(id)); soon.set(id, setTimeout(() => { soon.delete(id); invalidateAnalytics(id) }, 4000)) }

export function useAnalytics(c: Campaign) {
  const [state, setState] = useState<{ data?: Analytics; error?: unknown; loading: boolean }>({ loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true }))
    read(c, tick > 0).then((data) => live && setState({ data, loading: false }), (error) => live && setState({ error, loading: false }))
    return () => { live = false }
  }, [c.id, tick])
  useEffect(() => {
    const f = () => setTick((t) => t + 1)
    const set = subs.get(c.id) ?? new Set(); set.add(f); subs.set(c.id, set)
    return () => { set.delete(f) }
  }, [c.id])
  const reload = useCallback(() => invalidateAnalytics(c.id), [c.id])
  return { ...state, reload }
}
