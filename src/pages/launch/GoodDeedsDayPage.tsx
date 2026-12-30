/**
 * One day of good deeds (#/for/good-deeds-day), in the colours of the day. First of all for cities: publish it everywhere, get as many deeds
 * as possible in one day, raffle good prizes along the way, announce the number in the evening. The official day is the best date for it.
 */
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { ONE_DAY } from '../../config/oneDay'
import { audienceBySlug } from '../../content/audiences'
import type { OrgKind, TaskKind } from '../../domain/app'
import { seedWizard } from '../../lib/seedWizard'
import flyer from '../../assets/img/real/day-flyer.webp'
import raffle from '../../assets/img/real/day-raffle.webp'
import tv from '../../assets/img/real/day-tv.webp'
import { Card, Rows, type Row } from '../places/Rows'
import { Faq, Final, PlacesNav, fmt, waTo } from '../places/shared'
import { Live } from '../places/Stage'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'
import './good-day.css'

type Who = 'city' | 'school' | 'youth' | 'org'
const WHO: { id: Who; t: string; kind: OrgKind; name: string; all: string; place: string }[] = [
  { id: 'city', t: 'עיר או מועצה', kind: 'community', name: 'יום המעשים הטובים בעיר', all: 'כל העיר', place: 'איך קוראים לעיר?' },
  { id: 'school', t: 'בית ספר', kind: 'school', name: 'יום המעשים הטובים בבית הספר', all: 'כל בית הספר', place: 'איך קוראים לבית הספר?' },
  { id: 'youth', t: 'תנועת נוער', kind: 'youth', name: 'יום המעשים הטובים בסניף', all: 'כל הסניף', place: 'איך קוראים לסניף?' },
  { id: 'org', t: 'ארגון או קהילה', kind: 'nonprofit', name: 'יום המעשים הטובים אצלנו', all: 'כל הקהילה', place: 'איך קוראים לארגון?' },
]
const TEAMS: Record<Who, string[]> = { city: ['בתי ספר', 'תנועות נוער', 'שכונות', 'עמותות'], school: ['כיתות ו׳', 'כיתות ה׳', 'כיתות ד׳', 'כיתות ג׳'], youth: ['נבטים', 'ניצנים', 'מעלות', 'מעפילים'], org: ['צפון', 'מרכז', 'דרום', 'ירושלים'] }
const TASKS: [TaskKind, string, number][] = [['volunteer', 'ביקרתי שכן מבוגר', 1], ['good-deed', 'עזרתי לזר ברחוב', 1], ['good-deed', 'תרמתי מזון או ציוד', 1], ['group', 'ניקינו פינה בשכונה', 1], ['custom', 'התקשרתי למי שלבד', 1], ['good-deed', 'אפיתי למישהו', 1]]
const prep: [string, string][] = [
  ['שבועיים לפני', 'פותחים את היום, בוחרים משימות מהסט המוכן ומגייסים פרסים להגרלות.'],
  ['שבוע לפני', 'מפרסמים בכל מקום: שלטים עם קוד, קבוצות וואטסאפ, בתי ספר ועסקים.'],
  ['בבוקר היום', 'לוחצים הפעלה. כל מי שסורק נכנס, עושה ומדווח.'],
  ['בערב', 'מגרילים את הפרס הגדול ומכריזים כמה מעשים עשיתם יחד.'],
]
const inside = ['אתר ליום שלכם, עם ספירה חיה', 'משימות מוכנות, ואפשר להוסיף', 'הגרלות לפי הדיווחים המאושרים', 'מסך גדול לכיכר או לאולם', 'פליירים, קוד סריקה והודעות מוכנות', 'סיכום ותעודות למחרת']

