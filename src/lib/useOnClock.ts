import { useEffect, useRef, useState } from 'react'

/**
 * For something on the screen that depends on the time ("לפני 3 דק׳", a task that opens at 18:00). Looks at the clock every
 * second, but draws again only when the answer itself changes, so a big page does not redraw every second for it.
 * The answer must be a plain value (text, number, yes/no).
 */
export function useOnClock<T extends string | number | boolean>(read: () => T, active = true): T {
  const latest = useRef(read)
  latest.current = read
  const [, set] = useState<T>(read)
  useEffect(() => {
    if (!active) return
    const i = window.setInterval(() => set(latest.current()), 1000)
    return () => window.clearInterval(i)
  }, [active])
  return read()
}
