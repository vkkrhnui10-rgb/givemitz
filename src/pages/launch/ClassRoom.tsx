/** A class on an ordinary afternoon: the squares fill one after the other as each one does something. Our own drawing, sample names. */
import { useEffect, useState } from 'react'
import { BookOpen, Check, HandHeart, Hourglass } from 'lucide-react'
import { still, useOnScreen } from '../places/shared'
import './classroom.css'

const KIDS = ['נועה', 'איתי', 'מיכל', 'יואב', 'תמר', 'אורי', 'שירה', 'דניאל', 'אדל', 'אביב', 'הלל', 'רוני']
const DID = ['הכינה שיעורי בית', 'עזר לאמא', 'חזרה על השיעור', 'סיים את המשימה', 'עזרה לאחים הקטנים', 'קרא 20 דקות']

export function ClassRoom() {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.35)
  const [n, setN] = useState(2)
  useEffect(() => {
    if (still()) { setN(KIDS.length); return }
    if (!on) return
    const i = setInterval(() => setN((x) => (x >= KIDS.length + 4 ? 2 : x + 1)), 700)
    return () => clearInterval(i)
  }, [on])
  const inside = Math.min(KIDS.length, n), last = inside - 1, all = inside === KIDS.length
  return (
    <div className="clr" ref={ref} role="img" aria-label="אחר הצהריים: תלמידי הכיתה משלימים משימות בזה אחר זה, והכיתה צוברת נקודות">
      <div className="clr__top" aria-hidden="true"><b>ו׳2 · אחר הצהריים</b><span><b className="num">{inside}</b> מתוך <b className="num">{KIDS.length}</b> עשו משימה</span></div>
      <ul aria-hidden="true">{KIDS.map((k, i) => <li key={k} className={i < inside ? `is-on c${i % 4}` : undefined}>{i < inside ? <><i>{k[0]}</i><b>{k}</b><Check /></> : <Hourglass />}</li>)}</ul>
      <p key={inside} className={`clr__pop${all ? ' is-all' : ''}`} aria-hidden="true">
        {all ? <><Check />כל הכיתה השתתפה! ו׳2 עלתה למקום הראשון</> : <>{last % 2 ? <HandHeart /> : <BookOpen />}{KIDS[last]} {DID[last % DID.length]} <em className="num" dir="ltr">+{10 + (last % 3) * 5}</em></>}
      </p>
    </div>
  )
}
