import { useEffect } from 'react'
import { ArrowLeft, Coffee, Flag, Gift, HandHeart, HeartPulse, ListChecks, Medal, Plus, Puzzle, Sparkles, Sun, Target, Timer, Trophy, Shield } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Logo } from '../../components/ui/Logo'
import { SkipLink } from '../../components/ui/a11y'
import { useReveal } from '../../components/ui/useReveal'
import { brand } from '../../config/brand'
import { Footer } from '../home/Closing'
import { ShirtEntrance } from './ShirtEntrance'
import { MessagesPhone } from './MessagesPhone'
import '../home/closing.css'
import './branches.css'

const DEMO = '#/c/demo'
const WA = 'https://wa.me/972527926282'

const occasions = [
  { i: Shield, c: 'var(--sky)', t: 'בתקופות מלחמה וחירום', d: 'מחברים את החניכים לעשייה למען עם ישראל, מעודדים תפילה, לימוד תורה ומעשים טובים, גם כשאין אפשרות להיפגש בסניף.' },
  { i: HeartPulse, c: 'var(--coral)', t: 'לרפואת חולה', d: 'מגייסים את כל הסניף לאמירת תהילים, תפילות ומעשים טובים לרפואת חולה.' },
  { i: Sun, c: 'var(--sun)', t: 'בחופש הגדול ובחופשות החגים', d: 'שומרים על הקשר עם החניכים גם בחופשה, עם אתגרים, משימות ותחרות בין השבטים.' },
  { i: Flag, c: 'var(--spark)', t: 'בחודש ארגון', d: 'מוסיפים לתחרות בין השבטים ומעודדים נוכחות, השתתפות, השקעה ועשייה.' },
  { i: HandHeart, c: 'var(--sky)', t: 'מבצע חסד והתנדבות', d: 'מעודדים את החניכים לעזור בבית, להתנדב בקהילה, לעזור לאחרים ולהוסיף טוב.' },
  { i: Coffee, c: 'var(--sun)', t: 'סתם כדי לשבור את השגרה', d: 'לא צריך לחכות לאירוע מיוחד. לפעמים שבוע של תחרות, חידות, פרסים ומשימות הוא בדיוק מה שצריך כדי להכניס קצת מורל לסניף.' },
]

const tools = [
  { i: Trophy, t: 'תחרות בין השבטים', d: 'טבלת דירוג שמתעדכנת בזמן אמת. כל נקודה יכולה לשנות את המיקום של השבט.' },
  { i: Gift, t: 'הגרלות יומיות', d: 'מגש פיצה, שובר לפלאפל או כל פרס אחר שתבחרו. ככל שהחניכים משתתפים יותר, הם יכולים לצבור יותר כרטיסי הגרלה.' },
  { i: Puzzle, t: 'חידות בקבוצות', d: 'חידות ואתגרים שמעודדים את החניכים לחשוב יחד, לשתף פעולה ולהשיג נקודות לשבט.' },
  { i: Sparkles, t: 'כפתורי הפתעה', d: 'כפתורים שמופיעים בהפתעה במהלך המבצע ומאפשרים לחניכים לזכות בנקודות בונוס.' },
  { i: ListChecks, t: 'משימות ופעילויות', d: 'תהילים, לימוד תורה, תפילה, מעשים טובים, התנדבות וכל משימה אחרת שתבחרו.' },
  { i: Target, t: 'יעדים סניפיים', d: '10,000 פרקי תהילים? 1,000 מעשים טובים? מגדירים יעד וכולם פועלים יחד כדי להגיע אליו.' },
  { i: Medal, t: 'פרסים שבטיים ואישיים', d: 'ערב פיצה, ערב צ׳יפס ונקנקיות לשבט המנצח או כל פרס אחר שמתאים לסניף שלכם.' },
  { i: Timer, t: 'ספירה לאחור', d: 'כולם יודעים כמה זמן נשאר עד לסיום המבצע ועדיין יכולים להשפיע על התוצאה.' },
]

