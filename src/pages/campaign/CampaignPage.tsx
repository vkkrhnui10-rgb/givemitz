import { useEffect, useMemo, useRef, useState } from 'react'
import { Award, Ban, CalendarClock, Check, ChevronLeft, Clock, Flag, Gift, History, Link2Off, Megaphone, RefreshCw, Sparkles, Star, Trophy, UserRound, Users, WifiOff } from 'lucide-react'
import { api } from '../../api'
import type { Campaign, FeatureId, Report, ReportStatus, Snapshot, Task } from '../../domain/app'
import { KindIcon, tplClass } from '../../components/app/common'
import { Leaderboard } from '../../components/campaign/widgets'
import { Badge, Banner, Btn, Confetti, DemoBadge, Empty, Modal, NetPill, Seg, Skel, StateScreen, ago, num, useOnline, useToast } from '../../components/ui/kit'
import { WordMark } from '../../components/ui/Logo'
import { useParticipant } from '../../features/participant/useParticipant'
import { useAsync } from '../../lib/useAsync'
import './campaign-page.css'

const STATUS: Record<ReportStatus, { label: string; tone: 'neutral' | 'sun' | 'sky' | 'spark' | 'coral' }> = {
  queued: { label: 'ממתין לרשת', tone: 'sun' },
  sending: { label: 'שולח…', tone: 'neutral' },
  pending: { label: 'ממתין לאישור', tone: 'sky' },
  approved: { label: 'אושר', tone: 'spark' },
  rejected: { label: 'לא אושר', tone: 'coral' },
  failed: { label: 'השליחה נכשלה', tone: 'coral' },
}

export function CampaignPage({ slug }: { slug: string }) {
  const c = useAsync(() => api.campaigns.bySlug(slug), [slug])
  if (c.loading && !c.data) return <PageSkeleton />
  if (c.error) return <StateScreen icon={<WifiOff />} color="coral" title="משהו השתבש בטעינה" actions={<Btn onClick={c.reload}><RefreshCw /> לנסות שוב</Btn>}>לא הצלחנו להגיע לשרת. בדקו את החיבור ונסו שוב.</StateScreen>
  if (!c.data) return <StateScreen icon={<Link2Off />} title="הקישור לא תקין" actions={<Btn variant="dark" href="#">לדף הבית</Btn>}>לא מצאנו קמפיין בכתובת הזאת. אולי הכתובת שונתה? בקשו ממי ששלח לכם קישור עדכני.</StateScreen>
  if (c.data.state === 'cancelled') return <StateScreen icon={<Ban />} color="coral" title="הקמפיין בוטל" actions={<Btn variant="dark" href="#">מה זה GiveMitz?</Btn>}>המארגנים סגרו את הקמפיין "{c.data.name}". תודה לכל מי שלקח חלק.</StateScreen>
  return <Live c={c.data} />
}

function PageSkeleton() {
  return (
    <div className="cp" aria-busy="true" aria-label="טוען את הקמפיין">
      <div className="cp__hero tpl tpl-blank"><div className="container cp__heroin"><Skel w={120} h={14} /><Skel w="60%" h={44} /><Skel w={280} h={56} r={14} /></div></div>
      <div className="container cp__grid"><div className="ui-stack"><Skel h={160} r={20} /><Skel h={240} r={20} /></div><div className="ui-stack"><Skel h={220} r={20} /><Skel h={260} r={20} /></div></div>
    </div>
  )
}

function useEndsIn(iso?: string) {
  const [t, setT] = useState(() => Date.now())
  useEffect(() => { const i = window.setInterval(() => setT(Date.now()), 1000); return () => window.clearInterval(i) }, [])
  if (!iso) return null
  const s = Math.max(0, Math.floor((Date.parse(iso) - t) / 1000))
  return { s, d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), sec: s % 60 }
}

