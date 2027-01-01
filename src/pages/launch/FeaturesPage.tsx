/** #/features: everything the system does, in plain words, each group beside the thing itself. Only what is switched on today. */
import { MEDIA } from '../../config/live'
import { pageTitle } from '../../content/pages'
import { Award, BarChart3, Bot, CalendarCheck, Clock, Dices, FileSpreadsheet, Flame, Gift, Image, Link2, ListChecks, Lock, MessageCircle, Monitor, Palette, Search, ShieldCheck, Smartphone, Sparkles, Target, Ticket, Trophy, Users, Wand2, Zap, BookOpen, Presentation, Flag, Building2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import attendance from '../../assets/img/school/attendance.webp'
import editor from '../../assets/img/real/editor.webp'
import cityTv from '../../assets/img/real/city-tv.webp'
import { QuizShow } from '../../components/quiz/QuizShow'
import { Live } from '../places/Stage'
import { PrizeWheel } from '../places/PrizeWheel'
import { still } from '../places/shared'
import { LaunchShell } from './LaunchShell'
import './features-page.css'

type Item = [LucideIcon, string, string]
/** Every small thing that can be switched on, each with the line the participants really see. */
const SMALL: [string, string, string][] = [
  ['אתגר יומי', 'משימה אחת שמתחלפת כל יום, בנקודות כפולות.', 'אתגר היום: 3 פרקים לפני השינה'],
  ['כפתור הפתעה', 'פעם ביום: בונוס, משימת בזק או מילה טובה.', '🎁 ההפתעה של היום מחכה'],
  ['התראות על קבוצות', 'עדכון קצר כשקבוצה עוקפת או מגיעה ליעד.', 'התמרים עקפו את הזיתים!'],
  ['אבני דרך', 'רגע חגיגה בכל רבע מהדרך ליעד.', '🎉 עברנו חצי מהיעד!'],
  ['היכל תהילה', 'המובילים של היום ושל כל הקמפיין.', '👑 יוסף מ. מוביל היום'],
  ['הודעות מנהל', 'הודעה שלכם בראש דף הקמפיין.', 'מחר בשמונה: פעולה מיוחדת'],
  ['הישגים ותגים', 'תגים על רצף, כמות וגיוון. ניתנים לבד.', '🏅 רצף 3 ימים'],
  ['פרסים', 'כולם רואים על מה מתחרים. החלוקה אצלכם.', 'פרס לקבוצה המנצחת: פיצה'],
  ['משימות בזק', 'משימה שפתוחה לזמן קצר, עם שעון עצר.', '⚡ נשארו 14 דקות'],
  ['חידות', 'מי שעונה נכון מקבל את הנקודות מיד.', 'מי בנה את המשכן?'],
  ['בונוס אישי', 'נקודות מכם, עם סיבה שכתבתם.', 'בונוס 50 ליוסי על הגעה לפעולה'],
  ['דמויות', 'דמות קטנה ליד כל שם.', '🦁 🐧 🦊 🐻'],
]
const Extras = () => <ul className="fx-small" aria-label="עוד תוספות">{SMALL.map(([t, d, say]) => <li key={t}><p className="fx-say" aria-hidden="true">{say}</p><h3>{t}</h3><p>{d}</p></li>)}</ul>
const FLYERS = Object.values(import.meta.glob<string>('../../assets/img/flyers/*.webp', { eager: true, query: '?url', import: 'default' }))
const Flyers = () => <div className="fx-fly"><p>אותו מבצע, אותם מספרים. <b>לחיצה אחת, עיצוב אחר.</b></p><ul>{FLYERS.map((x) => <li key={x}><img src={x} width={360} height={360} alt="" loading="lazy" decoding="async" /></li>)}</ul></div>

const phone = (at: string | undefined, id: 'fx1' | 'fx2', title: string) => (
  <div className="fx-ph"><div><Live pic={id} src={`${window.location.pathname}?stage=${id}#/c/demo`} at={at} width={390} title={title} look={{ plain: true, name: 'המבצע שלנו', description: 'כל מעשה טוב מקדם את הקבוצה.', groupNames: ['נבטים', 'ניצנים', 'מעלות', 'מעפילים'], goalValue: 1960, goal: { label: 'מעשים טובים', target: 3000 }, calm: true }} /></div></div>
)
const pic = (src: string, w: number, h: number, alt: string) => <img className="fx-img" src={src} width={w} height={h} alt={alt} loading="lazy" decoding="async" />

const GROUPS: { id: string; tab: string; a: string; b: string; p: string; tone: string; items: Item[]; show: () => React.ReactNode; /** a second thing to try, under the list */ under?: () => React.ReactNode }[] = [
  { id: 'build', tab: 'בונים', a: 'כמה שאלות,', b: 'והאתר שלכם מוכן.', p: 'לא צריך לדעת לעצב או לתכנת. בוחרים, וזה נבנה.', tone: 'white', show: () => phone(undefined, 'fx1', 'דף קמפיין לדוגמה'), items: [
    [Palette, 'עיצוב לבחירה', MEDIA ? 'בוחרים מראה, צבעים, תמונה ולוגו, והדף נראה שלכם.' : 'בוחרים מראה וצבעים שמתאימים לכם, והדף נראה שלכם.'],
    [Wand2, 'כותבים במילים, והקמפיין נבנה', 'מתארים את הרעיון בכמה משפטים, ומקבלים הצעה מלאה לעריכה.'],
    [Users, 'קבוצות', 'כיתות, שבטים, שכונות או כל חלוקה אחרת.'],
    [Trophy, 'תחרות או ביחד', 'מתחרים בין קבוצות, אישית, או מתקדמים יחד בלי דירוג.'],
    [Target, 'יעד ויעד בונוס', 'מספר אחד גדול שכולם רואים מתקרב.'],
    [Clock, 'זמן מוגדר', 'שעון ספירה לאחור עד סוף המבצע.'],
    [Search, 'מופיע גם בגוגל', 'בוחרים אם לאפשר למצוא את הקמפיין בחיפוש.'],
  ] },
  { id: 'join', tab: 'משתתפים', a: 'נכנסים מקישור,', b: 'ולוחצים "עשיתי!".', p: 'בלי אפליקציה, בלי מייל ובלי סיסמה.', tone: 'sky', show: () => phone('#cp-tasks', 'fx2', 'המשימות בטלפון, לדוגמה'), items: [
    [ListChecks, 'משימות שלכם', 'תהילים, לימוד, מעשים טובים, התנדבות, או כל משימה שתכתבו.'],
    [ShieldCheck, 'אישור לפני ניקוד', 'אתם מאשרים, או מגדירים אישור אוטומטי למה שמתאים.'],
    [Sparkles, 'רמות ויעד אישי', 'כל אחד רואה את ההתקדמות שלו.'],
    [Flame, 'רצף יומי', 'כמה ימים ברצף עשיתי טוב. רק לעצמו, לא בדירוג.'],
    [Smartphone, 'כמה אחים, טלפון אחד', 'בוחרים פרופיל ומדווחים בלי להתבלבל.'],
    [Award, 'תעודה בסוף', 'כל משתתף מוריד תעודה עם הנקודות שאושרו לו.'],
  ] },
  { id: 'fun', tab: 'מה שמושך', a: 'הדברים שגורמים', b: 'לחזור גם מחר.', p: 'בוחרים מה להדליק. אפשר לנסות כאן.', tone: 'sun', show: () => <PrizeWheel />, under: () => <><QuizShow /><Extras /></>, items: [
    [Gift, 'קופסאות הפתעה', 'פותחים קופסה ומגלים מה בפנים.'],
    [Dices, 'גלגל מזל יומי', 'סיבוב אחד ביום, ונקודות או מילה טובה.'],
    [Presentation, 'חידון חי', 'אתם מנחים, וכולם עונים מהטלפון.'],
    [Ticket, 'הגרלות', 'כל דיווח מאושר הוא כרטיס להגרלה.'],
    [Zap, 'שעת כפל', 'שעה אחת של נקודות כפולות, כשצריך דחיפה.'],
    [BookOpen, 'ספר תהילים משותף', 'כל אחד לוקח פרק, ורואים את הספר מתמלא.'],
  ] },
  { id: 'run', tab: 'ניהול', a: 'אתם מנהלים', b: 'ממקום אחד.', p: 'מהטלפון או מהמחשב, גם עם צוות.', tone: 'white', show: () => pic(attendance, 1100, 568, 'טבלת נוכחות לפי כיתה'), items: [
    [ShieldCheck, 'אישור מהיר', 'כל דיווח לבדו, או הרבה בבת אחת.'],
    [Users, 'צוות ומדריכים', 'כל מדריך רואה ומאשר את הקבוצה שלו.'],
    [CalendarCheck, 'נוכחות לבתי ספר', 'המורה מסמנת את הכיתה בלחיצה.'],
    [Building2, 'מבצע עירוני', 'כל המוסדות בעיר על לוח אחד.'],
    [FileSpreadsheet, 'ייצוא לאקסל', 'משתתפים ונקודות בקובץ אחד.'],
    [BarChart3, 'נתונים וגרפים', 'מי פעיל, מתי מדווחים ואיזו קבוצה צריכה עידוד.'],
    [Bot, 'אוטומציות', 'קובעים מתי ומה קורה, והמערכת עושה לבד.'],
    [Lock, 'פרטיות', 'אפשר להציג ראשי תיבות בלבד, או להסתיר שמות.'],
  ] },
  { id: 'share', tab: 'פרסום', a: 'פרסום טוב,', b: 'שכולם רוצים להיכנס.', p: 'עורך מובנה עם תבניות, בלי תוכנות נוספות.', tone: 'coral', show: () => pic(editor, 1280, 820, 'עורך הפרסומים המובנה עם תבנית פלייר'), under: () => <Flyers />, items: [
    [Image, 'עורך פליירים', 'עשרות תבניות עם המספרים של היום. משנים צבעים, גופנים, תמונות וטקסט.'],
    [MessageCircle, 'הודעות לוואטסאפ', 'נכתבות מהנתונים העדכניים, ונשאר לשלוח.'],
    [Link2, 'קישור וקוד סריקה', 'לכל קבוצה קישור משלה.'],
    [Award, 'תעודות', 'תעודה מעוצבת לכל משתתף, מוכנה להדפסה.'],
  ] },
  { id: 'screen', tab: 'מסך גדול', a: 'וביום הגדול,', b: 'על המסך מול כולם.', p: 'מחברים מחשב למקרן, והוא מתעדכן לבד.', tone: 'ink', show: () => pic(cityTv, 1360, 765, 'מסך גדול עם דירוג המוסדות, לדוגמה'), items: [
    [Monitor, 'טבלה ויעד', 'הדירוג, היעד וההודעות מתחלפים לבד.'],
    [Flag, 'טקס סיום', 'מכריזים מי ניצח ומה השגתם יחד.'],
  ] },
]

export function FeaturesPage() {
  const go = (id: string) => document.getElementById(`fx-${id}`)?.scrollIntoView({ behavior: still() ? 'auto' : 'smooth' })
  return (
    <LaunchShell title={pageTitle('features')}>
      <section className="fx-hero" aria-labelledby="fx-t">
        <div className="container">
          <h1 id="fx-t">כל מה שיש<b>ב־GiveMitz.</b></h1>
          <p>מהקמת המבצע ועד טקס הסיום. בוחרים מה מעניין אתכם:</p>
          <nav aria-label="קפיצה לנושא">{GROUPS.map((g) => <button key={g.id} type="button" className={`fx-chip fx--${g.tone}`} onClick={() => go(g.id)}>{g.tab}</button>)}</nav>
        </div>
      </section>
      {GROUPS.map((g, i) => (
        <section key={g.id} id={`fx-${g.id}`} className={`fx-sec fx--${g.tone}${i % 2 ? ' fx-sec--flip' : ''}`} aria-labelledby={`fx-h-${g.id}`}>
          <div className="container fx-sec__in">
            <div className="fx-t">
              <h2 id={`fx-h-${g.id}`} className="h2 rv">{g.a}<b>{g.b}</b></h2>
              <p className="fx-lead">{g.p}</p>
              <ul className="fx-list">{g.items.map(([I, t, d]) => <li key={t}><I aria-hidden="true" /><div><h3>{t}</h3><p>{d}</p></div></li>)}</ul>
            </div>
            <div className="fx-show">{g.show()}</div>
            {g.under && <div className="fx-under">{g.under()}</div>}
          </div>
        </section>
      ))}
      <section className="fx-end">
        <div className="container">
          <h2 className="h2">נשאר רק<b>להתחיל.</b></h2>
          <p>בחינם עם עד 10 משתתפים ל־72 שעות.</p>
          <Button href={brand.startHref} variant="primary" size="lg">פתחו קמפיין בחינם</Button>
          <a href="#/pricing">מסלולים ומחירים</a>
        </div>
      </section>
    </LaunchShell>
  )
}