const steps = [
  ['01', 'מקימים מבצע', 'בוחרים את סוג המבצע, מגדירים שבטים, משימות, ניקוד ופרסים.'],
  ['02', 'שולחים קישור לחניכים', 'משתפים את הקישור בקבוצות השבטיות ובקבוצת הסניף. החניכים נכנסים ומתחילים להשתתף.'],
  ['03', 'מנהלים את המבצע', 'מאשרים דיווחים, עוקבים אחר ההתקדמות, מנהלים הגרלות ורואים מה קורה בכל שבט.'],
]

const quotes = [
  '״בהחלט רעיון מצויין!!! זה נתן לילדים כ״כ מוטיבציה״',
  '״הצלחתם לעודד את החניכים לכזו עשיה חיובית בימים אלו״',
  '״הם הצליחו לגייס את החניכים בצורה מדהימה״',
  '״רעיון מקסים והילדים משתפים פעולה מקסים״',
]

const ideas = ['1,000 מעשים טובים בשבוע', 'אתגר תהילים לרפואת חולה', 'תחרות השבטים של החופש הגדול', 'מבצע לימוד תורה', 'שבוע חסד סניפי', 'תחרות נוכחות בחודש ארגון', 'מבצע למען עם ישראל']

const faqs = [
  ['האם החניכים צריכים להוריד אפליקציה?', 'לא. החניכים נכנסים דרך קישור לאתר המבצע.'],
  ['האם צריך ידע טכנולוגי?', 'לא. המערכת מאפשרת לכם להקים ולנהל את המבצע בעצמכם.'],
  ['האם אפשר לבחור משימות ופרסים משלנו?', 'כן. אתם קובעים את אופי המבצע ואת הכללים שלו.'],
  ['האם אפשר להקים מבצע ללא תחרות בין השבטים?', 'כן. אפשר להקים מבצע שבו כל הסניף פועל יחד להשגת יעד משותף.'],
  ['האם המערכת מתאימה גם לסניפים קטנים?', 'כן. אפשר להתאים את המבצע לגודל הסניף ולאופי הפעילות שלו.'],
  ['אפשר לקבל עזרה בהקמת המבצע?', 'כמובן. אנחנו כאן כדי לעזור לכם להוציא את המבצע לפועל.'],
]

const mine = ['שם המבצע', 'לוגו', 'שמות השבטים', 'משימות', 'ניקוד', 'יעדים', 'פרסים', 'זמני פעילות']

