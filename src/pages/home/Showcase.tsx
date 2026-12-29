import { ArrowLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import arielImg from '../../assets/img/ariel.jpg'
import arielSmall from '../../assets/img/ariel-680.webp' // finish 4: a card on a phone is ~340 CSS px wide
import schoolImg from '../../assets/img/real/sample-school.webp'
import dayImg from '../../assets/img/real/sample-day.webp'
import './showcase.css'

// part 12: the marketing pages show no customers or numbers that do not exist. The first card is the real campaign; the
// other two are marked as samples, carry no results, and open the page with the real screens behind them.
const SAMPLES = [
  { href: '#/schools', img: schoolImg, t: 'מבצע של בית ספר', d: 'כל כיתה היא קבוצה, המחנכת מאשרת, והמסך במסדרון מתעדכן לבד.', tags: ['תחרות כיתות', 'קופסאות הפתעה', 'חידון חי'] },
  { href: '#/for/good-deeds-day', img: dayImg, t: 'יום המעשים הטובים', d: 'יום אחד, מספר אחד שכולם מקדמים יחד, בצבעים של היום.', tags: ['יעד משותף', 'משימות מוכנות', 'מסך גדול'] },
]

export function Showcase() {
  return (
    <section className="show" id="examples" aria-labelledby="show-title">
      <div className="container">
        <div className="show__head">
          <h2 id="show-title" className="h2 rv">
            ככה זה נראה
            <b>
              ב־<span className="hl" dir="ltr">GiveMitz</span>
            </b>
          </h2>
          <p className="show__lead rv" style={{ ['--i' as string]: 1 }}>
            הקמפיין הראשון שלנו, ושני קמפיינים לדוגמה.
          </p>
        </div>

        <div className="show__grid">
          <article className="scard scard--static rv" style={{ ['--i' as string]: 0 }}>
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
            </div>
          </article>
          {SAMPLES.map((x, i) => (
            <a key={x.href} className="scard rv" href={x.href} style={{ ['--i' as string]: i + 1 }}>
              <div className="scard__cover scard__cover--photo"><img src={x.img} alt="" width={720} height={450} loading="lazy" decoding="async" /></div>
              <div className="scard__body">
                <span className="scard__badge">קמפיין לדוגמה</span>
                <h3>{x.t}</h3>
                <p className="scard__stat">{x.d}</p>
                <ul className="scard__tags">{x.tags.map((t) => <li key={t}>{t}</li>)}</ul>
                <span className="scard__cta">לראות איך זה נראה <ArrowLeft aria-hidden="true" /></span>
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
