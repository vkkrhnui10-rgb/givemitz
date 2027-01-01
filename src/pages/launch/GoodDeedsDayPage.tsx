/**
 * One day of good deeds (#/for/good-deeds-day), in the colours of the day. First of all for cities: publish it everywhere, get as many deeds
 * as possible in one day, raffle good prizes along the way, announce the number in the evening. The official day is the best date for it.
 */
import { useEmergency } from '../../lib/emergency'
import { WAR_HERO, warLook } from '../../content/emergency'
import { useState, useEffect } from 'react'
import { Check, HandHeart } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { ONE_DAY } from '../../config/oneDay'
import { audienceBySlug } from '../../content/audiences'
import type { OrgKind, TaskKind } from '../../domain/app'
import { seedWizard } from '../../lib/seedWizard'
import { Rows, type Row } from '../places/Rows'
import { Faq, Final, fmt, waTo } from '../places/shared'
import { GroupChat } from '../places/Chat'
import { Live } from '../places/Stage'
import { HeroSide } from '../places/HeroSide'
import { PrizeWheel } from '../places/PrizeWheel'
import { Wow } from '../places/Wow'
import { LaunchShell } from './LaunchShell'
import './good-day.css'

type Who = 'city' | 'school' | 'youth' | 'org'
const WHO: { id: Who; t: string; kind: OrgKind; name: string; all: string; place: string; teams: string }[] = [
  { id: 'city', t: 'עיר או מועצה', kind: 'community', name: 'יום המעשים הטובים בעיר', all: 'כל העיר', place: 'איך קוראים לעיר?', teams: 'בתי הספר, תנועות הנוער והשכונות' },
  { id: 'school', t: 'בית ספר', kind: 'school', name: 'יום המעשים הטובים בבית הספר', all: 'כל בית הספר', place: 'איך קוראים לבית הספר?', teams: 'הכיתות' },
  { id: 'youth', t: 'תנועת נוער', kind: 'youth', name: 'יום המעשים הטובים בסניף', all: 'כל הסניף', place: 'איך קוראים לסניף?', teams: 'השבטים' },
  { id: 'org', t: 'ארגון או קהילה', kind: 'nonprofit', name: 'יום המעשים הטובים אצלנו', all: 'כל הקהילה', place: 'איך קוראים לארגון?', teams: 'הקבוצות' },
]
const TEAMS: Record<Who, string[]> = { city: ['בתי ספר', 'תנועות נוער', 'שכונות', 'עמותות'], school: ['כיתות ו׳', 'כיתות ה׳', 'כיתות ד׳', 'כיתות ג׳'], youth: ['נבטים', 'ניצנים', 'מעלות', 'מעפילים'], org: ['צפון', 'מרכז', 'דרום', 'ירושלים'] }
const TASKS: [TaskKind, string, number][] = [['volunteer', 'ביקרתי שכן מבוגר', 1], ['good-deed', 'עזרתי לזר ברחוב', 1], ['good-deed', 'תרמתי מזון או ציוד', 1], ['group', 'ניקינו פינה בשכונה', 1], ['custom', 'התקשרתי למי שלבד', 1], ['good-deed', 'אפיתי למישהו', 1]]
/** sample standings for the picture of the competition, labelled as a sample on the page */
const RACE = [1240, 1105, 690, 377]
const prep: [string, string][] = [
  ['שבועיים לפני', 'פותחים את היום, בוחרים משימות מהסט המוכן ומגייסים פרסים להגרלות.'],
  ['שבוע לפני', 'מפרסמים בכל מקום: שלטים עם קוד, קבוצות וואטסאפ, בתי ספר ועסקים.'],
  ['בבוקר היום', 'לוחצים הפעלה. כל מי שסורק נכנס, עושה ומדווח.'],
  ['בערב', 'מגרילים את הפרס הגדול ומכריזים כמה מעשים עשיתם יחד.'],
]
const inside = ['אתר ליום שלכם, עם ספירה חיה', 'משימות מוכנות, ואפשר להוסיף', 'הגרלות לפי הדיווחים המאושרים', 'מסך גדול לכיכר או לאולם', 'פליירים, קוד סריקה והודעות מוכנות', 'סיכום ותעודות למחרת']

