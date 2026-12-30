/**
 * The idea in one glance: a fundraising bar, only that what comes in is deeds. The number climbs and says who just added what.
 * Sample numbers, and it says so.
 */
import { useEffect, useState } from 'react'
import { fmt, still, useOnScreen } from './shared'
import './raise.css'

export interface RaiseWords { start: number; goal: number; unit?: string; who: [name: string, did: string][] }
export function Raise({ start, goal, unit = 'מעשים טובים', who }: RaiseWords) {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.3)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!on || still()) return
    const t = setInterval(() => setN((x) => (x + 1) % 200), 1700)
    return () => clearInterval(t)
  }, [on])
  const now = start + n, [name, did] = who[n % who.length]
  return (
    <div className="raise" ref={ref} role="img" aria-label={`לדוגמה: גויסו ${fmt(start)} ${unit} מתוך יעד של ${fmt(goal)}`}>
      <p className="raise__n" aria-hidden="true"><b key={now} className="num">{fmt(now)}</b><span>{unit} גויסו<small>מתוך <span className="num">{fmt(goal)}</span>, לדוגמה</small></span></p>
      <div className="raise__b" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, now / goal)})` }} /></div>
      <p key={`w${n}`} className="raise__w" aria-hidden="true"><b>{name}</b>{did}<em className="num" dir="ltr">+1</em></p>
    </div>
  )
}