function Live({ c }: { c: Campaign }) {
  const toast = useToast()
  const online = useOnline()
  const snap = useAsync(() => api.snapshot(c.id), [c.id])
  const feats = useAsync(() => api.features.list(c.id), [c.id])
  const me = useParticipant(c)
  const [sheet, setSheet] = useState<false | 'pick' | 'new' | 'restore'>(false)
  const [pendingTask, setPendingTask] = useState<string | null>(null)
  const [done, setDone] = useState<{ r: Report; task: Task } | null>(null)
  const [fire, setFire] = useState(0)
  const [surprise, setSurprise] = useState(false)
  const [tab, setTab] = useState<'groups' | 'people'>(c.groups.length ? 'groups' : 'people')
  const ends = useEndsIn(c.entitlement.expiresAt)
  const on = (id: FeatureId) => !!feats.data?.find((f) => f.id === id && f.enabled)
  const live = c.state === 'active'
  const isExample = c.id === 'demo'

  // periodic snapshot (CDN), not a socket
  useEffect(() => { const i = window.setInterval(() => snap.reload(), 30000); return () => window.clearInterval(i) }, [snap])

  // milestone celebration, once per milestone per device
  const s = snap.data
  const pct = c.goal && s ? Math.min(100, Math.floor((s.approvedReports / c.goal.target) * 100)) : 0
  const lastMs = useRef<number | null>(null)
  useEffect(() => {
    if (!c.goal || !s) return
    const reached = [25, 50, 75, 100].filter((m) => pct >= m).pop() ?? 0
    const k = `givemitz:ms:${c.id}`
    const seen = Number(localStorage.getItem(k) || 0)
    if (lastMs.current !== null && reached > seen) { setFire((f) => f + 1); toast(`אבן דרך! הגענו ל-${reached}% מהיעד`) }
    localStorage.setItem(k, String(reached)); lastMs.current = reached
  }, [pct, c, s, toast])

  const doReport = async (taskId: string) => {
    if (!live) return
    if (!me.active) { setPendingTask(taskId); setSheet(me.profiles.length ? 'pick' : 'new'); return }
    const task = c.tasks.find((t) => t.id === taskId)!
    const r = await me.report(taskId)
    if (!r) return
    setDone({ r, task })
    if (r.status === 'approved') setFire((f) => f + 1)
    if (r.status === 'approved' || r.status === 'pending') snap.reload()
  }
  const afterProfile = () => { setSheet(false); if (pendingTask) { const t = pendingTask; setPendingTask(null); setTimeout(() => doReport(t), 60) } }

  const groupRows = useMemo(() => {
    if (!s) return []
    const sorted = [...s.groups].sort((a, b) => b.points - a.points)
    return c.groups.map((g) => ({ id: g.id, name: g.name, color: g.color, points: s.groups.find((x) => x.id === g.id)?.points ?? 0, rank: sorted.findIndex((x) => x.id === g.id), delta: 0 }))
  }, [s, c.groups])
  const tasks = c.tasks.filter((t) => t.active)
  const special = tasks.find((t) => t.special) ?? tasks[0]
  const group = (id?: string) => c.groups.find((g) => g.id === id)

  if (c.state === 'results') return <Results c={c} s={s} groupRows={groupRows} />

  return (
    <div className="cp">
      <NetPill online={online} />
      <Confetti fire={fire} />
      <header className={`cp__hero ${tplClass(c.template)}`}>
        <div className="container cp__heroin">
          <div className="cp__top">
            <a href="#" className="cp__brand" aria-label="GiveMitz"><WordMark /></a>
            <button className="cp__me" onClick={() => setSheet(me.profiles.length ? 'pick' : 'new')}>
              <UserRound size={18} />{me.active ? me.active.name : 'כניסה למשתתפים'}
            </button>
          </div>
          <div className="cp__title">
            <span className="cp__live">{live ? <><i className="ui-dot ui-dot--live" /> קמפיין פעיל</> : <><CalendarClock size={14} /> עוד לא התחיל</>}</span>
            <h1>{c.name}</h1>
            {c.description && <p>{c.description}</p>}
          </div>
          <div className="cp__heroRow">
            {ends && live && (
              <div className="cp__cd" role="timer" aria-label="זמן שנותר לקמפיין">
                {[[ends.d, 'ימים'], [ends.h, 'שעות'], [ends.m, 'דקות'], [ends.sec, 'שניות']].map(([v, l]) => (
                  <span key={l}><b className="num">{String(v).padStart(2, '0')}</b><small>{l}</small></span>
                ))}
              </div>
            )}
            <div className="cp__heroStats">
              <span><b className="num">{s ? num(s.participants) : '–'}</b> משתתפים</span>
              <span><b className="num">{s ? num(s.approvedReports) : '–'}</b> דיווחים מאושרים</span>
            </div>
          </div>
        </div>
      </header>

      <main className="container cp__grid">
        <div className="ui-stack">
          {isExample ? (
            <Banner tone="demo"><b>קמפיין לדוגמה.</b> השמות, הדירוגים והפעילות בעמוד הזה להמחשה בלבד. דיווחים שתשלחו כאן נשמרים רק בדפדפן שלכם.</Banner>
          ) : (
            <Banner tone="demo">מצב הדגמה: עדיין אין שרת מחובר, ולכן הנתונים נשמרים רק בדפדפן הזה.</Banner>
          )}
          {!live && <Banner tone="info" action={<Btn size="sm" variant="dark" href={`#/dashboard/${c.id}`}>לניהול</Btn>}>הקמפיין עוד לא הופעל. אפשר לצפות בו, והדיווח ייפתח כשהמארגנים יפעילו אותו.</Banner>}
          {c.announcement && on('announcements') && (
            <div className="cp__ann"><Megaphone /><div><small>הודעה מהמארגנים</small><p>{c.announcement}</p></div></div>
          )}

          {c.goal && (
            <section className="ui-card cp__goal" aria-labelledby="cp-goal">
              <div className="ui-card__head"><h2 id="cp-goal" className="ui-card__title">היעד המשותף</h2>{s && <span className="cp__upd"><Clock size={13} /> עודכן {ago(s.generatedAt)}</span>}</div>
              <div className="cp__goalnum"><b className="num">{s ? num(s.approvedReports) : '–'}</b><span>מתוך <span className="num">{num(c.goal.target)}</span> {c.goal.label}</span><em className="num">{pct}%</em></div>
              <div className="cp__track" role="progressbar" aria-label="התקדמות ליעד" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ transform: `scaleX(${pct / 100})` }} />
                {on('milestones') && [25, 50, 75].map((m) => <i key={m} className={pct >= m ? 'on' : ''} style={{ insetInlineStart: `${m}%` }} />)}
              </div>
              {on('milestones') && (
                <ol className="cp__ms">
                  {[25, 50, 75, 100].map((m) => <li key={m} className={pct >= m ? 'on' : ''}><Flag size={14} />{m}%</li>)}
                </ol>
              )}
            </section>
          )}

          {special && on('daily-challenge') && (
            <section className="cp__daily" aria-labelledby="cp-daily">
              <span className="cp__dailyico"><Star /></span>
              <div>
                <small id="cp-daily">האתגר של היום</small>
                <b>{special.title}</b>
                <span>+{special.points} נקודות לכל מי שמשלים היום</span>
              </div>
              <Btn variant="dark" disabled={!live} onClick={() => doReport(special.id)}>עשיתי!</Btn>
            </section>
          )}

          <section aria-labelledby="cp-tasks">
            <div className="cp__sech"><h2 id="cp-tasks">המשימות</h2>{on('surprise-button') && live && <button className="cp__surp" onClick={() => setSurprise(true)}><Gift size={17} /> הפתעה יומית</button>}</div>
            <div className="cp__tasks">
              {tasks.map((t) => {
                const last = me.mine.find((r) => r.taskId === t.id)
                return (
                  <article key={t.id} className={`cp__task${t.special ? ' is-special' : ''}`}>
                    <KindIcon kind={t.kind} size={48} />
                    <div className="cp__taskt">
                      <h3>{t.title}</h3>
                      <p><span className="num">+{t.points}</span> נקודות · {t.repeat === 'once' ? 'פעם אחת' : t.repeat === 'daily' ? `${t.dailyLimit ?? 1} ביום` : 'ללא הגבלה'}{t.approval === 'manual' && ' · באישור מארגן'}</p>
                      {last && <Badge tone={STATUS[last.status].tone}>{STATUS[last.status].label}</Badge>}
                    </div>
                    <Btn disabled={!live} onClick={() => doReport(t.id)} aria-label={`דיווח: ${t.title}`}>דיווח</Btn>
                  </article>
                )
              })}
            </div>
          </section>
        </div>

        <aside className="ui-stack">
          {me.active && <MyProgress me={me} c={c} onOpen={() => setSheet('pick')} />}

          {(c.groups.length > 0 || (s && s.people.length > 0)) && (
            <section className="ui-card" aria-labelledby="cp-lb">
              <div className="ui-card__head"><h2 id="cp-lb" className="ui-card__title"><Trophy size={18} /> הדירוג</h2>
                {c.groups.length > 0 && c.competition === 'both' && <Seg label="סוג דירוג" value={tab} onChange={setTab} items={[{ id: 'groups', label: 'קבוצות' }, { id: 'people', label: 'אישי' }]} />}
              </div>
              {!s ? <Skel h={180} /> : tab === 'groups' && c.groups.length ? (
                groupRows.some((r) => r.points > 0) ? <Leaderboard rows={groupRows} /> : <Empty icon={<Trophy />} title="הדירוג יתחיל עם הדיווח הראשון">מי יהיה הראשון?</Empty>
              ) : s.people.length ? (
                <ol className="cp__people">
                  {s.people.slice(0, 5).map((p, i) => (
                    <li key={p.name + i}><span className="cp__rank num">{i + 1}</span><span className="ui-ellipsis">{p.name}</span>{group(p.groupId) && <i style={{ background: `var(--${group(p.groupId)!.color})` }} />}<b className="num">{num(p.points)}</b></li>
                  ))}
                </ol>
              ) : <Empty icon={<Users />} title="עוד אין דירוג אישי">הדירוג מתעדכן אחרי שדיווחים מאושרים.</Empty>}
            </section>
          )}

          <section className="ui-card" aria-labelledby="cp-feed">
            <div className="ui-card__head"><h2 id="cp-feed" className="ui-card__title"><span className="cp__pulse" aria-hidden="true" /> פעילות אחרונה</h2>{isExample && <DemoBadge>לדוגמה</DemoBadge>}</div>
            {!s ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /><Skel h={44} /></div> : s.feed.length ? (
              <ul className="cp__feed" aria-live="polite">
                {s.feed.slice(0, 8).map((f) => (
                  <li key={f.id}>
                    <span className="cp__av" style={{ ['--c' as string]: `var(--${group(f.groupId)?.color ?? 'spark'})` }}>{f.name.slice(0, 1)}</span>
                    <span className="cp__ft"><b className="ui-ellipsis">{f.name}{group(f.groupId) && <em> · {group(f.groupId)!.name}</em>}</b><small className="ui-ellipsis">{f.task}</small></span>
                    <span className="cp__fm"><b className="num">+{f.points}</b><small>{ago(f.at)}</small></span>
                  </li>
                ))}
              </ul>
            ) : <Empty icon={<Sparkles />} title="עוד שקט כאן">כל דיווח מאושר יופיע כאן, עם השעה שבה קרה.</Empty>}
          </section>

          {on('hall-of-fame') && s && s.people.length > 0 && (
            <section className="ui-card cp__fame"><Award /><div><small>היכל התהילה</small><b>{s.people[0].name}</b><span>מוביל/ה עם <span className="num">{num(s.people[0].points)}</span> נקודות</span></div></section>
          )}
        </aside>
      </main>

      <footer className="cp__foot"><a href="#">נבנה עם <span dir="ltr">GiveMitz</span> · לא מגייסים כסף. עושים טוב.</a></footer>

      <ProfileSheet open={!!sheet} mode={sheet || 'pick'} setMode={(m) => setSheet(m)} onClose={() => { setSheet(false); setPendingTask(null) }} c={c} me={me} onDone={afterProfile} />

      <Modal open={!!done} onClose={() => setDone(null)} title={done?.r.status === 'approved' ? 'כל הכבוד! 🎉' : done?.r.status === 'queued' ? 'נשמר, נשלח כשתחזור הרשת' : 'הדיווח נשלח'}
        sub={done && (done.r.status === 'approved' ? <>"{done.task.title}" אושר, ו-<b className="num">+{done.task.points}</b> נקודות נוספו לך{group(me.active?.groupId) ? ` ולקבוצת ${group(me.active?.groupId)!.name}` : ''}.</> : done.r.status === 'queued' ? 'אין כרגע חיבור לאינטרנט. הדיווח שמור במכשיר וישלח אוטומטית. הנקודות ייספרו אחרי שהוא יאושר.' : 'המארגנים יאשרו את הדיווח בקרוב. עד אז הנקודות מסומנות כממתינות ולא נספרות בדירוג.')}
        foot={<Btn onClick={() => setDone(null)}>מעולה</Btn>} width={440} />

      <Modal open={surprise} onClose={() => setSurprise(false)} title="ההפתעה של היום" sub="משימת בונוס קטנה למי שרוצה עוד: התקשרו היום למישהו שלא דיברתם איתו מזמן ותגידו לו מילה טובה." foot={<Btn onClick={() => setSurprise(false)}>אני על זה</Btn>} width={440} />
    </div>
  )
}

