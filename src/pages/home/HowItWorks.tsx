import { ArrowLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import step1 from '../../assets/img/real/step-1.webp'
import step2 from '../../assets/img/real/step-2.webp'
import step3 from '../../assets/img/real/step-3.webp'
import './how.css'

const three = [
  [step1, 'מספרים לנו על המבצע', 'איך קוראים למבצע? מי משתתף? אילו משימות תרצו להציע? עונים על חמש שאלות קצרות, בוחרים פעילויות ומגדירים את המטרה. אנחנו דואגים לשאר.'],
  [step2, 'שולחים קישור, והם מדווחים', 'המשתתפים נכנסים מהוואטסאפ, רואים את המשימות ולוחצים "עשיתי!". בלי אפליקציה, בלי מייל ובלי סיסמה.'],
  [step3, 'מאשרים, וכולם רואים את ההתקדמות', 'כל אישור מוסיף נקודות לקבוצה ומקרב את כולם ליעד. הטבלה והמסך הגדול מתעדכנים לבד, ואתם מנהלים הכול ממקום אחד.'],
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
          {three.map(([img, t, d], i) => (
            <li key={t} className="h3c rv" style={{ ['--i' as string]: i }}>
              <div className="h3c__p"><img src={img} alt="" width={560} height={933} loading="lazy" decoding="async" /></div>
              <span className="h3c__n num">{String(i + 1).padStart(2, '0')}</span>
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
