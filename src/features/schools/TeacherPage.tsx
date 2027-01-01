/**
 * Teacher roster screen (ws-schools), #/teach/<campaignId>. Phone first: today's lessons and assignments, the class list,
 * one tap marks present/done, "כולם נכחו" then untick the absent ones, undo, a bonus ("צ'ופר") per student.
 * Marks go through an outbox on this device (5 s to undo, then batches; kept when offline and sent when the connection is
 * back). The server decides everything (her class only, one mark per task/student/day, daily bonus caps).
 */
import { count } from '../../lib/count'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, CheckCheck, Gift, RefreshCw, ShieldAlert, Undo2, WifiOff, Users } from 'lucide-react'
import { api, isLiveBuild, UnavailableError } from '../../api'
import { loadFailTitle } from '../../lib/errors'
import { schoolsFor, type MarkResult, type RosterStudent, type SchoolsApi, type TeacherRoster } from '../../api/schools'
import { useAsync } from '../../lib/useAsync'
import { link } from '../../lib/router'
import { AppBar } from '../../components/app/common'
import { Banner, Btn, DemoBadge, Empty, Modal, Skel, StateScreen, num, useOnline, useToast, BackLink } from '../../components/ui/kit'
import { due, effectiveMarked, enqueue, readQueue, SEND_DELAY_MS, writeQueue, type QueuedOp } from './markQueue'
import { MARK_TEXT, hhmm, schoolErrorText } from './text'
import './schools.css'
import { StaffTicketsAuto } from '../raffle/StaffTickets' // R80

const REASONS = ['השתתפות פעילה', 'עזרה לחבר', 'הגשה מצוינת', 'הגיע בזמן', 'שאלה טובה']

export function TeacherPage({ id }: { id: string }) {
  const demo = !isLiveBuild || id === 'demo'
  const sch = schoolsFor({ demo })
  if (!sch) return <StateScreen icon={<ShieldAlert />} color="sun" title="מסך המורה עוד לא פתוח" actions={<Btn variant="ghost" href="#/campaigns">לקמפיינים שלי</Btn>}>האפשרות הזאת עוד לא פתוחה.</StateScreen>
  return <Teacher id={id} sch={sch} demo={demo} />
}