export function GoodDeedsDayPage() {
  const page = audienceBySlug('good-deeds-day')!
  const [who, setWho] = useState<Who>('city')
  const [name, setName] = useState('')
  const w = WHO.find((x) => x.id === who)!, own = name.trim()
  const open = () => seedWizard({ orgKind: w.kind, name: own ? `יום המעשים הטובים של ${own}` : w.name, focus: 'goodday', hours: 24, competition: who === 'org' ? 'none' : 'group' })
  const ask = waTo(`היי, אנחנו ${own || w.t} ורוצים לעשות יום מעשים טובים. אשמח להצעה`)
  const rows: Row[] = [
    { when: 'לפני', t: 'מפרסמים חזק, בכל מקום', tone: 'coral', d: 'פלייר מוכן בצבעים של היום, קוד סריקה אחד והודעות לוואטסאפ. שמים על שלטי חוצות, בבתי הספר, בעסקים ובקבוצות. מי שסורק כבר בפנים.', list: ['פלייר שאפשר לערוך ולהוריד', 'קישור וקוד סריקה לכל בית ספר או שכונה', 'בלי אפליקציה ובלי הרשמה ארוכה'], pic: <Card src={flyer} w={700} h={700} alt="פלייר מוכן: יום המעשים הטובים, יוצאים לדרך" /> },
    { when: 'במהלך היום', t: 'כולם עושים, והמספר קופץ', tone: 'sun', d: 'שכן מבוגר, זר ברחוב, פינה מוזנחת בשכונה. כל אחד עושה מה שמתאים לו, לוחץ "עשיתי!", ורואה את המספר של כולם עולה.', pic: <div className="gd-ph" inert><div><Live src={`${window.location.pathname}?stage=gd#/c/demo`} at="#cp-tasks" width={390} title="המשימות של היום בטלפון, לדוגמה" look={{ name: own ? `${own} עושה טוב` : 'יום המעשים הטובים', description: `יום אחד. ${w.all} עושה טוב.`, template: 'goodday', coverUrl: '', logoUrl: '', groupNames: TEAMS[who], taskNames: TASKS, goalValue: 3412, goal: { label: 'מעשים טובים', target: 5000 }, plain: true }} /></div></div> },
    { when: 'כדי לדרבן', t: 'מגרילים פרסים שווים', tone: 'spark', d: 'כל מעשה שאושר הוא כרטיס להגרלה. אתם מביאים את הפרסים, אופניים, כרטיסים להופעה או ארוחה זוגית, והמערכת אוספת את הכרטיסים ומגרילה.', list: ['עד חמישה פרסים בהגרלה אחת', 'יותר מעשים, יותר כרטיסים', 'אפשר גם קופסאות הפתעה ותעודות'], pic: <Card src={raffle} w={700} h={705} alt="הגרלה יומית בדף הקמפיין: כל דיווח מאושר הוא כרטיס" /> },
  ]

  return (
    <LaunchShell title={page.title} cta="קבלו הצעה" ctaHref={ask} skin="pl--day">
      <PlacesNav here="day" />
      <section className="gd-hero" aria-labelledby="gd-t">
        <div className="container">
          <h1 id="gd-t">יום אחד. {own || w.all}.<b>כמה שיותר מעשים טובים.</b></h1>
          <p>מפרסמים בכל מקום, כולם יוצאים לעשות טוב, מדווחים מהטלפון, ובערב מכריזים על המספר ומגרילים פרסים.</p>
          <div className="pl-tabs" role="group" aria-label="מי אתם">{WHO.map((x) => <button key={x.id} type="button" aria-pressed={who === x.id} onClick={() => setWho(x.id)}>{x.t}</button>)}</div>
          <div className="pl-try"><input value={name} maxLength={22} onChange={(e) => setName(e.target.value)} placeholder={w.place} aria-label={w.place} autoComplete="off" /><Button href={ask} variant="primary" size="lg">קבלו הצעה ליום שלכם</Button></div>
          <a className="pl-a" href={brand.startHref} onClick={open}>או פתחו יום לניסיון בחינם, עד 10 משתתפים</a>
          <figure className="gd-tv"><img src={tv} width={1360} height={765} alt="המסך הגדול ביום המעשים הטובים: 3,412 מעשים מתוך 5,000, הקבוצות המובילות וקוד להצטרפות" decoding="async" /><figcaption>המסך הגדול, לכיכר, לאולם או ללובי. המספרים לדוגמה.</figcaption></figure>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gd-h">
        <div className="container">
          <div className="pl-how__h gd-h"><h2 id="gd-h" className="h2 rv">איך הופכים יום רגיל<b>ליום שכולם מדברים עליו.</b></h2><p>GiveMitz נותנת את כל מה שצריך ליום אחד גדול: הפרסום, האתר, הספירה, ההגרלות והמסך.</p></div>
          <Rows items={rows} />
        </div>
      </section>

      <section className="gd-night" aria-labelledby="gd-a">
        <div className="container">
          <div><h2 id="gd-a" className="h2">ולמחרת בבוקר,<b>המספר שכולם מעבירים.</b></h2><p>הודעה אחת לתושבים, לעיתונות ולרשתות. ותעודה לכל מי שהוסיף מעשה.</p></div>
          <blockquote><small>הודעה לדוגמה</small><b>אתמול {own ? `ב${own}` : 'אצלנו'} עשינו יחד 3,412 מעשים טובים.</b><p>ביקורים, ארוחות, שיעורי בית עם אח קטן, רחוב אחד נקי יותר. תודה לכל מי שהוסיף אחד.</p></blockquote>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gd-p">
        <div className="container">
          <h2 id="gd-p" className="h2 rv">שבועיים הכנה.<b>יום אחד גדול.</b></h2>
          <ol className="pl-road">{prep.map(([t, d], i) => <li key={t}><b className="num">{i + 1}</b><h3>{t}</h3><p>{d}</p></li>)}</ol>
          <div className="gd-when"><h3>מתי עושים את זה?</h3><p>הכי מומלץ ביום המעשים הטובים הרשמי, שמתקיים בכל שנה באביב: כל הארץ כבר מדברת על זה, וקל יותר לפרסם. אפשר גם בכל יום אחר שחשוב לכם, כמו יום העיר, חנוכת מוסד או יום לזכרו של מישהו.</p></div>
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gd-w"><div className="container"><Wow id="gd-w" more="לעשות עוד אחד?" group="כל קבוצה" first={['box', 'race']} hide={['tv']} /></div></section>

      <section className="pl-sec" aria-labelledby="gd-c">
        <div className="container">
          <h2 id="gd-c" className="h2 rv">יום אחד,<b>תשלום אחד.</b></h2>
          <div className="pl-price">
            <div className="pl-price__n">{ONE_DAY ? <><b className="num">₪{fmt(ONE_DAY.price)}</b><p>ליום שלם, עד <span className="num">{fmt(ONE_DAY.participants)}</span> משתתפים. בלי מנוי.</p></> : <><strong>מחיר ליום, לפי הגודל שלכם</strong><p>משלמים על היום עצמו. בלי מנוי ובלי חיוב שחוזר.</p></>}<Button href={ask} variant="primary" size="lg">{ONE_DAY ? 'להזמין את היום' : 'קבלו הצעה בוואטסאפ'}</Button></div>
            <div><p className="pl-inc">מה כלול, בלי תוספת תשלום</p><ul>{inside.map((x) => <li key={x}><Check aria-hidden="true" />{x}</li>)}</ul></div>
          </div>
        </div>
      </section>
      <div className="pl-gap" />
      <Faq items={page.faqs} />
      <Final t="יום אחד" b="שיזכרו אצלכם." p="אפשר להתחיל בחינם עם הצוות, עד 10 משתתפים ל־72 שעות, ולהרחיב לכולם כשמוכנים.">
        <Button href={ask} variant="dark" size="lg">קבלו הצעה ליום שלכם</Button>
        <a className="final__link" href={brand.startHref} onClick={open}>לפתוח יום לניסיון</a>
        <p className="final__fine">יום המעשים הטובים הוא יוזמה של עמותת רוח טובה. GiveMitz היא מערכת עצמאית שעוזרת לארגונים לנהל את היום אצלם.</p>
      </Final>
    </LaunchShell>
  )
}
