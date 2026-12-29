/**
 * For schools: the building itself. Every window is a class; a class that did good lights up, and the whole school is one goal.
 * The visitor writes the name of the school on the sign, and the button opens the wizard with the name filled in.
 */
import { useEffect, useState } from 'react'
import { Check, MonitorPlay } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { seedWizard } from '../../lib/seedWizard'
import { Faq, PlacesNav, still, useOnScreen, waTo } from '../places/shared'
import { LaunchShell } from './LaunchShell'
import './school.css'

const GOAL = 2000
const GRADES = ['ו׳', 'ה׳', 'ד׳', 'ג׳', 'ב׳', 'א׳']
/** 18 classes on three floors, two grades a floor. Example numbers that add up to the goal. */
const BASE = [96, 126, 104, 118, 88, 134, 111, 121, 101, 109, 113, 92, 130, 99, 123, 107, 115]
const CLASSES = [...BASE, GOAL - BASE.reduce((a, b) => a + b, 0)].map((n, i) => ({ n, name: `${GRADES[Math.floor(i / 3)]}${(i % 3) + 1}` }))
const ORDER = [7, 2, 15, 10, 4, 13, 0]
const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n)

/** The campaign week, written the way a school writes a week. */
const HOURS = ['לפני הצלצול', 'שיעור מחנכת', 'הפסקה גדולה', 'בבית']
const WEEK: { d: string; h: [string, string, string, string]; hot: number }[] = [
  { d: 'ראשון', h: ['פתיחה במסדר, היעד עולה על המסך', 'כל כיתה סורקת את ה־QR שלה', 'הטבלה מתעדכנת במסדרון', 'מעשה טוב ראשון'], hot: 0 },
  { d: 'שני', h: ['משימת היום על הלוח', 'חידה אחת, תשובה אחת לכיתה', 'מסך גדול', 'עוזרים בבית ומדווחים'], hot: 1 },
  { d: 'שלישי', h: ['משימת היום על הלוח', 'המחנכת מאשרת דיווחים', 'שעת כפל: כל מעשה שווה פי 2', 'דקות קריאה'], hot: 2 },
  { d: 'רביעי', h: ['עדכון ליעד בכריזה', 'משימה של כל הכיתה יחד', 'מסך גדול', 'חידון חי, כל אחד מהבית'], hot: 3 },
  { d: 'חמישי', h: ['היום האחרון, כולם נכנסים', 'משלימים דיווחים', 'ספירה לאחור על המסך', 'מודעת סיכום להורים'], hot: 2 },
  { d: 'שישי', h: ['טקס סיום ותעודות', 'מילה טובה לכל תלמיד', '', ''], hot: 0 },
]

const asks: [string, string][] = [
  ['אילו פרטים אתם אוספים על התלמידים?', 'שם תצוגה וכיתה. בלי מייל, בלי טלפון ובלי סיסמה. בדף הציבורי אפשר להציג ראשי תיבות או להסתיר שמות לגמרי.'],
  ['ואם תלמיד ידווח על משהו שלא קרה?', 'בכל משימה אתם בוחרים: נספרת מיד, או מחכה לאישור המחנכת. דיווח שלא מתאים פשוט לא מאשרים.'],
  ['כמה עבודה זה למורות?', 'מחנכת רואה רק את הכיתה שלה, ומאשרת כמה דיווחים בבת אחת. את הניקוד והטבלאות המערכת עושה לבד.'],
]

const year: [string, string][] = [
  ['ספטמבר', 'פותחים שנה עם מילה טובה'], ['אוקטובר', 'אחרי החגים, חוזרים ביחד'], ['נובמבר', 'חודש הקריאה'], ['דצמבר', 'מוסיפים אור בחנוכה'], ['ינואר', 'שבוע חסד ונתינה'],
  ['פברואר', 'שומרים על הסביבה בט״ו בשבט'], ['מרץ', 'משמחים אחרים בפורים'], ['אפריל', 'יום המעשים הטובים'], ['מאי', 'תודה למי שמשרתים'], ['יוני', 'מסכמים שנה ומוקירים'],
]

const inside = ['טבלת כיתות שמתעדכנת לבד', 'חידון חי מכל טלפון', 'מסך גדול לאולם ולמסדרון', 'קישור ו־QR לכל כיתה', 'מבצע תהילים וספירת ספרים', 'דקות לימוד וקריאה', 'משימות עם תמונה', 'תעודת השתתפות לכל תלמיד', 'מודעות והודעות מוכנות', 'רשימת משתתפים לאקסל', 'כמה תלמידים על מכשיר אחד', 'השתתפות במבצע של כל העיר']

