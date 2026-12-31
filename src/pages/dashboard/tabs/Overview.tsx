import { count } from '../../../lib/count'
import { timeLeft } from '../../../lib/timeLeft'
import { useEffect, useMemo, useState } from 'react'
import { NameAvatar } from '../../../features/quiz/avatars'
import { Gift } from 'lucide-react' // ws-herobox
import { DemoBoxEntry, DEMO_BOX_LABEL } from '../../../features/boxes/demoEntry' // ws-herobox
import { Activity, BellRing, Check, CheckCircle2, ChevronLeft, CircleDot, Clock, Flag, Inbox, ListPlus, Megaphone, Rocket, Share2, Sparkles, Star, Trophy, Users, X, Tv, UsersRound, Zap } from 'lucide-react'
import { api } from '../../../api'
import { errorText, decideText } from '../../../lib/errors'
import { planById, hoursLabel } from '../../../config/plans'
import { KindIcon } from '../../../components/app/common'
import { Badge, Btn, DemoBadge, Empty, Modal, Progress, Skel, ago, num, useToast } from '../../../components/ui/kit'
import { hasPlan, parseRules } from '../../../domain/rafflePlan'
import { link } from '../../../lib/router'
import { canBuy, canExtend, creditState, packageOpen, fmtDate, hoursLeft, isExample, useDash } from '../ctx'
import { readAgainSoon } from '../../../lib/useQuietRefresh'
import { revalidateSnapshots } from '../../../api/live/snapshotFreshness'
import { CampaignCalendar, KindDonut, WeekChart } from './Charts'
import { analyticsSoon, useAnalytics } from '../../../features/ops/useAnalytics'
import { ResultsCertify } from '../parts/ResultsCertify'
import { clock, left, useNow, windowState } from '../../../components/campaign/DoubleHour'
import { RejectedError, UnavailableError, type DoubleHour } from '../../../api/contracts'
import { extrasFor } from '../../../api/extras'
import { boxesFor } from '../../../api/boxes'

