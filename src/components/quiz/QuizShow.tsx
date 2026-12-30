/**
 * A live quiz playing by itself, as it runs: people coming into the room, the question with the clock, the right answer, the table.
 * The big screen, and (with `phone`) a player's phone at the same moment. Sample questions and names.
 */
import { useEffect, useState } from 'react'
import { still, useOnScreen } from '../../pages/places/shared'
import './quiz-show.css'

const QS: { e: string; q: string; a: string[]; ok: number }[] = [
  { e: '🌊', q: 'מהי הנקודה הנמוכה ביותר ביבשה בעולם?', a: ['הכנרת', 'ים המלח', 'מכתש רמון', 'אילת'], ok: 1 },
  { e: '🌳', q: 'באיזה חודש חוגגים את ראש השנה לאילנות?', a: ['טבת', 'אדר', 'שבט', 'ניסן'], ok: 2 },
  { e: '🔢', q: 'כמה זה שבע כפול שמונה?', a: ['54', '48', '64', '56'], ok: 3 },
]
const SHAPE = ['▲', '◆', '●', '■']
const WHO = ['נועה', 'יואב', 'מיכל', 'איתי', 'תמר', 'אורי', 'שירה', 'דניאל']
const TABLE: [string, number][] = [['נועה', 2840], ['יואב', 2610], ['מיכל', 2380], ['איתי', 1990]]
/** how long each moment stands, in half seconds: room, question, answer, table */
const LEN = [8, 12, 7, 9]

export function QuizShow({ phone, pick, onPhase }: { phone?: boolean; /** a moment somebody chose: it plays again and again */ pick?: number | null; onPhase?: (p: number) => void }) {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.3)
  const [s, setS] = useState({ p: 1, t: 0, n: 0 })
  useEffect(() => { if (pick != null) setS((x) => ({ ...x, p: pick, t: 0 })) }, [pick])
  useEffect(() => {
    if (!on || still()) return
    const i = setInterval(() => setS((x) => {
      if (x.t + 1 < LEN[x.p]) return { ...x, t: x.t + 1 }
      const p = pick ?? (x.p + 1) % 4
      return { p, t: 0, n: p === 1 ? x.n + 1 : x.n }
    }), 500)
    return () => clearInterval(i)
  }, [on, pick])
  useEffect(() => { onPhase?.(s.p) }, [s.p]) // eslint-disable-line react-hooks/exhaustive-deps
  const q = QS[s.n % QS.length], ran = Math.min(1, s.t / (LEN[1] - 2)), got = Math.round(ran * 23)
  const tiles = (cls: string, words: boolean) => (
    <ul className={cls}>{q.a.map((a, i) => <li key={a} className={s.p === 2 ? (i === q.ok ? 'is-ok' : 'is-no') : ''}><i>{SHAPE[i]}</i>{words && a}</li>)}</ul>
  )
  return (
    <div className={phone ? 'lqz lqz--pair' : 'lqz'} ref={ref} role="img" aria-label="חידון חי, לדוגמה: נכנסים לחדר, עונים על הזמן, רואים את התשובה ואת טבלת המובילים">
      <div className="lqz__tv" aria-hidden="true">
        <div className="lqz__top"><span>קוד <b className="num">913 281</b></span><span>{s.p === 0 ? <><b className="num">{Math.min(WHO.length, s.t + 1)}</b> בחדר</> : <><b className="num">{s.p === 1 ? got : 23}</b> ענו</>}</span></div>
        <div className="lqz__body" key={`${s.p}-${s.n}`}>
          {s.p === 0 && <><p className="lqz__h">מי כבר כאן?</p><ul className="lqz__who">{WHO.slice(0, s.t + 1).map((w) => <li key={w}>{w}</li>)}</ul></>}
          {(s.p === 1 || s.p === 2) && <><i className="lqz__e">{q.e}</i><p className="lqz__h">{q.q}</p></>}
          {s.p === 3 && <><p className="lqz__h">המובילים</p><ol className="lqz__tb">{TABLE.map(([w, v], i) => <li key={w} style={{ ['--w' as string]: v / TABLE[0][1], ['--i' as string]: i }}><span>{w}</span><b className="num">{v.toLocaleString('en-US')}</b></li>)}</ol></>}
        </div>
        {s.p === 1 && <div className="lqz__clock"><span style={{ transform: `scaleX(${1 - ran})` }} /></div>}
        {(s.p === 1 || s.p === 2) && tiles('lqz__a', true)}
      </div>
      {phone && (
        <div className="lqz__ph" aria-hidden="true">
          {s.p === 0 && <div className="lqz__msg"><b>אתם בפנים!</b><span>נועה</span></div>}
          {s.p === 1 && tiles('lqz__pad', false)}
          {s.p === 2 && <div className="lqz__msg is-ok"><b>נכון!</b><span className="num">+920</span></div>}
          {s.p === 3 && <div className="lqz__msg"><b>מקום ראשון 🏆</b><span>הנקודות עברו לקבוצה בקמפיין</span></div>}
        </div>
      )}
    </div>
  )
}