const faqs: [string, string][] = [
  ['צריך אישור הורים?', 'זה תלוי בנהלים של בית הספר. מהתלמידים מבקשים כמה שפחות: שם תצוגה וכיתה. מומלץ לעדכן את ההורים לפני שהמבצע יוצא לדרך.'],
  ['אפשר בלי תחרות בין כיתות?', 'כן. אפשר להציב יעד אחד לכל בית הספר, שכולם מתקדמים אליו יחד בלי דירוג.'],
  ['ומה עם תלמידים בלי טלפון?', 'אפשר לדווח מטאבלט אחד בכיתה או ממחשב בבית הספר, כל תלמיד בפרופיל שלו. גם הורים יכולים לדווח.'],
  ['כמה זמן לוקח להקים?', 'שאלון קצר של כמה דקות, ואתם בפנים. את רשימת הכיתות אפשר להדביק מאקסל.'],
  ['מה ההורים רואים?', 'את הדף הציבורי: היעד, ההתקדמות והטבלה בין הכיתות. שמות מוצגים רק לפי מה שבחרתם.'],
  ['יש לנו כמה בתי ספר ברשת. אפשר?', 'כן. בשביל זה יש מסלול ארגוני עם כמה קמפיינים במקביל וליווי. דברו איתנו.'],
]

