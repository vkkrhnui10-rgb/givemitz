/**
 * For youth movement branches: an evening parade. Every tribe is a flag, and deeds raise it. The visitor types the name of the
 * branch and its tribes, the page becomes their campaign, and the button opens the wizard with all of it filled in.
 */
import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { seedWizard } from '../../lib/seedWizard'
import photo from '../../assets/img/ariel-photo.webp'
import { LaunchShell } from '../launch/LaunchShell'
import { Faq, PlacesNav, still, useOnScreen, waTo } from '../places/shared'
import { MessagesPhone } from './MessagesPhone'
import './camp.css'

const DEMO = '#/c/demo'
const TOP = 60
const FLAGS = ['var(--spark)', 'var(--sun)', 'var(--coral)', 'var(--sky)']
const START = [31, 38, 26, 34]

const trail = [
  ['ראשון', 'יוצאים לדרך', 'הקישור נוחת בקבוצות השבטים. נכנסים בלחיצה, בוחרים שם ושבט, ומדווחים את המעשה הראשון.'],
  ['שני', 'חידת הלילה', 'כל שבט מתלבט יחד בקבוצה ושולח תשובה אחת. פתאום מדברים בקבוצה גם מי ששותקים כל השנה.'],
  ['שלישי', 'כפתור הפתעה', 'עשר דקות, בלי התראה מוקדמת. מי שבפנים מוסיף נקודות לשבט.'],
  ['רביעי', 'שעת כפל', 'המקום האחרון מתעורר. שעה אחת שבה כל מעשה טוב שווה כפול, והטבלה יכולה להתהפך.'],
  ['חמישי', 'חידון חי', 'כל אחד מהבית, כולם באותה שאלה. בלי חדר, בלי מקרן ובלי הסעות.'],
  ['מוצ״ש', 'מכריזים בסניף', 'הדגל המנצח, כמה עשינו ביחד, ותעודה לכל חניך. הסיכום כבר מוכן.'],
]

const nights = [
  ['טבלת אקסל שמתעדכנת בחצות', 'הניקוד מתעדכן לבד אחרי כל אישור'],
  ['צילומי מסך של דיווחים מחמש קבוצות', 'כל הדיווחים במקום אחד, מאשרים כמה יחד'],
  ['מדריך שלא יודע כמה השבט שלו צבר', 'כל מדריך רואה ומאשר את השבט שלו'],
  ['לעצב מודעה בכל ערב מחדש', 'מודעות והודעות מוכנות, עם המספרים של היום'],
  ['ויכוח מי באמת ניצח', 'טבלה אחת שכולם רואים'],
]

const reasons = [
  ['חודש ארגון', 'הנוכחות, ההשקעה והעשייה נכנסות לטבלה אחת.'],
  ['חופש גדול וחגים', 'הסניף סגור, השבט פעיל.'],
  ['ימי חירום', 'אי אפשר להיפגש, ועדיין עושים משהו יחד למען עם ישראל.'],
  ['לרפואת חולה', 'כל הסניף מתגייס לתהילים, לתפילה ולמעשים טובים.'],
  ['שבוע חסד', 'עזרה בבית, התנדבות בקהילה, מילה טובה.'],
  ['סתם יום שלישי', 'לפעמים מה שחסר לסניף הוא קצת מורל.'],
]

const quotes = ['בהחלט רעיון מצויין!!! זה נתן לילדים כ״כ מוטיבציה', 'הצלחתם לעודד את החניכים לכזו עשיה חיובית בימים אלו', 'הם הצליחו לגייס את החניכים בצורה מדהימה', 'רעיון מקסים והילדים משתפים פעולה מקסים']

const faqs: [string, string][] = [
  ['החניכים צריכים להוריד אפליקציה?', 'לא. נכנסים מקישור, בוחרים שם ושבט ומתחילים. בלי מייל, בלי טלפון ובלי סיסמה.'],
  ['ומה עם חניך בלי טלפון?', 'כמה חניכים יכולים לדווח מאותו מכשיר, כל אחד בפרופיל שלו. גם הורים יכולים לדווח בשם הילדים.'],
  ['מי מוודא שהדיווחים אמיתיים?', 'אתם. בוחרים אילו משימות נספרות מיד ואילו מחכות לאישור של המדריך.'],
  ['אפשר בלי תחרות?', 'כן. אפשר להציב יעד אחד לכל הסניף, שכולם מתקדמים אליו יחד בלי דירוג.'],
  ['זה מתאים גם לסניף קטן?', 'כן. גם שני שבטים מספיקים כדי שיהיה מעניין, ואפשר גם יעד משותף בלי שבטים.'],
  ['אפשר עזרה בהקמה?', 'כן. כתבו לנו בוואטסאפ ונעבור על זה יחד.'],
]