/** Good Deeds Day 2027: Tuesday 16 March, 7 Adar II 5787. Counts down to its first minute in Israel. */
const DAY_AT = Date.parse('2027-03-16T00:00:00+02:00'), DAY_ENDS = DAY_AT + 86_400_000

function DayCount() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  if (now >= DAY_ENDS) return null
  const left = Math.max(0, Math.floor((DAY_AT - now) / 1000))
  const parts: [number, string][] = [[Math.floor(left / 86400), 'ימים'], [Math.floor(left / 3600) % 24, 'שעות'], [Math.floor(left / 60) % 60, 'דקות'], [left % 60, 'שניות']]
  return (
    <div className="gd-count">
      <p><HandHeart aria-hidden="true" /><b>יום המעשים הטובים</b> יום שלישי, ז׳ באדר ב׳ תשפ״ז · 16.3.2027</p>
      {left > 0
        ? <ul role="timer" aria-label={`עוד ${parts[0][0]} ימים ליום המעשים הטובים`}>{parts.map(([n, t]) => <li key={t} aria-hidden="true"><b className="num">{String(n).padStart(2, '0')}</b><span>{t}</span></li>)}</ul>
        : <strong>זה היום!</strong>}
    </div>
  )
}

export function GoodDeedsDayPage() {
  const page = audienceBySlug('good-deeds-day')!
  const [who, setWho] = useState<Who>('city')
  const [name, setName] = useState('')
  const w = WHO.find((x) => x.id === who)!, own = name.trim()
  const open = () => seedWizard({ orgKind: w.kind, name: own ? `יום המעשים הטובים של ${own}` : w.name, focus: 'goodday', hours: 24, competition: who === 'org' ? 'none' : 'group' })
  const ask = waTo(`היי, אנחנו ${own || w.t} ורוצים לעשות יום מעשים טובים. אשמח להצעה`)
  const war = useEmergency()
  const calm = { name: own ? `${own} עושה טוב` : 'יום המעשים הטובים', description: `יום אחד. ${w.all} עושה טוב.`, template: 'goodday', coverUrl: '', logoUrl: '', groupNames: TEAMS[who], taskNames: TASKS, goalValue: 3412, goal: { label: 'מעשים טובים', target: 5000 }, plain: true }
  const dayLook = war ? { ...warLook(own ? `${own} לניצחון` : 'יום של טוב לניצחון', war), groupNames: TEAMS[who] } : calm
  const rows: Row[] = [
    { when: 'לפני', t: 'מפרסמים חזק, בכל מקום', tone: 'coral', pops: ['הקישור נשלח לקבוצות 📲', '128 כבר נכנסו', 'עוד בית ספר הצטרף'], d: 'פלייר מוכן בצבעים של היום, קוד סריקה אחד והודעות לוואטסאפ. שמים על שלטי חוצות, בבתי הספר, בעסקים ובקבוצות. מי שסורק כבר בפנים.', list: ['פלייר שאפשר לערוך ולהוריד', 'קישור וקוד סריקה לכל בית ספר או שכונה', 'בלי אפליקציה ובלי הרשמה ארוכה'], pic: <GroupChat title={own ? `תושבים · ${own}` : 'קבוצת התושבים'} members="הודעה לדוגמה" av="ת" posts={[
      { id: 'a', me: true, time: '18:00', text: `📣 ביום שלישי ${w.all} עושה טוב!\nיום אחד, כמה שיותר מעשים טובים.\nובין כל מי שמדווח מגרילים אופניים 🚲`, link: 'כניסה ליום המעשים הטובים' },
      { id: 'b', from: 'רותי', time: '18:04', text: 'איזה יופי! הילדים כבר מתכננים לאפות לשכנים 🍪' },
      { id: 'c', from: 'אבי', time: '18:09', text: 'אנחנו בעסק תורמים שני כרטיסים להגרלה 💪' },
    ]} /> },
    { when: 'במהלך היום', t: 'כולם עושים, והמספר קופץ', tone: 'sun', d: 'שכן מבוגר, זר ברחוב, פינה מוזנחת בשכונה. כל אחד עושה מה שמתאים לו, לוחץ "עשיתי!", ורואה את המספר של כולם עולה.', pic: <div className="gd-ph" inert><div><Live pic="gd" src={`${window.location.pathname}?stage=gd#/c/demo`} at="#cp-tasks" width={390} title="המשימות של היום בטלפון, לדוגמה" look={{ ...dayLook, calm: true }} /></div></div> },
    { when: 'כדי לדרבן', t: 'רוצים להדליק עוד יותר? יש במה', tone: 'spark', d: 'לא חייבים כלום, הכל לבחירתכם: גלגל מזל, הגרלות על פרסים, קופסאות הפתעה וחידון חי. כל תוספת כזאת נותנת לעוד אנשים סיבה להיכנס ולעשות.', list: ['עד חמישה פרסים בהגרלה אחת', 'יותר מעשים, יותר כרטיסים', 'גלגל מזל יומי עם נקודות ומילה טובה', 'אפשר גם קופסאות הפתעה ותעודות'], pic: <PrizeWheel /> },
  ]

  return (
    <LaunchShell title={page.title} cta="קבלו הצעה" ctaHref={ask} skin="pl--day">
      <section className="gd-hero spl" aria-labelledby="gd-t">
        <div className="container">
        <div className="spl__t">
          {!war && <DayCount />}
          <h1 id="gd-t">{war ? WAR_HERO.day.a : `יום אחד. ${own || w.all}.`}<b>{war ? WAR_HERO.day.b : 'כמה מעשים טובים נגייס עד הערב?'}</b></h1>
          <p>{war ? WAR_HERO.day.p : <>כל מעשה טוב קופץ למסך, {who === 'org' ? 'כולם רצים ליעד אחד' : `${w.teams} מתחרים`}, ובערב מכריזים כמה גייסתם ביחד.</>}</p>
          <div className="pl-try"><input value={name} maxLength={22} onChange={(e) => setName(e.target.value)} placeholder={w.place} aria-label={w.place} autoComplete="off" /><Button href={ask} variant="primary" size="lg">קבלו הצעה ליום שלכם</Button></div>
          <div className="pl-tabs" role="group" aria-label="מי אתם">{WHO.map((x) => <button key={x.id} type="button" aria-pressed={who === x.id} onClick={() => setWho(x.id)}>{x.t}</button>)}</div>
          <a className="pl-a" href={brand.startHref} onClick={open}>או פתחו יום לניסיון בחינם, עד 10 משתתפים</a>
        </div>
        <HeroSide look={dayLook} pic={war ? undefined : 'day'} />
        </div>
      </section>

      <section className="pl-sec" aria-labelledby="gd-h">
        <div className="container">
          <div className="pl-how__h gd-h"><h2 id="gd-h" className="h2 rv">איך הופכים יום רגיל<b>ליום שכולם מדברים עליו.</b></h2><p>GiveMitz נותנת את כל מה שצריך ליום אחד גדול: הפרסום, האתר, הספירה, ההגרלות והמסך.</p></div>
          <Rows items={rows} />
        </div>
      </section>

      {who !== 'org' && (
        <section className="pl-sec" aria-labelledby="gd-r">
          <div className="container gd-race">
            <div>
              <h2 id="gd-r" className="h2 rv">תחרות טובה<b>מוציאה את כולם מהבית.</b></h2>
              <p>כל קבוצה רואה בכל רגע איפה היא, וכמה חסר לה כדי לעקוף. מי שרוצה לנצח עושה עוד מעשה, ומביא עוד חבר.</p>
              <ul><li><Check aria-hidden="true" />טבלה חיה בדף ובמסך הגדול</li><li><Check aria-hidden="true" />יעד משותף לכולם, לצד התחרות</li><li><Check aria-hidden="true" />פרס לקבוצה המנצחת והגרלות למדווחים</li></ul>
              <Button href={ask} variant="dark" size="lg">רוצים תחרות כזו אצלנו</Button>
            </div>
            <figure>
              <figcaption>{own || w.all}: כך זה נראה בצהריים (לדוגמה)</figcaption>
              <ol>{TEAMS[who].map((t, i) => <li key={t} style={{ ['--w' as string]: `${RACE[i] / RACE[0] * 100}%` }}><b>{t}</b><span className="num">{fmt(RACE[i])}</span><i aria-hidden="true" /></li>)}</ol>
              <p>ביחד: <b className="num">{fmt(RACE.reduce((a, b) => a + b, 0))}</b> מעשים טובים, מתוך יעד של <span className="num">5,000</span></p>
            </figure>
          </div>
        </section>
      )}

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
