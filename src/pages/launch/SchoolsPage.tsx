/**
 * For schools. The visitor types the name of the school, sees it on the real screens, tries the teacher's approval, and the button
 * opens the wizard with the name filled in.
 */
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { seedWizard } from '../../lib/seedWizard'
import { Faq, Final, Ink, PlacesNav, waTo } from '../places/shared'
import { Stage } from '../places/Stage'
import { LaunchShell } from './LaunchShell'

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

const inside = ['טבלת כיתות ומסך גדול', 'קישור ו־QR לכל כיתה', 'חידון חי מכל טלפון', 'אישור דיווחים לכל מחנכת', 'מודעות והודעות מוכנות', 'תעודה לכל תלמיד ורשימה לאקסל']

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
  const [ok, setOk] = useState(false)
  const ext = planById('extended')
  const school = name.trim()
  const open = () => seedWizard({ orgKind: 'school', name: school ? `המבצע של ${school}` : '', competition: 'group' })
  const board: [string, number][] = ok ? [['ו׳2', 418], ['ו׳1', 412], ['ה׳3', 351]] : [['ו׳1', 412], ['ו׳2', 398], ['ה׳3', 351]]

  return (
    <LaunchShell title="מבצע לבית הספר עם GiveMitz: כיתות, מעשים טובים ויעד משותף" cta="פתחו מבצע בחינם">
      <PlacesNav here="schools" />
      <section className="pl-hero" aria-labelledby="sc-t">
        <div className="container">
          <h1 id="sc-t" className="pl-hero__t">כשכיתה אחת עושה טוב,<b>כל בית הספר <em>רואה</em></b></h1>
          <p className="pl-hero__p">מבצע של כמה ימים שבו הכיתות צוברות מעשים טובים, לימוד וחסד, וכל בית הספר מתקדם ליעד אחד על המסך במסדרון.</p>
          <div className="pl-try"><input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="איך קוראים לבית הספר?" aria-label="שם בית הספר" autoComplete="off" /><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>פתחו מבצע בחינם</Button></div>
          <p className="pl-sub"><span>בלי אפליקציה</span><span>בלי פרטים של תלמידים</span><a href="#/c/demo/tv">המסך האמיתי, לדוגמה</a></p>
        </div>
        <Stage title={school || 'המבצע של בית הספר'} kick="שבוע של מעשים טובים" units={[{ name: 'ו׳1', n: 412 }, { name: 'ו׳2', n: 398 }, { name: 'ה׳3', n: 351 }, { name: 'ד׳1', n: 306 }]} now={1467} goal={2000} label="מעשים טובים" />
      </section>

      <Ink id="sc-j">
        <div className="pl-ink__h"><h2 id="sc-j" className="h2 rv">מעשה טוב אחד,<b>משלושה מקומות.</b></h2><p>נסו: אתם המחנכת. אשרו, וראו מה קורה על המסך.</p></div>
        <ol className="sch-j">
          <li><p>נועם, ו׳2</p><div className="sch-j__c"><small>הדיווח של נועם</small><p>עזרתי לתלמיד חדש למצוא את הכיתה וישבתי לידו בהפסקה</p><em className={ok ? 'is-ok' : undefined}>{ok ? 'אושר, 20 נקודות' : 'מחכה למחנכת'}</em></div></li>
          <li><p>המחנכת, מהטלפון</p><div className="sch-j__c"><small>דיווח חדש מהכיתה שלך</small><p>נועם עזר לתלמיד חדש</p><button type="button" onClick={() => setOk((x) => !x)} aria-pressed={ok}><Check aria-hidden="true" /> {ok ? 'אושר' : 'אישור'}</button></div></li>
          <li><p>המסך במסדרון</p><div className="sch-j__c sch-j__s" role="status">{board.map(([c, n], i) => <div key={c} className={c === 'ו׳2' ? 'is-us' : undefined}><span className="num">{i + 1}</span><span>{c}</span><span className="num">{n}</span></div>)}</div></li>
        </ol>
      </Ink>

      <section className="pl-sec" aria-labelledby="sc-w">
        <div className="container">
          <h2 id="sc-w" className="h2 rv">הלימודים נמשכים.<b>המבצע נכנס בין לבין.</b></h2>
          <div className="sch-tt" role="table" aria-label="דוגמה לשבוע מבצע בבית הספר">
            <div role="row" className="sch-tt__h"><span role="columnheader">יום</span>{HOURS.map((h) => <span key={h} role="columnheader">{h}</span>)}</div>
            {WEEK.map((w) => <div role="row" key={w.d}><b role="rowheader">{w.d}</b>{w.h.map((x, i) => <span role="cell" key={i} className={i === w.hot ? 'is-hot' : undefined} data-h={HOURS[i]}>{x}</span>)}</div>)}
          </div>
        </div>
      </section>

      <section className="pl-white" aria-labelledby="sc-a">
        <div className="container">
          <h2 id="sc-a" className="h2 rv">מה שהמנהלת<b>תשאל אתכם.</b></h2>
          <dl className="pl-dl">{asks.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sc-y">
        <div className="container">
          <h2 id="sc-y" className="h2 rv">יש סיבה טובה<b>בכל חודש.</b></h2>
          <ol className="sch-year">{year.map(([m, t]) => <li key={m}><span>{m}</span>{m === 'אפריל' ? <a href="#/for/good-deeds-day">{t}</a> : <b>{t}</b>}</li>)}</ol>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="sc-p">
        <div className="container">
          <h2 id="sc-p" className="h2 rv">מבצע אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n"><b className="num">₪{ext.price}</b><p>לכל המבצע, עד <span className="num">{ext.participants}</span> תלמידים, 30 ימים. בלי מנוי ובלי חידוש אוטומטי.</p><Button href={brand.startHref} variant="primary" size="lg" onClick={open}>{school ? `פתחו מבצע ל${school}` : 'פתחו מבצע לבית הספר'}</Button></div>
            <div><ul>{inside.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul><a className="pl-a" href="#/pricing">כל המסלולים</a></div>
          </div>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={faqs} />
      <Final t="השבוע הבא" b="יכול להיות השבוע שלכם." p="מתחילים בחינם עם חדר המורים או עם כיתה קטנה, עד 10 משתתפים ל־72 שעות.">
        <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>פתחו מבצע בחינם</Button>
        <a className="final__link" href={waTo(`היי, אני מ${school || 'בית ספר ___'} ורוצה לשמוע על מבצע לבית הספר`)}>שאלה בוואטסאפ</a>
      </Final>
    </LaunchShell>
  )
}
