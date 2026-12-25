/**
 * Small accessible charts for the ops screens. Every chart has a text summary (aria-label) and, for screen readers and
 * keyboard users, the same numbers as a table ("הצגה כטבלה"). Motion only when prefers-reduced-motion allows (CSS).
 */
import { count } from '../../lib/count'
import { useState, type ReactNode } from 'react'
import type { Analytics } from '../../api/ops'
import { num } from '../../components/ui/kit'

const DOW = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
export const dayLabel = (date: string) => { const d = new Date(`${date}T12:00:00Z`); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()}.${d.getUTCMonth() + 1}` }
const COLOR: Record<string, string> = { spark: 'var(--spark)', sky: 'var(--sky)', coral: 'var(--coral)', sun: 'var(--sun)' }
export const groupColor = (c: string, i = 0) => COLOR[c] ?? ['var(--spark)', 'var(--sky)', 'var(--coral)', 'var(--sun)', 'var(--ink-3)', 'var(--mint)'][i % 6]

/** Wraps a chart with a title, a text summary and an optional data table. */
export function ChartCard({ title, sub, summary, table, children, actions }: { title: ReactNode; sub?: ReactNode; summary: string; table?: { head: string[]; rows: (string | number)[][] }; children: ReactNode; actions?: ReactNode }) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="ui-card op__chart">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title">{title}</h2>{sub && <p className="ui-card__sub">{sub}</p>}</div>
        <span className="op__acts">{actions}{table && <button type="button" className="ui-link op__link" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>{asTable ? 'הצגה כגרף' : 'הצגה כטבלה'}</button>}</span>
      </div>
      {asTable && table ? (
        <div className="op__scroll"><table className="ui-table op__table"><thead><tr>{table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === 'number' ? 'num' : undefined}>{typeof v === 'number' ? num(v) : v}</td>)}</tr>)}</tbody></table></div>
      ) : <div role="img" aria-label={summary}>{children}</div>}
    </section>
  )
}

/** Reports per local day: approved / pending / rejected stacked. */
export function DayBars({ a }: { a: Analytics }) {
  const days = a.byDay.slice(-14)
  const max = Math.max(1, ...days.map((d) => d.reports))
  const total = days.reduce((s, d) => s + d.reports, 0)
  return (
    <ChartCard title="פעילות לפי יום" sub={<><b>{count(total, 'דיווח אחד', 'דיווחים')}</b> {days.length === 1 ? 'היום' : `ב-${days.length} הימים האחרונים`} · לפי שעון ישראל</>}
      summary={`דיווחים לפי יום: ${days.map((d) => `${dayLabel(d.date)} ${d.reports}`).join(', ')}`}
      table={{ head: ['יום', 'דיווחים', 'אושרו', 'ממתינים', 'נדחו'], rows: days.map((d) => [dayLabel(d.date), d.reports, d.approved, d.pending, d.rejected]) }}>
      <div className="op__bars" style={{ ['--n' as string]: days.length }}>
        {days.map((d, i) => (
          <div key={d.date} className="op__col" title={`${dayLabel(d.date)}: ${d.approved} אושרו, ${d.pending} ממתינים, ${d.rejected} נדחו`}>
            <span className="op__v num">{d.reports || ''}</span>
            <span className="op__stack" style={{ height: `${(d.reports / max) * 100}%`, ['--i' as string]: i }}>
              {d.rejected > 0 && <i className="op__rej" style={{ flex: d.rejected }} />}
              {d.pending > 0 && <i className="op__pen" style={{ flex: d.pending }} />}
              <i className="op__ok" style={{ flex: Math.max(d.approved, 0.001) }} />
            </span>
            <small>{days.length > 10 && i % 2 ? '' : dayLabel(d.date).split(' ')[1]}</small>
          </div>
        ))}
      </div>
      <div className="op__legend"><span><i className="op__ok" /> אושרו</span><span><i className="op__pen" /> ממתינים</span><span><i className="op__rej" /> נדחו</span></div>
    </ChartCard>
  )
}

/** Reports by hour of the day (campaign time). */
export function HourBars({ a }: { a: Analytics }) {
  const hours = a.byHour ?? []
  const max = Math.max(1, ...hours.map((h) => h.reports))
  const best = [...hours].sort((x, y) => y.reports - x.reports)[0]
  return (
    <ChartCard title="מתי מדווחים" sub={best?.reports ? <>הכי פעיל בשעה <b className="num">{String(best.hour).padStart(2, '0')}:00</b></> : 'שעון ישראל'}
      summary={`דיווחים לפי שעה: ${hours.filter((h) => h.reports).map((h) => `${h.hour}:00 ${h.reports}`).join(', ') || 'אין עדיין'}`}
      table={{ head: ['שעה', 'דיווחים', 'אושרו'], rows: hours.map((h) => [`${String(h.hour).padStart(2, '0')}:00`, h.reports, h.approved]) }}>
      <div className="op__hours">
        {hours.map((h) => <span key={h.hour} className={best && h.hour === best.hour && h.reports ? 'is-top' : ''} style={{ height: `${Math.max(3, (h.reports / max) * 100)}%` }} title={`${h.hour}:00 · ${h.reports}`} />)}
      </div>
      <div className="op__haxis" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
    </ChartCard>
  )
}

/** Returning vs new active participants per day. */
export function Retention({ a }: { a: Analytics }) {
  const days = a.byDay.slice(-14)
  const max = Math.max(1, ...days.map((d) => d.active))
  const ret = days.reduce((s, d) => s + d.returning, 0), act = days.reduce((s, d) => s + d.active, 0)
  return (
    <ChartCard title="חוזרים לדווח" sub={act ? <><b className="num">{Math.round((ret / act) * 100)}%</b> מהפעילים ביום היו משתתפים חוזרים</> : 'יתמלא עם הדיווחים'}
      summary={`משתתפים פעילים לפי יום, חדשים וחוזרים: ${days.map((d) => `${dayLabel(d.date)} ${d.new} חדשים ${d.returning} חוזרים`).join(', ')}`}
      table={{ head: ['יום', 'פעילים', 'חדשים', 'חוזרים'], rows: days.map((d) => [dayLabel(d.date), d.active, d.new, d.returning]) }}>
      <div className="op__bars" style={{ ['--n' as string]: days.length }}>
        {days.map((d, i) => (
          <div key={d.date} className="op__col">
            <span className="op__v num">{d.active || ''}</span>
            <span className="op__stack" style={{ height: `${(d.active / max) * 100}%`, ['--i' as string]: i }}>
              {d.new > 0 && <i className="op__new" style={{ flex: d.new }} />}
              <i className="op__back" style={{ flex: Math.max(d.returning, 0.001) }} />
            </span>
            <small>{days.length > 10 && i % 2 ? '' : dayLabel(d.date).split(' ')[1]}</small>
          </div>
        ))}
      </div>
      <div className="op__legend"><span><i className="op__back" /> חוזרים</span><span><i className="op__new" /> בפעם הראשונה</span></div>
    </ChartCard>
  )
}

/** Cumulative group points per day (ranking trend). */
export function Trend({ a }: { a: Analytics }) {
  const t = a.trend
  if (!t || !t.series.length || t.days.length < 2) return null
  const W = 320, H = 140, max = Math.max(1, ...t.series.flatMap((s) => s.points))
  const x = (i: number) => (i / (t.days.length - 1)) * W, y = (v: number) => H - (v / max) * (H - 8) - 4
  return (
    <ChartCard title="מגמת הדירוג" sub="נקודות מצטברות לכל קבוצה"
      summary={`מגמת נקודות: ${t.series.map((s) => `${s.name} ${s.points[s.points.length - 1]}`).join(', ')}`}
      table={{ head: ['יום', ...t.series.map((s) => s.name)], rows: t.days.map((d, i) => [dayLabel(d), ...t.series.map((s) => s.points[i] ?? 0)]) }}>
      <svg className="op__trend" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {t.series.map((s, k) => <polyline key={s.groupId} fill="none" stroke={groupColor(s.color, k)} strokeWidth="2.5" vectorEffect="non-scaling-stroke" points={s.points.map((v, i) => `${W - x(i)},${y(v)}`).join(' ')} />)}
      </svg>
      <div className="op__legend">{t.series.map((s, k) => <span key={s.groupId}><i style={{ background: groupColor(s.color, k) }} /> {s.name} <b className="num">{num(s.points[s.points.length - 1] ?? 0)}</b></span>)}</div>
    </ChartCard>
  )
}

/** A horizontal meter (participation, goal). */
export function Meter({ label, value, max, tone = 'spark' }: { label: string; value: number; max: number; tone?: 'spark' | 'sky' | 'coral' | 'sun' }) {
  const p = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0
  return (
    <div className="op__meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${p}%`}>
      <span style={{ width: `${p}%`, background: `var(--${tone})` }} />
    </div>
  )
}
