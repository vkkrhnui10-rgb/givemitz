/**
 * "Live feel" for the public campaign page, computed entirely in the browser from
 * the periodic CDN snapshot. No sockets and no extra server calls:
 *  - numbers climb to their new value instead of jumping,
 *  - new feed events are released one by one across the refresh interval,
 *  - moments (lead change, last hour) are detected by comparing snapshots.
 * Nothing here invents activity: every released item is a real snapshot event.
 */
import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../../domain/app'
import { num } from '../../components/ui/kit'

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Animated value: eases from the previous value to `target`. First mount climbs from 0. */
export function useCountUp(target: number, ms = 1100, power = 3) {
  const [shown, setShown] = useState(() => (reduced() ? target : 0))
  const from = useRef(shown)
  useEffect(() => {
    if (reduced()) { setShown(target); from.current = target; return }
    const start = from.current
    if (start === target) return
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms)
      const v = start + (target - start) * (1 - Math.pow(1 - p, power))
      from.current = v
      setShown(v)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms, power])
  return Math.round(shown)
}

export function CountNum({ value, ms }: { value: number; ms?: number }) {
  return <>{num(useCountUp(value, ms))}</>
}

type FeedItem = Snapshot['feed'][number]

/**
 * Feed that streams. The first snapshot is shown as-is. Items that appear in later
 * snapshots are queued and released one at a time, spread across `windowMs`
 * (the time until the next snapshot), so the page shows continuous motion.
 */
export function useFeedStream(feed: FeedItem[] | undefined, windowMs: number) {
  const [shown, setShown] = useState<FeedItem[]>([])
  const [latest, setLatest] = useState<FeedItem | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const queue = useRef<FeedItem[]>([])
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!feed) return
    if (!seen.current) {
      seen.current = new Set(feed.map((f) => f.id))
      setShown(feed)
      return
    }
    const fresh = feed.filter((f) => !seen.current!.has(f.id)).sort((a, b) => a.at - b.at)
    fresh.forEach((f) => seen.current!.add(f.id))
    if (!fresh.length) return
    if (reduced()) { setShown((s) => [...fresh.reverse(), ...s].slice(0, 20)); return }
    queue.current.push(...fresh)
    const release = () => {
      const next = queue.current.shift()
      if (!next) { timer.current = undefined; return }
      setShown((s) => [next, ...s.filter((x) => x.id !== next.id)].slice(0, 20))
      setLatest(next)
      if (queue.current.length) {
        const gap = Math.max(1500, Math.min(12000, windowMs / (queue.current.length + 1)))
        timer.current = window.setTimeout(release, gap)
      } else timer.current = undefined
    }
    if (timer.current === undefined) timer.current = window.setTimeout(release, 600)
  }, [feed, windowMs])

  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { shown, latest }
}

/** Returns the id of a group that just took first place (compared with the previous snapshot). */
export function useLeadChange(groups: { id: string; points: number }[] | undefined) {
  const prev = useRef<string | null | undefined>(undefined)
  const [changed, setChanged] = useState<{ id: string; k: number } | null>(null)
  useEffect(() => {
    if (!groups) return
    const top = [...groups].sort((a, b) => b.points - a.points)
    const lead = top[0] && top[0].points > 0 && top[0].points !== top[1]?.points ? top[0].id : null
    if (prev.current !== undefined && lead && lead !== prev.current) setChanged({ id: lead, k: Date.now() })
    prev.current = lead
  }, [groups])
  return changed
}
