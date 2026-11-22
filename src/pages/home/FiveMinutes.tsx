import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import './five.css'

const steps = ['שם, יעד ולוגו', 'קבוצות ומשימות', 'קישור אחד, ויוצאים לדרך']

export function FiveMinutes() {
  return (
    <section className="five" aria-labelledby="five-title">
      <div className="container">
        <div className="five__card rv">
          <div className="five__timer" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <circle className="five__track" cx="60" cy="60" r="52" />
              <circle className="five__arc" cx="60" cy="60" r="52" pathLength="100" />
              {Array.from({ length: 5 }).map((_, i) => (
                <line key={i} className="five__tick" x1="60" y1="2" x2="60" y2="10" transform={`rotate(${i * 72} 60 60)`} />
              ))}
            </svg>
            <span className="five__num">
              5<small>דק׳</small>
            </span>
          </div>

          <div className="five__body">
            <h2 id="five-title">קמפיין מוכן ב־5 דקות. מדויק.</h2>
            <p>מקלידים שם ויעד, בוחרים קבוצות ומשימות, ומקבלים דף קמפיין מעוצב עם מונה חי, דירוג וקישור להפצה. מרגע זה אפשר להזמין משתתפים.</p>
            <ol className="five__steps">
              {steps.map((s, i) => (
                <li key={s}>
                  <span className="five__n">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          </div>

          <Button href={brand.startHref} size="sm" className="five__cta">
            התחילו עכשיו
          </Button>
        </div>
      </div>
    </section>
  )
}
