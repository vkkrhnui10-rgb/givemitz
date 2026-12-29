import { ArrowLeft, Plus } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Logo } from '../../components/ui/Logo'
import { brand } from '../../config/brand'
import './closing.css'
import p1 from '../../assets/img/people/p1.jpg'
import p2 from '../../assets/img/people/p2.jpg'
import p3 from '../../assets/img/people/p3.jpg'
import p4 from '../../assets/img/people/p4.jpg'

// placeholder portraits: replace with real, consenting participants before launch
const peoplePhotos = [p1, p2, p3, p4]

const faqs = [
  ['צריך לדעת לבנות אתרים?', 'ממש לא. GiveMitz מיועדת גם למי שמעולם לא בנה אתר. עונים על כמה שאלות ומקבלים דף קמפיין שאפשר להתאים בקלות.'],
  ['המשתתפים צריכים להירשם?', 'לא כדי לצפות בקמפיין. כשמשתתף שולח דיווח, הוא יכול לבחור פרופיל קיים או ליצור פרופיל חדש בתהליך קצר.'],
  ['אפשר ליצור מבצע בלי קבוצות ותחרות?', 'בוודאי. אפשר ליצור קמפיין שבו כולם מתקדמים יחד למטרה משותפת, בלי דירוגים או ניקוד תחרותי.'],
  ['אפשר להשתמש במשימות משלנו?', 'כן. תוכלו ליצור משימות המתאימות למבצע שלכם, להגדיר כיצד מדווחים עליהן ואילו הישגים הן מעניקות.'],
  ['אפשר לנהל את הקמפיין מהטלפון?', 'כן. המערכת מתוכננת כך שתוכלו לעקוב אחרי הפעילות, לאשר דיווחים ולנהל את המבצע גם מהנייד.'],
  ['חייבים לרכוש מנוי?', 'לא. מתחילים בחינם, עד 10 משתתפים ל-72 שעות. כשצריך יותר, משלמים פעם אחת על הקמפיין הזה בלבד, בלי מנוי ובלי חידוש אוטומטי.'],
]

export function Faq() {
  return (
    <section className="faq" id="faq" aria-labelledby="faq-title">
      <div className="container faq__grid">
        <div className="faq__side">
          <h2 id="faq-title" className="h2 rv" style={{ ['--i' as string]: 1 }}>
            שאלות
            <b>נפוצות.</b>
          </h2>
        </div>
        <div className="faq__list rv" style={{ ['--i' as string]: 1 }}>
          {faqs.map(([q, a], i) => (
            <details key={q} className="faq__item" open={i === 0}>
              <summary>
                <span>{q}</span>
                <span className="faq__pm" aria-hidden="true"><Plus /></span>
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

export function FinalCta() {
  return (
    <section className="final" aria-labelledby="final-title">
      <svg className="final__arc" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0H1440V90C1080 0 360 0 0 90Z" fill="var(--ink)" />
      </svg>
      <div className="container">
        <div className="final__card rv">
          <span className="final__mark" data-drift="0.1" aria-hidden="true">g</span>
          <div className="final__text">
            <h2 id="final-title" className="final__title">
              כמה טוב אפשר לעשות
              <b>כשכולם עושים יחד?</b>
            </h2>
            <p>
              <strong>לפעמים כל מה שצריך כדי להתחיל משהו גדול</strong> הוא רעיון טוב, כמה אנשים וקישור אחד.
            </p>
          </div>
          <div className="final__act">
            <div className="final__people" aria-hidden="true">
              {peoplePhotos.map((src, i) => (
                <i key={i}><img src={src} alt="" loading="lazy" decoding="async" /></i>
              ))}
            </div>
            <p className="final__who">
              אתם מביאים את האנשים ואת המטרה.
              <br />
              <b>GiveMitz עוזרת לכם להפוך אותם לתנועה של עשייה.</b>
            </p>
            <Button href={brand.startHref} variant="dark" size="lg" icon={<ArrowLeft />}>
              בואו נעשה טוב!
            </Button>
            <a href={brand.startHref} className="final__link">
              פתחו קמפיין משלכם
            </a>
            <p className="final__fine">{brand.tagline}</p>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Footer() {
  return (
    <footer className="ftr">
      <span className="ftr__mark" aria-hidden="true">g</span>
      <div className="container">
        <div className="ftr__top">
          <nav className="ftr__cols" aria-label="ניווט תחתון">
            <div>
              <p className="ftr__h">המוצר</p>
              <a href="#how">איך זה עובד</a>
              <a href="#examples">דוגמאות לקמפיינים</a>
              <a href="#/branches">לסניפי תנועות נוער</a>
              <a href="#/schools">לבתי ספר</a>
              <a href="#/for/municipalities">לעיריות ולמועצות</a>
              <a href="#/for/good-deeds-day">ליום המעשים הטובים</a>
              <a href="#/pricing">מסלולים ומחירים</a>
            </div>
            <div>
              <p className="ftr__h">עזרה</p>
              <a href="#faq">שאלות נפוצות</a>
              <a href="#contact">יצירת קשר</a>
            </div>
            <div>
              <p className="ftr__h">משפטי</p>
              <a href="#/terms">תנאי שימוש</a>
              <a href="#/privacy">פרטיות</a>
              <a href="#/accessibility">הצהרת נגישות</a>
            </div>
          </nav>
          <div className="ftr__brand">
            <Logo />
            <p className="ftr__tag">{brand.name} — {brand.tagline}</p>
            <p>פלטפורמה לקמפיינים של מצוות, לימוד, התנדבות ועשייה קהילתית.</p>
          </div>
        </div>
        <div className="ftr__bottom">
          <span>© {new Date().getFullYear()} {brand.name}</span>
          <span className="ftr__legal">
            <a href="#/privacy">מדיניות פרטיות</a>
            <a href="#/terms">תנאי שימוש</a>
            <a href="#/accessibility">הצהרת נגישות</a>
          </span>
        </div>
      </div>
    </footer>
  )
}
