import { useEffect, useState } from 'react'
import { demoParticipants, demoTasks } from '../../mocks/demoCampaign'
import { PopCard } from '../../components/campaign/PopCard'
import { AvatarsOn } from '../../features/quiz/avatars'
import pageImg from '../../assets/img/campaign-page.webp'

// The picture of the real campaign page, with the parts that move on the real page drawn live over it: the clock, the shared
// goal and the deeds that pop up. Example numbers only. The picture has blank places for them (campaign-page.webp).
const START = 26 * 86400 + 23 * 3600 + 59 * 60 + 54, DONE = 196, GOAL = 300, BONUS = 400
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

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
  const [pop, setPop] = useState<'on' | 'out' | null>(null)
  useEffect(() => {
    if (!run) return
    let t = 0
    const wait = (fn: () => void, ms: number) => { t = window.setTimeout(fn, ms) }
    const show = () => {
      if (document.hidden) { wait(show, 3000); return }
      setN((x) => x + 1); setPop('on')
      wait(() => { setPop('out'); wait(show, rnd(1100, 2400)) }, rnd(3200, 4600)) // never a fixed beat
    }
    wait(show, 1400)
    return () => { window.clearTimeout(t); setPop(null) }
  }, [run])
  const done = DONE + (n % 100), at = n - 1
  const who = demoParticipants[(at * 5 + 2) % demoParticipants.length], deed = demoTasks[(at * 3 + 2) % demoTasks.length]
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
      {pop && at >= 0 && (
        <div key={n} className="hp__pop" inert>
          <AvatarsOn.Provider value>
            <PopCard name={who.displayName} task={deed.title} points={deed.points} tag="חדש" leaving={pop === 'out'} onHide={() => setPop(null)} />
          </AvatarsOn.Provider>
        </div>
      )}
    </div>
  )
}
