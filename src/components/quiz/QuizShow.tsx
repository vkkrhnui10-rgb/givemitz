/**
 * A live quiz playing by itself, as it runs: people coming into the room, the question with the clock, the right answer, the table.
 * The big screen, and (with `phone`) a player's phone at the same moment. Sample questions and names.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { still, useOnScreen } from '../../pages/places/shared'
import { Shape, Tile } from '../../features/quiz/show'
import { sound } from '../../features/quiz/sound'
import '../../features/quiz/quiz.css'
import './quiz-show.css'

const QS: { e: string; q: string; a: string[]; ok: number }[] = [
  { e: '🌊', q: 'מהי הנקודה הנמוכה ביותר ביבשה בעולם?', a: ['הכנרת', 'ים המלח', 'מכתש רמון', 'אילת'], ok: 1 },
  { e: '🌳', q: 'באיזה חודש חוגגים את ראש השנה לאילנות?', a: ['טבת', 'אדר', 'שבט', 'ניסן'], ok: 2 },
  { e: '🔢', q: 'כמה זה שבע כפול שמונה?', a: ['54', '48', '64', '56'], ok: 3 },
]
const WHO = ['נועה', 'יואב', 'מיכל', 'איתי', 'תמר', 'אורי', 'שירה', 'דניאל']

/** one demo at a time may sound: whoever was asked last */
let playing: symbol | null = null
const listeners = new Set<() => void>()
const hear = (who: symbol | null) => { playing = who; listeners.forEach((f) => f()) }
const listen = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
const TABLE: [string, number][] = [['נועה', 2840], ['יואב', 2610], ['מיכל', 2380], ['איתי', 1990]]
/** how long each moment stands, in half seconds: room, question, answer, table */
const LEN = [8, 12, 7, 9]

