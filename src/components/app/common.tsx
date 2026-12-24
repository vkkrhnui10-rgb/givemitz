import type { ReactNode } from 'react'
import { BookOpen, CalendarCheck, HandHeart, HeartHandshake, Lightbulb, ScrollText, Sparkles, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Color, TaskKind, TemplateId } from '../../domain/app'
import { WordMark } from '../ui/Logo'
import { SkipLink } from '../ui/a11y'
import './app.css'

export const TASK_META: Record<TaskKind, { icon: LucideIcon; color: Color; hint: string; title: string; points: number }> = {
  tehillim: { icon: ScrollText, color: 'sky', hint: 'פרקים, ספר שלם או תהילים יומי', title: 'פרק תהילים', points: 10 },
  torah: { icon: BookOpen, color: 'spark', hint: 'שיעור, חברותא או לימוד עצמי', title: 'חצי שעה לימוד', points: 20 },
  'good-deed': { icon: HandHeart, color: 'coral', hint: 'עזרה, חסד ומילה טובה', title: 'מעשה טוב', points: 15 },
  volunteer: { icon: HeartHandshake, color: 'spark', hint: 'שעות התנדבות בקהילה', title: 'שעת התנדבות', points: 30 },
  quiz: { icon: Lightbulb, color: 'sun', hint: 'חידות ושאלות עם תשובה', title: 'חידה יומית', points: 25 },
  group: { icon: Users, color: 'sky', hint: 'משימה שכל הקבוצה עושה יחד', title: 'משימה קבוצתית', points: 40 },
  event: { icon: CalendarCheck, color: 'coral', hint: 'הגעה לפעולה, שיעור או אירוע', title: 'הגעה לאירוע', points: 20 },
  custom: { icon: Sparkles, color: 'sun', hint: 'כל רעיון אחר שלכם', title: 'משימה מיוחדת', points: 15 },
}

export function KindIcon({ kind, size = 40 }: { kind: TaskKind; size?: number }) {
  const m = TASK_META[kind]
  const I = m.icon
  return <span className="kind-ico" style={{ width: size, height: size, ['--c' as string]: `var(--${m.color})` }} aria-hidden="true"><I size={size * 0.48} /></span>
}

export const tplClass = (t: TemplateId) => `tpl tpl-${t}`

export function AppBar({ children, center, home = '#', skip = true }: { children?: ReactNode; center?: ReactNode; home?: string; skip?: boolean }) {
  return (
    <header className="appbar">
      {skip && <SkipLink />}
      <a href={home} className="appbar__logo" aria-label="GiveMitz, לדף הבית"><WordMark /></a>
      {center && <div className="appbar__center">{center}</div>}
      <div className="appbar__end">{children}</div>
    </header>
  )
}
