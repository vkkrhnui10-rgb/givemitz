/** The thing people remember from a campaign page: someone did something good, it pops for everybody, and the number climbs. */
import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { PopCard } from '../../components/campaign/PopCard'
import { still, useOnScreen } from '../places/shared'
import './experience.css'

const DEEDS: [name: string, task: string, points: number][] = [
  ['נועה, מעפילים', 'פרק תהילים', 10], ['איתמר, ה׳2', 'הכין שיעורים', 15], ['משפחת לוי', 'ארוחה לשכנים', 20],
  ['הלל, נבטים', 'התקשר לסבתא', 15], ['יעל, ו׳1', 'עזרה לחבר בשיעורים', 20], ['תמר, ניצנים', 'סידרה את החדר', 10],
]
const KEPT = 3

function Pops() {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.3)
  const [n, setN] = useState(KEPT)
  useEffect(() => { if (!on || still()) return; const t = setInterval(() => setN((x) => x + 1), 2300); return () => clearInterval(t) }, [on])
  const shown = Array.from({ length: KEPT }, (_, i) => n - 1 - i)
  return (
    <div className="xp__pops rv" ref={ref} aria-hidden="true">
      <p className="xp__sum"><b className="num" key={n}>{(1240 + n).toLocaleString('en-US')}</b><span>מעשים טובים</span></p>
      <ul>{shown.map((k) => { const [name, task, points] = DEEDS[k % DEEDS.length]; return <li key={k}><PopCard name={name} task={task} points={points} onHide={() => {}} /></li> })}</ul>
      <small>להמחשה</small>
    </div>
  )
}

export function Experience() {
  return (
    <section className="xp" id="experience" aria-labelledby="xp-title">
      <div className="container xp__wrap">
        <div className="xp__t">
          <h2 id="xp-title" className="h2 rv">
            כל מעשה טוב נספר.
            <b>וכולם רוצים להוסיף עוד אחד.</b>
          </h2>
          <p className="xp__p rv" style={{ ['--i' as string]: 1 }}>
            מישהו עשה משהו טוב, וזה קופץ לכולם על המסך. המספר עולה, הקבוצה מתקדמת, ומי שראה רוצה להיות הבא.
          </p>
          <div className="rv" style={{ ['--i' as string]: 2 }}>
            <Button href="#/c/demo" size="lg" icon={<ArrowLeft />}>
              הציצו בקמפיין לדוגמה
            </Button>
          </div>
        </div>
        <Pops />
      </div>
    </section>
  )
}