function MyProgress({ me, c, onOpen }: { me: ReturnType<typeof useParticipant>; c: Campaign; onOpen: () => void }) {
  const [hist, setHist] = useState(false)
  const approvedList = me.mine.filter((r) => r.status === 'approved')
  const kinds = new Set(approvedList.map((r) => r.taskId)).size
  const days = new Set(approvedList.map((r) => new Date(r.createdAt).toDateString())).size
  const badges = [
    { t: 'צעד ראשון', ok: approvedList.length >= 1 },
    { t: 'חמישה מעשים', ok: approvedList.length >= 5 },
    { t: 'רב גוני', ok: kinds >= 3 },
    { t: 'מתמיד', ok: days >= 3 },
  ]
  const stuck = me.mine.filter((r) => r.status === 'queued' || r.status === 'failed')
  const g = c.groups.find((x) => x.id === me.active?.groupId)
  return (
    <section className="ui-card cp__mine" aria-labelledby="cp-mine">
      <div className="ui-card__head">
        <div><h2 id="cp-mine" className="ui-card__title">ההתקדמות שלי</h2><p className="ui-card__sub">{me.active!.name}{g && ` · ${g.name}`}</p></div>
        <button className="wz__link" onClick={onOpen}>החלפה</button>
      </div>
      <div className="cp__minenums">
        <div><b className="num">{num(me.approved)}</b><span>נקודות מאושרות</span></div>
        <div className="is-wait"><b className="num">{num(me.waiting)}</b><span>ממתינות לאישור</span></div>
      </div>
      {stuck.length > 0 && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={me.retry}><RefreshCw /> נסו שוב</Btn>}>{stuck.length} דיווחים עוד לא נשלחו.</Banner>}
      <ul className="cp__badges" aria-label="הישגים">
        {badges.map((b) => <li key={b.t} className={b.ok ? 'on' : ''}><Award size={18} /><span>{b.t}</span></li>)}
      </ul>
      <button className="cp__histbtn" onClick={() => setHist(true)}><History size={17} /> היסטוריית הפעולות שלי <ChevronLeft size={16} /></button>
      <Modal open={hist} onClose={() => setHist(false)} title="ההיסטוריה שלי">
        {me.mine.length ? (
          <ul className="ui-list">
            {me.mine.map((r) => (
              <li key={r.id}>
                <span className="ui-ellipsis" style={{ flex: 1 }}><b>{c.tasks.find((t) => t.id === r.taskId)?.title}</b><br /><small className="ui-muted">{ago(r.createdAt)}{r.reason && ` · ${r.reason}`}</small></span>
                <span className="num" style={{ fontWeight: 700, opacity: r.status === 'approved' ? 1 : 0.45 }}>+{r.points}</span>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
              </li>
            ))}
          </ul>
        ) : <Empty icon={<History />} title="עוד אין פעולות">הדיווח הראשון שלכם יופיע כאן.</Empty>}
      </Modal>
    </section>
  )
}

