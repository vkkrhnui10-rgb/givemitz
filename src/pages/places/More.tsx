/** Everything else the system does, at a glance: a colour, a picture and a name each. Only what is really there. */
import { Award, BellRing, BookOpen, CalendarDays, CheckCheck, Download, Flag, Gift, HelpCircle, Image, Medal, Palette, Target, Timer, Trophy, Users, type LucideIcon } from 'lucide-react'
import './more.css'

type Tone = 'coral' | 'sun' | 'spark' | 'sky'
const MORE: [string, LucideIcon, Tone][] = [
  ['הגרלות', Gift, 'coral'], ['תחרות בין קבוצות', Trophy, 'sun'], ['שעת כפל', Timer, 'spark'], ['חידות ושאלות', HelpCircle, 'sky'],
  ['הישגים ותגים', Medal, 'sun'], ['מבצע תהילים', BookOpen, 'coral'], ['צוות ומדריכי קבוצות', Users, 'sky'], ['אישור דיווחים', CheckCheck, 'spark'],
  ['מודעות שנוצרות לבד', Image, 'coral'], ['הודעות מוכנות לוואטסאפ', BellRing, 'sun'], ['עיצוב אישי', Palette, 'spark'], ['יעד משותף', Target, 'sky'],
  ['אבני דרך', Flag, 'sun'], ['לוח זמנים וספירה לאחור', CalendarDays, 'coral'], ['תעודה לכל משתתף', Award, 'sky'], ['ייצוא לאקסל', Download, 'spark'],
]
export const More = () => (
  <div className="more">
    <h3 className="more__t">ועוד הרבה <b>כלים שעושים כיף</b></h3>
    <ul>{MORE.map(([t, I, c]) => <li key={t} style={{ ['--c' as string]: `var(--${c})`, ['--on' as string]: c === 'spark' ? 'var(--on-color)' : 'var(--ink-deep)' }}><i aria-hidden="true"><I /></i><span>{t}</span></li>)}</ul>
    <p><a href="#/c/demo">להיכנס לקמפיין לדוגמה</a></p>
  </div>
)
