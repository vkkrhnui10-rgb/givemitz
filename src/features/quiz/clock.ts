/** The server's clock on this device, for the countdown and the beat. */
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * offset = server time minus device time. A message is always a little late, and being late only makes the measured offset
 * smaller, so the largest one seen is the closest to the truth: a slow message never gives a player time that is not there.
 */
export class ServerClock {
  offset = 0
  private fresh = true
  sample(serverNow: number, at = Date.now()): number {
    const n = serverNow - at
    // far below what was measured: the device's own clock was changed
    if (this.fresh || n > this.offset + 30 || this.offset - n > 15_000) { this.offset = n; this.fresh = false }
    return this.offset
  }
  /** after a sleep the next message measures again */
  reset() { this.fresh = true }
}

export function useServerClock() {
  const clock = useRef<ServerClock>(null!); clock.current ??= new ServerClock()
  const [offset, setOffset] = useState(0)
  const sample = useCallback((serverNow: number) => setOffset(clock.current.sample(serverNow)), [])
  const now = useCallback(() => Date.now() + clock.current.offset, [])
  useEffect(() => {
    const on = () => { if (!document.hidden) clock.current.reset() }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return { offset, sample, now }
}
