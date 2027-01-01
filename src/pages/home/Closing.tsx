import { ArrowLeft, Plus } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Logo } from '../../components/ui/Logo'
import { brand } from '../../config/brand'
import { business } from '../../config/business'
import './closing.css'

const faqs = [
  ['צריך לדעת לבנות אתרים?', 'ממש לא. GiveMitz מיועדת גם למי שמעולם לא בנה אתר. עונים על כמה שאלות ומקבלים דף קמפיין שאפשר להתאים בקלות.'],
  ['המשתתפים צריכים להירשם?', 'לא כדי לצפות בקמפיין. כשמשתתף שולח דיווח, הוא יכול לבחור פרופיל קיים או ליצור פרופיל חדש בתהליך קצר.'],
  ['אפשר ליצור קמפיין בלי קבוצות ותחרות?', 'בוודאי. אפשר ליצור קמפיין שבו כולם מתקדמים יחד למטרה משותפת, בלי דירוגים או ניקוד תחרותי.'],
  ['אפשר להשתמש במשימות משלנו?', 'כן. תוכלו ליצור משימות המתאימות לקמפיין שלכם, להגדיר איך מדווחים עליהן ואילו הישגים הן מעניקות.'],
  ['אפשר לנהל את הקמפיין מהטלפון?', 'כן. המערכת מתוכננת כך שתוכלו לעקוב אחרי הפעילות, לאשר דיווחים ולנהל את הקמפיין גם מהנייד.'],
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
            <p className="final__who">
              אתם מביאים את האנשים ואת המטרה.
              <br />
              <b>GiveMitz עוזרת לכם להפוך אותם לתנועה של עשייה.</b>
            </p>
            <Button href={brand.startHref} variant="dark" size="lg" icon={<ArrowLeft />}>
              בואו נעשה טוב!
            </Button>
            <a href={brand.startHref} className="final__link">
              פתחו קמפיין בחינם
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
              <a href="#/features">כל היכולות</a>
              <a href="#/pricing">מסלולים ומחירים</a>
            </div>
            <div>
              <p className="ftr__h">עזרה</p>
              <a href="#faq">שאלות נפוצות</a>
              <a href={brand.waHref} target="_blank" rel="noopener noreferrer">יצירת קשר בוואטסאפ</a>
            </div>
            <div>
              <p className="ftr__h">משפטי</p>
              <a href="#/terms">תנאי שימוש</a>
              <a href="#/terms/cancel">ביטול עסקה</a>
              <a href="#/privacy">פרטיות</a>
              <a href="#/accessibility">הצהרת נגישות</a>
            </div>
          </nav>
          <div className="ftr__brand">
            <Logo />
            <p className="ftr__tag">{brand.name} — {brand.tagline}</p>
            <p>פלטפורמה לקמפיינים של מצוות, לימוד, התנדבות ועשייה קהילתית.</p>
            <p className="ftr__who">מפעיל: {business.owner}, {business.kind}<br /><a href={brand.waHref}>וואטסאפ</a> · <a href={business.phoneHref} dir="ltr">{business.phone}</a></p>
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
