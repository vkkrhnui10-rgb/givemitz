/**
 * "Live feel" for the public campaign page, computed entirely in the browser from
 * the periodic CDN snapshot. No sockets and no extra server calls:
 *  - numbers climb to their new value instead of jumping,
 *  - new feed events are released one by one across the refresh interval,
 *  - moments (lead change, last hour) are detected by comparing snapshots.
 * Nothing here invents activity: every released item is a real snapshot event.
 */
import { useEffect, useRef, useState } from 'react'
import type { Report, Snapshot } from '../../domain/app'
import { num } from '../../components/ui/kit'

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Animated value: eases from the previous value to `target`. First mount climbs from 0 over `ms`; a later change is one
 * person's step on an event that is already running, so it moves briefly (`stepMs`) and never restarts the climb.
 */
export function useCountUp(target: number, ms = 1100, power = 3, stepMs = Math.min(ms, 700)) {
  const [shown, setShown] = useState(() => (reduced() ? target : 0))
  const from = useRef(shown)
  const climbed = useRef(false)
  useEffect(() => {
    if (reduced()) { setShown(target); from.current = target; return }
    const start = from.current
    if (start === target) return
    const t0 = performance.now(), dur = climbed.current ? stepMs : ms
    let raf = 0
    const tick = (t: number) => {
      const p = Math.max(0, Math.min(1, (t - t0) / dur))
      const v = start + (target - start) * (1 - Math.pow(1 - p, power))
      from.current = v
      setShown(v)
      if (p < 1) raf = requestAnimationFrame(tick); else climbed.current = true
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms, power, stepMs])
  return Math.round(shown)
}

export function CountNum({ value, ms }: { value: number; ms?: number }) {
  return <>{num(useCountUp(value, ms))}</>
}

type FeedItem = Snapshot['feed'][number]

const MINE = 'mine-'
/**
 * The participant's own approved reports, added to the public snapshot on THEIR screen only, until the shared snapshot has
 * them: the totals, their group and the feed move at once, with no server call. Only reports the server already approved
 * count, so nothing is promised. Everybody else gets the same change in the next shared snapshot.
 */
export function withMine(s: Snapshot, mine: readonly Report[], me: { id: string; name: string; groupId?: string } | undefined, titleOf: (taskId: string) => string): Snapshot {
  const fresh = me ? mine.filter((r) => r.profileId === me.id && r.status === 'approved' && r.createdAt > s.generatedAt) : []
  if (!me || !fresh.length) return s
  const pts = fresh.reduce((n, r) => n + r.points, 0)
  return {
    ...s,
    approvedPoints: s.approvedPoints + pts, approvedReports: s.approvedReports + fresh.length,
    // the goal may count something else than reports; then only the server knows how much this report adds
    ...(s.goalValue !== undefined && s.goalValue === s.approvedReports ? { goalValue: s.goalValue + fresh.length } : {}),
    groups: s.groups.map((g) => (g.id === me.groupId ? { ...g, points: g.points + pts } : g)),
    feed: [...fresh.map((r) => ({ id: MINE + r.id, name: me.name, groupId: me.groupId, task: r.taskTitle || titleOf(r.taskId), points: r.points, at: r.createdAt })), ...s.feed],
  }
}
/** The same event coming back in the shared snapshot (its time is rounded to the minute, and the name may be shortened there). */
const sameEvent = (own: FeedItem, x: FeedItem) => own.id.startsWith(MINE) && !x.id.startsWith(MINE) && own.task === x.task && own.points === x.points && own.groupId === x.groupId && Math.abs(own.at - x.at) < 3 * 60_000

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
  const own = useRef<FeedItem[]>([])
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!feed) return
    if (!seen.current) {
      seen.current = new Set(feed.map((f) => f.id))
      own.current = feed.filter((f) => f.id.startsWith(MINE))
      setShown(feed)
      return
    }
    const news = feed.filter((f) => !seen.current!.has(f.id)).sort((a, b) => a.at - b.at)
    news.forEach((f) => seen.current!.add(f.id))
    // my own report was already shown on this screen: when the shared snapshot brings it back, it is not shown twice
    const fresh = news.filter((f) => { const i = own.current.findIndex((o) => sameEvent(o, f)); if (i >= 0) own.current.splice(i, 1); return i < 0 })
    own.current.push(...fresh.filter((f) => f.id.startsWith(MINE)))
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
  const prev = useRef<{ lead: string | null; any: boolean } | undefined>(undefined)
  const [changed, setChanged] = useState<{ id: string; k: number } | null>(null)
  useEffect(() => {
    if (!groups) return
    const top = [...groups].sort((a, b) => b.points - a.points)
    const lead = top[0] && top[0].points > 0 && top[0].points !== top[1]?.points ? top[0].id : null
    // the first points of the campaign overtake nobody
    if (prev.current?.any && lead && lead !== prev.current.lead) setChanged({ id: lead, k: Date.now() })
    prev.current = { lead, any: !!top[0] && top[0].points > 0 }
  }, [groups])
  return changed
}
