/** Two sections the audience pages share: what people wrote about the campaign it all started from, and when to run one. */
import { House } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useOnScreen } from './shared'
import { PRAISE } from '../../content/praise'
import { Bubble } from './Chat'
import { Tiles } from './Tiles'
import { QuizShow } from '../../components/quiz/QuizShow'
import photo from '../../assets/img/ariel-photo.webp'
import './chat.css'

/** The proof, in one picture and one number: the branch it all started from. */
export const Story = ({ id, a, b, children }: { id: string; a: string; b: string; children: ReactNode }) => (
  <section className="br-story" aria-labelledby={id}>
    <img src={photo} width={1000} height={444} alt="חניכי סניף אריאל קריית מלאכי בחולצות כחולות, מרימים ידיים במגרש הכדורסל" loading="lazy" decoding="async" />
    <div className="container">
      <p className="br-story__n"><b className="num">21,300</b><span>פרקי תהילים. שישה שבטים. כארבעה ימים.</span></p>
      <div><h2 id={id} className="h2 rv">{a}<b>{b}</b></h2><p className="is-t">{children}</p></div>
    </div>
  </section>
)

/** Three of the real messages: enough to believe, short enough to read. */
const SAID = PRAISE.filter((p) => ['p1', 'p3', 'p4'].includes(p.id))
export function Praise() {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.1)
  const [seen, setSeen] = useState(false) // once arrived, a message stays
  useEffect(() => { if (on || typeof IntersectionObserver === 'undefined') setSeen(true) }, [on])
  return (
    <section className="pl-sec praise" aria-labelledby="pl-praise">
      <div className="container">
        <div className="pl-how__h"><h2 id="pl-praise" className="h2 rv">מה כתבו לנו<b>אחרי הקמפיין הראשון.</b></h2><p>הודעות אמיתיות שקיבלנו על "סיירת עם כלביא", קמפיין של סניף אחד. מהרעיון ההוא נולדה GiveMitz.</p></div>
        <div ref={ref} className={`praise__wall${seen ? ' is-in' : ''}`}>{SAID.map((p, i) => <div key={p.id} style={{ display: 'contents', ['--i' as string]: i }}><Bubble p={p} /></div>)}</div>
      </div>
    </section>
  )
}

export const When = ({ id, items }: { id: string; items: [string, string][] }) => (
  <section className="pl-white when" aria-labelledby={id}>
    <div className="container">
      <div className="pl-how__h"><h2 id={id} className="h2 rv">מתי זה הזמן<b>לפתוח קמפיין?</b></h2><p>זה כמו גיוס המונים, רק שאוספים מעשים טובים: יש יעד, יש זמן קצוב, וכולם מצטרפים מקישור.</p></div>
      <Tiles items={items} />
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
