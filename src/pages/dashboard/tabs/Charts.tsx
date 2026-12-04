import { useMemo } from 'react'
import { BarChart3, CalendarDays, PieChart } from 'lucide-react'
import type { TaskKind } from '../../../domain/app'
import { TASK_LABEL } from '../../../domain/app'
import { TASK_META } from '../../../components/app/common'
import { DemoBadge, Empty, num } from '../../../components/ui/kit'
import { isExample, useDash } from '../ctx'

const DAY = 864e5
const dayName = (d: Date) => ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'][d.getDay()]

/** Example series for the demo campaign only. Labeled in the UI. */
const DEMO_WEEK = { ok: [12, 18, 9, 22, 30, 26, 14], wait: [2, 1, 3, 0, 4, 2, 5] }
const DEMO_KINDS: Partial<Record<TaskKind, number>> = { tehillim: 420, 'good-deed': 310, torah: 250, volunteer: 120, quiz: 90, group: 58 }

export function WeekChart() {
  const { c, reports } = useDash()
  const ex = isExample(c)
  const days = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    return Array.from({ length: 7 }, (_, i) => {
      const start = today.getTime() - (6 - i) * DAY
      const rs = (reports.data ?? []).filter((r) => r.createdAt >= start && r.createdAt < start + DAY)
      return {
        d: new Date(start),
        ok: (ex ? DEMO_WEEK.ok[i] : 0) + rs.filter((r) => r.status === 'approved').length,
        wait: (ex ? DEMO_WEEK.wait[i] : 0) + rs.filter((r) => r.status === 'pending').length,
      }
    })
  }, [reports.data, ex])
  const max = Math.max(1, ...days.map((x) => x.ok + x.wait))
  const total = days.reduce((s, x) => s + x.ok, 0)
  return (
    <section className="ui-card ch">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title"><BarChart3 size={18} /> פעילות בשבוע האחרון</h2><p className="ui-card__sub"><b className="num">{num(total)}</b> משימות אושרו</p></div>
        {ex && <DemoBadge>לדוגמה</DemoBadge>}
      </div>
      {total === 0 && days.every((x) => !x.wait) ? <Empty icon={<BarChart3 />} title="הגרף יתמלא עם הדיווחים">כל יום יקבל עמודה, ותראו מתי המשתתפים הכי פעילים.</Empty> : (
        <>
          <div className="ch__bars" role="img" aria-label={`פעילות שבועית: ${days.map((x) => `${dayName(x.d)} ${x.ok}`).join(', ')}`}>
            {days.map((x, i) => (
              <div key={i} className={`ch__col ${i === 6 ? 'is-today' : ''}`} title={`${x.ok} אושרו${x.wait ? `, ${x.wait} ממתינים` : ''}`}>
                <span className="ch__v num">{x.ok}</span>
                <span className="ch__stack" style={{ height: `${((x.ok + x.wait) / max) * 100}%`, ['--i' as string]: i }}>
                  {x.wait > 0 && <i className="ch__wait" style={{ flex: x.wait }} />}
                  <i className="ch__ok" style={{ flex: Math.max(x.ok, 0.001) }} />
                </span>
                <small>{i === 6 ? 'היום' : dayName(x.d)}</small>
              </div>
            ))}
          </div>
          <div className="ch__legend"><span><i className="ch__ok" /> אושרו</span><span><i className="ch__wait" /> ממתינים</span></div>
        </>
      )}
    </section>
  )
}

