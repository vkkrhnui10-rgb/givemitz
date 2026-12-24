import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import arielImg from '../../assets/img/ariel.jpg'
import arielSmall from '../../assets/img/ariel-680.webp' // finish 4: a card on a phone is ~340 CSS px wide
import './showcase.css'

// part 12: only the real first campaign. The two invented "sample" campaigns (made-up school, community and figures) were
// removed: the marketing pages show no customers or numbers that do not exist.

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
            הקמפיין הראשון שלנו.
          </p>
        </div>

        <div className="show__grid show__grid--one">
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
