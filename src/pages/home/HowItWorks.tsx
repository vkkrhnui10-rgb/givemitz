import { ArrowLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import './how.css'

const three = [
  ['01', 'מספרים לנו על המבצע', 'איך קוראים למבצע? מי משתתף? אילו משימות תרצו להציע? עונים על ארבע שאלות קצרות, בוחרים פעילויות ומגדירים את המטרה. אנחנו דואגים לשאר.'],
  ['02', 'הקמפיין שלכם מוכן', 'מקבלים דף קמפיין אישי, חגיגי ומעוצב, עם המשימות, הקבוצות והיעדים שבחרתם. אפשר לערוך, להוסיף הפתעות ולראות בהדמיה איך המבצע ייראה.'],
  ['03', 'משתפים ומתחילים לעשות טוב', 'שולחים את הקישור בקבוצת הוואטסאפ, לתלמידים, לחניכים או לחברי הקהילה, והמבצע יוצא לדרך. אתם עוקבים אחרי הכול במקום אחד.'],
]

export function HowItWorks() {
  return (
    <section className="how on-ink" id="how" aria-labelledby="how-title">
      <div className="container how__intro">
        <div className="how__ihead">
          <h2 id="how-title" className="h2 rv">
            איך זה עובד?
            <b>רעיון קטן. קמפיין גדול.</b>
          </h2>
          <p className="how__ilead rv" style={{ ['--i' as string]: 1 }}>
            שלושה צעדים פשוטים. לא צריך ידע טכנולוגי, ניסיון בעיצוב או שעות של הכנות. אתם מביאים את הרעיון, ו־GiveMitz עוזרת להפוך אותו למבצע שאנשים רוצים לקחת בו חלק.
          </p>
        </div>
        <ol className="how__three">
          {three.map(([n, t, d], i) => (
            <li key={n} className="h3c rv" style={{ ['--i' as string]: i }}>
              <span className="h3c__n num">{n}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
        <div className="how__cta rv">
          <Button href={brand.startHref} size="lg" icon={<ArrowLeft />}>
            קדימה, בואו ניצור קמפיין
          </Button>
        </div>
      </div>
      <svg className="how__arc" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 120H1440V0C1080 100 360 100 0 0Z" fill="var(--paper)" />
      </svg>
    </section>
  )
}
