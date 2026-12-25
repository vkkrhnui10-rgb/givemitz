/**
 * Attendance per class on the TV screen (ws-schools). Shown ONLY to a signed-in organiser or teacher (the counts come from
 * the private, scoped gm_r63_stats); anonymous viewers of the public screen see nothing and cause no request. Refreshes on
 * the screen's own slow cadence. Public attendance would need the public snapshot (owner decision, see requests/p2-schools.md).
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { api } from '../../api'
import { schoolsFor, type SchoolStats } from '../../api/schools'
import { pct, todayOf } from './AttendanceView'
import './schools.css'

export function SchoolTvStrip({ campaignId, demo, everyMs = 90_000 }: { campaignId: string; demo: boolean; everyMs?: number }) {
  const [s, setS] = useState<SchoolStats | null>(null)
  useEffect(() => {
    const sch = schoolsFor({ demo })
    if (!sch) return
    let gone = false, t = 0
    const tick = async () => {
      try {
        if (!demo && !(await api.auth.current())) return // public viewer: no private read at all
        const x = await sch.stats(campaignId, 1)
        if (!gone) setS(x)
      } catch { if (!gone) setS(null) }
      if (!gone) t = window.setTimeout(tick, everyMs)
    }
    tick()
    return () => { gone = true; window.clearTimeout(t) }
  }, [campaignId, demo, everyMs])
  if (!s || !s.classes.some((c) => c.students > 0)) return null
  return (
    <section className="scr__school" aria-label="נוכחות היום לפי כיתה">
      <h2>נוכחות היום</h2>
      <ul>
        {s.classes.filter((c) => c.students > 0).slice(0, 12).map((c) => {
          const t = todayOf(c), p = pct(t.present, c.students)
          return <li key={c.id}><span>{c.name}</span><b className="num">{p}%</b><small className="num">{count(t.selfReports, 'דיווח אחד', 'דיווחים')}</small></li>
        })}
      </ul>
    </section>
  )
}
