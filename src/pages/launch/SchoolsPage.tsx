import { ArrowLeft, Award, BarChart3, BookOpen, CalendarHeart, Camera, CheckCheck, EyeOff, FileSpreadsheet, HandHeart, Images, Megaphone, MonitorPlay, Plus, Puzzle, ShieldCheck, Smartphone, Swords, Target, Users, Wifi } from 'lucide-react'
import { MessagesPhone, type Msg } from '../branches/MessagesPhone'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { planById } from '../../config/plans'
import { LaunchShell } from './LaunchShell'

const DEMO = '#/c/demo'
const WA = 'https://wa.me/972527926282'

const occasions = [
  { i: CalendarHeart, c: 'var(--sun)', t: 'לקראת חג', d: 'חנוכה, פורים, ימי זיכרון ויום העצמאות. כל כיתה בוחרת איך היא מוסיפה אור, והיעד הבית ספרי מתמלא מול העיניים.' },
  { i: Users, c: 'var(--spark)', t: 'שנת מצוות', d: 'שכבה שלמה צוברת מצוות ומעשים טובים לקראת בר ובת המצווה, עם טבלה משותפת לכל הכיתות.' },
  { i: HandHeart, c: 'var(--coral)', t: 'שבוע חסד ונתינה', d: 'עזרה בבית, מילה טובה לחבר, ביקור אצל סבא וסבתא. התלמידים מדווחים בקצרה והמחנכת מאשרת.' },
  { i: Wifi, c: 'var(--sky)', t: 'כשלומדים מרחוק', d: 'בתקופות חירום, כשאין לימודים רגילים, המבצע שומר על הקשר של הכיתה ונותן לתלמידים משהו טוב לעשות.' },
  { i: BookOpen, c: 'var(--sun)', t: 'קריאה ולימוד', d: 'דקות קריאה, פרקי משנה או תהילים. כל דיווח מתקדם לעבר יעד אחד של כל בית הספר.' },
  { i: Swords, c: 'var(--spark)', t: 'כיתה מול כיתה', d: 'תחרות ידידותית בין כיתות או בין שכבות, עם טבלה שמתעדכנת ומסך גדול להפסקה הגדולה.' },
]

const calm = [
  { i: EyeOff, t: 'פרטיות התלמידים', d: 'תלמידים לא נרשמים עם מייל, טלפון או סיסמה. בוחרים שם תצוגה וכיתה. בדף הציבורי אפשר להציג רק ראשי תיבות, או להסתיר את השמות לגמרי.' },
  { i: CheckCheck, t: 'שום נקודה בלי אישור', d: 'דיווח של תלמיד מחכה לאישור של המחנכת או של הרכז לפני שהוא נכנס לטבלה. אתם מחליטים מה נספר.' },
  { i: Smartphone, t: 'בלי אפליקציה ובלי הדרכה', d: 'נכנסים מקישור בקבוצת הכיתה או מ־QR שתלוי על הלוח. עובד בכל טלפון וגם במחשבי בית הספר.' },
]

const roles = [
  { t: 'מנהלת או רכז חברתי', r: 'מנהלים את המבצע', d: 'בונים את המשימות והיעד, מזמינים את המחנכים ורואים את כל בית הספר במקום אחד.' },
  { t: 'מחנכת כיתה', r: 'מלווה כיתה אחת', d: 'רואה את התלמידים של הכיתה שלה ומאשרת את הדיווחים שלהם, גם מהטלפון.' },
  { t: 'תלמידים', r: 'עושים טוב', d: 'מדווחים בכמה שניות, רואים איך הכיתה מתקדמת ומקבלים תעודת השתתפות בסוף.' },
]

const steps = [
  ['01', 'בונים מבצע', 'שם, משימות, יעד וכיתות. את רשימת הכיתות אפשר להדביק ישר מאקסל.'],
  ['02', 'מזמינים ושולחים', 'מזמינים את המחנכים בקישור אישי, ושולחים לכל כיתה קישור או QR משלה.'],
  ['03', 'מציגים ומסכמים', 'מקרינים את המרוץ בטקס או בהפסקה, ובסוף מורידים את רשימת המשתתפים לאקסל.'],
]