export function BranchesPage() {
  useReveal()
  useEffect(() => { document.title = 'מבצע סניפי עם GiveMitz - תחרות בין השבטים, מעשים טובים והגרלות' }, [])
  return (
    <>
      <ShirtEntrance />
      <SkipLink />
      <header className="brh">
        <div className="container brh__in">
          <Button href={brand.startHref} variant="dark" size="sm">הקימו מבצע</Button>
          <Logo />
        </div>
      </header>
      <main id="main" className="br">
        <section className="brhero">
          <div className="container">
            <p className="eyebrow rv">לסניפים, קומונריות וקומונרים</p>
            <h1 className="h-display brhero__title rv" style={{ ['--i' as string]: 1 }}>
              המבצע הבא של הסניף שלכם
              <b>מתחיל כאן</b>
            </h1>
            <p className="brhero__lead rv" style={{ ['--i' as string]: 2 }}>
              תחרות בין השבטים, מעשים טובים, חידות בקבוצות, הגרלות, פרסים והרבה מורל.
              <br />
              עם גיבמיץ תוכלו להקים ולנהל <strong>מבצע סניפי משלכם</strong>, עם אתר ייעודי וכל הכלים שצריך כדי לעודד את החניכים להשתתף ולעשות טוב.
            </p>
            <div className="brhero__ctas rv" style={{ ['--i' as string]: 3 }}>
              <Button href={brand.startHref} variant="dark" size="lg">הקימו מבצע לסניף שלכם</Button>
              <Button href={DEMO} variant="white" size="lg">צפו במבצע לדוגמה</Button>
            </div>
            <div className="brhero__stats rv" style={{ ['--i' as string]: 4 }}>
              <span><b className="num" data-count="40000">40,000</b>+ פרקי תהילים</span>
              <span><b className="num">6</b> שבטים</span>
              <span>כ־<b className="num">4</b> ימי מבצע</span>
            </div>
          </div>
        </section>

        <section className="brsec" aria-labelledby="br-what">
          <div className="container brwhat">
            <h2 id="br-what" className="h2 rv">
              כמו קמפיין גיוס המונים,
              <b>רק שבמקום לגייס כסף – עושים טוב.</b>
            </h2>
            <div className="brwhat__txt rv" style={{ ['--i' as string]: 1 }}>
              <p className="lead">דמיינו שבוע שבו כל הסניף מתגייס למטרה משותפת.</p>
              <p>השבטים מתחרים ביניהם, החניכים צוברים נקודות, בקבוצות השבטיות מנסים לפתור את החידה היומית, כולם מחכים להגרלת הפיצה ועוקבים אחרי טבלת הדירוג.</p>
              <p>ובינתיים? <strong>אלפי פרקי תהילים, שעות לימוד תורה ומעשים טובים.</strong></p>
              <p>אתם בוחרים את המטרה, המשימות והפרסים. גיבמיץ מספקת לכם את כל הכלים להקמת המבצע ולניהול שלו.</p>
              <Button href={brand.startHref} variant="primary" size="lg">בואו נרים מבצע</Button>
            </div>
          </div>
        </section>

        <section className="brsec" aria-labelledby="br-occ">
          <div className="container">
            <h2 id="br-occ" className="h2 rv">
              תמיד יש סיבה
              <b>למבצע סניפי</b>
            </h2>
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

        <section className="brdark" aria-labelledby="br-tools">
          <div className="container">
            <h2 id="br-tools" className="h2 on-ink rv">
              מה אפשר לשלב
              <b>במבצע שלכם?</b>
            </h2>
            <div className="brtools">
              {tools.map((t, n) => (
                <article key={t.t} className="brtools__item rv" style={{ ['--i' as string]: n % 4 }}>
                  <t.i aria-hidden="true" />
                  <b>{t.t}</b>
                  <p>{t.d}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="brsec" aria-labelledby="br-msgs">
          <div className="container">
            <h2 id="br-msgs" className="h2 rv">
              מה יוצא לקבוצות
              <b>במהלך המבצע?</b>
            </h2>
            <p className="lead rv" style={{ ['--i' as string]: 1 }}>הודעות קצרות שמחזיקות את כל הסניף בעניין, מהפתיחה ועד הסיכום. חלקן מחכות לכם מוכנות בסטודיו עם המספרים של המבצע, ואת כולן אתם שולחים מה-WhatsApp שלכם.</p>
            <div className="rv" style={{ ['--i' as string]: 2 }}><MessagesPhone /></div>
          </div>
        </section>

        <section className="brsec" aria-labelledby="br-mine">
          <div className="container brmine">
            <div>
              <h2 id="br-mine" className="h2 rv">
                המבצע שלכם.
                <b>הכללים שלכם.</b>
              </h2>
              <p className="lead rv" style={{ ['--i' as string]: 1 }}>כל סניף מקבל אתר משלו, בהתאמה לאופי המבצע.</p>
            </div>
            <div className="rv" style={{ ['--i' as string]: 1 }}>
              <p className="brmine__chips-t">הכל לפי הבחירה שלכם:</p>
              <ul className="brmine__chips">{mine.map((m) => <li key={m}>{m}</li>)}</ul>
              <p>אפשר להקים מבצע קצר של יום אחד, תחרות של שבוע או מבצע לאורך תקופה ארוכה יותר.</p>
              <p>אפשר להתחרות בין השבטים, להציב יעד משותף לכל הסניף או לשלב בין השניים.</p>
            </div>
          </div>
        </section>

        <section className="brsec" aria-labelledby="br-steps">
          <div className="container">
            <h2 id="br-steps" className="h2 rv">
              להרים מבצע
              <b>בלי להסתבך</b>
            </h2>
            <p className="lead rv" style={{ ['--i' as string]: 1 }}>לא צריך לדעת לבנות אתר, לנהל טבלאות אקסל או לספור נקודות ידנית.</p>
            <ol className="brsteps">
              {steps.map(([n, t, d], i) => (
                <li key={n} className="brsteps__s rv" style={{ ['--i' as string]: i }}>
                  <span className="brsteps__n num">{n}</span>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </li>
              ))}
            </ol>
            <p className="brsteps__foot rv"><b>כל המבצע מנוהל ממקום אחד.</b></p>
            <div className="brcenter rv"><Button href={brand.startHref} variant="dark" size="lg">התחילו לבנות את המבצע שלכם</Button></div>
          </div>
        </section>

        <section className="brdark brstory" aria-labelledby="br-story">
          <div className="container">
            <p className="eyebrow on-ink rv">מסניף אחד – לכל הסניפים</p>
            <h2 id="br-story" className="h2 on-ink rv" style={{ ['--i' as string]: 1 }}>
              גיבמיץ נולדה
              <b>מתוך צורך אמיתי בשטח.</b>
            </h2>
            <p className="brstory__lead rv" style={{ ['--i' as string]: 2 }}>
              במהלך מבצע עם כלביא, כשלא התאפשר לקיים פעילות סניפית כרגיל, הוקם בסניף אריאל קריית מלאכי ״מבצע סיירת עם כלביא״. תחרות בין ששת השבטים שכללה אמירת תהילים, מעשים טובים, חידות בקבוצות, כפתורי הפתעה, הגרלות פיצה יומיות ופרסים.
            </p>
            <div className="brstory__stats rv" style={{ ['--i' as string]: 3 }}>
              <div><b className="num" data-count="40000">40,000</b><i>+</i><span>פרקי תהילים</span></div>
              <div><b className="num">6</b><span>שבטים</span></div>
              <div><b className="num">כ־4</b><span>ימי מבצע</span></div>
            </div>
            <p className="brstory__lead rv">ההשתתפות של החניכים והתגובות מהשטח הובילו להקמת גיבמיץ – מערכת שמאפשרת לכל סניף להרים מבצע משלו.</p>
            <h3 className="brstory__qt rv">קצת מהתגובות שקיבלנו</h3>
            <div className="brquotes">
              {quotes.map((q, i) => <blockquote key={q} className="rv" style={{ ['--i' as string]: i }}>{q}</blockquote>)}
            </div>
            <div className="brcenter rv"><Button href={DEMO} variant="white" size="lg">צפו במבצע לדוגמה</Button></div>
          </div>
        </section>

        <section className="brsec" aria-labelledby="br-ideas">
          <div className="container">
            <h2 id="br-ideas" className="h2 rv">
              איזה מבצע הייתם
              <b>רוצים להרים?</b>
            </h2>
            <ul className="brideas rv" style={{ ['--i' as string]: 1 }}>{ideas.map((x) => <li key={x}>{x}</li>)}<li className="is-more">או כל רעיון אחר שיש לכם.</li></ul>
          </div>
        </section>

        <section className="faq" id="faq" aria-labelledby="faq-title">
          <div className="container faq__grid">
            <div className="faq__side">
              <h2 id="faq-title" className="h2 rv">שאלות<b>נפוצות.</b></h2>
            </div>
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
                <h2 className="brfinal__t">למה שלא תרימו מבצע כבר השבוע?</h2>
                <p>תחשבו מה הסניף שלכם יכול לעשות בשבוע אחד, כשכל השבטים מתגייסים למטרה משותפת. קצת תחרות, הרבה מורל ובעיקר הרבה עשייה טובה.</p>
                <p><b>אתם מביאים את הרעיון. אנחנו נותנים לכם את הכלים.</b></p>
              </div>
              <div className="brfinal__act">
                <Button href={brand.startHref} variant="dark" size="lg" icon={<ArrowLeft />}>הקימו מבצע לסניף שלכם</Button>
                <a className="brfinal__wa" href={WA} target="_blank" rel="noopener noreferrer">רוצים להתייעץ לפני שמתחילים? דברו איתנו בוואטסאפ</a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
