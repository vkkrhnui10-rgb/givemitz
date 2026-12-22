import photo from '../../assets/img/ariel-photo.jpg'
import photoSmall from '../../assets/img/ariel-photo-560.webp' // finish 4: the cover is 120px tall
import './aud.css'

const who = [
  ['תנועות נוער', 'מבצעי מצוות, תהילים, חסד ותחרויות בין שבטים, גם כשכל חניך בבית.'],
  ['בתי ספר ומוסדות חינוך', 'מבצעי לימוד, אתגרים בין כיתות ופעילויות שמחברות סביב מטרה.'],
  ['ישיבות ומוסדות תורה', 'הספקים אישיים וקבוצתיים, חזרות, לימוד משותף ויעדי התמדה.'],
  ['עמותות וארגוני חסד', 'מגייסים מתנדבים, מציבים יעדי עשייה ומתעדים שעות התנדבות.'],
  ['קהילות, יישובים ורשויות', 'שכונות, משפחות ומוסדות ביוזמות משותפות של חסד ועזרה הדדית.'],
]

export function Audiences() {
  return (
    <section className="aud on-ink" id="audiences" aria-labelledby="aud-title">
      <svg className="aud__arc aud__arc--top" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0H1440V120C1080 20 360 20 0 120Z" fill="var(--white)" />
      </svg>

      <div className="container aud__grid">
        <div className="aud__copy">
          <span className="aud__mark" aria-hidden="true">g</span>
          <h2 id="aud-title" className="h2 rv">
            למי GiveMitz
            <b>מתאימה?</b>
          </h2>
          <p className="aud__lead rv" style={{ ['--i' as string]: 1 }}>
            <strong>כל קהילה יכולה לעשות משהו גדול.</strong> מבצעים לתנועות נוער, לבתי ספר, לישיבות, לעמותות וליישובים, בלי ידע טכנולוגי ובלי שעות של הכנות.
          </p>
        </div>

        <div className="aud__phone rv" data-drift="0.06" aria-hidden="true">
          <div className="ph__notch" />
          <div className="ph__cover"><img src={photo} srcSet={`${photoSmall} 560w, ${photo} 1000w`} sizes="(max-width: 640px) 100vw, 400px" alt="" loading="lazy" decoding="async" /><span>סניף אריאל קריית מלאכי</span></div>
          <div className="ph__body">
            <p className="ph__big">21,300<small> פרקי תהילים</small></p>
            <div className="ph__bar"><i /></div>
            <ul className="ph__tasks">
              <li><b>א</b>קריאת פרק תהילים<em>+1</em></li>
              <li><b>ב</b>שיעור קצר בפרשה<em>+1</em></li>
              <li><b>ג</b>מעשה טוב לחבר<em>+1</em></li>
            </ul>
            <span className="ph__btn">דיווח על משימה</span>
          </div>
        </div>

        <ul className="aud__list">
          {who.map(([t, d], i) => (
            <li key={t} className="aud__item rv" style={{ ['--i' as string]: i }}>
              <span>
                <b>{t}</b>
                <small>{d}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="container aud__foot">
        <p className="aud__fl" />
        <p className="aud__ft">
          ויש לכם רעיון אחר? <b>GiveMitz נבנית כדי להתאים את הקמפיין לרעיון שלכם, ולא להפך.</b>
        </p>
        <p className="aud__fl" />
      </div>
      <svg className="aud__arc aud__arc--bot" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 120H1440V0C1080 100 360 100 0 0Z" fill="var(--paper)" />
      </svg>
    </section>
  )
}
