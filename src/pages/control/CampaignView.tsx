/**
 * R82: the operator looks at one customer's campaign the way the customer sees it, read only. Nothing here can change
 * the campaign. Opening it asks for a short reason, which the server writes to the operator audit log (with the
 * operator and the time). Participant names and contact details are not part of this view: counts and points only.
 */
import { useState } from 'react'
import { ArrowRight, CalendarDays, CheckCircle2, Eye, Layers, ListChecks, Settings2, Ticket, Users } from 'lucide-react'
import type { OperatorCampaignView, OperatorViewApi } from '../../api/operatorView'
import { errorText } from '../../lib/errors'
import { ROLE_LABEL } from '../../domain/team'
import { Badge, Banner, Btn, Empty, num } from '../../components/ui/kit'
import { CAMPAIGN_STATUS_HE } from './ControlHome'
import '../../features/raffle/raffle.css'

const REASONS = ['פנייה של הלקוח', 'בדיקת תקלה', 'בדיקת תקנון הגרלה', 'בדיקה לפני הענקת חבילה']
const PLAN_HE: Record<string, string> = { free: 'חינם', regular: 'רגילה', extended: 'מורחבת', enterprise: 'ארגונית' }
const KIND_HE: Record<string, string> = { school: 'בית ספר', youth: 'תנועת נוער', community: 'קהילה', nonprofit: 'עמותה', family: 'משפחה', other: 'אחר' }
const VERIFY_HE: Record<string, string> = { MANUAL: 'באישור מנהל', AUTO_TRUSTED: 'אישור אוטומטי' }
const REPEAT_HE: Record<string, string> = { UNLIMITED: 'בלי הגבלה', ONCE: 'פעם אחת', DAILY: 'פעם ביום' }
const PRIVACY_HE: Record<string, string> = { full: 'שם מלא', initials: 'ראשי תיבות', hidden: 'מוסתרים' }
const COMP_HE: Record<string, string> = { none: 'בלי תחרות', group: 'בין קבוצות', personal: 'אישית', both: 'קבוצתית ואישית' }
const MODULE_HE: Record<string, string> = {
  mission_cards: 'כרטיסי משימות', countdown: 'ספירה לאחור', goal_progress: 'התקדמות ליעד', campaign_rules: 'תקנון', prize_gallery: 'גלריית פרסים', random_raffle: 'הגרלה',
  raffle_tickets: 'כרטיסי הגרלה', share_buttons: 'כפתורי שיתוף', campaign_finish: 'סיום קמפיין', personal_levels: 'דרגות אישיות', team_challenges: 'אתגרי קבוצה',
  private_progress: 'התקדמות אישית פרטית', group_leaderboard: 'טבלת קבוצות', individual_leaderboard: 'טבלה אישית', leader_change_alert: 'התראה על החלפת מוביל',
  daily_surprise_button: 'הפתעה יומית', approved_activity_feed: 'פיד פעילות', campaign_notifications: 'הודעות', big_screen_mode: 'מסך גדול', streaks: 'רצפים', dynamic_mission_spotlight: 'משימה בזרקור',
}
const dt = (s: string | null) => (s ? new Date(s).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–')

export function CampaignView({ id, name, x, onBack }: { id: string; name?: string; x: OperatorViewApi; onBack: () => void }) {
  const [why, setWhy] = useState(REASONS[0])
  const [v, setV] = useState<OperatorCampaignView | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const open = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { setV(await x.view(id, why)) } catch (z) { setErr(errorText(z)) } finally { setBusy(false) }
  }
  const back = <Btn size="sm" variant="ghost" onClick={onBack}><ArrowRight /> חזרה לניהול</Btn>
  if (!v) return (
    <div className="ui-stack cv">
      <div>{back}</div>
      <form className="ui-card ui-stack cv__gate" onSubmit={open}>
        <h2 className="ui-card__title"><Eye aria-hidden="true" /> צפייה בדשבורד של {name ?? 'הלקוח'}</h2>
        <p className="cv__muted">צפייה בלבד: אי אפשר לשנות כאן כלום. שמות המשתתפים ופרטי הקשר לא מוצגים. כל כניסה נרשמת ביומן הפעולות עם הסיבה.</p>
        <fieldset className="st__chips"><legend>למה נכנסים</legend>
          {REASONS.map((r) => <label key={r} className={`st__chip${why === r ? ' is-on' : ''}`}><input type="radio" name="why" checked={why === r} onChange={() => setWhy(r)} /> {r}</label>)}
        </fieldset>
        <label className="ui-field"><span className="ui-field__label">או במילים שלכם</span><input className="ui-input" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        {err && <Banner tone="danger">{err}</Banner>}
        <Btn type="submit" variant="dark" busy={busy} disabled={why.trim().length < 5}><Eye /> כניסה לצפייה</Btn>
      </form>
    </div>
  )
  const c = v.campaign, n = v.counts
  const on = Object.entries(v.modules).filter(([k, b]) => b && MODULE_HE[k]).map(([k]) => MODULE_HE[k])
  const max = Math.max(1, ...v.week.map((w) => w.reports))
  return (
    <div className="ui-stack cv">
      <div className="cv__bar">{back}<Badge tone="sky"><Eye aria-hidden="true" /> צפייה בלבד · נרשם ביומן</Badge></div>
      <header className="cv__head">
        <h2>{c.name}</h2>
        <p className="cv__muted">{v.organization.name}{v.organization.suspended && <> · <Badge tone="coral">חשבון מושעה</Badge></>} · {/ACTIVE|LIVE/.test(c.status) && v.run?.endsAt && Date.parse(v.run.endsAt) <= Date.now() ? 'הזמן נגמר' : CAMPAIGN_STATUS_HE[c.status] ?? c.status} · חבילה {c.plan ? PLAN_HE[c.plan] ?? c.plan : 'לא נבחרה'} · {KIND_HE[c.kind] ?? c.kind}</p>
        {c.status !== 'DRAFT' && <a href={`#/c/${c.slug}`} target="_blank" rel="noopener">לדף הציבורי</a>}
      </header>

      <div className="ctl__tiles">
        {([['משתתפים', n.participants, Users], ['ממתינים לאישור', n.pending, ListChecks], ['דיווחים שאושרו', n.approved, CheckCircle2], ['נקודות', n.points, Layers]] as [string, number, typeof Users][]).map(([t, val, I]) => (
          <div key={t} className="ui-card ctl__tile"><I aria-hidden="true" /><b className="num">{num(val)}</b><small>{t}</small></div>
        ))}
      </div>

      <section className="ui-card ui-stack" aria-labelledby="cv-run">
        <h3 id="cv-run" className="ui-card__title"><CalendarDays aria-hidden="true" /> זמנים ופעילות</h3>
        {!v.run ? <p className="cv__muted">הקמפיין עוד לא הופעל.</p> : (
          <dl className="ctl__dl">
            <div><dt>התחלה</dt><dd>{dt(v.run.startsAt)}</dd></div>
            <div><dt>סיום</dt><dd>{dt(v.run.endsAt)}</dd></div>
            <div><dt>מקומות</dt><dd className="num">{v.run.limit ? num(v.run.limit) : '–'}</dd></div>
            <div><dt>דיווחים שנדחו</dt><dd className="num">{num(n.rejected)}</dd></div>
          </dl>
        )}
        {v.run && (v.week.length ? (
          <div><b className="cv__sub">דיווחים בשבוע האחרון</b>
            <ul className="cv__week">{v.week.map((w) => <li key={w.day}><span>{new Date(w.day + 'T12:00:00Z').toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric' })}</span><span className="cv__barbg"><span className="cv__barfill" style={{ inlineSize: `${Math.round((w.reports / max) * 100)}%` }} /></span><b className="num">{num(w.reports)}</b></li>)}</ul></div>
        ) : <p className="cv__muted">אין דיווחים בשבוע האחרון.</p>)}
      </section>

      <section className="ui-card ui-stack" aria-labelledby="cv-tasks">
        <h3 id="cv-tasks" className="ui-card__title"><ListChecks aria-hidden="true" /> משימות</h3>
        {!v.tasks.length ? <Empty icon={<ListChecks />} title="אין משימות" /> : (
          <div className="cv__scroll"><table className="cv__tbl"><thead><tr><th>משימה</th><th>נקודות</th><th>כרטיסים</th><th>אישור</th><th>חזרה</th><th>מצב</th></tr></thead>
            <tbody>{v.tasks.map((t, i) => <tr key={i}><td className="cv__tt">{t.title}{t.special && <Badge tone="sun">מיוחדת</Badge>}</td><td data-l="נקודות" className="num">{num(t.points)}</td><td data-l="כרטיסים" className="num">{num(t.tickets)}</td><td data-l="אישור">{VERIFY_HE[t.verify] ?? t.verify}{t.proof === 'REQUIRED' ? ' + תמונה חובה' : t.proof === 'OPTIONAL' ? ' + תמונה רשות' : ''}</td><td data-l="חזרה">{REPEAT_HE[t.repeat] ?? t.repeat}</td><td data-l="מצב">{t.active ? 'פעילה' : 'כבויה'}</td></tr>)}</tbody></table></div>
        )}
      </section>

      <section className="ui-card ui-stack" aria-labelledby="cv-groups">
        <h3 id="cv-groups" className="ui-card__title"><Users aria-hidden="true" /> קבוצות וצוות</h3>
        {!v.groups.length ? <p className="cv__muted">אין קבוצות.</p> : (
          <ul className="ctl__list">{v.groups.map((g, i) => <li key={i}><div><b>{g.name}</b><small>{num(g.participants)} משתתפים · {num(g.points)} נקודות</small></div></li>)}</ul>
        )}
        <p className="cv__muted">צוות: {Object.keys(n.staff).length ? Object.entries(n.staff).map(([r, k]) => `${num(k)} ${ROLE_LABEL[r as keyof typeof ROLE_LABEL]?.t ?? r}`).join(' · ') : 'אין אנשי צוות'}</p>
      </section>

      <section className="ui-card ui-stack" aria-labelledby="cv-set">
        <h3 id="cv-set" className="ui-card__title"><Settings2 aria-hidden="true" /> הגדרות ותוספות</h3>
        <dl className="ctl__dl">
          <div><dt>תחרות</dt><dd>{COMP_HE[c.competition] ?? c.competition}</dd></div>
          <div><dt>שמות בטבלאות</dt><dd>{PRIVACY_HE[c.namePrivacy] ?? c.namePrivacy}</dd></div>
          <div><dt>ברשימה הציבורית</dt><dd>{c.publicListing ? 'כן' : 'לא'}</dd></div>
          <div><dt>יעד</dt><dd>{c.goalAmount ? `${num(c.goalAmount)} ${c.goalUnit ?? ''}` : '–'}</dd></div>
        </dl>
        <div><b className="cv__sub">מה דולק בדף הקמפיין</b>{on.length ? <ul className="cv__chips">{on.map((m) => <li key={m}>{m}</li>)}</ul> : <p className="cv__muted">אין תוספות דולקות.</p>}</div>
        <p className="cv__line"><Ticket aria-hidden="true" /> הגרלה: {v.raffle.approved ? 'התקנון אושר' : v.raffle.rulesSaved ? 'יש תקנון שמחכה לאישור' : 'אין תקנון הגרלה'}{v.raffle.dailyPlan ? ' · הגרלות יומיות' : ''}{v.raffle.finalPlan ? ' · הגרלת סיום' : ''}</p>
      </section>
    </div>
  )
}
