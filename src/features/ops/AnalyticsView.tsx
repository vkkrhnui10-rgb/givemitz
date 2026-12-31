/**
 * "נתונים": every number from the server aggregate (R58) or the full demo store. No sample, no client counting of reports.
 */
import { count } from '../../lib/count'
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BarChart3, Download, Lightbulb, Printer, RefreshCw, Search, ShoppingBag, Sparkles, ThumbsUp, Users } from 'lucide-react'
import { opsFor, type Analytics, type ParticipantPage, type ParticipantQuery } from '../../api/ops'
import { Banner, Btn, DemoBadge, Empty, Skel, num, useToast } from '../../components/ui/kit'
import { downloadCsv } from '../../lib/csv'
import { errorText } from '../../lib/errors'
import { BoxStatsCard } from '../glue/boxStats' // ws-glue
import { useDash } from '../../pages/dashboard/ctx'
import { DayBars, HourBars, Meter, Retention, Trend, groupColor } from './charts'
import { allParticipants, csvDaily, csvGroups, csvHours, csvParticipants, csvTasks } from './exports'
import { recommend } from './recommend'
import { useAnalytics } from './useAnalytics'

const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0) // a person who moved to another group still counts where they reported

export function AnalyticsView({ onReport }: { onReport: () => void }) {
  const { c, go } = useDash()
  const an = useAnalytics(c)
  const a = an.data
  if (an.loading && !a) return <div className="ui-stack" role="status" aria-busy="true" aria-label="טוען נתונים"><Skel h={110} /><Skel h={220} /><Skel h={220} /></div>
  if (an.error || !a) return <Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון את הנתונים" action={<Btn variant="dark" onClick={an.reload}>לנסות שוב</Btn>}>{errorText(an.error)}</Empty>
  if (!a.available) return <Empty icon={<BarChart3 />} title={c.state === 'active' ? 'הנתונים יופיעו כשיצטרף המשתתף הראשון' : 'הנתונים יופיעו כשהקמפיין יתחיל'}>{c.state === 'active' ? 'אחרי הדיווח הראשון' : 'אחרי ההפעלה וההצטרפות הראשונה'} תראו כאן פעילות לפי יום ושעה, קבוצות, משימות ומשתתפים.</Empty>
  const t = a.totals
  const recs = recommend(a, Date.now(), new Set(c.tasks.filter((t) => t.scheduledFrom && Date.parse(t.scheduledFrom) > Date.now()).map((t) => t.id)))
  const name = (s: string) => `${c.name} - ${s}`
  return (
    <div className="ui-stack op">
      {a.demo && c.id !== 'demo' && <Banner tone="demo">הדגמה: הנתונים מחושבים מהדיווחים שנשמרו בדפדפן הזה.</Banner>}
      {a.partial && <Banner tone="info">מוצגים אישורים לפי יום, משימות וקבוצות. פילוח לפי שעות, חזרה לדיווח ומגמת הדירוג יתווספו בקרוב.</Banner>}
      {a.scope.groupId && <Banner tone="info">אתם רואים רק את הקבוצה שלכם.</Banner>}
      <div className="op__head">
        <p className="ui-muted">מעודכן ל-{new Date(a.generatedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })} · שעון ישראל</p>
        <span className="op__acts">
          <Btn size="sm" variant="ghost" onClick={an.reload} busy={an.loading}><RefreshCw /> רענון</Btn>
          <Btn size="sm" variant="soft" onClick={onReport}><Printer /> דוח סיום להדפסה</Btn>
        </span>
      </div>

      <div className="op__kpis">
        <Kpi v={t.participants} l="משתתפים" />
        <Kpi v={pct(t.activeParticipants, t.participants)} suffix="%" l="השתתפות" hint={a.partial ? undefined : `${num(t.activeParticipants)} דיווחו לפחות פעם אחת`} hide={a.partial} />
        <Kpi v={t.reports} l="דיווחים" hint={`${num(t.approved)} אושרו · ${num(t.rejected)} נדחו · ${num(t.pending)} ממתינים`} />
        <Kpi v={t.points} l="נקודות" />
        {!a.partial && <Kpi v={t.participants - t.activeParticipants} l="לא דיווחו עדיין" tone="coral" />}
        {!a.partial && <Kpi v={t.dormantParticipants} l="לא דיווחו 3 ימים" tone="sun" />}
      </div>

      {(a.goal.amount ?? 0) > 0 && a.goal.progress !== null && (
        <section className="ui-card op__goal">
          <div className="ui-card__head"><h2 className="ui-card__title">התקדמות ליעד</h2><b className="num">{pct(a.goal.progress, a.goal.amount!)}%</b></div>
          <Meter label="התקדמות ליעד" value={a.goal.progress} max={a.goal.amount!} />
          <p className="ui-muted"><span className="num">{num(a.goal.progress)}</span> מתוך <span className="num">{num(a.goal.amount!)}</span> {a.goal.unit}{a.goal.scope === 'group' ? ' (הקבוצה שלכם)' : ''}</p>
        </section>
      )}

      {recs.length > 0 && (
        <section className="ui-card op__recs" aria-labelledby="op-recs">
          <div className="ui-card__head"><h2 className="ui-card__title" id="op-recs"><Lightbulb size={18} /> המלצות מהנתונים</h2><small className="ui-muted">לפי כללים קבועים, בלי בינה מלאכותית</small></div>
          <ul>
            {recs.map((r) => (
              <li key={r.id} className={`op__rec is-${r.tone}`}>
                <span aria-hidden="true">{r.tone === 'warn' ? <AlertTriangle /> : r.tone === 'good' ? <ThumbsUp /> : <Sparkles />}</span>
                <div><b>{r.title}</b><p>{r.text}</p></div>
                {r.action && <button type="button" className="ui-link op__link" onClick={() => go(r.action === 'automations' ? 'insights' : r.action === 'tasks' ? 'tasks' : r.action === 'people' ? 'people' : 'overview')}>{r.action === 'automations' ? 'לאוטומציות' : r.action === 'tasks' ? 'למשימות' : r.action === 'people' ? 'למשתתפים' : 'שיתוף'}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.reports === 0 ? (
        <Empty icon={<BarChart3 />} title="עוד אין דיווחים">אחרי הדיווחים הראשונים יופיעו כאן גרפים לפי יום ושעה, משימות פופולריות, קבוצות וייצוא לאקסל.</Empty>
      ) : <>
      <div className="op__grid">
        <DayBars a={a} />
        {a.byHour && <HourBars a={a} />}
        {!a.partial && <Retention a={a} />}
        <Trend a={a} />
      </div>

      <TasksTable a={a} onCsv={() => downloadCsv(name('משימות'), csvTasks(a))} />
      {a.groups.length > 0 && <GroupsTable a={a} onCsv={() => downloadCsv(name('קבוצות'), csvGroups(a))} />}
      {a.shop && (a.shop.enabled || a.shop.orders > 0) && <ShopCard a={a} />}
      <BoxStatsCard raw={a.extensions.boxes} />{/* ws-glue: R61 box counters (R58 extension point) */}
      <PeopleTable a={a} />

      <section className="ui-card op__exports">
        <h2 className="ui-card__title"><Download size={18} /> ייצוא לאקסל</h2>
        <p className="ui-muted">קובצי CSV שנפתחים נכון בעברית באקסל ובגוגל שיטס. </p>
        <div className="op__acts">
          <Btn size="sm" variant="ghost" onClick={() => downloadCsv(name('פעילות לפי יום'), csvDaily(a))}>פעילות לפי יום</Btn>
          {a.byHour && <Btn size="sm" variant="ghost" onClick={() => downloadCsv(name('פעילות לפי שעה'), csvHours(a))}>לפי שעה</Btn>}
          <Btn size="sm" variant="ghost" onClick={() => downloadCsv(name('משימות'), csvTasks(a))}>משימות</Btn>
          {a.groups.length > 0 && <Btn size="sm" variant="ghost" onClick={() => downloadCsv(name('קבוצות'), csvGroups(a))}>קבוצות</Btn>}
        </div>
      </section>
      </>}
    </div>
  )
}

function Kpi({ v, l, hint, suffix, tone, hide }: { v: number; l: string; hint?: string; suffix?: string; tone?: string; hide?: boolean }) {
  if (hide) return null
  return <div className="ui-card ui-stat op__kpi" style={tone ? { ['--c' as string]: `var(--${tone})` } : undefined}><span className="ui-stat__v num">{num(v)}{suffix && <small>{suffix}</small>}</span><span className="ui-stat__l">{l}</span>{hint && <small className="ui-muted">{hint}</small>}</div>
}

function TasksTable({ a, onCsv }: { a: Analytics; onCsv: () => void }) {
  const max = Math.max(1, ...a.tasks.map((t) => t.reports))
  return (
    <section className="ui-card">
      <div className="ui-card__head"><h2 className="ui-card__title">משימות פופולריות</h2><Btn size="sm" variant="ghost" onClick={onCsv}><Download /> CSV</Btn></div>
      {!a.tasks.length ? <p className="ui-muted">אין משימות.</p> : (
        <div className="op__scroll" role="region" tabIndex={0} aria-label="טבלת משימות פופולריות"><table className="ui-table op__table">
          <thead><tr><th scope="col">משימה</th><th scope="col">דיווחים</th><th scope="col">אושרו</th>{!a.partial && <><th scope="col">נדחו</th><th scope="col">משתתפים</th></>}</tr></thead>
          <tbody>{a.tasks.map((t) => (
            <tr key={t.id}><td><span className="op__barcell"><i style={{ width: `${(t.reports / max) * 100}%` }} /></span>{t.title}{!t.active && <small className="ui-muted"> · כבויה</small>}{t.reports === 0 && <small className="op__zero"> · אין דיווחים</small>}</td>
              <td className="num">{num(t.reports)}</td><td className="num">{num(t.approved)}</td>{!a.partial && <><td className="num">{num(t.rejected)}</td><td className="num">{num(t.participants)}</td></>}</tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  )
}

function GroupsTable({ a, onCsv }: { a: Analytics; onCsv: () => void }) {
  return (
    <section className="ui-card">
      <div className="ui-card__head"><h2 className="ui-card__title"><Users size={18} /> לפי קבוצה</h2><Btn size="sm" variant="ghost" onClick={onCsv}><Download /> CSV</Btn></div>
      <div className="op__scroll" role="region" tabIndex={0} aria-label="טבלת התוצאות לפי קבוצה"><table className="ui-table op__table">
        <thead><tr><th scope="col">קבוצה</th><th scope="col">משתתפים</th>{!a.partial && <><th scope="col">השתתפות</th><th scope="col">דיווחים</th></>}<th scope="col">נקודות</th></tr></thead>
        <tbody>{a.groups.map((g, i) => (
          <tr key={g.id}><td><i className="op__dot" style={{ background: groupColor(g.color, i) }} />{g.name}</td><td className="num">{num(g.participants)}</td>
            {!a.partial && <><td className="num">{pct(g.active, g.participants)}%</td><td className="num">{num(g.reports)}</td></>}<td className="num">{num(g.points)}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  )
}

function ShopCard({ a }: { a: Analytics }) {
  const s = a.shop!
  return (
    <section className="ui-card">
      <div className="ui-card__head"><h2 className="ui-card__title"><ShoppingBag size={18} /> חנות הפרסים</h2>{!s.enabled && <small className="ui-muted">החנות סגורה כרגע</small>}</div>
      <div className="op__mini"><span><b className="num">{num(s.orders - s.cancelled)}</b> מימושים</span><span><b className="num">{num(s.buyers)}</b> משתתפים מימשו</span><span><b className="num">{num(s.pointsSpent)}</b> נקודות מומשו</span><span><b className="num">{num(s.reserved)}</b> מחכים למסירה</span></div>
      {s.topItems.length > 0 && <p className="ui-muted">הכי מבוקש: {s.topItems.map((x) => `${x.name} (${x.orders})`).join(' · ')}</p>}
      <p className="ui-muted">מימוש פרס לא מוריד נקודות מהדירוג.</p>
    </section>
  )
}

/** Participants, server-paged: filters, search, and a CSV of everyone (page by page from the server). */
function PeopleTable({ a }: { a: Analytics }) {
  const { c } = useDash()
  const toast = useToast()
  const ops = opsFor(c)
  const [q, setQ] = useState<ParticipantQuery>({ filter: 'all', sort: 'points', limit: 25, offset: 0 })
  const [text, setText] = useState('')
  const [page, setPage] = useState<{ data?: ParticipantPage; error?: unknown; loading: boolean }>({ loading: true })
  const [busy, setBusy] = useState(false)
  useEffect(() => { const h = setTimeout(() => setQ((x) => ({ ...x, q: text.trim() || undefined, offset: 0 })), 300); return () => clearTimeout(h) }, [text])
  useEffect(() => {
    let live = true
    if (!ops) return
    setPage((p) => ({ ...p, loading: true }))
    ops.participants(c.id, q).then((data) => live && setPage({ data, loading: false }), (error) => live && setPage({ error, loading: false }))
    return () => { live = false }
  }, [c.id, q.filter, q.sort, q.offset, q.q, q.groupId])
  const gname = useMemo(() => (id: string | null) => c.groups.find((g) => g.id === id)?.name ?? '', [c.groups])
  if (a.partial) return null
  const exportAll = async () => {
    if (!ops) return
    setBusy(true)
    try { const rows = await allParticipants(ops, c.id); downloadCsv(`${c.name} - משתתפים`, csvParticipants(rows, gname)); toast(`ירד קובץ עם ${count(rows.length, 'משתתף אחד', 'משתתפים')}`, 'ok') } catch (x) { toast(errorText(x), 'err') } finally { setBusy(false) }
  }
  const d = page.data
  return (
    <section className="ui-card">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title">משתתפים</h2><p className="ui-card__sub">{d ? <><span className="num">{num(d.total)}</span> בתצוגה הזו</> : '…'}</p></div>
        <Btn size="sm" variant="ghost" busy={busy} onClick={exportAll}><Download /> כל המשתתפים ל-CSV</Btn>
      </div>
      <div className="op__filters">
        <label className="rp__search"><Search aria-hidden="true" /><input className="ui-input" type="search" placeholder="חיפוש לפי שם" value={text} onChange={(e) => setText(e.target.value)} aria-label="חיפוש משתתף" maxLength={40} /></label>
        <select className="ui-input ui-select" aria-label="סינון" value={q.filter} onChange={(e) => setQ({ ...q, filter: e.target.value as ParticipantQuery['filter'], offset: 0 })}>
          <option value="all">כולם</option><option value="active">דיווחו</option><option value="inactive">עוד לא דיווחו</option><option value="dormant">לא דיווחו 3 ימים</option>
        </select>
        <select className="ui-input ui-select" aria-label="מיון" value={q.sort} onChange={(e) => setQ({ ...q, sort: e.target.value as ParticipantQuery['sort'], offset: 0 })}>
          <option value="points">לפי נקודות</option><option value="reports">לפי דיווחים</option><option value="last">פעילות אחרונה</option><option value="name">לפי שם</option>
        </select>
        {c.groups.length > 0 && !a.scope.groupId && <select className="ui-input ui-select" aria-label="קבוצה" value={q.groupId ?? ''} onChange={(e) => setQ({ ...q, groupId: e.target.value || undefined, offset: 0 })}><option value="">כל הקבוצות</option>{c.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>}
      </div>
      {page.loading && !d ? <Skel h={160} /> : page.error ? <p className="ui-muted" role="alert">{errorText(page.error)}</p> : !d?.rows.length ? <p className="ui-muted">אין משתתפים בתצוגה הזו.</p> : (
        <>
          <div className="op__scroll" role="region" tabIndex={0} aria-label="טבלת משתתפים"><table className="ui-table op__table op__people">
            <thead><tr><th scope="col">#</th><th scope="col">שם</th>{c.groups.length > 0 && <th scope="col">קבוצה</th>}<th scope="col">נקודות</th><th scope="col">דיווחים</th><th scope="col">אחרון</th></tr></thead>
            <tbody aria-busy={page.loading}>{d.rows.map((r) => (
              <tr key={r.profileId}><td className="num op__prk">{r.rank}</td><td className="op__pnm">{r.alias}{c.groups.length > 0 && <small className="op__pg2"> · {gname(r.groupId)}</small>}</td>{c.groups.length > 0 && <td className="op__pgr">{gname(r.groupId)}</td>}<td className="num op__ppt">{num(r.points)}</td><td className="num op__prp">{num(r.reports)}{r.pending > 0 && <small className="ui-muted"> ({r.pending} ממתינים)</small>}</td>
                <td className="op__pls">{r.lastAt ? new Date(r.lastAt).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }) : <span className="ui-muted">–</span>}</td></tr>
            ))}</tbody>
          </table></div>
          <nav className="op__pager" aria-label="דפים">
            <Btn size="sm" variant="ghost" disabled={(q.offset ?? 0) === 0 || page.loading} onClick={() => setQ({ ...q, offset: Math.max(0, (q.offset ?? 0) - (q.limit ?? 25)) })}>הקודמים</Btn>
            <span className="ui-muted"><span className="num">{(q.offset ?? 0) + 1}</span>–<span className="num">{(q.offset ?? 0) + d.rows.length}</span> מתוך <span className="num">{num(d.total)}</span></span>
            <Btn size="sm" variant="ghost" disabled={d.nextOffset === null || page.loading} onClick={() => setQ({ ...q, offset: d.nextOffset ?? 0 })}>הבאים</Btn>
          </nav>
        </>
      )}
      {a.demo && <p className="ui-muted"><DemoBadge /> נתוני הדגמה.</p>}
    </section>
  )
}
