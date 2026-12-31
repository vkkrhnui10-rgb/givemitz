/** Flat posters in the brand's strong colours: one picture, a few words. For occasions, and for what somebody gets. */
import { SwipeDots } from '../../components/ui/Swipe'
import { Award, Book, CalendarHeart, CheckCheck, FileSpreadsheet, Gift, GraduationCap, HandHeart, Heart, House, Landmark, Megaphone, Moon, Shield, Sun, Timer, Trophy, Tv, Users, type LucideIcon } from 'lucide-react'
import './tiles.css'

const ICON: [RegExp, LucideIcon][] = [
  [/מלחמה|ניצחון|לוחמ|חייל/, Shield], [/לזכר|רפואה/, Heart], [/מרחוק|מהבית/, House], [/מעשים הטובים|חסד/, HandHeart], [/יום העיר/, Landmark],
  [/חג/, Gift], [/חופש/, Sun], [/ארגון/, Trophy], [/פתיחת שנה/, GraduationCap], [/מספר אחד/, Megaphone], [/מוסדות/, Landmark], [/שיא/, Tv], [/תהילים/, Book], [/שבת|ערב/, Moon],
  [/מול|תחרות/, Trophy], [/מסך/, Tv], [/אקסל|דיווח|סיכום/, FileSpreadsheet], [/מדריך|יחד|משפח|קהיל/, Users], [/הודעה|פרסום/, Megaphone], [/אישור/, CheckCheck], [/סיום|טקס|הוקרה/, Award], [/דחיפה/, Timer], [/התנדב|נתינה/, HandHeart], [/לימוד|שיעור|שכבה/, Book], [/בין הזמנים/, Sun],
]
const iconOf = (t: string) => ICON.find(([r]) => r.test(t))?.[1] ?? CalendarHeart

export const Tiles = ({ items }: { items: [string, string][] }) => (
  <>
  <ul className={`tiles swp tiles--${items.length}`}>
    {items.map(([t, d]) => { const I = iconOf(t); return <li key={t}><I aria-hidden="true" /><h3>{t}</h3><p>{d}</p></li> })}
  </ul>
  <SwipeDots n={items.length} />
  </>
)