function Teacher({ id, sch, demo }: { id: string; sch: SchoolsApi; demo: boolean }) {
  const toast = useToast()
  const online = useOnline()
  const [groupId, setGroupId] = useState<string | null>(null)
  const info = useAsync(async () => {
    // B5: the staff view first: it answers owners and staff alike (one read), the owner read only if it fails
    try { const o = await api.team.overview(id); return { name: o.name, slug: o.slug, owner: await api.campaigns.get(id).then((x) => !!x, () => false), pending: o.permissions.includes('review') ? o.pending : 0 } } catch { /* fall back to the owner record */ }
    try { const c = await api.campaigns.get(id); if (c) return { name: c.name, slug: c.slug, owner: true, pending: 0 } } catch { /* neither */ }
    return null
  }, [id])
  const ros = useAsync(() => sch.roster(id, groupId), [id, groupId])
  const r = ros.data, reload = ros.reload
  const [taskId, setTaskId] = useState<string | null>(null)
  useEffect(() => { if (r && (!taskId || !r.tasks.some((t) => t.id === taskId))) setTaskId(r.tasks[0]?.id ?? null) }, [r, taskId])
  const [queue, setQueue] = useState<QueuedOp[]>(() => readQueue(id))
  useEffect(() => writeQueue(id, queue), [id, queue])
  const [bonusFor, setBonusFor] = useState<RosterStudent | null>(null)
  const [lastBulk, setLastBulk] = useState<{ ids: string[]; until: number } | null>(null)
  const sending = useRef(false)

  const serverMarked = useMemo(() => new Set((r?.students ?? []).flatMap((s) => s.marks.map((m) => `${m.taskId}:${s.id}`))), [r])
  const marked = useMemo(() => (r ? effectiveMarked(serverMarked, queue, r.day) : new Set<string>()), [serverMarked, queue, r])
  const pending = queue.filter((o) => o.day === r?.day).length

  // ---- outbox: send what is due, in batches; keep everything when offline; report refusals per student ----
  const flush = useCallback(async (leaving = false) => {
    if (!r || sending.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
    const { ready, stale } = due(readQueue(id), r.day, Date.now(), leaving ? 0 : SEND_DELAY_MS)
    void stale // kept, and shown on the screen until the teacher has seen them (Missed below)
    if (!ready.length) return
    sending.current = true
    try {
      const marks = ready.filter((o) => o.op === 'mark'), unmarks = ready.filter((o) => o.op === 'unmark')
      let res: MarkResult[] = []
      if (marks.length) res = await sch.mark(id, marks.map((o) => ({ taskId: o.taskId, studentId: o.studentId })))
      for (const u of unmarks) {
        try { await sch.unmark(id, { taskId: u.taskId, studentId: u.studentId }) } catch (e) { toast(schoolErrorText(e), 'err') }
      }
      const sent = new Set(ready.map((o) => `${o.op}:${o.taskId}:${o.studentId}:${o.at}`))
      setQueue((q) => q.filter((o) => !sent.has(`${o.op}:${o.taskId}:${o.studentId}:${o.at}`)))
      const refused = res.filter((x) => !['MARKED', 'ALREADY', 'SELF_REPORTED'].includes(x.state))
      if (refused.length) toast(`${refused.length} לא סומנו: ${MARK_TEXT[refused[0].state]}`, 'err')
      reload()
    } catch (e) {
      // unknown outcome: everything stays queued; a resend is safe (one mark per task/student/day on the server)
      toast(schoolErrorText(e), 'err')
      window.setTimeout(() => setQueue((q) => [...q]), 10000)
    } finally { sending.current = false }
  }, [id, r, sch, toast, reload])
  useEffect(() => {
    if (!queue.length) return
    const t = window.setTimeout(() => void flush(), SEND_DELAY_MS + 200)
    return () => window.clearTimeout(t)
  }, [queue, flush])
  useEffect(() => { if (online) flush() }, [online, flush])
  // the page is put away, closed or left: nothing waits for the undo moment any more
  useEffect(() => {
    const away = () => { if (document.visibilityState === 'hidden') void flush(true) }
    const gone = () => void flush(true)
    document.addEventListener('visibilitychange', away); window.addEventListener('pagehide', gone)
    return () => { document.removeEventListener('visibilitychange', away); window.removeEventListener('pagehide', gone); gone() }
  }, [flush])
  const missed = r ? queue.filter((o) => o.day !== r.day && o.op === 'mark') : []

  if (ros.error) {
    const locked = ros.error instanceof UnavailableError
    const failed = locked ? null : loadFailTitle(ros.error) // C3: a network or server error is not "no access"
    return <StateScreen alert icon={failed ? <WifiOff /> : <ShieldAlert />} color={failed ? 'sun' : 'coral'} title={locked ? 'מסך המורה עוד לא פתוח' : failed ?? 'אין גישה לכיתה'} actions={<><Btn variant="dark" onClick={ros.reload}><RefreshCw /> לנסות שוב</Btn><Btn variant="ghost" href="#/campaigns">לקמפיינים שלי</Btn></>}>{schoolErrorText(ros.error)}</StateScreen>
  }
  const task = r?.tasks.find((t) => t.id === taskId) ?? null
  const students = r?.students ?? []
  const done = task ? students.filter((s) => marked.has(`${task.id}:${s.id}`)).length : 0

  const toggle = (s: RosterStudent) => {
    if (!task || !r) return
    const k = `${task.id}:${s.id}`, on = marked.has(k)
    if (on) {
      const m = s.marks.find((x) => x.taskId === task.id)
      if (m && Date.parse(m.undoUntil) < Date.now() && !queue.some((o) => o.taskId === task.id && o.studentId === s.id)) { toast('עבר הזמן לביטול הסימון הזה.', 'info'); return }
    }
    setQueue((q) => enqueue(q, { op: on ? 'unmark' : 'mark', taskId: task.id, studentId: s.id, day: r.day, at: Date.now() }, serverMarked.has(k)))
  }
  const markAll = () => {
    if (!task || !r) return
    const todo = students.filter((s) => !marked.has(`${task.id}:${s.id}`))
    if (!todo.length) return
    const now = Date.now()
    setQueue((q) => todo.reduce((acc, s) => enqueue(acc, { op: 'mark', taskId: task.id, studentId: s.id, day: r.day, at: now }, serverMarked.has(`${task.id}:${s.id}`)), q))
    setLastBulk({ ids: todo.map((s) => s.id), until: now + SEND_DELAY_MS })
    toast(`סומנו ${todo.length}. עכשיו מורידים את מי שלא נכח.`, 'ok')
  }
  const undoBulk = () => {
    if (!lastBulk || !task) return
    setQueue((q) => q.filter((o) => !(o.op === 'mark' && o.taskId === task.id && lastBulk.ids.includes(o.studentId))))
    setLastBulk(null)
  }

  return (
    <div className="sch">
      <AppBar><BackLink href={demo || info.data?.owner ? link.dashboard(id, 'people') : `#/staff/${id}`} /></AppBar>
      <main className="ui-page sch__main" aria-busy={ros.loading}>
        <header className="ui-page-head sch__head">
          <div className="ui-page-head__t">
            <h1>מסך המורה {demo && <DemoBadge />}</h1>
            <p className="ui-page-head__sub">{info.data?.name ?? <Skel w={160} />}{r && <> · <span className="num">{new Date(r.day + 'T12:00:00Z').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' })}</span></>}</p>
          </div>
          {!online && <span className="sch__off" role="status"><WifiOff aria-hidden="true" /> אין חיבור. הסימונים נשמרים כאן ויישלחו כשיחזור.</span>}
        </header>

        {missed.length > 0 && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => setQueue((q) => q.filter((o) => o.day === r!.day))}>ראיתי</Btn>}><b>{count(missed.length, 'סימון אחד', 'סימונים')} מיום קודם לא נשלחו.</b> {[...new Set(missed.map((o) => students.find((s) => s.id === o.studentId)?.alias).filter(Boolean))].slice(0, 12).join(', ')}. סימון נקלט רק ביום שלו, ולכן כדאי לתת להם צ׳ופר או לעדכן את הנהלת הקמפיין.</Banner>}
        {!!info.data?.pending && <Banner tone="warn" action={<Btn size="sm" variant="dark" href={`#/staff/${id}`}>למעבר ולאישור</Btn>}>{info.data.pending === 1 ? 'הגשה אחת מחכה לאישור שלכם.' : <><span className="num">{num(info.data.pending)}</span> הגשות מחכות לאישור שלכם.</>}</Banner>}
        {r && r.classes.length > 1 && (
          <label className="ui-field sch__class"><span className="ui-field__label">כיתה</span>
            <select className="ui-input ui-select" value={groupId ?? ''} onChange={(e) => setGroupId(e.target.value || null)}>
              {r.scope.groupId === null && <option value="">כל הכיתות</option>}
              {r.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}

        {!r ? <div className="ui-stack"><Skel h={48} /><Skel h={56} /><Skel h={56} /><Skel h={56} /></div>
        : !r.tasks.length ? <Empty icon={<CheckCheck />} title="אין היום משימות לסימון מורה">כאן יופיעו משימות שהמורה מסמנת, כמו נוכחות. מי שמנהל את הקמפיין בוחר אותן בדשבורד: "משתתפים וקבוצות" › בית ספר › מי מדווח. הזמינו אותו להגדיר לפחות אחת.</Empty>
        : (
          <>
            <div className="sch__tasks" role="radiogroup" aria-label="משימה לסימון">
              {r.tasks.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={t.id === taskId} className={`sch__task${t.id === taskId ? ' is-on' : ''}`} onClick={() => setTaskId(t.id)}>
                  <b>{t.title}</b><small>{t.points ? `${num(t.points)} נק׳` : ''}{t.windowStart ? ` · ${t.windowStart}–${t.windowEnd}` : ''}{t.mode === 'both' ? ' · גם התלמידים מדווחים' : ''}</small>
                </button>
              ))}
            </div>

            <div className="sch__bar">
              <span className="sch__count" aria-live="polite"><b className="num">{num(done)}</b>/<span className="num">{num(students.length)}</span> סומנו{pending > 0 && <small> · {num(pending)} ממתינים לשליחה</small>}</span>
              <Btn size="lg" onClick={markAll} disabled={!students.length || done === students.length}><CheckCheck /> כולם נכחו</Btn>
              {lastBulk && Date.now() < lastBulk.until + 15000 && <Btn variant="ghost" onClick={undoBulk}><Undo2 /> ביטול</Btn>}
            </div>
            {r.settings && r.scope.canBonus && <p className="sch__cap">צ׳ופרים היום: <span className="num">{num(r.myBonusToday)}</span> מתוך <span className="num">{num(r.settings.bonusTeacherDaily)}</span> · עד <span className="num">{num(r.settings.bonusStudentDaily)}</span> לתלמיד</p>}

            {!students.length ? <Empty icon={<Users />} title="אין עדיין תלמידים בכיתה">הנהלת בית הספר מייבאת את רשימת התלמידים מקובץ.</Empty> : (
              <ul className="sch__list" aria-label={`תלמידים, ${task?.title ?? ''}`}>
                {students.map((s) => {
                  const on = !!task && marked.has(`${task.id}:${s.id}`)
                  const m = task ? s.marks.find((x) => x.taskId === task.id) : undefined
                  const waiting = !!task && queue.some((o) => o.taskId === task.id && o.studentId === s.id)
                  return (
                    <li key={s.id} className={`sch__row${on ? ' is-on' : ''}`}>
                      <button type="button" className="sch__mark" aria-pressed={on} onClick={() => toggle(s)} disabled={!task || !r.scope.canMark}>
                        <span className="sch__tick" aria-hidden="true">{on && <Check />}</span>
                        <span className="sch__name">{s.alias}</span>
                        <small className="sch__meta">{[waiting ? 'ממתין לשליחה' : m ? (m.source === 'teacher' ? `סומן ${hhmm(m.markedAt)}` : 'התלמיד דיווח') : '', s.claimed ? '' : 'עוד לא נכנס'].filter(Boolean).join(' · ')}</small>
                      </button>
                      {r.scope.canBonus && <button type="button" className="sch__gift" onClick={() => setBonusFor(s)} aria-label={`צ'ופר ל${s.alias}${s.bonusToday ? `, היום ${s.bonusToday} נקודות` : ''}`}><Gift aria-hidden="true" />{s.bonusToday > 0 && <span className="num">+{s.bonusToday}</span>}</button>}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
        {!demo && <StaffTicketsAuto campaignId={id} />}
      </main>
      {bonusFor && r && <BonusSheet r={r} s={bonusFor} onClose={() => setBonusFor(null)} onDone={(pts) => { toast(`${bonusFor.alias} קיבל/ה ${count(pts, 'נקודה אחת', 'נקודות')}`, 'ok'); setBonusFor(null); ros.reload() }} send={(pts, why, req) => sch.bonus(id, bonusFor.id, pts, why, req)} />}
    </div>
  )
}

function BonusSheet({ r, s, onClose, onDone, send }: { r: TeacherRoster; s: RosterStudent; onClose: () => void; onDone: (p: number) => void; send: (p: number, why: string, req: string) => Promise<{ points: number }> }) {
  const left = Math.max(0, Math.min(r.settings.bonusStudentDaily - s.bonusToday, r.settings.bonusTeacherDaily - r.myBonusToday))
  const [pts, setPts] = useState(Math.min(2, left) || 1)
  const [why, setWhy] = useState(REASONS[0])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // one request id per opened sheet: a retry after an unknown answer is the SAME bonus
  const req = useRef(crypto.randomUUID())
  const badWhy = why.trim().length < 2 || /[<>@]|\d{5,}/.test(why)
  return (
    <Modal open onClose={onClose} title={`צ'ופר ל${s.alias}`} sub="נקודות נוספות על משהו טוב שקרה בשיעור. נרשם ביומן עם השם שלכם.">
      {left <= 0 ? <Banner tone="info">הגעתם למקסימום היומי לתלמיד הזה או שלכם.</Banner> : (
        <form className="ui-stack" onSubmit={async (e) => {
          e.preventDefault(); if (badWhy) return
          setBusy(true); setErr(null)
          try { const x = await send(pts, why.trim(), req.current); onDone(x.points) } catch (x) { setErr(schoolErrorText(x)) } finally { setBusy(false) }
        }}>
          <fieldset className="sch__chips"><legend>כמה נקודות</legend>
            {[1, 2, 3, 5, 10].filter((n) => n <= left).map((n) => <label key={n} className={`sch__chip${pts === n ? ' is-on' : ''}`}><input type="radio" name="pts" checked={pts === n} onChange={() => setPts(n)} /> <span className="num">+{n}</span></label>)}
          </fieldset>
          <fieldset className="sch__chips"><legend>על מה</legend>
            {REASONS.map((x) => <label key={x} className={`sch__chip${why === x ? ' is-on' : ''}`}><input type="radio" name="why" checked={why === x} onChange={() => setWhy(x)} /> {x}</label>)}
          </fieldset>
          <label className="ui-field"><span className="ui-field__label">או במילים שלכם</span><input className="ui-input" value={why} maxLength={120} onChange={(e) => setWhy(e.target.value)} aria-invalid={badWhy || undefined} aria-describedby="why-hint" /></label>
          <small id="why-hint" className="sch__hint">בלי פרטים אישיים (טלפון, ת"ז, אימייל).</small>
          {err && <Banner tone="danger">{err}</Banner>}
          <Btn type="submit" size="lg" block busy={busy} disabled={badWhy}><Gift /> לתת {pts} נקודות</Btn>
        </form>
      )}
    </Modal>
  )
}
