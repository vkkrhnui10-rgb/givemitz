/**
 * The one picture a principal knows too well: a lesson from home with the cameras off. Here the squares come on one after the other,
 * because the class needs each of them. Our own drawing with sample names, not any meeting product's screen.
 */
import { useEffect, useState } from 'react'
import { BookOpen, Check, HandHeart, Video, VideoOff } from 'lucide-react'
import { still, useOnScreen } from '../places/shared'
import './classroom.css'

const KIDS = ['נועה', 'איתי', 'מיכל', 'יואב', 'תמר', 'אורי', 'שירה', 'דניאל', 'אדל', 'אביב', 'הלל', 'רוני']
const DID = ['נכנסה לשיעור', 'עזר לאמא', 'אמרה פרק תהילים', 'נכנס לשיעור', 'התקשרה לסבתא', 'קרא 20 דקות']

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
    <div className="clr" ref={ref} role="img" aria-label="שיעור מהבית: המסכים הכבויים נדלקים אחד אחרי השני, והכיתה צוברת נקודות">
      <div className="clr__top" aria-hidden="true"><b>ו׳2 · שיעור מהבית</b><span><b className="num">{inside}</b> מתוך <b className="num">{KIDS.length}</b> כאן</span></div>
      <ul aria-hidden="true">{KIDS.map((k, i) => <li key={k} className={i < inside ? `is-on c${i % 4}` : undefined}>{i < inside ? <><i>{k[0]}</i><b>{k}</b><Video /></> : <VideoOff />}</li>)}</ul>
      <p key={inside} className={`clr__pop${all ? ' is-all' : ''}`} aria-hidden="true">
        {all ? <><Check />כל הכיתה כאן! ו׳2 עלתה למקום הראשון</> : <>{last % 2 ? <HandHeart /> : <BookOpen />}{KIDS[last]} {DID[last % DID.length]} <em className="num" dir="ltr">+{10 + (last % 3) * 5}</em></>}
      </p>
    </div>
  )
}
