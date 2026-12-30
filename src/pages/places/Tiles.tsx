/** Flat posters in the brand's strong colours: one picture, a few words. For occasions, and for what somebody gets. */
import { Book, CalendarHeart, Gift, GraduationCap, HandHeart, Heart, House, Landmark, Megaphone, Moon, Shield, Sun, Trophy, Tv, type LucideIcon } from 'lucide-react'
import './tiles.css'

const ICON: [RegExp, LucideIcon][] = [
  [/מלחמה|ניצחון|לוחמ|חייל/, Shield], [/לזכר|רפואה/, Heart], [/מרחוק|מהבית/, House], [/מעשים הטובים|חסד/, HandHeart], [/יום העיר/, Landmark],
  [/חג/, Gift], [/חופש/, Sun], [/ארגון/, Trophy], [/פתיחת שנה/, GraduationCap], [/מספר אחד/, Megaphone], [/מוסדות/, Landmark], [/שיא/, Tv], [/תהילים/, Book], [/שבת|ערב/, Moon],
]
const iconOf = (t: string) => ICON.find(([r]) => r.test(t))?.[1] ?? CalendarHeart

export const Tiles = ({ items }: { items: [string, string][] }) => (
  <ul className={`tiles tiles--${items.length}`}>
    {items.map(([t, d]) => { const I = iconOf(t); return <li key={t}><I aria-hidden="true" /><h3>{t}</h3><p>{d}</p></li> })}
  </ul>
)
