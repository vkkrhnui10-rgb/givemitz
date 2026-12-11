/**
 * Attendance and submissions per class (ws-schools), from the server's own counts (gm_r63_stats): the organiser sees every
 * class, a teacher only hers. Used in the school panel and, for signed-in staff, as a strip on the TV screen.
 */
import { BarChart3, RefreshCw } from 'lucide-react'
import type { SchoolStats, SchoolsApi } from '../../api/schools'
import { useAsync } from '../../lib/useAsync'
import { Banner, Btn, DemoBadge, Empty, Skel, num } from '../../components/ui/kit'
import { schoolErrorText } from './text'

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)
/** Today's attendance of a class: share of students marked present at least once today. */
export const todayOf = (c: SchoolStats['classes'][number]) => c.series[c.series.length - 1] ?? { day: '', present: 0, marks: 0, selfReports: 0 }

export function AttendanceView({ campaignId, sch, days = 7, compact }: { campaignId: string; sch: SchoolsApi; days?: number; compact?: boolean }) {
  const st = useAsync(() => sch.stats(campaignId, days), [campaignId, days])
  if (st.error) return <Banner tone="info" action={<Btn size="sm" variant="ghost" onClick={st.reload}><RefreshCw /> שוב</Btn>}>{schoolErrorText(st.error)}</Banner>
  const s = st.data
  if (!s) return <div className="ui-stack" aria-busy="true"><Skel h={36} /><Skel h={36} /></div>
  if (!s.classes.length) return <Empty icon={<BarChart3 />} title="אין עדיין כיתות">אחרי ייבוא התלמידים תופיע כאן הנוכחות לפי כיתה.</Empty>
  return (
    <div className={`sch-att${compact ? ' is-compact' : ''}`}>
      {!compact && <p className="sch__hint">נוכחות היום = תלמידים שסומנו לפחות פעם אחת היום מתוך כל הכיתה. דיווחים עצמיים = דיווחי תלמידים על משימות בית הספר. {s.demo && <DemoBadge />}</p>}
      <table className="sch__table">
        <caption className="sr-only">נוכחות ודיווחים לפי כיתה</caption>
        <thead><tr><th scope="col">כיתה</th><th scope="col">נוכחות היום</th>{!compact && <th scope="col">{days} ימים</th>}<th scope="col">דיווחים עצמיים היום</th>{!compact && <th scope="col">נכנסו לאפליקציה</th>}</tr></thead>
        <tbody>
          {s.classes.map((c) => {
            const t = todayOf(c), p = pct(t.present, c.students)
            return (
              <tr key={c.id}>
                <th scope="row">{c.name}</th>
                <td><span className="sch-meter" style={{ '--v': `${p}%` } as React.CSSProperties} aria-hidden="true" /> <b className="num">{p}%</b> <small className="num">({num(t.present)}/{num(c.students)})</small></td>
                {!compact && <td><span className="sch-spark" role="img" aria-label={c.series.map((d) => `${d.day}: ${pct(d.present, c.students)}%`).join(', ')}>{c.series.map((d) => <i key={d.day} style={{ height: `${Math.max(4, pct(d.present, c.students))}%` }} />)}</span></td>}
                <td className="num">{num(t.selfReports)}</td>
                {!compact && <td className="num">{num(c.claimed)}/{num(c.students)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
