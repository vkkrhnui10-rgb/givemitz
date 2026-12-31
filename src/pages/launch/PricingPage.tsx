import { pageTitle } from '../../content/pages'
import { Check, CreditCard, Lock, Plus, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { PLANS, hoursLabel } from '../../config/plans'
import { planPriceLabel, usePublicPrices } from '../../features/commerce/usePublicPrices'
import { brand } from '../../config/brand'
import { LIVE } from '../../config/live'
import { Pricing } from '../home/Pricing'
import { LaunchShell } from './LaunchShell'


/** Everything every plan includes: the plans differ only in how many people and for how long. */
const included = ['כל סוגי המשימות, וגם משימות משלכם', 'דף קמפיין מעוצב עם קישור ו־QR', 'קבוצות, תחרות ויעד משותף', 'אישור דיווחים לפני שהנקודות נספרות', 'מסך גדול לאירוע', 'מנהלים שותפים ומדריך לכל קבוצה', 'ייצוא משתתפים לאקסל', 'הסתרת שמות או הצגת ראשי תיבות']

/** The card payment opens only when the clearing company is connected; until then the page does not promise it. */
const PAY = !LIVE || !!LIVE.accepted?.billing
const steps = [
  { i: Sparkles, t: 'מתחילים בחינם', d: 'פותחים קמפיין, בונים משימות וקבוצות, ומנסים עם עד 10 משתתפים ל־72 שעות.' },
  { i: CreditCard, t: 'בוחרים מסלול כשגדלים', d: PAY ? 'מהדשבורד בוחרים מסלול ועוברים לעמוד התשלום המאובטח של חברת הסליקה.' : 'כותבים לנו בוואטסאפ איזה מסלול מתאים, ואנחנו פותחים לכם אותו.' },
  { i: RefreshCw, t: 'מפעילים כשמוכנים', d: 'אחרי התשלום מפעילים מתי שרוצים, בלי תאריך אחרון. ימי הפעילות נספרים מההפעלה, והקישור והנתונים נשארים.' },
]

const faqsFor = (upgradeIls: number): [string, string][] => [
  ['זה מנוי?', 'לא. כל תשלום הוא לקמפיין אחד ולתקופה אחת. אין חיוב חודשי ואין חידוש אוטומטי.'],
  ['מתי מתחילה התקופה?', 'כשמפעילים את הקמפיין. אחרי התשלום אפשר להפעיל אותו מתי שרוצים, בלי תאריך אחרון, כך שאפשר לקנות מראש, גם כמה שבועות לפני האירוע. 30 ימי הפעילות נספרים מרגע ההפעלה.'],
  ['מה קורה כשמגיעים למגבלת המשתתפים?', 'מי שכבר הצטרף ממשיך כרגיל. משתתפים חדשים יוכלו להצטרף אחרי שדרוג למסלול גדול יותר.'],
  ['אפשר לשדרג באמצע?', `כן. ממסלול רגיל למורחב משלמים רק את ההפרש (₪${upgradeIls}), ותאריך הסיום לא משתנה.`],
  ['ומה אם רוצים עוד זמן?', 'רוכשים תקופה נוספת. אם התקופה עוד פעילה, 30 הימים החדשים מתווספים לסוף שלה ולא הולכים לאיבוד.'],
  ['איך משלמים?', PAY ? 'בכרטיס אשראי, בעמוד המאובטח של חברת הסליקה Grow. אנחנו לא רואים ולא שומרים את פרטי הכרטיס.' : 'התשלום בכרטיס אשראי באתר עוד לא נפתח. בינתיים כותבים לנו בוואטסאפ, מסדרים את התשלום ביחד, והחבילה נפתחת לקמפיין שלכם.'],
  ['ואם יש לנו יותר מ־350 משתתפים?', 'אין בעיה. במסלול הארגוני קובעים איתנו מחיר לפי מספר המשתתפים. כתבו לנו כמה אתם, ונחזור עם הצעה.'],
  ['המחיר כולל מע"מ? מקבלים חשבונית?', 'המחיר שאתם רואים הוא המחיר הסופי. העסק הוא עוסק פטור, ולכן אין תוספת מע"מ, ומקבלים קבלה ולא חשבונית מס.'],
  ['אנחנו בית ספר, עירייה או עמותה. אפשר לשלם בהעברה?', 'כן, בתיאום מראש. כתבו לנו בוואטסאפ את שם המוסד ואת החבילה, ונשלח הצעת מחיר ופרטים להעברה. אחרי שהתשלום מתקבל נפתח לכם את החבילה ונשלח קבלה.'],
  ['אפשר לבטל ולקבל החזר?', 'אחרי הרכישה אין החזר כספי, מלבד ביטול שחוק הגנת הצרכן מאפשר ותקלה שלנו. הפירוט בתנאי השימוש. כדאי להתחיל בחינם, לראות שזה מתאים לכם, ורק אז לרכוש.'],
  ['יש מחיר לרשת או לתנועה ארצית?', 'כן. במסלול הארגוני בונים יחד חבילה לכמה קמפיינים ולמספר משתתפים גדול. דברו איתנו.'],
]

export function PricingPage() {
  const prices = usePublicPrices()
  const upgradeIls = prices.upgrade / 100
  const faqs = faqsFor(upgradeIls)
  return (
    <LaunchShell title={pageTitle('pricing')}>
      {/* The page's own h1 (the Pricing section is shared with the home page, where it is an h2 under the hero h1). */}
      <h1 className="sr-only">מסלולים ומחירים ב־{brand.name}</h1>
      <Pricing />

      <section className="brsec" aria-labelledby="lp-inc">
        <div className="container lpinc">
          <div>
            <h2 id="lp-inc" className="h2 rv">כל היכולות<b>בכל המסלולים.</b></h2>
            <p className="lead rv" style={{ ['--i' as string]: 1 }}>ההבדל בין המסלולים הוא רק כמה אנשים משתתפים ולכמה זמן. אף כלי לא נעול מאחורי מחיר.</p>
          </div>
          <ul className="lpinc__list rv" style={{ ['--i' as string]: 1 }}>
            {included.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}
          </ul>
        </div>
      </section>

      <section className="brsec" aria-labelledby="lp-tbl">
        <div className="container">
          <h2 id="lp-tbl" className="h2 rv">המסלולים<b>זה לצד זה.</b></h2>
          <div className="lptbl rv" style={{ ['--i' as string]: 1 }} role="region" aria-label="השוואת מסלולים" tabIndex={0}>
            <table>
              <thead><tr><th scope="col"><span className="sr-only">מסלול</span></th>{PLANS.map((p) => <th key={p.id} scope="col" className={p.id === 'regular' ? 'is-hot' : undefined}>{p.name}</th>)}</tr></thead>
              <tbody>
                <tr><th scope="row">מחיר לקמפיין</th>{PLANS.map((p) => <td key={p.id} className="num">{planPriceLabel(prices, p.id)}</td>)}</tr>
                <tr><th scope="row">משתתפים</th>{PLANS.map((p) => <td key={p.id}>{p.participants ? <>עד <span className="num">{p.participants}</span></> : 'לפי צורך'}</td>)}</tr>
                <tr><th scope="row">משך</th>{PLANS.map((p) => <td key={p.id}>{hoursLabel(p.hours)}</td>)}</tr>
                <tr><th scope="row">חידוש אוטומטי</th>{PLANS.map((p) => <td key={p.id}>אין</td>)}</tr>
                <tr><th scope="row">שדרוג באמצע</th>{PLANS.map((p) => <td key={p.id}>{p.id === 'free' ? 'לכל מסלול' : p.id === 'regular' ? <>למורחבת, <span className="num">₪{upgradeIls}</span></> : p.id === 'extended' ? '—' : 'בהתאמה'}</td>)}</tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="brsec" aria-labelledby="lp-how">
        <div className="container">
          <h2 id="lp-how" className="h2 rv">איך זה עובד<b>כשמשלמים.</b></h2>
          <ol className="brsteps">
            {steps.map((s, i) => (
              <li key={s.t} className="brsteps__s rv" style={{ ['--i' as string]: i }}>
                <s.i className="lpstep__ic" aria-hidden="true" />
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </li>
            ))}
          </ol>
          {PAY && <p className="lpsafe rv"><Lock aria-hidden="true" /> התשלום מתבצע אצל חברת הסליקה. פרטי האשראי לא עוברים דרכנו.</p>}
        </div>
      </section>

      <section className="faq" id="faq" aria-labelledby="faq-title">
        <div className="container faq__grid">
          <div className="faq__side"><h2 id="faq-title" className="h2 rv">שאלות<b>על תשלום.</b></h2></div>
          <div className="faq__list rv" style={{ ['--i' as string]: 1 }}>
            {faqs.map(([q, a], i) => (
              <details key={q} className="faq__item" open={i === 0}>
                <summary><span>{q}</span><span className="faq__pm" aria-hidden="true"><Plus /></span></summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="brfinal">
        <div className="container">
          <div className="brfinal__band rv">
            <div>
              <h2 className="brfinal__t">נסו קודם. תחליטו אחר כך.</h2>
              <p>פותחים קמפיין בחינם, רואים איך האנשים שלכם מגיבים, ומשדרגים רק כשצריך יותר מקום.</p>
            </div>
            <div className="brfinal__act">
              <Button href={brand.startHref} variant="dark" size="lg">פתחו קמפיין בחינם</Button>
              <a className="brfinal__wa" href={brand.waHref} target="_blank" rel="noopener noreferrer">צריכים מסלול ארגוני? דברו איתנו בוואטסאפ</a>
            </div>
          </div>
        </div>
      </section>
    </LaunchShell>
  )
}
