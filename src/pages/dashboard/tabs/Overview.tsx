import { useMemo, useState } from 'react'
import { Activity, BellRing, Check, ChevronLeft, Clock, Flag, Inbox, ListPlus, Megaphone, Rocket, Share2, Trophy, X } from 'lucide-react'
import { api } from '../../../api'
import { planById, hoursLabel } from '../../../config/plans'
import { KindIcon } from '../../../components/app/common'
import { Badge, Btn, DemoBadge, Empty, Progress, Skel, ago, num, useToast } from '../../../components/ui/kit'
import { link } from '../../../lib/router'
import { fmtDate, hoursLeft, isExample, useDash } from '../ctx'

export function Overview({ participants, onActivate }: { participants: number; onActivate: () => void }) {
  const { c, snap, reports, people, upgrade, share, go, save } = useDash()
  const toast = useToast()
  const s = snap.data
  const rs = reports.data ?? []
  const pend = rs.filter((r) => r.status === 'pending')
  const [ann, setAnn] = useState(c.announcement ?? '')
  const [busyIds, setBusyIds] = useState<string[]>([])
  const groupName = (g?: string) => c.groups.find((x) => x.id === g)
  const groupsRanked = useMemo(() => (s?.groups ?? []).map((g) => ({ ...g, ...groupName(g.id)! })).filter((g) => g.name).sort((a, b) => b.points - a.points), [s, c.groups])
  const topGroup = groupsRanked[0]?.points || 1
  const popular = useMemo(() => {
    const m = new Map<string, number>()
    rs.forEach((r) => m.set(r.taskId, (m.get(r.taskId) ?? 0) + 1))
    return [...m.entries()].map(([id, n]) => ({ t: c.tasks.find((x) => x.id === id), n })).filter((x) => x.t).sort((a, b) => b.n - a.n).slice(0, 4)
  }, [rs, c.tasks])
  const decide = async (ids: string[], d: 'approved' | 'rejected') => {
    setBusyIds(ids)
    await api.reports.decide(ids, d)
    toast(d === 'approved' ? 'הדיווח אושר והנקודות נספרו' : 'הדיווח נדחה')
    reports.reload(); snap.reload(); people.reload(); setBusyIds([])
  }
  const pct = c.goal && s ? Math.min(100, Math.round((s.approvedReports / c.goal.target) * 100)) : 0
  const hl = hoursLeft(c)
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

      <section className="ov__stats" data-tour="stats" aria-label="נתונים מרכזיים">
        <div className="ui-card ui-stat">
          <span className="ui-stat__v num">{num(participants)}<small> / {num(c.entitlement.maxParticipants)}</small></span>
          <span className="ui-stat__l">משתתפים</span>
          <Progress value={participants} max={c.entitlement.maxParticipants} label="משתתפים מתוך המכסה" />
        </div>
        <div className="ui-card ui-stat">{s ? <span className="ui-stat__v num">{num(s.approvedPoints)}</span> : <Skel w={70} h={30} />}<span className="ui-stat__l">נקודות מאושרות</span></div>
        <div className="ui-card ui-stat">{s ? <span className="ui-stat__v num">{num(s.approvedReports)}</span> : <Skel w={70} h={30} />}<span className="ui-stat__l">משימות שבוצעו</span></div>
        <button className={`ui-card ui-stat ov__pend ${pend.length ? 'is-hot' : ''}`} onClick={() => go('tasks?v=reports')} data-tour="pending">
          <span className="ui-stat__v num">{reports.loading ? '–' : pend.length}</span><span className="ui-stat__l">ממתינים לאישור <ChevronLeft size={14} /></span>
        </button>
      </section>

      <div className="ov__grid">
        <div className="ov__col">
          {c.goal && (
            <section className="ui-card">
              <div className="ui-card__head"><h2 className="ui-card__title">היעד המשותף</h2>{ex && <DemoBadge>כולל נתוני דוגמה</DemoBadge>}</div>
              <div className="ov__goal"><b className="num">{s ? num(s.approvedReports) : '–'}</b><span>מתוך <span className="num">{num(c.goal.target)}</span> {c.goal.label}</span><em className="num">{pct}%</em></div>
              <Progress value={s?.approvedReports ?? 0} max={c.goal.target} label="התקדמות ליעד" />
            </section>
          )}

          <section className="ui-card">
            <div className="ui-card__head"><h2 className="ui-card__title"><Inbox size={18} /> מחכים לאישור שלכם</h2>{pend.length > 1 && <Btn size="sm" variant="soft" busy={busyIds.length > 1} onClick={() => decide(pend.slice(0, 5).map((r) => r.id), 'approved')}>לאשר {Math.min(5, pend.length)}</Btn>}</div>
            {reports.loading ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /></div> : pend.length === 0 ? (
              <Empty icon={<Check />} title="אין דיווחים שמחכים">משימות עם אישור ידני יופיעו כאן. משימות אוטומטיות נספרות מיד.</Empty>
            ) : (
              <ul className="ui-list">
                {pend.slice(0, 5).map((r) => {
                  const t = c.tasks.find((x) => x.id === r.taskId)
                  return (
                    <li key={r.id}>
                      {t && <KindIcon kind={t.kind} size={34} />}
                      <span className="ov__rt"><b className="ui-ellipsis">{r.profileName}</b><small className="ui-ellipsis">{t?.title} · {ago(r.createdAt)}</small></span>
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
                    <span className="ov__av" style={{ ['--c' as string]: `var(--${groupName(f.groupId)?.color ?? 'spark'})` }}>{f.name.slice(0, 1)}</span>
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
              <div><dt>זכאות</dt><dd>{c.entitlement.activatedAt ? (hl !== null && hl > 0 ? `עד ${fmtDate(c.entitlement.expiresAt)}` : 'הסתיימה') : `${hoursLabel(c.entitlement.hours)}, מתחילה בהפעלה`}</dd></div>
              <div><dt>קישור</dt><dd dir="ltr" className="ui-ellipsis">{link.publicUrl(c.slug)}</dd></div>
            </dl>
            <div className="ui-stack" style={{ gap: 8 }}>
              {c.state === 'ready' && <Btn variant="primary" block onClick={onActivate}><Rocket /> הפעלת הקמפיין</Btn>}
              <Btn variant="dark" block onClick={share}><Share2 /> שיתוף הקישור</Btn>
              {c.entitlement.plan !== 'extended' && c.state !== 'cancelled' && <Btn variant="ghost" block onClick={() => upgrade(c.state === 'results' ? 'expired' : 'upgrade')}>{c.state === 'results' ? 'רכישת תקופה נוספת' : 'שדרוג חבילה'}</Btn>}
            </div>
          </section>

          <section className="ui-card">
            <h2 className="ui-card__title" style={{ marginBottom: 12 }}>פעולות מהירות</h2>
            <div className="ov__quick">
              <button onClick={() => go('tasks')}><ListPlus /> משימה חדשה</button>
              <button onClick={() => go('features')}><BellRing /> הפתעה או אתגר</button>
              <button onClick={() => go('people')}><Trophy /> דירוגים</button>
              <a href={link.campaign(c.slug)}><Megaphone /> הדף הציבורי</a>
            </div>
          </section>

          <section className="ui-card">
            <div className="ui-card__head"><h2 className="ui-card__title"><Megaphone size={18} /> הודעה למשתתפים</h2></div>
            <textarea className="ui-textarea" rows={3} maxLength={180} value={ann} onChange={(e) => setAnn(e.target.value)} placeholder="למשל: מחר בשמונה פעולה מיוחדת, מי שמגיע מקבל בונוס!" aria-label="הודעה שתופיע בראש דף הקמפיין" />
            <div className="ov__annf"><small className="num">{ann.length}/180</small><Btn size="sm" variant="dark" disabled={ann === (c.announcement ?? '')} onClick={() => save({ announcement: ann.trim() || undefined }, ann.trim() ? 'ההודעה פורסמה' : 'ההודעה הוסרה')}>{ann.trim() ? 'פרסום' : 'הסרה'}</Btn></div>
          </section>

          {groupsRanked.length > 0 && (
            <section className="ui-card">
              <div className="ui-card__head"><h2 className="ui-card__title">דירוג הקבוצות</h2>{ex && <DemoBadge>לדוגמה</DemoBadge>}</div>
              <ol className="ov__groups">
                {groupsRanked.map((g, i) => (
                  <li key={g.id} style={{ ['--c' as string]: `var(--${g.color})` }}>
                    <span className="num">{i + 1}</span><b className="ui-ellipsis">{g.name}</b><em className="num">{num(g.points)}</em>
                    <i><u style={{ transform: `scaleX(${Math.max(0.02, g.points / topGroup)})` }} /></i>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="ui-card">
            <h2 className="ui-card__title" style={{ marginBottom: 8 }}>משימות פופולריות</h2>
            {popular.length === 0 ? <p className="ui-muted" style={{ fontSize: 14.5 }}>יופיע כאן אחרי הדיווחים הראשונים.</p> : (
              <ul className="ui-list">{popular.map(({ t, n }) => <li key={t!.id}><KindIcon kind={t!.kind} size={30} /><span className="ui-ellipsis" style={{ flex: 1 }}>{t!.title}</span><Badge><span className="num">{n}</span> דיווחים</Badge></li>)}</ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