/** What goes to the class groups: examples only, drawn in a phone that is marked as an example. */
const schoolMsgs: Msg[] = [
  { id: 'start', i: Megaphone, t: 'פתיחת המבצע', d: 'כל כיתה מקבלת קישור משלה',
    body: <><b>המבצע של בית הספר מתחיל! 🎉</b><p>כל מעשה טוב שתעשו השבוע מקרב אותנו ליעד של כל בית הספר: 2,000 מעשים טובים.</p><p>נכנסים מהקישור של הכיתה, בוחרים שם ומתחילים.</p><span className="mph__link">כניסה למבצע</span></> },
  { id: 'classes', i: BarChart3, t: 'כיתה מול כיתה', d: 'טבלה שמתעדכנת כל יום',
    body: <><b>מי מובילה היום? 📊</b><ol className="mph__rank"><li><span>ו׳2</span><em className="num">412</em></li><li><span>ו׳1</span><em className="num">398</em></li><li><span>ה׳3</span><em className="num">351</em></li></ol><p>ו׳1, רק 14 נקודות מהמקום הראשון!</p></> },
  { id: 'task', i: Target, t: 'משימת היום', d: 'משימה קטנה שכולם יכולים',
    body: <><b>📌 משימת היום</b><p>להגיד תודה למישהו שלא מצפה לזה: לנהג, לשומר, לעובדת הניקיון.</p><p>מדווחים בקישור, והמחנכת מאשרת.</p></> },
  { id: 'riddle', i: Puzzle, t: 'חידה לכיתה', d: 'פותרים ביחד בהפסקה',
    body: <><b>🧩 חידת הכיתות</b><p>ככל שלוקחים ממני יותר, אני נעשה גדול יותר. מה אני?</p><p>כל כיתה שולחת תשובה אחת באתר. 50 נקודות לכל כיתה שעונה נכון.</p></> },
  { id: 'guess', i: Camera, t: 'זהה את המורה', d: 'תמונת ילדות, והכיתות מנחשות',
    body: <><b>📸 זהה את המורה</b><span className="mph__pic" aria-hidden="true"><svg viewBox="0 0 120 90"><rect width="120" height="90" rx="10" /><circle cx="60" cy="36" r="16" /><path d="M30 90c4-20 16-30 30-30s26 10 30 30" /><text x="60" y="43" textAnchor="middle">?</text></svg></span><p>מי המורה שבתמונה מכיתה א׳? רמז: מלמדת אצלנו מדעים 🔬</p><p>הכיתה הראשונה שמנחשת נכון באתר מקבלת 100 נקודות.</p></> },
  { id: 'goal', i: Target, t: 'התקדמות ליעד', d: 'כל בית הספר רואה את אותו יעד',
    body: <><b>🎯 עברנו את חצי הדרך!</b><p>1,040 מעשים טובים מתוך 2,000. עוד שלושה ימים, ואנחנו שם.</p></> },
  { id: 'parents', i: ShieldCheck, t: 'עדכון להורים', d: 'שקיפות, בלי פרטים אישיים',
    body: <><b>הורים יקרים,</b><p>השבוע הילדים משתתפים במבצע מעשים טובים של בית הספר. נרשמים רק עם שם תצוגה וכיתה, בלי טלפון ובלי מייל.</p><p>מוזמנים להציץ בהתקדמות בדף המבצע.</p></> },
]

const after = [
  { i: Award, t: 'תעודה לכל תלמיד', d: 'תעודת השתתפות עם הנקודות שאושרו, מוכנה להורדה ולשיתוף.' },
  { i: Images, t: 'פליירים מוכנים', d: 'סטודיו עם תבניות בצבעי המבצע והמספרים של היום, לשליחה בקבוצות הכיתה.' },
  { i: FileSpreadsheet, t: 'רשימה לאקסל', d: 'כל המשתתפים והנקודות שלהם בקובץ אחד, לסיכום ולהוקרה בטקס.' },
]

const faqs: [string, string][] = [
  ['צריך אישור הורים?', 'זה תלוי בנהלים של בית הספר. מהתלמידים אנחנו מבקשים כמה שפחות: שם תצוגה וכיתה. מומלץ לעדכן את ההורים לפני שהמבצע יוצא לדרך.'],
  ['אפשר בלי תחרות בין כיתות?', 'בוודאי. אפשר להציב יעד אחד לכל בית הספר, שכולם מתקדמים אליו יחד, בלי דירוג.'],
  ['כמה זמן לוקח להקים?', 'שאלון קצר של כמה דקות, ואתם בפנים. את השאר משלימים בדשבורד בקצב שלכם, ואם רוצים, אנחנו עוזרים בהקמה הראשונה.'],
  ['מה ההורים רואים?', 'את הדף הציבורי של המבצע: היעד, ההתקדמות והטבלה בין הכיתות. שמות מוצגים רק לפי מה שבחרתם.'],
  ['אפשר לנסות לפני שמשלמים?', 'כן. פותחים בחינם, עם עד 10 משתתפים ל־72 שעות. מתאים לניסיון עם כיתה אחת או עם צוות המורים.'],
  ['ומה אם יש לנו כמה בתי ספר ברשת?', 'בשביל זה יש מסלול ארגוני, עם כמה קמפיינים במקביל וליווי אישי. דברו איתנו.'],
]

