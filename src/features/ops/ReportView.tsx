/**
 * End-of-campaign report: one printable page from the same server aggregate (no new numbers are computed here).
 * "הדפסה / PDF" uses the browser's print (save as PDF); "הורדה" saves a standalone HTML file of the same page.
 * Participant names appear only as the campaign's own privacy setting allows; for a guide, only their group.
 */
import { count } from '../../lib/count'
import { useRef } from 'react'
import { Download, Printer, RefreshCw } from 'lucide-react'
import { Banner, Btn, Empty, Skel, num } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { BoxReportSection } from '../glue/boxStats' // ws-glue
import { useDash } from '../../pages/dashboard/ctx'
import { useAnalytics } from './useAnalytics'
import { dayLabel } from './charts'

const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0)

export function ReportView() {
  const { c } = useDash()
  const an = useAnalytics(c)
  const ref = useRef<HTMLDivElement>(null)
  const a = an.data
  if (an.loading && !a) return <Skel h={400} />
  if (an.error || !a) return <Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={an.reload}>לנסות שוב</Btn>}>{errorText(an.error)}</Empty>
  const t = a.totals
  const best = a.byDay.reduce((m, d) => (d.reports > (m?.reports ?? -1) ? d : m), a.byDay[0])
  const download = () => {
    const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${esc(c.name)} - דוח סיום</title><style>${PRINT_CSS}</style></head><body>${(ref.current?.innerHTML ?? '').replace(/<h2 class="op__rtitle">([\s\S]*?)<\/h2>/, '<h1>$1</h1>')}</body></html>`
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
    const el = document.createElement('a'); el.href = url; el.download = `${c.name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'givemitz'} - דוח סיום.html`; el.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return (
    <div className="ui-stack op">
      <div className="op__head op__noprint">
        <p className="ui-muted">דוח אחד להדפסה או לשמירה כ-PDF. אותם נתונים כמו בלשונית הנתונים.</p>
        <span className="op__acts"><Btn size="sm" variant="dark" onClick={() => window.print()}><Printer /> הדפסה / PDF</Btn><Btn size="sm" variant="ghost" onClick={download}><Download /> הורדה</Btn></span>
      </div>
      {a.demo && <div className="op__noprint"><Banner tone="demo">דוח הדגמה.</Banner></div>}
      <div className="op__report" ref={ref}>
        <header><h2 className="op__rtitle">{c.name}</h2><p>דוח סיום · {a.startsAt ? new Date(a.startsAt).toLocaleDateString('he-IL') : ''} – {a.endsAt ? new Date(a.endsAt).toLocaleDateString('he-IL') : ''}{a.scope.groupId ? ' · הקבוצה שלי' : ''}{a.demo ? ' · הדגמה' : ''}</p></header>
        <section className="op__rk">
          <div><b>{num(t.participants)}</b><span>משתתפים</span></div>
          {!a.partial && <div><b>{pct(t.activeParticipants, t.participants)}%</b><span>השתתפו בפועל</span></div>}
          <div><b>{num(t.approved)}</b><span>מעשים טובים שאושרו</span></div>
          <div><b>{num(t.points)}</b><span>נקודות</span></div>
          {a.goal.amount && a.goal.progress !== null ? <div><b>{pct(a.goal.progress, a.goal.amount)}%</b><span>מהיעד ({num(a.goal.progress)} {a.goal.unit})</span></div> : null}
        </section>
        {a.impact.length > 0 && <section><h2>מה עשינו ביחד</h2><ul>{a.impact.map((x) => <li key={x.unit}>{x.amount === 1 ? <>{x.unit}: <b>1</b></> : <><b>{num(x.amount)}</b> {x.unit}</>}</li>)}</ul></section>}
        {a.groups.length > 0 && <section><h2>הקבוצות</h2><table><thead><tr><th>מקום</th><th>קבוצה</th><th>משתתפים</th><th>נקודות</th></tr></thead><tbody>{a.groups.map((g, i) => <tr key={g.id}><td>{i + 1}</td><td>{g.name}</td><td>{num(g.participants)}</td><td>{num(g.points)}</td></tr>)}</tbody></table></section>}
        <section><h2>המשימות</h2><table><thead><tr><th>משימה</th><th>אושרו</th></tr></thead><tbody>{a.tasks.filter((x) => x.approved > 0).map((x) => <tr key={x.id}><td>{x.title}</td><td>{num(x.approved)}</td></tr>)}</tbody></table></section>
        {best && best.reports > 0 && <section><h2>רגעים</h2><p>היום הכי פעיל: {dayLabel(best.date)}, עם {count(best.reports, 'דיווח אחד', 'דיווחים')}.{a.byHour && (() => { const h = [...a.byHour].sort((x, y) => y.reports - x.reports)[0]; return h?.reports ? ` השעה הכי פעילה: ${String(h.hour).padStart(2, '0')}:00.` : '' })()}</p></section>}
        {a.shop && a.shop.orders - a.shop.cancelled > 0 && <section><h2>פרסים</h2><p>{num(a.shop.orders - a.shop.cancelled)} פרסים מומשו.</p></section>}
        <BoxReportSection raw={a.extensions.boxes} />{/* ws-glue */}
        <footer>הופק ב-GiveMitz · {new Date(a.generatedAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}</footer>
      </div>
    </div>
  )
}
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
const PRINT_CSS = `body{font-family:Heebo,Arial,sans-serif;color:#141b2b;margin:32px;line-height:1.5}h1{margin:0 0 4px;font-size:28px}h2{font-size:18px;margin:24px 0 8px}header p{color:#555;margin:0}
.op__rk{display:flex;flex-wrap:wrap;gap:12px;margin-top:20px}.op__rk div{border:1px solid #ddd;border-radius:12px;padding:12px 16px;min-width:120px}.op__rk b{display:block;font-size:26px}.op__rk span{color:#555;font-size:14px}
table{width:100%;border-collapse:collapse}th,td{text-align:start;padding:6px 8px;border-bottom:1px solid #eee}footer{margin-top:28px;color:#777;font-size:12px}`
