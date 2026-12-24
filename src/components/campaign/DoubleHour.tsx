/**
 * "שעת כפל" (R49): the organizer opens one hour in which every report SENT counts x2 once approved.
 * The window comes from the public snapshot (live) or the demo store; the clock here is display only.
 */
import { useEffect, useState } from 'react'
import { Zap } from 'lucide-react'
import { clockAt } from '../../lib/localDay'
import './double-hour.css'

export type Window = { startsAt: string; endsAt: string }
export function useNow(ms = 1000, on = true) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms, on])
  return now
}
/** the campaign's clock (Israel time), not the device's zone */
export const clock = (iso: string) => clockAt(iso)
export function left(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
export function windowState(w: Window | null | undefined, now: number): 'none' | 'soon' | 'on' {
  if (!w) return 'none'
  const a = Date.parse(w.startsAt), b = Date.parse(w.endsAt)
  if (now >= b) return 'none'
  return now >= a ? 'on' : 'soon'
}

/** Public strip. Shows only while a window is open, or within 3 hours before one starts. */
export function DoubleHourBanner({ w, big }: { w: Window | null | undefined; big?: boolean }) {
  const now = useNow(1000, !!w)
  const st = windowState(w, now)
  if (st === 'none' || !w) return null
  if (st === 'soon' && Date.parse(w.startsAt) - now > 3 * 36e5) return null
  return (
    <section className={`dh ${st === 'on' ? 'is-on' : ''} ${big ? 'dh--big' : ''}`} aria-live="polite">
      <span className="dh__ico" aria-hidden="true"><Zap /></span>
      <div className="dh__txt">
        <b>{st === 'on' ? 'שעת כפל!' : `שעת כפל מתחילה ב־${clock(w.startsAt)}`}</b>
        <span>{st === 'on' ? 'כל משימה שתדווחו עכשיו שווה פי 2 נקודות' : 'כל משימה שתדווחו בשעה הזאת תהיה שווה פי 2'}</span>
      </div>
      {st === 'on' && <span className="dh__clock num" aria-label={`נשארו ${left(Date.parse(w.endsAt) - now)} דקות`}>{left(Date.parse(w.endsAt) - now)}</span>}
    </section>
  )
}