/** every part of the platform a school gets, in one grid (school explainer) */
const ALL: [string, string, string][] = [
  ['🎮', 'חידון חי', 'כל הכיתות עונות מהטלפון, המסך הגדול מציג שאלות, פודיום ותגובות. מעבר לשאלה הבאה בלחיצה על רווח.'],
  ['🏆', 'דירוג כיתות ותלמידים', 'לוח תוצאות חי לכיתות ולמובילים, עם מדליות זהב, כסף וארד.'],
  ['📖', 'מבצע תהילים', 'כל תלמיד מקבל פרק פנוי, קורא באתר או בספר, וסופרים ספרים שלמים יחד.'],
  ['🎟️', 'הגרלה יומית', 'כל משימה מאושרת היא כרטיס. מגרילים מול כולם, ואפשר להקליט את ההגרלה.'],
  ['🎁', 'קופסאות הפתעה', 'פרסים קטנים ונדירים שנפתחים אחרי הישגים, בלי הימורים.'],
  ['⚡', 'אתגר יומי ושעת כפל', 'משימה מודגשת כל יום, וחלון זמן שבו כל מעשה טוב שווה פי 2.'],
  ['📸', 'דיווח עם תמונה', 'תלמיד מדווח בשנייה, והמורה מאשרת. התמונות נשמרות באחסון פרטי.'],
  ['📺', 'מסך גדול לאירוע', 'מסך הקרנה למסדר הבוקר או לאולם, מתעדכן לבד.'],
  ['🖨️', 'סטודיו ופליירים', 'מודעות, תעודות והודעות לקבוצות הכיתה, מוכנים להדפסה ולשליחה.'],
  ['🏙️', 'מבצע עירוני', 'כמה בתי ספר יחד, עם לוח עירוני משותף ודירוג בין המוסדות.'],
  ['👩‍🏫', 'מורים וצוות', 'כל מורה רואה את הכיתה שלו ומאשר דיווחים, בלי לראות נתונים של אחרים.'],
  ['🔒', 'פרטיות לילדים', 'בלי הרשמה ובלי סיסמה. מספיק שם פרטי או כינוי.'],
]

