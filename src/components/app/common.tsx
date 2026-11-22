import type { ReactNode } from 'react'
import { BookOpen, CalendarCheck, HandHeart, HeartHandshake, Lightbulb, ScrollText, Sparkles, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Campaign, Color, TaskKind, TemplateId } from '../../domain/app'
import { TASK_LABEL } from '../../domain/app'
import { WordMark } from '../ui/Logo'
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
export const taskLabel = (k: TaskKind) => TASK_LABEL[k]

export function KindIcon({ kind, size = 40 }: { kind: TaskKind; size?: number }) {
  const m = TASK_META[kind]
  const I = m.icon
  return <span className="kind-ico" style={{ width: size, height: size, ['--c' as string]: `var(--${m.color})` }} aria-hidden="true"><I size={size * 0.48} /></span>
}

export const tplClass = (t: TemplateId) => `tpl tpl-${t}`

export function AppBar({ children, center, home = '#' }: { children?: ReactNode; center?: ReactNode; home?: string }) {
  return (
    <header className="appbar">
      <a href={home} className="appbar__logo" aria-label="GiveMitz, לדף הבית"><WordMark /></a>
      {center && <div className="appbar__center">{center}</div>}
      <div className="appbar__end">{children}</div>
    </header>
  )
}

/** Live mini preview of the public campaign page. Used in wizard + settings. */
export function CampaignPreview({ c }: { c: Pick<Campaign, 'name' | 'template' | 'taskKinds' | 'goal' | 'groups' | 'competition' | 'description'> }) {
  const showGroups = (c.competition === 'group' || c.competition === 'both') && c.groups.some((g) => g.name.trim())
  return (
    <div className={`pv ${tplClass(c.template)}`} aria-label="תצוגה מקדימה של דף הקמפיין">
      <div className="pv__notch" aria-hidden="true" />
      <div className="pv__hero">
        <span className="pv__live"><i className="ui-dot" /> תצוגה מקדימה</span>
        <b className="pv__name">{c.name.trim() || 'שם הקמפיין'}</b>
        <span className="pv__cd">{['03', '14', '22', '08'].map((v, i) => <i key={i} className="num">{v}</i>)}</span>
      </div>
      <div className="pv__body">
        {c.goal && (
          <div className="pv__goal">
            <span><b className="num">0</b> / <span className="num">{c.goal.target.toLocaleString('he-IL')}</span> {c.goal.label || 'מעשים טובים'}</span>
            <i><u /></i>
          </div>
        )}
        <div className="pv__tasks">
          {(c.taskKinds.length ? c.taskKinds : (['good-deed'] as TaskKind[])).slice(0, 4).map((k) => (
            <span key={k} className="pv__task"><KindIcon kind={k} size={24} /><span className="ui-ellipsis">{TASK_META[k].title}</span><em className="num">+{TASK_META[k].points}</em></span>
          ))}
        </div>
        {showGroups && (
          <div className="pv__groups">
            {c.groups.filter((g) => g.name.trim()).slice(0, 4).map((g) => <span key={g.id} style={{ ['--c' as string]: `var(--${g.color})` }}><i />{g.name}</span>)}
          </div>
        )}
      </div>
    </div>
  )
}
