import { ChevronLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import arielImg from '../../assets/img/ariel.jpg'
import arielSmall from '../../assets/img/ariel-680.webp' // finish 4: a card on a phone is ~340 CSS px wide
import './showcase.css'

const samples = [
  { org: 'בית ספר נועם, רעננה', title: 'חודש של חסד', big: '1,480', color: 'var(--sun)', a: '1,480', al: 'מעשי חסד', b: '12', bl: 'כיתות משתתפות' },
  { org: 'קהילת נווה צדק', title: 'מבצע לימוד לעילוי נשמת', big: '96%', color: 'var(--coral)', a: '640', al: 'שעות לימוד', b: '85', bl: 'משתתפים' },
] as const

export function Showcase() {
  return (
    <section className="show" id="examples" aria-labelledby="show-title">
      <div className="container">
        <div className="show__head">
          <h2 id="show-title" className="h2 rv">
            קמפיינים שרצו
            <b>
              ב־<span className="hl" dir="ltr">GiveMitz</span>
            </b>
          </h2>
          <p className="show__lead rv" style={{ ['--i' as string]: 1 }}>
            הקמפיין הראשון שלנו, ועוד שני קמפיינים לדוגמה.
          </p>
        </div>

        <div className="show__grid">
          <a href="#examples" className="scard rv" style={{ ['--i' as string]: 0 }}>
            <div className="scard__cover scard__cover--photo">
              <img src={arielImg} srcSet={`${arielSmall} 680w, ${arielImg} 1120w`} sizes="(max-width: 640px) 80vw, 560px" alt="חניכי סניף אריאל קריית מלאכי בתמונה קבוצתית" loading="lazy" decoding="async" />
            </div>
            <div className="scard__body">
              <span className="scard__badge scard__badge--real">הסתיים בהצלחה</span>
              <h3>סניף אריאל קריית מלאכי</h3>
              <div className="scard__facts scard__facts--big">
                <p><b data-count="21300">21,300</b><span>פרקי תהילים</span></p>
                <p><b data-count="311">311</b><span>מעשים טובים</span></p>
                <p className="scard__facts-wide"><b>עשרות</b><span>שעות של לימוד תורה</span></p>
              </div>
              <ul className="scard__tags">
                <li>חידות</li>
                <li>משימות</li>
                <li>הגרלה יומית על מגש פיצה</li>
              </ul>
              <span className="scard__cta">לדף הקמפיין<ChevronLeft aria-hidden="true" /></span>
            </div>
          </a>
          {samples.map((c, i) => (
            <a key={c.org} href="#examples" className="scard rv" style={{ ['--i' as string]: i + 1, ['--c' as string]: c.color }}>
              <div className="scard__cover">
                <span className="scard__kicker">קמפיין לדוגמה</span>
                <p className="scard__big">{c.big}</p>
                <p className="scard__org">{c.org}</p>
              </div>
              <div className="scard__body">
                <h3>{c.title}</h3>
                <div className="scard__facts">
                  <p><b>{c.a}</b> {c.al}</p>
                  <p><b>{c.b}</b> {c.bl}</p>
                </div>
                <span className="scard__cta">לדף הקמפיין<ChevronLeft aria-hidden="true" /></span>
              </div>
            </a>
          ))}
        </div>
        <div className="show__more rv">
          <p>רוצים להיות כאן?</p>
          <Button href={brand.startHref} size="lg">פתחו את הקמפיין שלכם בחינם</Button>
          <small>ללא כרטיס אשראי · עד 10 משתתפים</small>
        </div>
      </div>
    </section>
  )
}