function ProfileSheet({ open, mode, setMode, onClose, c, me, onDone }: { open: boolean; mode: 'pick' | 'new' | 'restore'; setMode: (m: 'pick' | 'new' | 'restore') => void; onClose: () => void; c: Campaign; me: ReturnType<typeof useParticipant>; onDone: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [gid, setGid] = useState<string | undefined>()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [made, setMade] = useState<string | null>(null)
  useEffect(() => { if (open) { setErr(''); setMade(null) } }, [open, mode])
  const title = mode === 'new' ? 'מי משתתף?' : mode === 'restore' ? 'שחזור פרופיל' : 'מי מדווח עכשיו?'
  const sub = mode === 'new' ? 'בלי הרשמה ובלי סיסמה. רק שם, כדי שנדע למי לרשום את המעשה הטוב.' : mode === 'restore' ? 'הזינו את קוד השחזור שקיבלתם כשנוצר הפרופיל.' : 'במכשיר משותף? כל אחד בוחר את עצמו.'
  return (
    <Modal open={open} onClose={onClose} title={made ? 'הפרופיל מוכן' : title} sub={made ? undefined : sub} width={460}>
      {made ? (
        <div className="ui-stack">
          <p>שמרו את קוד השחזור. בעזרתו תוכלו להמשיך מכל מכשיר אחר:</p>
          <p className="cp__code num" dir="ltr">{made}</p>
          <Btn size="lg" block onClick={onDone}>המשך</Btn>
        </div>
      ) : mode === 'pick' ? (
        <div className="ui-stack">
          <ul className="cp__plist">
            {me.profiles.map((p) => (
              <li key={p.id}>
                <button className="ui-opt" aria-pressed={me.active?.id === p.id} onClick={() => { me.switchTo(p.id); onDone() }}>
                  <span className="cp__av" style={{ ['--c' as string]: `var(--${p.color})` }}>{p.name.slice(0, 1)}</span>
                  <span className="ui-opt__text"><b>{p.name}</b><small>{c.groups.find((g) => g.id === p.groupId)?.name ?? 'משתתף/ת'}</small></span>
                  <span className="ui-opt__tick">{me.active?.id === p.id && <Check strokeWidth={3.4} />}</span>
                </button>
              </li>
            ))}
          </ul>
          <Btn variant="ghost" block onClick={() => setMode('new')}>+ משתתף נוסף במכשיר הזה</Btn>
          <button className="wz__link" onClick={() => setMode('restore')}>יש לי כבר פרופיל ממכשיר אחר</button>
        </div>
      ) : mode === 'new' ? (
        <form className="ui-stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('')
          try { const p = await me.createProfile(name, gid); setName(''); setMade(p.restoreCode); toast(`ברוכים הבאים, ${p.name}!`) }
          catch (x) { setErr((x as Error).message === 'limit' ? 'הקמפיין הגיע למספר המשתתפים המקסימלי. בקשו מהמארגנים להרחיב את החבילה.' : 'לא הצלחנו ליצור פרופיל. נסו שוב.') }
          finally { setBusy(false) }
        }}>
          <label className="ui-field"><span className="ui-field__label">שם שיוצג בקמפיין</span><input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={24} placeholder="למשל: יוסי כ. או משפחת לוי" autoComplete="nickname" /></label>
          {c.groups.length > 0 && (
            <fieldset className="wz__fs"><legend>לאיזו קבוצה?</legend>
              <div className="cp__gpick">
                {c.groups.map((g) => <button type="button" key={g.id} aria-pressed={gid === g.id} onClick={() => setGid(g.id)} style={{ ['--c' as string]: `var(--${g.color})` }}><i />{g.name}</button>)}
              </div>
            </fieldset>
          )}
          {err && <Banner tone="danger">{err}</Banner>}
          <Btn type="submit" size="lg" block busy={busy} disabled={name.trim().length < 2 || (c.groups.length > 0 && !gid)}>יצירת פרופיל</Btn>
          <p className="ui-field__hint">השם יופיע בדירוג ובפעילות. אין צורך בשם מלא.</p>
          {me.profiles.length > 0 && <button type="button" className="wz__link" onClick={() => setMode('pick')}>חזרה לבחירת פרופיל</button>}
          <button type="button" className="wz__link" onClick={() => setMode('restore')}>יש לי קוד שחזור</button>
        </form>
      ) : (
        <form className="ui-stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('')
          const p = await me.restore(code); setBusy(false)
          if (p) { toast(`שמחים שחזרת, ${p.name}`); onDone() } else setErr('לא מצאנו פרופיל עם הקוד הזה בקמפיין.')
        }}>
          <label className="ui-field"><span className="ui-field__label">קוד שחזור</span><input className="ui-input ui-input--ltr num" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} placeholder="ABC123" required /></label>
          {err && <Banner tone="danger">{err}</Banner>}
          <Btn type="submit" size="lg" block busy={busy}>שחזור</Btn>
          <button type="button" className="wz__link" onClick={() => setMode(me.profiles.length ? 'pick' : 'new')}>חזרה</button>
        </form>
      )}
    </Modal>
  )
}

