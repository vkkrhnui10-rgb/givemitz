import { useState } from 'react'
import { go, link } from '../../lib/router'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../components/ui/kit'
import { QuizShow } from '../../components/quiz/QuizShow'
import './livequiz.css'

const STEPS = [
  { t: 'נכנסים לחדר', d: 'סורקים או מקישים קוד, ורואים מי כבר כאן.' },
  { t: 'עונים על הזמן', d: 'השאלה על המסך, התשובות בטלפון.' },
  { t: 'רואים את התשובה', d: 'התשובה נחשפת, וכל אחד רואה כמה הרוויח.' },
  { t: 'הנקודות בקמפיין', d: 'מי שהוביל בחידון מקדם את הקבוצה שלו בקמפיין.' },
]

/** The live quiz as a part of a campaign: the quiz playing by itself, moment after moment, and a real demo one tap away. */
export function LiveQuiz() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [k, setK] = useState(1)
  const [held, setHeld] = useState<number | null>(null) // once somebody picks a moment it stays there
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
          <p className="lq__home rv">🏠 כל אחד מהבית שלו, וכולם באותו חידון</p>
          <ol className="lq__steps rv">
            {STEPS.map((s, i) => (
              <li key={s.t}><button type="button" aria-pressed={k === i} onClick={() => { setK(i); setHeld(i) }}><i className="num" aria-hidden="true">{i + 1}</i><span><b>{s.t}</b><small>{s.d}</small></span></button></li>
            ))}
          </ol>
          <div className="lq__btns rv">
            <Button size="lg" onClick={() => void play()}>לנסות להנחות חידון</Button>
            <a href="#/q">יש לי קוד משחק</a>
          </div>
          <small className="rv">חידון לדוגמה עם משתתפים מדומים. פועל בדפדפן שלכם בלבד.</small>
        </div>
        <div className="lq__show rv"><QuizShow phone pick={held} onPhase={setK} /></div>
      </div>
    </section>
  )
}
