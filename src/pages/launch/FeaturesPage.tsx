/** #/features: everything the system does, in plain words, each group beside the thing itself. Only what is switched on today. */
import { MEDIA } from '../../config/live'
import { pageTitle } from '../../content/pages'
import { Award, CalendarCheck, Clock, Dices, FileSpreadsheet, Gift, Image, Link2, ListChecks, Lock, MessageCircle, Monitor, Palette, ShieldCheck, Smartphone, Sparkles, Target, Ticket, Trophy, Users, Zap, BookOpen, Presentation, Flag, Building2 } from 'lucide-react'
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
const phone = (at: string | undefined, id: string, title: string) => (
  <div className="fx-ph"><div><Live src={`${window.location.pathname}?stage=${id}#/c/demo`} at={at} width={390} title={title} look={{ plain: true, name: 'המבצע שלנו', description: 'כל מעשה טוב מקדם את הקבוצה.', groupNames: ['נבטים', 'ניצנים', 'מעלות', 'מעפילים'], goalValue: 1960, goal: { label: 'מעשים טובים', target: 3000 }, calm: true }} /></div></div>
)
const pic = (src: string, w: number, h: number, alt: string) => <img className="fx-img" src={src} width={w} height={h} alt={alt} loading="lazy" decoding="async" />

const GROUPS: { id: string; tab: string; a: string; b: string; p: string; tone: string; items: Item[]; show: () => React.ReactNode; /** a second thing to try, under the list */ under?: () => React.ReactNode }[] = [
  { id: 'build', tab: 'בונים', a: 'כמה שאלות,', b: 'והאתר שלכם מוכן.', p: 'לא צריך לדעת לעצב או לתכנת. בוחרים, וזה נבנה.', tone: 'white', show: () => phone(undefined, 'fx1', 'דף קמפיין לדוגמה'), items: [
    [Palette, 'עיצוב לבחירה', MEDIA ? 'בוחרים מראה, צבעים, תמונה ולוגו, והדף נראה שלכם.' : 'בוחרים מראה וצבעים שמתאימים לכם, והדף נראה שלכם.'],
    [Users, 'קבוצות', 'כיתות, שבטים, שכונות או כל חלוקה אחרת.'],
    [Trophy, 'תחרות או ביחד', 'מתחרים בין קבוצות, אישית, או מתקדמים יחד בלי דירוג.'],
    [Target, 'יעד ויעד בונוס', 'מספר אחד גדול שכולם רואים מתקרב.'],
    [Clock, 'זמן מוגדר', 'שעון ספירה לאחור עד סוף המבצע.'],
  ] },
  { id: 'join', tab: 'משתתפים', a: 'נכנסים מקישור,', b: 'ולוחצים "עשיתי!".', p: 'בלי אפליקציה, בלי מייל ובלי סיסמה.', tone: 'sky', show: () => phone('#cp-tasks', 'fx2', 'המשימות בטלפון, לדוגמה'), items: [
    [ListChecks, 'משימות שלכם', 'תהילים, לימוד, מעשים טובים, התנדבות, או כל משימה שתכתבו.'],
    [ShieldCheck, 'אישור לפני ניקוד', 'אתם מאשרים, או מגדירים אישור אוטומטי למה שמתאים.'],
    [Sparkles, 'רמות ויעד אישי', 'כל אחד רואה את ההתקדמות שלו.'],
    [Smartphone, 'כמה אחים, טלפון אחד', 'בוחרים פרופיל ומדווחים בלי להתבלבל.'],
    [Award, 'תעודה בסוף', 'כל משתתף מוריד תעודה עם הנקודות שאושרו לו.'],
  ] },
  { id: 'fun', tab: 'מה שמושך', a: 'הדברים שגורמים', b: 'לחזור גם מחר.', p: 'בוחרים מה להדליק. אפשר לנסות כאן.', tone: 'sun', show: () => <PrizeWheel />, under: () => <QuizShow />, items: [
    [Gift, 'קופסאות הפתעה', 'פותחים קופסה ומגלים מה בפנים.'],
    [Dices, 'גלגל יומי', 'סיבוב אחד ביום, ונקודות או מילה טובה.'],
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
    [Lock, 'פרטיות', 'אפשר להציג ראשי תיבות בלבד, או להסתיר שמות.'],
  ] },
  { id: 'share', tab: 'פרסום', a: 'פרסום טוב,', b: 'שכולם רוצים להיכנס.', p: 'עורך מובנה עם תבניות, בלי תוכנות נוספות.', tone: 'coral', show: () => pic(editor, 1280, 820, 'עורך הפרסומים המובנה עם תבנית פלייר'), items: [
    [Image, 'עורך פליירים', 'תבניות עם המספרים של היום. משנים צבעים, תמונות וטקסט.'],
    [MessageCircle, 'הודעות לוואטסאפ', 'נכתבות מהנתונים העדכניים, ונשאר לשלוח.'],
    [Link2, 'קישור וקוד סריקה', 'לכל קבוצה קישור משלה.'],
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
