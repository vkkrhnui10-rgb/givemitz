import { useEffect, useState } from 'react'
import { go, link } from '../../lib/router'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../components/ui/kit'
import { useInView } from '../../components/ui/useInView'
// Real pictures of the quiz itself (the big screen and a player's phone at the same moment, example names).
// Retake: play a practice with /#/qtv/<code> at 1280x800 and /#/q/<code> at 390x800.
import tv1 from '../../assets/img/quiz/tv-1.webp'
import tv2 from '../../assets/img/quiz/tv-2.webp'
import tv3 from '../../assets/img/quiz/tv-3.webp'
import tv4 from '../../assets/img/quiz/tv-4.webp'
import ph1 from '../../assets/img/quiz/ph-1.webp'
import ph2 from '../../assets/img/quiz/ph-2.webp'
import ph3 from '../../assets/img/quiz/ph-3.webp'
import ph4 from '../../assets/img/quiz/ph-4.webp'
import './livequiz.css'

const STEPS = [
  { t: 'נכנסים לחדר', d: 'סורקים או מקישים קוד, ורואים מי כבר כאן.', tv: tv1, ph: ph1, alt: 'חדר הכניסה: קוד, ברקוד והדמויות של מי שנכנס' },
  { t: 'עונים על הזמן', d: 'השאלה על המסך, התשובות בטלפון.', tv: tv2, ph: ph2, alt: 'שאלה פתוחה עם שעון וארבע תשובות, על המסך ובטלפון' },
  { t: 'רואים את התשובה', d: 'התשובה נחשפת, וכל אחד רואה כמה הרוויח.', tv: tv3, ph: ph3, alt: 'התשובה הנכונה על המסך, ו"נכון!" עם נקודות בטלפון' },
  { t: 'הנקודות בקמפיין', d: 'מי שהוביל בחידון מקדם את הקבוצה שלו בקמפיין.', tv: tv4, ph: ph4, alt: 'טבלת המובילים בחידון, ולוח הקבוצות בדף הקמפיין' },
]

/** The live quiz as a part of a campaign: four real moments, one after the other, and a real demo one tap away. */
export function LiveQuiz() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const { ref, inView } = useInView<HTMLDivElement>()
  const [k, setK] = useState(0)
  const [held, setHeld] = useState(false) // once somebody picks a moment it stays there
  useEffect(() => {
    if (!inView || held || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => setK((n) => (n + 1) % STEPS.length), 4200)
    return () => clearTimeout(t)
  }, [k, inView, held])
  const play = async () => {
    if (busy) return
    setBusy(true)
    try {
      const [{ startPractice }, { SAMPLE_QUIZ }] = await Promise.all([import('../../features/quiz/practice'), import('../../features/quiz/samples')])
      go(link.quizHost('demo', await startPractice('home', SAMPLE_QUIZ as Parameters<typeof startPractice>[1])))
    } catch { toast('החידון לא נפתח. נסו שוב בעוד רגע.', 'err') } finally { setBusy(false) }
  }
  return (
    <section className="lq" id="quiz" aria-labelledby="lq-title">
      <div className="container lq__in">
        <div className="lq__txt">
          <span className="lq__new rv">חדש בתוך כל קמפיין</span>
          <h2 id="lq-title" className="h2 rv">חידון חי <b>שמוסיף נקודות לקמפיין</b></h2>
          <p className="lq__lead rv">באמצע הקמפיין פותחים חידון. כולם משחקים יחד מהטלפון, מהבית או מול מסך גדול באירוע.</p>
          <ol className="lq__steps rv">
            {STEPS.map((s, i) => (
              <li key={s.t}><button type="button" aria-pressed={k === i} onClick={() => { setK(i); setHeld(true) }}><i className="num" aria-hidden="true">{i + 1}</i><span><b>{s.t}</b><small>{s.d}</small></span></button></li>
            ))}
          </ol>
          <div className="lq__btns rv">
            <Button size="lg" onClick={() => void play()}>לנסות להנחות חידון</Button>
            <a href="#/q">יש לי קוד משחק</a>
          </div>
          <small className="rv">חידון לדוגמה עם משתתפים מדומים. פועל בדפדפן שלכם בלבד.</small>
        </div>
        <div className="lq__show rv" ref={ref}>
          <div className="lq__tv">{STEPS.map((s, i) => <img key={i} src={s.tv} alt={i === k ? s.alt : ''} aria-hidden={i !== k} className={i === k ? 'is-on' : undefined} width={1280} height={800} loading="lazy" decoding="async" />)}</div>
          <div className="lq__ph" aria-hidden="true">{STEPS.map((s, i) => <img key={i} src={s.ph} alt="" className={i === k ? 'is-on' : undefined} width={390} height={800} loading="lazy" decoding="async" />)}</div>
        </div>
      </div>
    </section>
  )
}
