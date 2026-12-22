import { useState } from 'react'
import { go, link } from '../../lib/router'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../components/ui/kit'
import './livequiz.css'

const ANSWERS: [string, string, number][] = [['▲', '36', 24], ['◆', '44', 71], ['●', '8', 5], ['■', '28', 0]]
const POINTS = ['עונים מהטלפון. בלי אפליקציה ובלי הרשמה נוספת.', 'מדביקים שאלות מכל מקום, או בוחרים חידון מוכן.', 'הנקודות נכנסות ישר לדירוג של הקמפיין.']

/** The live quiz, shown as it looks on the big screen, with a real demo one tap away (the demo runs in this browser only). */
export function LiveQuiz() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const play = async () => {
    if (busy) return
    setBusy(true)
    try {
      const { demoQuiz } = await import('../../api/demoQuiz')
      const { quizzes, runs } = await demoQuiz.list('demo')
      const quiz = quizzes[0]
      if (!quiz) throw new Error('EMPTY')
      const open = runs.find((r) => r.quizId === quiz.id && !['COMPLETED', 'CANCELLED'].includes(r.state))
      go(link.quizHost('demo', open?.runId ?? (await demoQuiz.startRun('demo', quiz.id, true)).runId))
    } catch { toast('החידון לא נפתח. נסו שוב בעוד רגע.', 'err') } finally { setBusy(false) }
  }
  return (
    <section className="lq" id="quiz" aria-labelledby="lq-title">
      <div className="container lq__in">
        <div className="lq__txt">
          <span className="lq__new rv">חדש</span>
          <h2 id="lq-title" className="h2 rv">חידון חי <b>שכל האולם משחק בו</b></h2>
          <ul className="rv">{POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
          <div className="lq__btns rv">
            <Button size="lg" onClick={() => void play()}>לנסות להנחות חידון</Button>
            <a href="#/q">יש לי קוד משחק</a>
          </div>
          <small className="rv">חידון לדוגמה עם משתתפים מדומים. פועל בדפדפן שלכם בלבד.</small>
        </div>
        <div className="lq__tv rv" aria-hidden="true">
          <div className="lq__bar"><i /></div>
          <span className="lq__n num">3/7</span>
          <p>כמה נרות מדליקים בכל ימי החנוכה, כולל השמש?</p>
          <div className="lq__opts">{ANSWERS.map(([s, t, pct], i) => <span key={t} className={i === 1 ? 'is-ok' : ''} style={{ ['--c' as string]: `var(--qz-a${i + 1})`, ['--p' as string]: `${pct}%` }}><i>{s}</i>{t}</span>)}</div>
        </div>
      </div>
    </section>
  )
}