export function KindDonut() {
  const { c, reports } = useDash()
  const ex = isExample(c)
  const rows = useMemo(() => {
    const m = new Map<TaskKind, number>()
    if (ex) Object.entries(DEMO_KINDS).forEach(([k, v]) => m.set(k as TaskKind, v!))
    ;(reports.data ?? []).filter((r) => r.status !== 'rejected').forEach((r) => { const t = c.tasks.find((x) => x.id === r.taskId); if (t) m.set(t.kind, (m.get(t.kind) ?? 0) + 1) })
    return [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n)
  }, [reports.data, c.tasks, ex])
  const total = rows.reduce((s, r) => s + r.n, 0)
  const R = 54, C = 2 * Math.PI * R
  let acc = 0
  return (
    <section className="ui-card ch">
      <div className="ui-card__head"><h2 className="ui-card__title"><PieChart size={18} /> מה עושים הכי הרבה</h2>{ex && <DemoBadge>לדוגמה</DemoBadge>}</div>
      {total === 0 ? <Empty icon={<PieChart />} title="עוד אין נתונים">אחרי הדיווחים הראשונים תראו אילו משימות הכי אהובות.</Empty> : (
        <div className="ch__donut">
          <div className="ch__ring">
            <svg viewBox="0 0 140 140" aria-hidden="true">
              <circle cx="70" cy="70" r={R} fill="none" stroke="var(--line-2)" strokeWidth="16" />
              {rows.map((r) => {
                const len = (r.n / total) * C
                const el = <circle key={r.k} cx="70" cy="70" r={R} fill="none" stroke={`var(--${TASK_META[r.k].color})`} strokeWidth="16" strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-acc} transform="rotate(-90 70 70)" />
                acc += len
                return el
              })}
            </svg>
            <span><b className="num">{num(total)}</b><small>דיווחים</small></span>
          </div>
          <ul className="ch__list">
            {rows.slice(0, 5).map((r) => (
              <li key={r.k}><i style={{ background: `var(--${TASK_META[r.k].color})` }} /><span className="ui-ellipsis">{TASK_LABEL[r.k]}</span><b className="num">{Math.round((r.n / total) * 100)}%</b></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

export function CampaignCalendar() {
  const { c } = useDash()
  const start = new Date(c.entitlement.activatedAt ?? c.startsAt)
  const end = c.entitlement.expiresAt ? new Date(c.entitlement.expiresAt) : new Date(start.getTime() + c.durationHours * 36e5)
  const today = new Date()
  const base = today >= start && today <= end ? today : start
  const y = base.getFullYear(), m = base.getMonth()
  const first = new Date(y, m, 1).getDay()
  const daysIn = new Date(y, m + 1, 0).getDate()
  const cells = [...Array.from({ length: first }, () => null), ...Array.from({ length: daysIn }, (_, i) => i + 1)]
  const dayStart = (d: number) => new Date(y, m, d).getTime()
  const s0 = new Date(start); s0.setHours(0, 0, 0, 0)
  const inRange = (d: number) => dayStart(d) >= s0.getTime() && dayStart(d) <= end.getTime()
  const isToday = (d: number) => d === today.getDate() && m === today.getMonth() && y === today.getFullYear()
  const left = Math.ceil((end.getTime() - Date.now()) / DAY)
  return (
    <section className="ui-card ch">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title"><CalendarDays size={18} /> {base.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })}</h2><p className="ui-card__sub">{c.state === 'active' && left > 0 ? <>עוד <b className="num">{left}</b> ימים לקמפיין</> : c.state === 'ready' ? 'הימים יסומנו מרגע ההפעלה' : 'ימי הקמפיין מסומנים'}</p></div>
      </div>
      <div className="cal" role="group" aria-label="לוח ימי הקמפיין">
        {['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map((d) => <span key={d} className="cal__h">{d}</span>)}
        {cells.map((d, i) => d === null ? <span key={i} /> : (
          <span key={i} className={`cal__d ${inRange(d) ? 'is-on' : ''} ${isToday(d) ? 'is-today' : ''} ${inRange(d) && !inRange(d - 1) ? 'is-first' : ''} ${inRange(d) && !inRange(d + 1) ? 'is-last' : ''}`}><span className="num">{d}</span></span>
        ))}
      </div>
    </section>
  )
}