export function QuizShow({ phone, pick, onPhase }: { phone?: boolean; /** a moment somebody chose: it plays again and again */ pick?: number | null; onPhase?: (p: number) => void }) {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.3)
  const [s, setS] = useState({ p: 1, t: 0, n: 0 })
  // the visitor's own answer. Once somebody has pressed, nobody presses for them and the question waits longer.
  const [mine, setMine] = useState<number | null>(null)
  const [score, setScore] = useState(1920)
  const played = useRef(false)
  useEffect(() => { if (pick != null) setS((x) => ({ ...x, p: pick, t: 0 })) }, [pick])
  useEffect(() => {
    if (!on || still()) return
    const i = setInterval(() => setS((x) => {
      if (x.t + 1 < (x.p === 1 && played.current ? 40 : LEN[x.p])) return { ...x, t: x.t + 1 }
      const p = pick ?? (x.p + 1) % 4
      return { p, t: 0, n: p === 1 ? x.n + 1 : x.n }
    }), 500)
    return () => clearInterval(i)
  }, [on, pick])
  useEffect(() => { if (s.p === 1) setMine(null) }, [s.p])
  const answer = (i: number) => {
    if (s.p !== 1) return
    played.current = true; setMine(i)
    if (i === QS[s.n % QS.length].ok) setScore((v) => v + 920)
    if (loud) sound.play('hit')
    setS((x) => ({ ...x, p: 2, t: 0 }))
  }
  useEffect(() => { onPhase?.(s.p) }, [s.p]) // eslint-disable-line react-hooks/exhaustive-deps
  const me = useRef(Symbol('quiz-demo'))
  const loud = useSyncExternalStore(listen, () => playing === me.current, () => false)
  const hush = () => { if (playing !== me.current) return; sound.stopAll(); hear(null) }
  // the music stops when the demo leaves the screen or the page
  useEffect(() => { if (!on) hush() }, [on]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => hush, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loud) return
    sound.setLoop(s.p === 0 ? 'lobby' : s.p === 1 ? 'question' : 'board')
    if (s.p === 2) sound.play('hit')
  }, [loud, s.p])
  const toggle = () => {
    if (loud) return hush()
    if (!sound.unlock()) return
    sound.theme('classic')
    sound.apply({ ...sound.mix, voice: 0, music: Math.max(sound.mix.music, 0.5), fx: Math.max(sound.mix.fx, 0.8) }, false)
    hear(me.current)
  }
  const q = QS[s.n % QS.length], ran = Math.min(1, s.t / ((played.current ? 40 : LEN[1]) - 2)), got = Math.round(ran * 23)
  const open = s.p === 1, shown = s.p === 2
  const sec = Math.max(1, Math.ceil((1 - ran) * 20))
  return (
    <div className={phone ? 'lqz lqz--pair' : 'lqz'} ref={ref}>
      <div className="qz-stage qs lqz__tv" data-theme="classic" role="img" aria-label="חידון חי, לדוגמה: נכנסים לחדר, עונים על הזמן, רואים את התשובה ואת טבלת המובילים">
        {open && <span className="lqz__fuse" aria-hidden="true" style={{ '--left': `${(1 - ran) * 100}%` } as CSSProperties} />}
        <div className="lqz__top" aria-hidden="true"><span className="qs-pill">{open || shown ? <b className="num" dir="ltr">{(s.n % QS.length) + 1} / {QS.length}</b> : <>קוד <b className="num" dir="ltr">913 281</b></>}</span><span className="qs-pill">{s.p === 0 ? <><b className="num">{Math.min(WHO.length, s.t + 1)}</b> בחדר</> : <><b className="num">{open ? got : 23}</b> ענו</>}</span></div>
        <div className="lqz__body" key={`${s.p}-${s.n}`} aria-hidden="true">
          {s.p === 0 && <><p className="lqz__h">מי כבר כאן?</p><ul className="lqz__who">{WHO.slice(0, s.t + 1).map((w) => <li key={w} className={`c${(WHO.indexOf(w) % 4) + 1}`}>{w}</li>)}</ul></>}
          {(open || shown) && <><i className="lqz__e">{q.e}</i><p className="lqz__h">{q.q}</p></>}
          {s.p === 3 && <><p className="lqz__h">המרוץ</p><ol className="lqz__tb">{TABLE.map(([w, v], i) => <li key={w} style={{ ['--w' as string]: v / TABLE[0][1], ['--i' as string]: i }}><b className="num">{i + 1}</b><span>{w}</span><b className="num">{v.toLocaleString('en-US')}</b></li>)}</ol></>}
        </div>
        {open && <div className="lqz__count" aria-hidden="true"><b className={`num${sec <= 5 ? ' is-low' : ''}`}>{sec}</b></div>}
        {(open || shown) && <div className="qs-tiles lqz__a" key={`a${s.n}`} aria-hidden="true">{q.a.map((a, i) => <Tile key={a} o={{ id: a, text: a }} i={i} state={!shown ? 'open' : i === q.ok ? 'hit' : 'out'} />)}</div>}
      </div>
      {phone && (
        <div className="lqz__ph qz-stage qs" data-theme="classic" role="group" aria-label="הטלפון של שחקן בחידון. לחצו על תשובה">
          <div className="lqz__bar"><i className="num">9:41</i><i /></div>
          <div className="lqz__head">{s.p === 0 ? <>קוד <b className="num" dir="ltr">913 281</b></> : <>שאלה <b className="num">{(s.n % QS.length) + 1}</b></>}</div>
          {s.p === 0 && <div className="lqz__msg"><b>אתם בפנים!</b><span>רואים את השם שלכם על המסך?</span></div>}
          {(open || shown) && <p className="lqz__q">{q.q}</p>}
          {open && <div className="lqz__pad">{q.a.map((a, i) => <button type="button" key={a} onClick={() => answer(i)} className={`c${i + 1}${!played.current && i === q.ok && ran > 0.55 ? ' is-tap' : ''}`}><Shape i={i} /><span>{a}</span></button>)}</div>}
          {shown && (mine === null || mine === q.ok ? <div className="lqz__msg is-ok" role="status"><b>נכון!</b><span className="num">+920</span></div> : <div className="lqz__msg" role="status"><b>לא הפעם</b><span>התשובה: {q.a[q.ok]}</span></div>)}
          {s.p === 3 && <div className="lqz__msg"><b>מקום ראשון 🏆</b><span>הנקודות עברו לקבוצה בקמפיין</span></div>}
          <div className="lqz__foot"><b>🏠 {played.current ? 'אתם' : 'נועה, מהבית'}</b><span className="num">{(played.current ? score : s.p >= 2 ? 2840 : 1920).toLocaleString('en-US')}</span></div>
        </div>
      )}
      <button type="button" className="lqz__snd" aria-pressed={loud} onClick={toggle}>{loud ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}{loud ? 'להשתיק' : 'לשמוע את המוזיקה'}</button>
    </div>
  )
}
