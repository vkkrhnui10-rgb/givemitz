/** The ranks as one road: every rank has a name, a number of points and a place; what is behind is lit, what is ahead is locked. */
import { useEffect, useRef } from 'react'
import { Check, Lock } from 'lucide-react'
import type { Level } from '../../domain/app'
import './rank-pass.css'

const num = (n: number) => n.toLocaleString('he-IL')

export function RankPass({ levels, points }: { levels: Level[]; points: number }) {
  const at = levels.reduce((k, l, i) => (points >= l.at ? i : k), 0)
  const now = levels[at], next = levels[at + 1]
  const part = next ? Math.min(1, Math.max(0, (points - now.at) / (next.at - now.at))) : 0
  const road = useRef<HTMLOListElement>(null)
  // many ranks scroll sideways: the person's own place is the one in view
  useEffect(() => {
    const el = road.current, me = el?.querySelector<HTMLElement>('.is-now')
    if (el && me && el.scrollWidth > el.clientWidth) el.scrollLeft += me.getBoundingClientRect().left + me.offsetWidth / 2 - (el.getBoundingClientRect().left + el.clientWidth / 2)
  }, [at])
  return (
    <div className="rp">
      <div className="rp__top">
        <h3>מסלול הדרגות</h3>
        <p>{next ? <>עוד <b className="num">{num(next.at - points)}</b> נקודות לדרגת <b>{next.name}</b></> : <>הגעת לדרגה הגבוהה ביותר!</>}</p>
      </div>
      <div className="sr-only" role="progressbar" aria-label="התקדמות לדרגה הבאה" aria-valuenow={next ? Math.round(part * 100) : 100} aria-valuemin={0} aria-valuemax={100} />
      <ol className="rp__road" ref={road} tabIndex={levels.length > 5 ? 0 : undefined} aria-label="כל הדרגות">
        {levels.map((l, i) => (
          <li key={l.at} className={i < at ? 'is-done' : i === at ? 'is-now' : 'is-ahead'} aria-current={i === at ? 'step' : undefined}>
            {i < levels.length - 1 && <span className="rp__way" aria-hidden="true"><i style={{ width: `${i < at ? 100 : i === at ? Math.max(4, part * 100) : 0}%` }} /></span>}
            <span className="rp__gem" aria-hidden="true">{l.icon || i + 1}<em>{i < at ? <Check /> : i > at ? <Lock /> : null}</em></span>
            <b>{l.name}</b>
            <small>{i === at ? 'אתם כאן' : <><span className="num">{num(l.at)}</span> נק׳</>}</small>
          </li>
        ))}
      </ol>
    </div>
  )
}