export function SchoolsPage() {
  const ext = planById('extended')
  return (
    <LaunchShell title="מבצע בית ספרי עם GiveMitz · כיתות, מעשים טובים ויעד משותף" cta="פתחו מבצע בחינם">
      <section className="brhero lpsch-hero">
        <div className="container">
          <p className="eyebrow rv">למנהלות, למנהלים ולרכזי חינוך חברתי</p>
          <h1 className="h-display brhero__title rv" style={{ ['--i' as string]: 1 }}>
            המבצע שכל בית הספר
            <b>מדבר עליו בהפסקה</b>
          </h1>
          <p className="brhero__lead rv" style={{ ['--i' as string]: 2 }}>
            כיתות שמתחרות במעשים טובים, בלימוד ובחסד. יעד אחד לכל בית הספר. מסך גדול לטקס ולהפסקה הגדולה.
            <br />
            עם GiveMitz מקבלים <strong>אתר מבצע משלכם</strong>, בלי טבלאות אקסל ובלי לספור נקודות ביד.
          </p>
          <div className="brhero__ctas rv" style={{ ['--i' as string]: 3 }}>
            <Button href={brand.startHref} variant="dark" size="lg">פתחו מבצע לבית הספר</Button>
            <Button href={DEMO} variant="white" size="lg">צפו במבצע לדוגמה</Button>
          </div>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-calm">
        <div className="container">
          <h2 id="sc-calm" className="h2 rv">מה שמנהלים<b>שואלים קודם.</b></h2>
          <div className="lpcalm">
            {calm.map((c, n) => (
              <div key={c.t} className="rv" style={{ ['--i' as string]: n }}>
                <c.i aria-hidden="true" />
                <h3>{c.t}</h3>
                <p>{c.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-occ">
        <div className="container">
          <h2 id="sc-occ" className="h2 rv">תמיד יש סיבה<b>למבצע בית ספרי</b></h2>
          <div className="brocc">
            {occasions.map((o, n) => (
              <article key={o.t} className="brocc__card rv" style={{ ['--i' as string]: n % 3, ['--c' as string]: o.c }}>
                <span className="brocc__ic"><o.i aria-hidden="true" /></span>
                <h3>{o.t}</h3>
                <p>{o.d}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-msgs">
        <div className="container">
          <h2 id="sc-msgs" className="h2 rv">מה יוצא<b>לקבוצות הכיתה?</b></h2>
          <p className="lead rv" style={{ ['--i' as string]: 1 }}>הודעות קצרות שמחזיקות את כל בית הספר בעניין, מהפתיחה ועד הטקס. חלקן מחכות לכם מוכנות בסטודיו עם המספרים של המבצע, ואת כולן אתם שולחים מה-WhatsApp שלכם.</p>
          <div className="rv" style={{ ['--i' as string]: 2 }}><MessagesPhone items={schoolMsgs} group="כיתה ו׳1" members="תלמידים ומחנכת" av="ו" /></div>
        </div>
      </section>

      <section className="brdark" aria-labelledby="sc-roles">
        <div className="container">
          <h2 id="sc-roles" className="h2 on-ink rv">כל אחד<b>עם התפקיד שלו.</b></h2>
          <div className="lproles">
            {roles.map((r, n) => (
              <article key={r.t} className="rv" style={{ ['--i' as string]: n }}>
                <b>{r.t}</b>
                <span>{r.r}</span>
                <p>{r.d}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-all">
        <div className="container">
          <h2 id="sc-all" className="h2 rv">כל מה שיש<b>בפנים.</b></h2>
          <p className="scall__lead rv">כל תוספת נדלקת בלחיצה, ואפשר לראות איך היא נראית בדף לפני שמפעילים.</p>
          <ul className="scall">
            {ALL.map(([e, t, d], i) => <li key={t} className="scall__i rv" style={{ ['--i' as string]: i % 6 }}><span aria-hidden="true">{e}</span><h3>{t}</h3><p>{d}</p></li>)}
          </ul>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-steps">
        <div className="container">
          <h2 id="sc-steps" className="h2 rv">מרעיון<b>למבצע שרץ.</b></h2>
          <ol className="brsteps">
            {steps.map(([n, t, d], i) => (
              <li key={n} className="brsteps__s rv" style={{ ['--i' as string]: i }}>
                <span className="brsteps__n num">{n}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-after">
        <div className="container">
          <h2 id="sc-after" className="h2 rv">ובסוף המבצע<b>יש מה להראות.</b></h2>
          <div className="lpcalm">
            {after.map((c, n) => (
              <div key={c.t} className="rv" style={{ ['--i' as string]: n }}>
                <c.i aria-hidden="true" />
                <h3>{c.t}</h3>
                <p>{c.d}</p>
              </div>
            ))}
          </div>
          <div className="lpscreen rv">
            <MonitorPlay aria-hidden="true" />
            <div><b>מסך גדול לטקס ולהפסקה</b><p>מקרינים את המרוץ בין הכיתות מכל מחשב בבית הספר. הטבלה והיעד מתעדכנים לבד.</p></div>
            <Button href="#/c/demo/tv" variant="white" size="sm">צפו במסך לדוגמה</Button>
          </div>
        </div>
      </section>

      <section className="brsec" aria-labelledby="sc-price">
        <div className="container">
          <h2 id="sc-price" className="h2 rv">כמה זה עולה<b>לבית ספר?</b></h2>
          <div className="lpplan rv" style={{ ['--i' as string]: 1 }}>
            <div>
              <p>לרוב בתי הספר מתאים <b>המסלול המורחב</b>: עד <span className="num">{ext.participants}</span> משתתפים ל־30 ימים. משלמים פעם אחת על המבצע, בלי מנוי ובלי חידוש אוטומטי.</p>
              <p>מתחילים בחינם, ומשדרגים מהדשבורד רק כשהמבצע יוצא לכל הכיתות. הקישור והנתונים נשארים.</p>
              <p><a href="#/pricing" className="lplink">כל המסלולים והמחירים <ArrowLeft aria-hidden="true" /></a></p>
            </div>
            <div className="lpplan__price"><b>₪{ext.price}</b><span>למבצע אחד</span></div>
          </div>
        </div>
      </section>

      <section className="faq" id="faq" aria-labelledby="faq-title">
        <div className="container faq__grid">
          <div className="faq__side"><h2 id="faq-title" className="h2 rv">שאלות<b>נפוצות.</b></h2></div>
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
              <h2 className="brfinal__t">החודש הבא יכול להיות החודש הכי טוב של בית הספר.</h2>
              <p>GiveMitz נולדה בסניף אחד, במבצע של כמה ימים שהגיע ליותר מ־40,000 פרקי תהילים. עכשיו כל בית ספר יכול להרים מבצע משלו.</p>
              <p><b><ShieldCheck aria-hidden="true" className="lpinl" /> אתם קובעים את הכללים. אנחנו נותנים את הכלים.</b></p>
            </div>
            <div className="brfinal__act">
              <Button href={brand.startHref} variant="dark" size="lg" icon={<ArrowLeft />}>פתחו מבצע בחינם</Button>
              <a className="brfinal__wa" href={WA} target="_blank" rel="noopener noreferrer">רוצים לשמוע עוד לפני שמתחילים? דברו איתנו בוואטסאפ</a>
            </div>
          </div>
        </div>
      </section>
    </LaunchShell>
  )
}