export function SchoolsPage() {
  const [name, setName] = useState('')
  const [lit, setLit] = useState<Set<number>>(() => new Set())
  const [ok, setOk] = useState(false)
  const [front, onScreen] = useOnScreen<HTMLDivElement>(0.2)
  const ext = planById('extended')
  const sum = CLASSES.reduce((a, c, i) => a + (lit.has(i) ? c.n : 0), 0)
  const full = lit.size === CLASSES.length

  // A few classes light up by themselves; the rest wait for the visitor.
  useEffect(() => {
    if (!onScreen) return
    if (still()) { setLit((s) => (s.size ? s : new Set(ORDER))); return }
    const ts = ORDER.map((c, i) => setTimeout(() => setLit((s) => new Set(s).add(c)), 500 + i * 420))
    return () => ts.forEach(clearTimeout)
  }, [onScreen])

  const toggle = (i: number) => setLit((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })
  const school = name.trim()
  const open = () => seedWizard({ orgKind: 'school', name: school ? `המבצע של ${school}` : '', competition: 'group' })

  return (
    <LaunchShell title="מבצע לבית הספר עם GiveMitz: כיתות, מעשים טובים ויעד משותף" cta="פתחו מבצע בחינם">
      <PlacesNav here="schools" />
      <section className="sch" aria-labelledby="sch-t">
        <div className="container sch__top">
          <h1 id="sch-t" className="h-display sch__t">כשכיתה עושה טוב,<b>כל בית הספר נדלק.</b></h1>
          <div>
            <p className="sch__lead">מבצע של כמה ימים שבו כל כיתה צוברת מעשים טובים, לימוד וחסד, וכל בית הספר מתקדם ליעד אחד. בלי טבלאות אקסל ובלי לרדוף אחרי דפי מעקב.</p>
            <div className="pl-two">
              <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>{school ? `פותחים מבצע ל${school}` : 'פתחו מבצע בחינם'}</Button>
              <Button href="#/c/demo/tv" variant="white" size="lg">המסך הגדול לדוגמה</Button>
            </div>
          </div>
        </div>

        <div ref={front} className={`sch-b${full ? ' is-full' : ''}`}>
          <div className="sch-b__goal">
            <p role="status"><b className="num">{fmt(sum)}</b> <span>מתוך <span className="num">{fmt(GOAL)}</span> מעשים טובים</span></p>
            <i aria-hidden="true"><u style={{ transform: `scaleX(${sum / GOAL})` }} /></i>
            <small>{full ? 'כל הכיתות בפנים. הגענו ליעד!' : <>לחצו על כיתה כדי להדליק אותה <span className="pl-ex">לדוגמה</span></>}</small>
          </div>
          <div className="sch-b__roof" aria-hidden="true" />
          <div className="sch-b__wall">
            <label className="sch-b__sign"><span className="sr-only">שם בית הספר</span><input value={name} maxLength={26} onChange={(e) => setName(e.target.value)} placeholder="כתבו כאן את שם בית הספר" autoComplete="off" /></label>
            <ul className="sch-b__wins">
              {CLASSES.map((c, i) => (
                <li key={c.name}>
                  <button type="button" className="sch-w" aria-pressed={lit.has(i)} onClick={() => toggle(i)}>
                    <span className="sch-w__glass" aria-hidden="true"><i /><i /><i /><em className="num">+{c.n}</em></span>
                    <b><span className="sr-only">כיתה </span>{c.name}</b><span className="sr-only">, {c.n} מעשים טובים</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="sch-b__door" aria-hidden="true"><i /><i /></div>
          </div>
          <div className="sch-b__ground" aria-hidden="true"><s /><s /><s /><s /></div>
        </div>
      </section>

      <section className="sch-week" aria-labelledby="sch-w">
        <div className="container">
          <h2 id="sch-w" className="h2 rv">מערכת השעות<b>של שבוע המבצע.</b></h2>
          <p className="lead rv">רוב היום הלימודים נמשכים כרגיל. המבצע נכנס בסדקים: דקה במסדר, דקה בשיעור מחנכת, מסך בהפסקה.</p>
          <div className="sch-tt" role="table" aria-label="דוגמה לשבוע מבצע בבית הספר">
            <div role="row" className="sch-tt__h"><span role="columnheader">יום</span>{HOURS.map((h) => <span key={h} role="columnheader">{h}</span>)}</div>
            {WEEK.map((w) => (
              <div role="row" key={w.d}>
                <b role="rowheader">{w.d}</b>
                {w.h.map((x, i) => <span role="cell" key={i} className={i === w.hot ? 'is-hot' : undefined} data-h={HOURS[i]}>{x}</span>)}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sch-j">
        <div className="container">
          <h2 id="sch-j" className="h2 rv">מעשה טוב אחד,<b>משלושה מקומות.</b></h2>
          <p className="lead rv">נסו: אתם המחנכת. אשרו את הדיווח וראו מה קורה על המסך.</p>
          <ol className="sch-j">
            <li>
              <p className="sch-j__who">נועם, ו׳2</p>
              <div className="sch-j__card"><small>הדיווח של נועם</small><p>עזרתי לתלמיד חדש למצוא את הכיתה וישבתי לידו בהפסקה</p><span className="sch-j__st">{ok ? 'אושר, 20 נקודות' : 'מחכה למחנכת'}</span></div>
            </li>
            <li>
              <p className="sch-j__who">המחנכת, מהטלפון</p>
              <div className="sch-j__card sch-j__card--t"><small>דיווח חדש מהכיתה שלך</small><p>נועם עזר לתלמיד חדש</p>
                <button type="button" onClick={() => setOk((x) => !x)} aria-pressed={ok}><Check aria-hidden="true" /> {ok ? 'אושר' : 'אישור'}</button></div>
            </li>
            <li>
              <p className="sch-j__who">המסך במסדרון</p>
              <div className="sch-j__card sch-j__card--s" role="status">
                {(ok ? [['ו׳2', 418], ['ו׳1', 412], ['ה׳3', 351]] : [['ו׳1', 412], ['ו׳2', 398], ['ה׳3', 351]]).map(([c, n], i) => <p key={c} className={c === 'ו׳2' ? 'is-us' : undefined}><span className="num">{i + 1}</span><b>{c}</b><em className="num">{n}</em></p>)}
              </div>
            </li>
          </ol>
          <Button href="#/c/demo/tv" variant="ghost"><MonitorPlay aria-hidden="true" className="sch-ic" /> לראות את המסך האמיתי</Button>
        </div>
      </section>

      <section className="sch-ask" aria-labelledby="sch-a">
        <div className="container">
          <h2 id="sch-a" className="h2 rv">מה שהמנהלת<b>תשאל אתכם.</b></h2>
          <dl>{asks.map(([q, a]) => <div key={q} className="rv"><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sch-y">
        <div className="container">
          <h2 id="sch-y" className="h2 rv">יש סיבה טובה<b>בכל חודש.</b></h2>
          <ol className="sch-year">{year.map(([m, t]) => <li key={m} className="rv"><span>{m}</span>{m === 'אפריל' ? <a href="#/for/good-deeds-day">{t}</a> : <b>{t}</b>}</li>)}</ol>
        </div>
      </section>

      <section className="sch-price" aria-labelledby="sch-p">
        <div className="container sch-price__in">
          <div>
            <h2 id="sch-p" className="h2 rv">מבצע אחד,<b>מחיר אחד.</b></h2>
            <p className="sch-price__n rv"><b className="num">₪{ext.price}</b><span>עד <span className="num">{ext.participants}</span> תלמידים, 30 ימים. משלמים פעם אחת, בלי מנוי ובלי חידוש אוטומטי.</span></p>
            <p className="rv">מתחילים בחינם עם כיתה קטנה או עם חדר המורים: עד 10 משתתפים ל־72 שעות. <a href="#/pricing">כל המסלולים</a></p>
            <div className="pl-two rv">
              <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>{school ? `פותחים מבצע ל${school}` : 'פתחו מבצע בחינם'}</Button>
              <Button href={waTo(`היי, אני מ${school || 'בית ספר ___'} ורוצה לשמוע על מבצע לבית הספר`)} variant="ghost" size="lg">שאלה בוואטסאפ</Button>
            </div>
          </div>
          <ul className="sch-in rv">{inside.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      </section>
      <Faq items={faqs} title={<>עוד דברים<b>ששואלים.</b></>} />
    </LaunchShell>
  )
}