function Results({ c, s, groupRows }: { c: Campaign; s?: Snapshot; groupRows: { id: string; name: string; color: string; points: number; rank: number; delta: number }[] }) {
  const winner = [...groupRows].sort((a, b) => b.points - a.points)[0]
  return (
    <div className="cp">
      <header className={`cp__hero ${tplClass(c.template)}`}>
        <div className="container cp__heroin">
          <div className="cp__top"><a href="#" className="cp__brand" aria-label="GiveMitz"><WordMark /></a></div>
          <div className="cp__title"><span className="cp__live"><Flag size={14} /> הקמפיין הסתיים</span><h1>{c.name}</h1><p>תודה לכל מי שלקח חלק. הנה מה שעשינו יחד.</p></div>
        </div>
      </header>
      <main className="container cp__grid cp__grid--results">
        <section className="ui-card cp__resnums">
          <div><b className="num">{s ? num(s.approvedReports) : '–'}</b><span>{c.goal?.label ?? 'מעשים טובים'}</span></div>
          <div><b className="num">{s ? num(s.participants) : '–'}</b><span>משתתפים</span></div>
          <div><b className="num">{s ? num(s.approvedPoints) : '–'}</b><span>נקודות</span></div>
        </section>
        {winner && winner.points > 0 && <section className="ui-card cp__fame"><Trophy /><div><small>הקבוצה המנצחת</small><b>{winner.name}</b><span><span className="num">{num(winner.points)}</span> נקודות</span></div></section>}
        {groupRows.length > 0 && <section className="ui-card"><h2 className="ui-card__title" style={{ marginBottom: 16 }}>הדירוג הסופי</h2><Leaderboard rows={groupRows} /></section>}
        <Banner tone="info">הדיווח סגור. אם תרצו להמשיך, המארגנים יכולים לפתוח תקופה נוספת, והקישור יישאר אותו קישור.</Banner>
      </main>
    </div>
  )
}
