/** Everything else the system does, at a glance: a name and a picture each, no paragraphs. Only what is really there. */
import { Award, CalendarCheck, Dices, Flag, HandHelping, Image, ListChecks, MessageCircle, Palette, Target, Timer, UserCheck, type LucideIcon } from 'lucide-react'
import './more.css'

const MORE: [LucideIcon, string][] = [
  [Timer, 'שעת כפל'], [Dices, 'הגרלות פרסים'], [CalendarCheck, 'אתגר יומי'], [HandHelping, 'מבצע תהילים'], [Flag, 'אבני דרך'], [Award, 'תעודה לכל משתתף'],
  [Image, 'מודעות שנוצרות לבד'], [MessageCircle, 'הודעות לוואטסאפ'], [Target, 'יעד משותף'], [UserCheck, 'מדריך לכל קבוצה'], [ListChecks, 'אישור דיווחים יחד'], [Palette, 'עיצוב בצבעים שלכם'],
]
export const More = () => (
  <div className="more">
    <p className="more__t"><b>ויש עוד הרבה.</b> <a href="#/c/demo">להיכנס לקמפיין לדוגמה</a></p>
    <ul>{MORE.map(([I, t]) => <li key={t}><I aria-hidden="true" />{t}</li>)}</ul>
  </div>
)