const Flag = ({ c }: { c: string }) => <span className="cmp-flag" style={{ ['--c' as string]: c }} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ['--n' as string]: i }} />)}</span>

export function BranchesPage() {
  const [name, setName] = useState('')
  const [tribes, setTribes] = useState(['נבטים', 'ניצנים', 'מעלות', 'מעפילים'])
  const [deeds, setDeeds] = useState(START)
  const [mine, setMine] = useState(false) // the visitor took over: the example stops playing by itself
  const [scene, onScreen] = useOnScreen<HTMLDivElement>()
  const plan = planById('regular')

  useEffect(() => {
    if (!onScreen || mine || still()) return
    const t = setInterval(() => setDeeds((d) => (Math.max(...d) >= TOP - 2 ? START : d.map((x) => x + Math.floor(Math.random() * 3)))), 1500)
    return () => clearInterval(t)
  }, [onScreen, mine])

  const raise = (i: number) => { setMine(true); setDeeds((d) => d.map((x, k) => (k === i ? (x >= TOP ? x : Math.min(TOP, x + 4)) : x))) }
  const lead = deeds.indexOf(Math.max(...deeds))
  const branch = name.trim()
  const open = () => seedWizard({ orgKind: 'youth', name: branch ? `המבצע של סניף ${branch}` : '', groups: tribes, competition: 'group' })

  return (
    <LaunchShell title="מבצע לסניף עם GiveMitz: תחרות בין השבטים ומעשים טובים" cta="הקימו מבצע">
      <PlacesNav here="branches" />
      <section className="cmp" aria-labelledby="cmp-t">
        <div className="container cmp__top">
          <h1 id="cmp-t" className="h-display cmp__t">השבט שלכם<b>עולה הלילה.</b></h1>
          <p className="cmp__lead">מבצע לסניף שבו כל מעשה טוב מרים את הדגל של השבט. החניכים מדווחים מהטלפון, המדריכים מאשרים, וכל הסניף רואה מי עולה.</p>
          <label className="cmp__name">
            <span>איך קוראים לסניף שלכם?</span>
            <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="למשל: אריאל" autoComplete="off" />
          </label>
        </div>

        <div ref={scene} className="cmp__scene">
          <div className="cmp__stars" aria-hidden="true" />
          <p className="cmp__board"><b>{branch ? `המבצע של סניף ${branch}` : 'המבצע של הסניף'}</b><span>מוביל עכשיו: {tribes[lead]?.trim() || 'השבט שלכם'}</span></p>
          <ul className="cmp__poles">
            {tribes.map((t, i) => (
              <li key={i} className={i === lead ? 'is-lead' : undefined} style={{ ['--h' as string]: Math.min(1, deeds[i] / TOP) }}>
                <div className="cmp-pole" aria-hidden="true"><div className="cmp-pole__up"><Flag c={FLAGS[i]} /><b className="num">{deeds[i]}</b></div></div>
                <button type="button" className="cmp__plus" onClick={() => raise(i)} aria-label={`עוד מעשה טוב לשבט ${t}`}><Plus aria-hidden="true" /><span>מעשה טוב</span></button>
                <input className="cmp__tribe" value={t} maxLength={12} aria-label={`שם השבט ה-${i + 1}`} onChange={(e) => { setMine(true); setTribes((x) => x.map((y, k) => (k === i ? e.target.value : y))) }} />
              </li>
            ))}
          </ul>
          <div className="cmp__fire" aria-hidden="true"><i /><i /><i /><s /><s /></div>
        </div>
        <div className="cmp__go">
          <div className="container">
            <p>החליפו את השמות לשבטים שלכם. <span className="pl-ex">המספרים לדוגמה</span></p>
            <div className="pl-two">
              <Button href={brand.startHref} variant="primary" size="lg" onClick={open}>{branch ? `פותחים מבצע לסניף ${branch}` : 'פתחו את המבצע הזה'}</Button>
              <Button href={DEMO} variant="ghost-light" size="lg">כך זה נראה לחניך</Button>
            </div>
          </div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="cmp-n">
        <div className="container cmp-nights">
          <h2 id="cmp-n" className="h2 rv">מבצע טוב לא אמור<b>לגמור לכם את הלילה.</b></h2>
          <ul>
            {nights.map(([was, now]) => <li key={was} className="rv"><s>{was}</s><span>{now}</span></li>)}
          </ul>
        </div>
      </section>

      <section className="cmp-trail" aria-labelledby="cmp-tr">
        <div className="container">
          <h2 id="cmp-tr" className="h2 rv">שבוע אחד,<b>וכל ערב קורה בו משהו.</b></h2>
          <p className="lead rv">כך יכול להיראות מבצע של שבוע. אתם בוחרים מה נכנס ומתי.</p>
          <ol>
            {trail.map(([d, t, x]) => <li key={d} className="rv"><span>{d}</span><h3>{t}</h3><p>{x}</p></li>)}
          </ol>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="cmp-m">
        <div className="container">
          <h2 id="cmp-m" className="h2 rv">מה נוחת<b>בקבוצת השבט.</b></h2>
          <p className="lead rv">הודעות קצרות שמחזיקות את כולם בעניין. חלקן מחכות מוכנות עם המספרים של המבצע, ואתם שולחים מהוואטסאפ שלכם.</p>
          <div className="rv"><MessagesPhone group={branch ? `סניף ${branch}` : 'קבוצת הסניף'} /></div>
        </div>
      </section>

      <section className="cmp-story" aria-labelledby="cmp-s">
        <figure><img src={photo} width={1000} height={444} alt="חניכי סניף אריאל קריית מלאכי בחולצות כחולות, מרימים ידיים במגרש הכדורסל" loading="lazy" decoding="async" /></figure>
        <div className="container cmp-story__in">
          <p className="cmp-story__n rv"><b className="num">40,000</b><span>פרקי תהילים. שישה שבטים. כארבעה ימים.</span></p>
          <div>
            <h2 id="cmp-s" className="h2 rv">זה התחיל בסניף אחד<b>שלא יכול היה להיפגש.</b></h2>
            <p className="rv">במבצע עם כלביא, כשאי אפשר היה לקיים פעילות רגילה, קם בסניף אריאל קריית מלאכי ״מבצע סיירת עם כלביא״: תהילים, מעשים טובים, חידות בקבוצות וכפתורי הפתעה, ותחרות בין ששת השבטים. מהמבצע הזה נולדה GiveMitz.</p>
          </div>
          <div className="cmp-story__q" role="group" aria-label="תגובות מהמבצע">{quotes.map((q) => <blockquote key={q} className="rv">{q}</blockquote>)}</div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="cmp-r">
        <div className="container">
          <h2 id="cmp-r" className="h2 rv">מתי מרימים<b>מבצע?</b></h2>
          <dl className="cmp-when">{reasons.map(([t, d]) => <div key={t} className="rv"><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
        </div>
      </section>

      <section className="cmp-price" aria-labelledby="cmp-p">
        <div className="container cmp-price__in">
          <div>
            <h2 id="cmp-p" className="h2 rv">כמה זה עולה<b>לסניף?</b></h2>
            <p className="rv">מנסים בחינם עם עד 10 משתתפים ל־72 שעות, למשל עם צוות המדריכים. כשהמבצע יוצא לכל החניכים משלמים פעם אחת על המבצע הזה, בלי מנוי.</p>
          </div>
          <p className="cmp-price__tag rv"><b className="num">₪{plan.price}</b><span>למבצע אחד, עד <span className="num">{plan.participants}</span> חניכים, 30 ימים</span><a href="#/pricing">סניף גדול יותר? כל המסלולים</a></p>
          <div className="pl-two rv">
            <Button href={brand.startHref} variant="dark" size="lg" onClick={open}>{branch ? `פותחים מבצע לסניף ${branch}` : 'פתחו מבצע לסניף'}</Button>
            <Button href={waTo(`היי, אני מסניף ${branch || '___'} ורוצה לשמוע על מבצע לסניף`)} variant="ghost" size="lg">התייעצות בוואטסאפ</Button>
          </div>
        </div>
      </section>
      <Faq items={faqs} title={<>מה שואלים<b>לפני שמתחילים.</b></>} />
    </LaunchShell>
  )
}