export function Overview({ participants, onActivate }: { participants: number; onActivate: () => void }) {
  const { c, snap, reports, people, upgrade, extend, share, go, save } = useDash()
  const toast = useToast()
  const s = snap.data
  const rs = reports.data ?? []
  const pend = rs.filter((r) => r.status === 'pending')
  const [ann, setAnn] = useState(c.announcement ?? '')
  const [busyIds, setBusyIds] = useState<string[]>([])
  const groupName = (g?: string) => c.groups.find((x) => x.id === g)
  const groupsRanked = useMemo(() => (s?.groups ?? []).map((g) => ({ ...g, ...groupName(g.id)! })).filter((g) => g.name).sort((a, b) => b.points - a.points), [s, c.groups])
  const topGroup = groupsRanked[0]?.points || 1
  // popular tasks: from the same server aggregate as the charts (every report, not only the pending list)
  const an = useAnalytics(c)
  const popular = useMemo(() => {
    const m = new Map<string, number>()
    if (an.data?.tasks.length) an.data.tasks.forEach((t) => t.reports > 0 && m.set(t.id, t.reports))
    else rs.forEach((r) => m.set(r.taskId, (m.get(r.taskId) ?? 0) + 1))
    return [...m.entries()].map(([id, n]) => ({ t: c.tasks.find((x) => x.id === id), n })).filter((x) => x.t).sort((a, b) => b.n - a.n).slice(0, 4)
  }, [an.data, rs, c.tasks])
  const decide = async (ids: string[], d: 'approved' | 'rejected') => {
    setBusyIds(ids)
    try {
      const res = await api.reports.decide(c.id, ids, d)
      const m = decideText(res, d)
      toast(d === 'approved' && res.done.length === ids.length ? 'הדיווח אושר והנקודות נספרו' : m.text, m.tone)
    } catch (e) { toast(errorText(e)) }
    // the numbers come from a snapshot the server republishes a moment after the approval: read it again until it has caught up
    revalidateSnapshots(); reports.reload(); snap.reload(); readAgainSoon(snap.refresh); people.reload(); analyticsSoon(c.id); setBusyIds([])
  }
  const pct = c.goal && s ? Math.min(100, Math.round(((s.goalValue ?? s.approvedReports) / c.goal.target) * 100)) : 0
  const hl = hoursLeft(c)
  const [nowAt] = useState(() => Date.now())
  const cs = creditState(c, nowAt)
  const plan = planById(c.entitlement.plan)
  const ex = isExample(c)

  return (
    <div className="ov">
      {c.state === 'results' && s && (
        <section className="ui-card ov__sum">
          <span className="ov__sumico"><Flag /></span>
          <div><h2 className="ui-card__title">סיכום הקמפיין</h2><p className="ui-card__sub"><span className="num">{num(s.participants)}</span> משתתפים · <span className="num">{num(s.approvedReports)}</span> משימות שאושרו · <span className="num">{num(s.approvedPoints)}</span> נקודות{groupsRanked[0]?.points ? <> · הקבוצה המנצחת: <b>{groupsRanked[0].name}</b></> : null}</p></div>
          <Btn variant="dark" href={link.campaign(c.slug)}>לדף התוצאות</Btn>
        </section>
      )}

      <ResultsCertify />

      {!(c.state === 'results' && s) && <Welcome participants={participants} pending={pend.length} onActivate={onActivate} />}
      <AddonTodo />
      <Idea participants={participants} pending={pend.length} reports={rs} />

      {c.demo && c.state !== 'results' && (
        <section className="ui-card ov__sum" aria-labelledby="ov-boxdemo">
          <span className="ov__sumico"><Gift /></span>
          <div><h2 id="ov-boxdemo" className="ui-card__title">קופסת הפתעה <DemoBadge /></h2><p className="ui-card__sub">ככה משתתף פותח קופסה שהרוויח. התוכן לדוגמה, נקבע מראש ובלי הגרלה.</p></div>
          <DemoBoxEntry>{(open) => <Btn onClick={open}>{DEMO_BOX_LABEL}</Btn>}</DemoBoxEntry>
        </section>
      )}
      <Setup participants={participants} />

      <section className="ov__stats" data-tour="stats" aria-label="נתונים מרכזיים">
        <div className="ui-card ui-stat ov__st" style={{ ['--c' as string]: 'var(--sky)' }}>
          <span className="ov__sti" aria-hidden="true"><Users /></span>
          <span className="ui-stat__v num">{num(participants)}<small> / {num(c.entitlement.maxParticipants)}</small></span>
          <span className="ui-stat__l">משתתפים</span>
          <Progress value={participants} max={c.entitlement.maxParticipants} label="משתתפים מתוך המכסה" />
        </div>
        <div className="ui-card ui-stat ov__st" style={{ ['--c' as string]: 'var(--sun)' }}><span className="ov__sti" aria-hidden="true"><Star /></span>{s ? <span className="ui-stat__v num">{num(s.approvedPoints)}</span> : <Skel w={70} h={30} />}<span className="ui-stat__l">נקודות מאושרות</span></div>
        <div className="ui-card ui-stat ov__st" style={{ ['--c' as string]: 'var(--spark)' }}><span className="ov__sti" aria-hidden="true"><Sparkles /></span>{s ? <span className="ui-stat__v num">{num(s.approvedReports)}</span> : <Skel w={70} h={30} />}<span className="ui-stat__l">משימות שהושלמו</span></div>
        <button className={`ui-card ui-stat ov__st ov__pend ${pend.length ? 'is-hot' : ''}`} style={{ ['--c' as string]: 'var(--coral)' }} onClick={() => go('tasks?v=reports')} data-tour="pending">
          <span className="ov__sti" aria-hidden="true"><Inbox /></span>
          <span className="ui-stat__v num">{reports.loading && !reports.data ? '–' : pend.length}</span><span className="ui-stat__l">ממתינים לאישור <ChevronLeft size={14} /></span>
        </button>
      </section>

      <div className="ov__charts">
        <WeekChart />
        <KindDonut />
        <CampaignCalendar />
      </div>

      <div className="ov__grid">
        <div className="ov__col">
          {c.goal && (
            <section className="ui-card">
              <div className="ui-card__head"><h2 className="ui-card__title">היעד המשותף</h2>{ex && <DemoBadge>כולל נתוני דוגמה</DemoBadge>}</div>
              <div className="ov__goal"><b className="num">{s ? num(s.goalValue ?? s.approvedReports) : '–'}</b><span>מתוך <span className="num">{num(c.goal.target)}</span> {c.goal.label}</span><em className="num">{pct}%</em></div>
              <Progress value={s ? s.goalValue ?? s.approvedReports : 0} max={c.goal.target} label="התקדמות ליעד" />
            </section>
          )}

          <section className="ui-card">
            <div className="ui-card__head"><h2 className="ui-card__title"><Inbox size={18} /> מחכים לאישור שלכם</h2>{pend.length > 1 && <Btn size="sm" variant="soft" busy={busyIds.length > 1} onClick={() => decide(pend.slice(0, 5).map((r) => r.id), 'approved')}>לאשר {Math.min(5, pend.length)}</Btn>}</div>
            {reports.loading && !reports.data ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /></div> : pend.length === 0 ? (
              <Empty icon={<Check />} title="אין דיווחים שמחכים">משימות עם אישור ידני יופיעו כאן. משימות אוטומטיות נספרות מיד.</Empty>
            ) : (
              <ul className="ui-list">
                {pend.slice(0, 5).map((r) => {
                  const t = c.tasks.find((x) => x.id === r.taskId)
                  return (
                    <li key={r.id}>
                      {t && <KindIcon kind={t.kind} size={34} />}
                      <span className="ov__rt"><b className="ui-ellipsis">{r.profileName}</b><small className="ui-ellipsis">{t?.title ?? r.taskTitle} · {ago(r.createdAt)}</small></span>
                      <span className="ov__ra">
                        <button className="ov__no" aria-label={`דחיית הדיווח של ${r.profileName}`} disabled={busyIds.includes(r.id)} onClick={() => decide([r.id], 'rejected')}><X /></button>
                        <button className="ov__yes" aria-label={`אישור הדיווח של ${r.profileName}`} disabled={busyIds.includes(r.id)} onClick={() => decide([r.id], 'approved')}><Check /></button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
            {pend.length > 5 && <button className="ov__more" onClick={() => go('tasks?v=reports')}>לכל <span className="num">{pend.length}</span> הדיווחים <ChevronLeft size={15} /></button>}
          </section>

          <section className="ui-card">
            <div className="ui-card__head"><h2 className="ui-card__title"><Activity size={18} /> פעילות אחרונה</h2>{s && <span className="ov__upd"><Clock size={13} /> עודכן {ago(s.generatedAt)}</span>}</div>
            {snap.loading && !s ? <div className="ui-stack"><Skel h={40} /><Skel h={40} /><Skel h={40} /></div> : !s?.feed.length ? (
              <Empty icon={<Activity />} title="עוד אין פעילות">ברגע שמישהו יבצע משימה ותאושר, היא תופיע כאן עם השעה.</Empty>
            ) : (
              <ul className="ui-list">
                {s.feed.slice(0, 7).map((f) => (
                  <li key={f.id}>
                    <span className="ov__av" style={{ ['--c' as string]: `var(--${groupName(f.groupId)?.color ?? 'spark'})` }}><NameAvatar name={f.name} size={34} /></span>
                    <span className="ov__rt"><b className="ui-ellipsis">{f.name}{groupName(f.groupId) && <em> · {groupName(f.groupId)!.name}</em>}</b><small className="ui-ellipsis">{f.task}</small></span>
                    <span className="ov__fm"><b className="num">+{f.points}</b><small>{ago(f.at)}</small></span>
                  </li>
                ))}
              </ul>
            )}
            {ex && s && <p className="ov__note">חלק מהפעילות כאן היא דוגמה. בקמפיין אמיתי מוצגים רק דיווחים שאושרו, עם השעה האמיתית שלהם.</p>}
          </section>
        </div>

        <div className="ov__col">
          <section className="ui-card ov__status" data-tour="status">
            <h2 className="ui-card__title">מצב הקמפיין</h2>
            <dl className="ov__dl">
              <div><dt>חבילה</dt><dd>{plan.name} · עד <span className="num">{num(c.entitlement.maxParticipants)}</span></dd></div>
              <div><dt>זכאות</dt><dd>{c.entitlement.paidPending ? `${planById(c.entitlement.paidPending.plan).name} שולמה, אפשר להפעיל מתי שרוצים` : c.entitlement.activatedAt ? (packageOpen(c, nowAt) ? `עד ${fmtDate(c.entitlement.deadlineAt ?? c.entitlement.expiresAt)}` : 'הסתיימה') : `${hoursLabel(c.entitlement.hours)}, מתחילה בהפעלה`}</dd></div>
              {c.entitlement.deadlineAt && c.entitlement.expiresAt && <div><dt>סיום</dt><dd>{hl !== null && hl > 0 ? fmtDate(c.entitlement.expiresAt) : 'הקמפיין הסתיים'}</dd></div>}
              <div><dt>קישור</dt><dd dir="ltr" className="ui-ellipsis">{link.publicUrl(c.slug)}</dd></div>
            </dl>
            <div className="ui-stack" style={{ gap: 8 }}>
              {(c.state === 'ready' || c.state === 'draft' || cs === 'open' || cs === 'late') && <Btn variant="primary" block onClick={onActivate}><Rocket /> הפעלת הקמפיין</Btn>}
              <Btn variant="dark" block onClick={share}><Share2 /> שיתוף הקישור</Btn>
              {canExtend(c, nowAt) && !c.entitlement.paidPending && <Btn variant="ghost" block onClick={extend}>{c.state === 'results' ? 'להמשיך את הקמפיין' : 'הארכת הקמפיין'}</Btn>}
              {canBuy(c, nowAt) && !(c.state === 'results' && (canExtend(c, nowAt) || c.entitlement.datesFixed)) && <Btn variant="ghost" block onClick={() => upgrade(c.state === 'results' ? 'expired' : 'upgrade')}>{c.state === 'results' ? 'רכישת תקופה נוספת' : 'שדרוג חבילה'}</Btn>}
            </div>
          </section>

          <section className="ui-card">
            <h2 className="ui-card__title" style={{ marginBottom: 12 }}>פעולות מהירות</h2>
            <div className="ov__quick">
              <button onClick={() => go('tasks')}><ListPlus /> משימה חדשה</button>
              <button onClick={() => go('features')}><BellRing /> הפתעה או אתגר</button>
              <button onClick={() => go('people')}><Trophy /> דירוגים</button>
              <a href={link.campaign(c.slug)}><Megaphone /> הדף הציבורי</a>
              <a href={link.screen(c.slug)} target="_blank" rel="noopener"><Tv /> מסך גדול לאירוע</a>
              <button onClick={() => go('settings/team')}><UsersRound /> צוות הקמפיין</button>
            </div>
          </section>

          <section className="ui-card" id="ov-ann">
            <div className="ui-card__head"><h2 className="ui-card__title"><Megaphone size={18} /> הודעה למשתתפים</h2></div>
            <textarea className="ui-textarea" rows={3} maxLength={180} value={ann} onChange={(e) => setAnn(e.target.value)} placeholder="למשל: מחר בשמונה פעולה מיוחדת, מי שמגיע מקבל בונוס!" aria-label="הודעה שתופיע בראש דף הקמפיין" />
            <div className="ov__annf"><small className="num">{ann.length}/180</small><Btn size="sm" variant="dark" disabled={ann === (c.announcement ?? '')} onClick={() => save({ announcement: ann.trim() || undefined }, ann.trim() ? 'ההודעה פורסמה' : 'ההודעה הוסרה')}>{ann.trim() || !c.announcement ? 'פרסום' : 'הסרה'}</Btn></div>
          </section>

          <DoubleHourCard />

          {groupsRanked.length > 0 && (
            <section className="ui-card">
              <div className="ui-card__head"><h2 className="ui-card__title">דירוג הקבוצות</h2>{ex && <DemoBadge>לדוגמה</DemoBadge>}</div>
              <ol className="ov__groups">
                {groupsRanked.map((g, i) => (
                  <li key={g.id} style={{ ['--c' as string]: `var(--${g.color})` }}>
                    <span className="num">{i + 1}</span><b className="ui-ellipsis">{g.name}</b><em className="num">{num(g.points)}</em>
                    <i><u style={{ transform: `scaleX(${g.points ? Math.max(0.02, g.points / topGroup) : 0})` }} /></i>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="ui-card">
            <h2 className="ui-card__title" style={{ marginBottom: 8 }}>משימות פופולריות</h2>
            {popular.length === 0 ? <p className="ui-muted" style={{ fontSize: 14.5 }}>יופיע כאן אחרי הדיווחים הראשונים.</p> : (
              <ul className="ui-list">{popular.map(({ t, n }) => <li key={t!.id}><KindIcon kind={t!.kind} size={30} /><span className="ui-ellipsis" style={{ flex: 1 }}>{t!.title}</span><Badge><span>{count(n, 'דיווח אחד', 'דיווחים')}</span></Badge></li>)}</ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}


function greet() {
  const h = new Date().getHours()
  return h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב'
}

/** One sentence about where things stand, and the single most useful next step. */
function Welcome({ participants, pending, onActivate }: { participants: number; pending: number; onActivate: () => void }) {
  const { c, share, go, upgrade } = useDash()
  const hl = hoursLeft(c)
  let line: string, cta: { label: string; icon: React.ReactNode; on: () => void }
  const prelaunch = c.state === 'ready' || c.state === 'draft'
  if (prelaunch && c.tasks.length === 0) { line = 'הקמפיין כמעט מוכן. חסרות רק משימות שהמשתתפים יוכלו לדווח עליהן.'; cta = { label: 'הוספת משימה ראשונה', icon: <ListPlus />, on: () => go('tasks') } }
  else if (prelaunch) { line = 'הכול מוכן! ברגע שתפעילו, המשתתפים יוכלו להתחיל לדווח. זמן החבילה מתחיל לרוץ רק מרגע ההפעלה.'; cta = { label: 'הפעלת הקמפיין', icon: <Rocket />, on: onActivate } }
  else if (c.state === 'active' && pending > 0) { line = `יש ${pending === 1 ? 'דיווח אחד שמחכה' : `${pending} דיווחים שמחכים`} לאישור שלכם. זה לוקח שניות.`; cta = { label: 'לאישור הדיווחים', icon: <Check />, on: () => go('tasks?v=reports') } }
  else if (c.state === 'active' && participants === 0) { line = 'הקמפיין פעיל, ועכשיו צריך משתתפים. שלחו את הקישור לקבוצה.'; cta = { label: 'שיתוף הקישור', icon: <Share2 />, on: share } }
  else if (c.state === 'active' && !!c.entitlement.maxParticipants && participants >= c.entitlement.maxParticipants) { line = `הקמפיין מלא: ${participants} מתוך ${c.entitlement.maxParticipants} משתתפים. מי שבפנים ממשיך כרגיל, ומצטרפים חדשים יוכלו להיכנס אחרי הגדלת החבילה.`; cta = canBuy(c) ? { label: 'להגדלת החבילה', icon: <Rocket />, on: () => upgrade('limit') } : { label: 'לרשימת המשתתפים', icon: <ChevronLeft />, on: () => go('people') } }
  else if (c.state === 'active') { line = `${count(participants, 'משתתף אחד', 'משתתפים')} ${c.orgKind === 'school' ? 'רשומים' : 'כבר בפנים'}${hl !== null && hl > 0 ? `, ועוד ${timeLeft(hl)} לסיום` : ''}. הכול זורם.`; cta = { label: 'הזמנת עוד משתתפים', icon: <Share2 />, on: share } }
  else if (c.state === 'results') { line = 'הקמפיין הסתיים. אפשר לראות את התוצאות ולשתף אותן.'; cta = { label: 'לדף התוצאות', icon: <Trophy />, on: () => { window.location.hash = link.campaign(c.slug) } } }
  else { line = 'הקמפיין לא פעיל.'; cta = { label: 'לקמפיינים שלי', icon: <ChevronLeft />, on: () => { window.location.hash = '#/campaigns' } } }
  return (
    <section className="ov__hi">
      <div>
        <p className="ov__hello">{greet()} 👋</p>
        <p className="ov__line">{line}</p>
      </div>
      <button className="ov__next" onClick={cta.on}>{cta.icon}{cta.label}</button>
    </section>
  )
}

/**
 * One idea at a time, only when the campaign's own numbers say it fits, and never twice once closed.
 * Most add-ons run for the whole campaign, so the ideas are about timing: what must be set up before launch,
 * and what helps when the numbers show a quiet day or a long approval queue.
 */
/** What the switched-on add-ons are waiting for (tehillim book requests, prizes to hand over). Nothing waiting = nothing shown. */
function AddonTodo() {
  const { c, go } = useDash()
  const [items, setItems] = useState<{ t: string; n: number }[]>([])
  useEffect(() => {
    let live = true
    const x = extrasFor(c), bx = boxesFor(c)
    Promise.allSettled([
      x ? x.tehillimOwner(c.id).then((t) => ('pending' in t && t.configured ? t.pending.length : 0)) : Promise.resolve(0),
      bx ? bx.grants(c.id, 'pending').then((g) => g.grants.filter((r) => r.prizeState === 'PENDING').length) : Promise.resolve(0),
    ]).then(([th, pz]) => {
      if (!live) return
      const v = (r: PromiseSettledResult<number>) => (r.status === 'fulfilled' ? r.value : 0)
      setItems([
        { t: v(th) === 1 ? 'בקשת תהילים אחת מחכה לאישור' : `${v(th)} בקשות תהילים מחכות לאישור`, n: v(th) },
        { t: v(pz) === 1 ? 'פרס אחד מקופסאות ההפתעה מחכה למסירה' : `${v(pz)} פרסים מקופסאות ההפתעה מחכים למסירה`, n: v(pz) },
      ].filter((i) => i.n > 0))
    })
    return () => { live = false }
  }, [c])
  if (!items.length) return null
  return (
    <section className="ui-card ov__todo" aria-labelledby="ov-todo">
      <h2 id="ov-todo" className="ui-card__title">מחכה לך בתוספות</h2>
      <ul>{items.map((i) => <li key={i.t}><span>{i.t}</span><Btn size="sm" variant="ghost" onClick={() => go('features')}>לטיפול <ChevronLeft size={16} /></Btn></li>)}</ul>
    </section>
  )
}

const IDEA_KEY = (id: string) => `givemitz:ideas-closed:${id}`
function Idea({ participants, pending, reports }: { participants: number; pending: number; reports: { createdAt: number }[] }) {
  const { c, go } = useDash()
  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(IDEA_KEY(c.id)) ?? '[]') } catch { return [] } })
  const prelaunch = c.state === 'ready' || c.state === 'draft'
  const now = new Date(), startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const today = reports.filter((r) => r.createdAt >= startOfDay).length
  const ideas: { id: string; t: string; d: string; cta: string; act: () => void }[] = []
  if (prelaunch && c.tasks.length > 0 && !hasPlan(parseRules(c.rules)) && (c.orgKind === 'school' || c.orgKind === 'youth' || c.orgKind === 'other'))
    ideas.push({ id: 'raffle-before', t: 'רוצים הגרלה בקמפיין?', d: 'את ההגרלה ואת התקנון שלה מגדירים לפני ההפעלה. אחרי שהתקנון מאושר הוא ננעל, כדי שהמשתתפים ידעו בדיוק על מה הם משחקים.', cta: 'להגדרת הגרלה', act: () => go('features') })
  if (c.state === 'active' && pending >= 15)
    ideas.push({ id: 'auto-approve', t: 'הרבה דיווחים מחכים לכם', d: 'משימות פשוטות, כמו קריאה או הדלקת נרות, אפשר להגדיר לאישור אוטומטי. כך תאשרו ידנית רק את מה שבאמת צריך בדיקה.', cta: 'לעריכת המשימות', act: () => go('tasks') })
  if (c.state === 'active' && participants >= 5 && today === 0 && now.getHours() >= 15)
    ideas.push({ id: `quiet-${startOfDay}`, t: 'היום עוד שקט', d: 'עוד אין דיווחים היום. הודעה קצרה בראש דף הקמפיין או שעת כפל נקודות מחזירות את כולם לפעילות.', cta: 'לכתיבת הודעה', act: () => document.getElementById('ov-ann')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) })
  const idea = ideas.find((x) => !closed.includes(x.id))
  if (!idea || c.id === 'demo') return null
  const close = () => { const n = [...closed, idea.id].slice(-30); setClosed(n); try { localStorage.setItem(IDEA_KEY(c.id), JSON.stringify(n)) } catch { /* ignore */ } }
  return (
    <section className="ui-card ov__idea" aria-labelledby="ov-idea">
      <span className="ov__ideaico" aria-hidden="true"><Sparkles /></span>
      <div><h2 id="ov-idea" className="ui-card__title">{idea.t}</h2><p className="ui-card__sub">{idea.d}</p></div>
      <div className="ov__ideaacts"><Btn size="sm" variant="dark" onClick={idea.act}>{idea.cta}</Btn><Btn size="sm" variant="ghost" onClick={close}>לא עכשיו</Btn></div>
    </section>
  )
}

const SETUP_KEY = (id: string) => `givemitz:setup-hide:${id}`
function Setup({ participants }: { participants: number }) {
  const { c, reports, go, share } = useDash()
  const [hidden, setHidden] = useState(() => { try { return !!localStorage.getItem(SETUP_KEY(c.id)) } catch { return false } })
  const shared = (() => { try { return !!localStorage.getItem(`givemitz:shared:${c.id}`) } catch { return false } })()
  const steps = [
    { t: 'נותנים שם ובוחרים עיצוב', ok: true, act: () => go('settings') },
    { t: 'מוסיפים משימות', ok: c.tasks.length > 0, act: () => go('tasks') },
    { t: 'מפעילים את הקמפיין', ok: c.state === 'active' || c.state === 'results', act: () => go('settings') },
    ...(c.orgKind === 'school' ? [{ t: 'מייבאים את רשימת התלמידים מאקסל', ok: participants > 0, act: () => go('people?v=school') }] : []),
    // a student from the list is registered before anybody has the link
    { t: 'שולחים את הקישור', ok: shared || (c.orgKind !== 'school' && participants > 0), act: share },
    { t: 'מקבלים את הדיווח הראשון', ok: (reports.data?.length ?? 0) > 0, act: () => go('tasks?v=reports') },
  ]
  const done = steps.filter((x) => x.ok).length
  if (hidden || c.id === 'demo' || c.state === 'results' || c.state === 'cancelled') return null
  const all = done === steps.length
  return (
    <section className={`ui-card ov__setup ${all ? 'is-done' : ''}`} aria-labelledby="ov-setup">
      <div className="ui-card__head">
        <div><h2 id="ov-setup" className="ui-card__title">{all ? 'הקמפיין באוויר! 🎉' : `${steps.length === 6 ? 'שישה' : 'חמישה'} צעדים לקמפיין מצליח`}</h2><p className="ui-card__sub"><span className="num">{done}</span> מתוך <span className="num">{steps.length}</span> הושלמו</p></div>
        <button className="ov__hide" onClick={() => { try { localStorage.setItem(SETUP_KEY(c.id), '1') } catch { /* ignore */ } setHidden(true) }}>{all ? 'סגירה' : 'הסתרה'}</button>
      </div>
      <Progress value={done} max={steps.length} label="התקדמות בהקמה" />
      <ol className="ov__steps">
        {steps.map((x, i) => (
          <li key={i} className={x.ok ? 'is-ok' : ''}>
            <button onClick={x.act} disabled={x.ok}>
              {x.ok ? <CheckCircle2 aria-hidden="true" /> : <CircleDot aria-hidden="true" />}
              <span>{x.t}</span>
              {!x.ok && <ChevronLeft size={16} aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** "שעת כפל" (R49): the organizer opens the next hour at x2. Only reports SENT inside the hour count double. */
function DoubleHourCard() {
  const { c, snap } = useDash()
  const toast = useToast()
  const [dh, setDh] = useState<DoubleHour | null>(null)
  const [off, setOff] = useState<string | null>(null)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const active = c.state === 'active'
  const now = useNow(1000, !!dh?.window)
  useEffect(() => {
    if (!active) return
    let live = true
    api.campaigns.doubleHour(c.id, 'read').then((d) => live && setDh(d), (e) => live && setOff(e instanceof UnavailableError ? errorText(e) : 'לא הצלחנו לטעון את מצב שעת הכפל.'))
    return () => { live = false }
  }, [c.id, active])
  if (!active) return null
  const st = windowState(dh?.window, now)
  const act = async (op: 'start' | 'stop') => {
    setBusy(true)
    try {
      const d = await api.campaigns.doubleHour(c.id, op); setDh(d); setAsk(false); snap.reload()
      toast(op === 'start' ? 'שעת הכפל התחילה. המשתתפים יראו אותה בדף בעוד כמה דקות' : 'שעת הכפל נעצרה', 'info')
    } catch (e) { toast(errorText(e), e instanceof RejectedError ? 'info' : 'err') } finally { setBusy(false) }
  }
  const leftN = dh ? Math.max(0, dh.max - dh.used) : 0
  return (
    <section className="ui-card ov__dh">
      <div className="ui-card__head"><h2 className="ui-card__title"><Zap size={18} /> שעת כפל</h2>{st === 'on' && <Badge tone="sun">פעילה</Badge>}</div>
      {off ? <p className="ui-card__sub">{off}</p> : !dh ? <Skel h={44} /> : st === 'on' && dh.window ? (
        <div className="ov__dhrow">
          <p>כל משימה שמדווחת עכשיו שווה פי 2. נגמרת ב־<b className="num">{clock(dh.window.endsAt)}</b>, עוד <b className="num" dir="ltr">{left(Date.parse(dh.window.endsAt) - now)}</b>.</p>
          <Btn size="sm" variant="ghost" busy={busy} onClick={() => act('stop')}>לעצור עכשיו</Btn>
        </div>
      ) : st === 'soon' && dh.window ? (
        <p className="ui-card__sub">שעת כפל מתוכננת ל־<b className="num">{clock(dh.window.startsAt)}</b>.</p>
      ) : (
        <div className="ov__dhrow">
          <p>מפעילים לשעה אחת מעכשיו: כל משימה שתדווח בה שווה פי 2 כשהיא מאושרת. {leftN > 0 ? <>אפשר עוד <b className="num">{leftN}</b> פעמים בקמפיין.</> : 'נוצלו כל הפעמים בקמפיין הזה.'}</p>
          <Btn size="sm" variant="dark" disabled={leftN === 0} onClick={() => setAsk(true)}><Zap /> להפעיל</Btn>
        </div>
      )}
      <Modal open={ask} onClose={() => setAsk(false)} title="להפעיל שעת כפל עכשיו?" sub={<>מעכשיו ועד <b className="num">{clock(new Date(Date.now() + 36e5).toISOString())}</b>, כל משימה שתדווח תהיה שווה פי 2 כשתאושר. אפשר לעצור באמצע, ודיווחים שכבר נשלחו בשעה הזאת נשארים כפולים.</>}
        foot={<><Btn variant="ghost" onClick={() => setAsk(false)}>לא עכשיו</Btn><Btn variant="dark" busy={busy} onClick={() => act('start')}><Zap /> להפעיל</Btn></>} width={440} />
    </section>
  )
}
