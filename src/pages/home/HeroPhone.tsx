import { useEffect, useState } from 'react'
import pageImg from '../../assets/img/campaign-page.webp'

// The picture of the real campaign page, with the parts that move on the real page drawn live over it: the clock, and the shared
// goal. Example numbers only. The picture has blank places for them (campaign-page.webp).
const START = 26 * 86400 + 23 * 3600 + 59 * 60 + 54, DONE = 196, GOAL = 300, BONUS = 400

/** The countdown of the example campaign: one number a second, as on the real page. */
function PhoneClock({ run }: { run: boolean }) {
  const [s, setS] = useState(START)
  useEffect(() => {
    if (!run) return
    const t = setInterval(() => setS((x) => x - 1), 1000)
    return () => clearInterval(t)
  }, [run])
  return (
    <div className="hp__clk">
      {[Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60].map((v, i) => <b key={i} className="num">{String(v).padStart(2, '0')}</b>)}
    </div>
  )
}

export function HeroPhone({ run }: { run: boolean }) {
  const [n, setN] = useState(0) // deeds that came up so far
  useEffect(() => {
    if (!run) return
    const t = window.setInterval(() => setN((x) => x + 1), 2800)
    return () => window.clearInterval(t)
  }, [run])
  const done = DONE + (n % 100)
  return (
    <div className="hp" aria-hidden="true">
      <img className="hp__img" src={pageImg} alt="" width={616} height={1232} decoding="async" />
      <b key={done} className={`num hp__now${n ? ' is-up' : ''}`}>{done}</b>
      <div className="hp__bar">
        <i style={{ transform: `scaleX(${done / BONUS})` }} />
        <u />
        <span className="num" style={{ insetInlineStart: `${(done / BONUS) * 100}%` }}>{Math.round((done / GOAL) * 100)}<small>%</small></span>
      </div>
      <PhoneClock run={run} />
    </div>
  )
}
