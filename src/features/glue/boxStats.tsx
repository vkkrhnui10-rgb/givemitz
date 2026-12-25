/**
 * ws-glue: surprise-box numbers in analytics and in the end-of-campaign report. The server fills them through R58's extension point
 * (R61 gm_r61_box_stats: run- and group-scoped counters, no names, no texts); the demo computes the same counters from its local
 * boxes store. `null` (no boxes module on this server) shows nothing.
 */
import { count } from '../../lib/count'
import { parseBoxStats } from './boxStatsData'
import './glue.css'
export { parseBoxStats, demoBoxStats, type BoxStats } from './boxStatsData'

const num = (v: number) => v.toLocaleString('he-IL')
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

/** Analytics card ("נתונים"). */
export function BoxStatsCard({ raw }: { raw: unknown }) {
  const b = parseBoxStats(raw)
  if (!b || (!b.enabled && !b.granted)) return null
  return (
    <section className="ui-card" aria-labelledby="gl-bx-t">
      <h3 id="gl-bx-t" className="ui-card__title">🎁 קופסאות הפתעה</h3>
      {b.granted === 0 ? <p className="ui-muted">עוד לא ניתנה אף קופסה ({num(b.activeBoxes)} {b.activeBoxes === 1 ? 'קופסה פעילה' : 'קופסאות פעילות'}).</p> : (
        <>
          <dl className="ui-facts">
            <div><dt>ניתנו</dt><dd className="num">{num(b.granted)}</dd></div>
            <div><dt>נפתחו</dt><dd><span className="num">{num(b.opened)}</span> <small>({pct(b.opened, b.granted)}%)</small></dd></div>
            <div><dt>מחכות לפתיחה</dt><dd className="num">{num(b.sealed)}</dd></div>
            <div><dt>משתתפים שקיבלו</dt><dd className="num">{num(b.participants)}</dd></div>
            <div><dt>נקודות מקופסאות</dt><dd className="num">{num(b.points)}</dd></div>
            <div><dt>פרסים למסירה</dt><dd className="num">{num(b.prizesPending)}</dd></div>
            <div><dt>פרסים שנמסרו</dt><dd className="num">{num(b.prizesRedeemed)}</dd></div>
          </dl>
          <p className="ui-muted">אוטומטיות: <span className="num">{num(b.auto)}</span> · ידניות ואוטומציות: <span className="num">{num(b.manual)}</span></p>
          {b.byBox.length > 0 && <div className="ui-scroll-x"><table className="ui-table"><thead><tr><th>קופסה</th><th>ניתנו</th><th>נפתחו</th></tr></thead><tbody>{b.byBox.map((x) => <tr key={x.boxId}><td>{x.title}</td><td className="num">{num(x.granted)}</td><td className="num">{num(x.opened)}</td></tr>)}</tbody></table></div>}
        </>
      )}
    </section>
  )
}

/** End-of-campaign report section (printable; plain markup that the report's own print CSS styles). */
export function BoxReportSection({ raw }: { raw: unknown }) {
  const b = parseBoxStats(raw)
  if (!b || b.granted === 0) return null
  return (
    <section><h2>קופסאות הפתעה</h2>
      <p>{count(b.granted, 'קופסה אחת ניתנה', 'קופסאות ניתנו')} ל{b.participants === 1 ? '' : '-'}{count(b.participants, 'משתתף אחד', 'משתתפים')}, {b.opened === 1 ? 'אחת נפתחה' : `${num(b.opened)} נפתחו`}{b.points ? `, ובהן ${count(b.points, 'נקודה אחת', 'נקודות')}` : ''}.
        {b.prizesRedeemed + b.prizesPending > 0 ? ` פרסים: ${num(b.prizesRedeemed)} נמסרו${b.prizesPending ? `, ${num(b.prizesPending)} עוד מחכים למסירה` : ''}.` : ''}</p>
    </section>
  )
}
