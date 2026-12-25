import { count } from '../../../lib/count'
import { useMemo } from 'react'
import { BarChart3, CalendarDays, PieChart } from 'lucide-react'
import type { TaskKind } from '../../../domain/app'
import { TASK_LABEL } from '../../../domain/app'
import { TASK_META } from '../../../components/app/common'
import { DemoBadge, Empty, Skel, num } from '../../../components/ui/kit'
import { errorText } from '../../../lib/errors'
import { useAnalytics } from '../../../features/ops/useAnalytics'
import { isExample, useDash } from '../ctx'

const DAY = 864e5

/**
 * ws-ops (R58): both charts read the campaign analytics aggregate (server-side in live, the full local store in demo),
 * never the pending-reports list (which is capped at 200 rows and holds pending reports only).
 */
const dowName = (date: string) => ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'][new Date(`${date}T12:00:00Z`).getUTCDay()]

export function WeekChart() {
  const { c } = useDash()
  const an = useAnalytics(c)
  const ex = isExample(c)
  // always the last 7 days ending today (in the campaign's time zone), so a young campaign still shows a full week
  const days = useMemo(() => {
    const by = new Map((an.data?.byDay ?? []).map((d) => [d.date, d]))
    const tz = an.data?.timezone || 'Asia/Jerusalem'
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz })
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date(Date.parse(`${today}T12:00:00Z`) - (6 - i) * 86_400_000).toISOString().slice(0, 10)
      const d = by.get(date)
      return { date, ok: d?.approved ?? 0, wait: d?.pending ?? 0 }
    })
  }, [an.data])
  const max = Math.max(1, ...days.map((x) => x.ok + x.wait))
  const total = days.reduce((s, x) => s + x.ok, 0)
  return (
    <section className="ui-card ch">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title"><BarChart3 size={18} /> פעילות בשבוע האחרון</h2><p className="ui-card__sub">{an.loading && !an.data ? '…' : <><b className="num">{num(total)}</b> משימות אושרו</>}</p></div>
        {ex && <DemoBadge>לדוגמה</DemoBadge>}
      </div>
      {an.loading && !an.data ? <Skel h={150} r={12} /> : an.error ? <Empty alert icon={<BarChart3 />} title="הגרף לא נטען">{errorText(an.error)}</Empty> : total === 0 && days.every((x) => !x.wait) ? <Empty icon={<BarChart3 />} title="הגרף יתמלא עם הדיווחים">כל יום יקבל עמודה, ותראו מתי המשתתפים הכי פעילים.</Empty> : (
        <>
          <div className="ch__bars" role="img" aria-label={`פעילות שבועית: ${days.map((x) => `${dowName(x.date)} ${x.ok}`).join(', ')}`}>
            {days.map((x, i) => (
              <div key={x.date} className={`ch__col ${i === days.length - 1 ? 'is-today' : ''}`} title={`${x.ok} אושרו${x.wait ? `, ${x.wait} ממתינים` : ''}`}>
                <span className="ch__v num">{x.ok}</span>
                <span className="ch__stack" style={{ height: `${((x.ok + x.wait) / max) * 100}%`, ['--i' as string]: i }}>
                  {x.wait > 0 && <i className="ch__wait" style={{ flex: x.wait }} />}
                  <i className="ch__ok" style={{ flex: Math.max(x.ok, 0.001) }} />
                </span>
                <small>{i === days.length - 1 ? 'היום' : dowName(x.date)}</small>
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
  const { c } = useDash()
  const an = useAnalytics(c)
  const ex = isExample(c)
  const rows = useMemo(() => {
    const m = new Map<TaskKind, number>()
    for (const t of an.data?.tasks ?? []) {
      const kind = (t.kind || c.tasks.find((x) => x.id === t.id)?.kind) as TaskKind | undefined
      const n = t.reports - t.rejected
      if (kind && TASK_META[kind] && n > 0) m.set(kind, (m.get(kind) ?? 0) + n)
    }
    return [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n)
  }, [an.data, c.tasks])
  const total = rows.reduce((s, r) => s + r.n, 0)
  const R = 54, C = 2 * Math.PI * R
  let acc = 0
  return (
    <section className="ui-card ch">
      <div className="ui-card__head"><h2 className="ui-card__title"><PieChart size={18} /> מה עושים הכי הרבה</h2>{ex && <DemoBadge>לדוגמה</DemoBadge>}</div>
      {an.loading && !an.data ? <Skel h={150} r={12} /> : total === 0 ? <Empty icon={<PieChart />} title="עוד אין נתונים">אחרי הדיווחים הראשונים תראו אילו משימות הכי אהובות.</Empty> : (
        <>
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
        <p className="ch__note">לא כולל דיווחים שנדחו</p>
        </>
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
        <div><h2 className="ui-card__title"><CalendarDays size={18} /> {base.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })}</h2><p className="ui-card__sub">{c.state === 'active' && left > 0 ? <>עוד <b>{count(left, 'יום אחד', 'ימים')}</b> לקמפיין</> : c.state === 'ready' ? 'הימים יסומנו מרגע ההפעלה' : 'ימי הקמפיין מסומנים'}</p></div>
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
