/** The server's clock on this device, for the countdown and the beat. */
import { useCallback, useRef, useState } from 'react'

/**
 * offset = server time minus device time. A message is always a little late, and being late only makes the measured offset
 * smaller, so the largest one seen is the closest to the truth: a slow message never gives a player time that is not there.
 * A phone that wakes up gets messages that waited for it, some of them very late: one low measure is therefore never believed.
 * Two that agree mean that the device's own clock was changed.
 */
export class ServerClock {
  offset = 0
  private first = true
  private low: number | null = null
  sample(serverNow: number, at = Date.now()): number {
    const n = serverNow - at
    if (this.first || n > this.offset + 30 || (this.offset - n > 3000 && this.low !== null && Math.abs(n - this.low) < 1000)) { this.offset = n; this.first = false; this.low = null }
    else this.low = this.offset - n > 3000 ? n : null
    return this.offset
  }
}

export function useServerClock() {
  const clock = useRef<ServerClock>(null!); clock.current ??= new ServerClock()
  const [offset, setOffset] = useState(0)
  const sample = useCallback((serverNow: number) => setOffset(clock.current.sample(serverNow)), [])
  const now = useCallback(() => Date.now() + clock.current.offset, [])
  return { offset, sample, now }
}
