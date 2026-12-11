/**
 * Opening-mode lobby for the big screen ("like a Kahoot lobby", owner's brief): people who joined pop in, in SMALL,
 * CALM bursts spread across the time until the next snapshot, never a constant stream.
 *
 * Source of truth: the public snapshot only (participants count + the names it already carries, which follow the
 * campaign's name privacy). No realtime channel, no extra polling: a burst is released from what the last snapshot
 * told us. Names are shown only when the privacy setting allows (hidden → anonymous tiles, never a name).
 */
import { useEffect, useRef, useState } from 'react'
import { boardName } from '../../domain/modules'
import type { Campaign } from '../../domain/app'

export const LOBBY = {
  /** at most this many tiles appear together */
  maxPerBurst: 3,
  /** calm pauses between bursts */
  minGap: 2600,
  maxGap: 9000,
  /** first burst after a snapshot */
  firstDelay: 700,
  /** a big jump is summarised: at most this many tiles are animated per snapshot */
  maxTilesPerSnapshot: 15,
  /** tiles kept on the wall */
  wall: 40,
}

/** Splits `count` arrivals into bursts of 1..maxPerBurst (as even as possible) and spreads them over `windowMs`. */
export function planBursts(count: number, windowMs: number, o = LOBBY): { delay: number; size: number }[] {
  const n = Math.max(0, Math.floor(count))
  if (!n) return []
  const bursts = Math.ceil(n / o.maxPerBurst)
  const base = Math.floor(n / bursts), extra = n % bursts
  const gap = Math.max(o.minGap, Math.min(o.maxGap, Math.floor((windowMs * 0.8) / bursts)))
  return Array.from({ length: bursts }, (_, i) => ({ delay: i === 0 ? o.firstDelay : gap, size: base + (i < extra ? 1 : 0) }))
}

export interface Tile { k: number; name: string | null; fresh: boolean }

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * The lobby state. `participants` and `names` come from the public snapshot. `enabled` is false outside opening mode
 * (then nothing is queued and the wall is cleared). `demo` = the labelled example campaign: arrivals are simulated
 * from its example names, in the same calm bursts, and the screen says "לדוגמה".
 */
export function useLobby(o: { enabled: boolean; participants: number; names: string[]; privacy: NonNullable<Campaign['privacy']>; windowMs: number; demo: boolean }) {
  const [wall, setWall] = useState<Tile[]>([])
  const [burst, setBurst] = useState<{ n: number; k: number } | null>(null)
  const queue = useRef<Tile[][]>([])
  const timer = useRef<number | undefined>(undefined)
  const seq = useRef(0)
  const lastCount = useRef<number | null>(null)
  const seen = useRef<Set<string>>(new Set())
  const { enabled, participants, privacy, windowMs, demo } = o
  const namesKey = o.names.join('\u0001')

  const release = () => {
    const next = queue.current.shift()
    if (!next) { timer.current = undefined; return }
    setWall((w) => [...w.map((t) => (t.fresh ? { ...t, fresh: false } : t)), ...next].slice(-LOBBY.wall))
    setBurst({ n: next.length, k: ++seq.current })
    timer.current = queue.current.length ? window.setTimeout(release, gapFor.current) : undefined
  }
  const gapFor = useRef(LOBBY.minGap)
  const enqueue = (tiles: Tile[]) => {
    if (!tiles.length) return
    if (reducedMotion()) {
      // Reduced motion: no pacing and no pop animation; the wall simply shows who is in.
      setWall((w) => [...w, ...tiles.map((t) => ({ ...t, fresh: false }))].slice(-LOBBY.wall))
      setBurst({ n: tiles.length, k: ++seq.current })
      return
    }
    const plan = planBursts(tiles.length, windowMs)
    gapFor.current = plan[1]?.delay ?? LOBBY.minGap
    let i = 0
    for (const b of plan) { queue.current.push(tiles.slice(i, i + b.size)); i += b.size }
    if (timer.current === undefined) timer.current = window.setTimeout(release, LOBBY.firstDelay)
  }

  // reset outside opening mode
  useEffect(() => {
    if (enabled) return
    window.clearTimeout(timer.current); timer.current = undefined
    queue.current = []; lastCount.current = null; seen.current = new Set()
    setWall([]); setBurst(null)
  }, [enabled])

  // live: arrivals = growth of the participant count between snapshots; a name only when the snapshot has a new one
  useEffect(() => {
    if (!enabled || demo) return
    const names = namesKey ? namesKey.split('\u0001') : []
    const shown = (n: string) => boardName(n, privacy)
    if (lastCount.current === null) {
      lastCount.current = participants
      const first = names.map(shown).filter((n): n is string => !!n).filter((n) => !seen.current.has(n) && seen.current.add(n))
      setWall(first.slice(-LOBBY.wall).map((name) => ({ k: ++seq.current, name, fresh: false })))
      return
    }
    const delta = participants - lastCount.current
    lastCount.current = Math.max(lastCount.current, participants)
    const fresh = names.map(shown).filter((n): n is string => !!n).filter((n) => !seen.current.has(n))
    fresh.forEach((n) => seen.current.add(n))
    const count = Math.min(LOBBY.maxTilesPerSnapshot, Math.max(delta, 0))
    if (!count) return
    enqueue(Array.from({ length: count }, (_, i) => ({ k: ++seq.current, name: fresh[i] ?? null, fresh: true })))
  }, [enabled, demo, participants, namesKey, privacy, windowMs]) // eslint-disable-line react-hooks/exhaustive-deps

  // demo: simulated arrivals from the example names, one small burst per window slice (labelled on screen)
  useEffect(() => {
    if (!enabled || !demo) return
    const names = (namesKey ? namesKey.split('\u0001') : []).map((n) => boardName(n, privacy))
    let i = 0
    const tick = () => enqueue(Array.from({ length: 1 + (i % LOBBY.maxPerBurst) }, () => ({ k: ++seq.current, name: names.length ? names[i++ % names.length] : null, fresh: true })))
    tick()
    const t = window.setInterval(tick, Math.max(LOBBY.maxGap, windowMs / 3))
    return () => window.clearInterval(t)
  }, [enabled, demo, namesKey, privacy, windowMs]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { wall, burst }
}
