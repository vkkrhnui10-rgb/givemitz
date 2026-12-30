/** Two sections the audience pages share: what people wrote about the campaign it all started from, and when to run one. */
import { House } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useOnScreen } from './shared'
import { PRAISE } from '../../content/praise'
import { Bubble } from './Chat'
import { QuizShow } from '../../components/quiz/QuizShow'
import './chat.css'

export function Praise() {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.1)
  const [seen, setSeen] = useState(false) // once arrived, a message stays
  useEffect(() => { if (on || typeof IntersectionObserver === 'undefined') setSeen(true) }, [on])
  return (
    <section className="pl-sec praise" aria-labelledby="pl-praise">
      <div className="container">
        <div className="pl-how__h"><h2 id="pl-praise" className="h2 rv">מה כתבו לנו<b>על המבצע שממנו זה התחיל.</b></h2><p>הודעות אמיתיות שקיבלנו על "סיירת עם כלביא", מבצע של סניף אחד. מהרעיון ההוא נולדה GiveMitz.</p></div>
        <div ref={ref} className={`praise__wall${seen ? ' is-in' : ''}`}>{PRAISE.map((p, i) => <div key={p.id} style={{ display: 'contents', ['--i' as string]: i }}><Bubble p={p} /></div>)}</div>
      </div>
    </section>
  )
}

export const When = ({ id, items }: { id: string; items: [string, string][] }) => (
  <section className="pl-sec when" aria-labelledby={id}>
    <div className="container">
      <div className="pl-how__h"><h2 id={id} className="h2 rv">גיוס המונים,<b>רק שאוספים מעשים טובים.</b></h2><p>כמו בקמפיין גיוס: יש יעד, יש זמן קצוב, כולם מצטרפים מקישור ורואים את המספר עולה. ומתי כדאי להרים מבצע כזה?</p></div>
      <dl className="when__list">{items.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
    </div>
  </section>
)

/** The peak of a campaign: one quiz for everybody at once, each from home, hearing the host. */
export const AllQuiz = ({ id, title, strong, text }: { id: string; title: string; strong: string; text: string }) => (
  <section className="pl-sec allq" aria-labelledby={id}>
    <div className="container">
      <div className="allq__in">
        <div>
          <h2 id={id} className="h2">{title}<b>{strong}</b></h2>
          <p>{text}</p>
          <p className="allq__home"><House aria-hidden="true" />כל אחד מהבית שלו, וכולם באותו חידון.</p>
          <ul>
            <li>מצטרפים בקוד או בקישור, מהטלפון, בלי אפליקציה.</li>
            <li>השאלה והתשובות מופיעות גם בטלפון, כך שלא צריך מסך משותף.</li>
            <li>שומעים את המנחה בזמן אמת, והטבלה זזה אחרי כל שאלה.</li>
            <li>הנקודות נכנסות לתחרות, ויכולות להפוך אותה ברגע.</li>
          </ul>
        </div>
        <QuizShow phone />
      </div>
    </div>
  </section>
)
