/**
 * Organiser's school panel (ws-schools), inside "משתתפים וקבוצות" › "בית ספר ולמידה מרחוק".
 * Import students from a file, choose who reports each task (students / teacher / both, optional daily window), invite
 * teachers, print entry cards (QR) or a class code, attendance per class, daily bonus caps, removing a student,
 * and a plain-language page for parents about what is stored.
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { BarChart3, ClipboardCheck, Copy, FileUp, GraduationCap, KeyRound, MessageCircle, Printer, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { api } from '../../api'
import { MODE_LABEL, PRIVACY_NOTE, classLink, schoolsFor, type ReportMode, type SchoolsApi, type SchoolState } from '../../api/schools'
import type { Campaign } from '../../domain/app'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Seg, Skel, SubTabs, copyText, num, useToast, waHref } from '../../components/ui/kit'
import { Qr } from '../../components/app/Qr'
import { ImportWizard } from './ImportWizard'
import { AttendanceView } from './AttendanceView'
import { PrintCards, type Card } from './PrintCards'
import { schoolErrorText } from './text'
import { boxesFor } from '../../api/boxes'
import { Trophy } from 'lucide-react'
import './schools.css'

type Sec = 'start' | 'import' | 'tasks' | 'teachers' | 'cards' | 'attendance' | 'privacy'
const publicBase = link.base

export function SchoolPanel({ c, onChanged }: { c: Campaign; onChanged?: () => void }) {
  const sch = schoolsFor(c)
  const st = useAsync(() => (sch ? sch.state(c.id) : Promise.reject(new Error('off'))), [c.id])
  const [sec, setSec] = useState<Sec>('start')
  if (!sch) return null
  if (st.error) return <Banner tone="info">{schoolErrorText(st.error)}</Banner>
  const s = st.data
  const reload = () => { st.reload(); onChanged?.() }
  return (
    <section className="ui-card ui-stack sch-panel" aria-labelledby="sch-title">
      <header className="sch-panel__head">
        <GraduationCap aria-hidden="true" />
        <div><h2 id="sch-title">בית ספר ולמידה מרחוק {c.demo && <DemoBadge />}</h2>
          <p className="sch__hint">שיעור בזום, הגשת מטלה, נוכחות: הכל על בסיס אמון, בלי חיבור לזום. המורה מסמנת את הכיתה שלה, או שהתלמידים מדווחים בעצמם.</p></div>
      </header>
      <SubTabs label="בית ספר" value={sec} onChange={setSec} items={[
        { id: 'start', label: 'סקירה' }, { id: 'import', label: 'ייבוא תלמידים' }, { id: 'tasks', label: 'משימות ומי מדווח' }, { id: 'teachers', label: 'מורות ומורים' },
        { id: 'cards', label: 'כניסה לתלמידים' }, { id: 'attendance', label: 'נוכחות' }, { id: 'privacy', label: 'פרטיות להורים' },
      ]} />
      {!s ? <div className="ui-stack"><Skel h={40} /><Skel h={40} /></div> : (
        <>
          {sec === 'start' && <Overview c={c} s={s} go={setSec} />}
          {sec === 'import' && (s.strategy === 'together'
            ? <Banner tone="warn">כדי לייבא כיתות, הפעילו קבוצות בקמפיין (הגדרות › תחרות בין קבוצות). כל כיתה תהיה קבוצה.</Banner>
            : <ImportWizard campaignId={c.id} classes={[...s.classes.map((x) => x.name), ...c.groups.map((x) => x.name)]} sch={sch} onDone={reload} />)}
          {sec === 'tasks' && <TaskModes c={c} s={s} sch={sch} onSaved={st.reload} />}
          {sec === 'teachers' && <Teachers c={c} s={s} sch={sch} onSaved={st.reload} />}
          {sec === 'cards' && <Entry c={c} s={s} sch={sch} onSaved={st.reload} />}
          {sec === 'attendance' && <AttendanceView campaignId={c.id} sch={sch} />}
          {sec === 'privacy' && <Privacy c={c} s={s} sch={sch} onSaved={reload} />}
        </>
      )}
    </section>
  )
}

function Overview({ c, s, go }: { c: Campaign; s: SchoolState; go: (x: Sec) => void }) {
  const students = s.classes.reduce((a, x) => a + x.students, 0), claimed = s.classes.reduce((a, x) => a + x.claimed, 0)
  const teacherTasks = s.taskModes.filter((m) => m.mode !== 'self').length
  const steps: [boolean, string, Sec, typeof FileUp][] = [
    [students > 0, students ? `${count(students, 'תלמיד אחד', 'תלמידים')} ב${s.classes.length === 1 ? '' : '-'}${count(s.classes.length, 'כיתה אחת', 'כיתות')}` : 'ייבוא רשימת התלמידים מאקסל', 'import', FileUp],
    [teacherTasks > 0, teacherTasks ? `${count(teacherTasks, 'משימה אחת', 'משימות')} בסימון מורה` : 'לבחור לכל משימה מי מדווח', 'tasks', ClipboardCheck],
    [s.teachers.length > 0 || c.demo, s.teachers.length ? `${num(s.teachers.length)} מורות ומורים` : 'להזמין מורות לכיתות', 'teachers', UserPlus],
    [claimed > 0, students ? `${num(claimed)} מתוך ${count(students, 'תלמיד אחד', 'תלמידים')} נכנסו` : 'כרטיסי כניסה או קוד כיתה', 'cards', KeyRound],
  ]
  return (
    <div className="ui-stack">
      <ol className="sch-steps">
        {steps.map(([ok, t, to, I]) => <li key={to} className={ok ? 'is-ok' : ''}><I aria-hidden="true" /><span>{t}</span><Btn size="sm" variant={ok ? 'ghost' : 'soft'} onClick={() => go(to)}>{ok ? 'עריכה' : 'להתחיל'}</Btn></li>)}
      </ol>
      <div className="ui-row"><Btn variant="dark" href={`#/teach/${c.id}`}><ClipboardCheck /> מסך המורה</Btn><Btn variant="ghost" onClick={() => go('attendance')}><BarChart3 /> נוכחות לפי כיתה</Btn></div>
      <WeekBox c={c} />
    </div>
  )
}

function TaskModes({ c, s, sch, onSaved }: { c: Campaign; s: SchoolState; sch: SchoolsApi; onSaved: () => void }) {
  const toast = useToast()
  const [draft, setDraft] = useState(() => Object.fromEntries(c.tasks.map((t) => { const m = s.taskModes.find((x) => x.taskId === t.id); return [t.id, { mode: (m?.mode ?? 'self') as ReportMode, from: m?.windowStart ?? '', to: m?.windowEnd ?? '' }] })))
  const [busy, setBusy] = useState<string | null>(null)
  const unsaved = c.tasks.some((t) => { const d = draft[t.id], m = s.taskModes.find((x) => x.taskId === t.id); return t.active !== false && !!d && (d.mode !== (m?.mode ?? 'self') || d.from !== (m?.windowStart ?? '') || d.to !== (m?.windowEnd ?? '')) })
  useEffect(() => {
    if (!unsaved) return
    const text = 'בחרתם מי מדווח, אבל עוד לא שמרתם. לצאת בלי לשמור?'
    const stay = (e: BeforeUnloadEvent) => e.preventDefault()
    // a tab or a link inside the dashboard: ask before it opens
    const ask = (e: MouseEvent) => {
      const to = (e.target as Element | null)?.closest?.('a[href], [role="tab"], .ui-subtabs button, .ui-seg button')
      if (!to || to.closest('.sch-modes') || confirm(text)) return
      e.preventDefault(); e.stopPropagation()
    }
    window.addEventListener('beforeunload', stay); document.addEventListener('click', ask, true)
    return () => { window.removeEventListener('beforeunload', stay); document.removeEventListener('click', ask, true) }
  }, [unsaved])
  if (!c.tasks.length) return <Empty icon={<ClipboardCheck />} title="אין עדיין משימות">הוסיפו משימות כמו "נכנסתי לשיעור בזום" או "הגשתי מטלה" בלשונית המשימות.</Empty>
  return (
    <ul className="sch-modes">
      {c.tasks.filter((t) => t.active !== false).map((t) => {
        const d = draft[t.id], saved = s.taskModes.find((x) => x.taskId === t.id)
        const dirty = d.mode !== (saved?.mode ?? 'self') || d.from !== (saved?.windowStart ?? '') || d.to !== (saved?.windowEnd ?? '')
        const badWin = d.mode !== 'teacher' && (!!d.from !== !!d.to || (!!d.from && d.to <= d.from))
        return (
          <li key={t.id} className="ui-card ui-stack">
            <b>{t.title}</b>
            <Seg label={`מי מדווח על ${t.title}`} value={d.mode} onChange={(v) => setDraft({ ...draft, [t.id]: { ...d, mode: v, ...(v === 'teacher' ? { from: '', to: '' } : {}) } })} items={(['self', 'teacher', 'both'] as ReportMode[]).map((m) => ({ id: m, label: MODE_LABEL[m] }))} />
            {t.proof === 'required' && d.mode !== 'self' && <Banner tone="warn">משימה עם תמונה חובה נשארת בדיווח תלמידים.</Banner>}
            {d.mode !== 'teacher' && (
              <div className="sch-win">
                <span>דיווח רק בשעות (אופציונלי):</span>
                <label>מ-<input type="time" className="ui-input" value={d.from} onChange={(e) => setDraft({ ...draft, [t.id]: { ...d, from: e.target.value } })} aria-label={`שעת התחלה לדיווח על ${t.title}`} /></label>
                <label>עד <input type="time" className="ui-input" value={d.to} onChange={(e) => setDraft({ ...draft, [t.id]: { ...d, to: e.target.value } })} aria-label={`שעת סיום לדיווח על ${t.title}`} /></label>
              </div>
            )}
            {badWin && <small className="sch__err" role="alert">שעת הסיום צריכה להיות אחרי שעת ההתחלה, ושתיהן מלאות.</small>}
            {dirty && <small className="sch__hint" role="status">עוד לא נשמר.</small>}
            {dirty && <Btn size="sm" busy={busy === t.id} disabled={badWin || (t.proof === 'required' && d.mode !== 'self')} onClick={async () => {
              setBusy(t.id)
              try { await sch.setTaskMode(c.id, { taskId: t.id, mode: d.mode, windowStart: d.mode === 'teacher' ? null : d.from || null, windowEnd: d.mode === 'teacher' ? null : d.to || null }); toast('נשמר', 'ok'); onSaved() }
              catch (e) { toast(schoolErrorText(e), 'err') } finally { setBusy(null) }
            }}>שמירה</Btn>}
          </li>
        )
      })}
    </ul>
  )
}

function Teachers({ c, s, sch, onSaved }: { c: Campaign; s: SchoolState; sch: SchoolsApi; onSaved: () => void }) {
  const toast = useToast()
  const team = useAsync(() => (c.demo ? Promise.resolve({ staff: [], invites: [] }) : api.team.list(c.id)), [c.id])
  const [email, setEmail] = useState(''), [gid, setGid] = useState(s.classes[0]?.id ?? ''), [bonus, setBonus] = useState(true)
  const [busy, setBusy] = useState(false), [made, setMade] = useState<string | null>(null)
  const cname = (id?: string | null) => s.classes.find((x) => x.id === id)?.name ?? ''
  if (c.demo) return <Banner tone="demo">בהדגמה אין צוות אמיתי. בקמפיין אמיתי מזמינים כאן מורה לכיתה, והיא נכנסת עם האימייל שלה ורואה רק את הכיתה שלה. אפשר לנסות את <a href={`#/teach/${c.id}`}>מסך המורה</a> בעצמכם.</Banner>
  if (s.scope.role !== 'owner') return <Banner tone="info">רק בעלי הקמפיין מזמינים מורות.</Banner>
  const guides = (team.data?.staff ?? []).filter((x) => x.role === 'guide' && x.groupId && x.permissions.includes('review') && x.active)
  return (
    <div className="ui-stack">
      <form className="ui-stack ui-card" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setMade(null)
        try {
          const r = await api.team.invite(c.id, { email: email.trim(), role: 'guide', groupId: gid })
          await sch.teacherInvite(c.id, r.token, { canMark: true, canBonus: bonus })
          setMade(`${location.origin}${location.pathname}#/team/${r.token}`); setEmail(''); team.reload(); onSaved()
        } catch (x) { toast(schoolErrorText(x), 'err') } finally { setBusy(false) }
      }}>
        <b>הזמנת מורה לכיתה</b>
        <p className="sch__hint">המורה נכנסת עם האימייל שלה (בלי סיסמה משותפת), רואה רק את הכיתה שלה, מסמנת נוכחות והגשות, ונותנת צ'ופרים עד התקרה היומית.</p>
        <label className="ui-field"><span className="ui-field__label">אימייל של המורה</span><input className="ui-input ui-input--ltr" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></label>
        <label className="ui-field"><span className="ui-field__label">כיתה</span><select className="ui-input ui-select" value={gid} onChange={(e) => setGid(e.target.value)} required>{s.classes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="sch__check"><input type="checkbox" checked={bonus} onChange={(e) => setBonus(e.target.checked)} /> מותר לה לתת צ'ופרים (נקודות בונוס)</label>
        <Btn type="submit" busy={busy} disabled={!s.classes.length}><UserPlus /> יצירת הזמנה</Btn>
        {made && <Banner tone="ok">ההזמנה מוכנה. שלחו למורה את הקישור (הוא מוצג פעם אחת): <a href={made} className="ui-input--ltr sch-invite">{made}</a>
          <Btn size="sm" variant="dark" onClick={async () => toast((await copyText(made)) ? 'הקישור הועתק' : 'לא הצלחנו להעתיק', 'ok')}><Copy /> העתקת הקישור</Btn></Banner>}
      </form>
      <h3>מורות ומורים</h3>
      {team.loading ? <Skel h={40} /> : team.error ? <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={() => team.reload()}>לנסות שוב</Btn>}>לא הצלחנו לטעון את רשימת הצוות. {schoolErrorText(team.error)}</Banner> : !guides.length ? <p className="sch__hint">עוד אין חברי צוות של כיתות. הזמנה שנשלחה תופיע כאן אחרי שהמורה תאשר אותה.</p> : (
        <ul className="sch-teachers">
          {guides.map((g) => {
            const t = s.teachers.find((x) => x.userId === g.userId)
            return (
              <li key={g.userId} className="ui-card">
                <span>חבר/ת צוות · כיתה {cname(g.groupId)} {t ? <Badge tone="spark">מורה</Badge> : <Badge>מדריך/ה</Badge>}</span>
                <div className="ui-row">
                  {!t ? <Btn size="sm" onClick={async () => { try { await sch.setTeacher(c.id, g.userId, { canMark: true, canBonus: true }); onSaved() } catch (e) { toast(schoolErrorText(e), 'err') } }}>להפוך למורה</Btn> : (
                    <>
                      <label className="sch__check"><input type="checkbox" checked={t.canBonus} onChange={async (e) => { try { await sch.setTeacher(c.id, g.userId, { canMark: true, canBonus: e.target.checked }); onSaved() } catch (x) { toast(schoolErrorText(x), 'err') } }} /> צ'ופרים</label>
                      <Btn size="sm" variant="ghost" onClick={async () => { try { await sch.setTeacher(c.id, g.userId, null); onSaved() } catch (e) { toast(schoolErrorText(e), 'err') } }}>להסיר הרשאות מורה</Btn>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function Entry({ c, s, sch, onSaved }: { c: Campaign; s: SchoolState; sch: SchoolsApi; onSaved: () => void }) {
  const toast = useToast()
  const [gid, setGid] = useState(s.classes[0]?.id ?? '')
  const ros = useAsync(() => (gid ? sch.roster(c.id, gid) : Promise.resolve(null)), [c.id, gid])
  const [cards, setCards] = useState<Card[] | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const cname = s.classes.find((x) => x.id === gid)?.name ?? ''
  if (!s.classes.length) return <Empty icon={<KeyRound />} title="אין עדיין כיתות">ייבאו קודם את רשימת התלמידים.</Empty>
  const make = async (all: boolean) => {
    const list = (ros.data?.students ?? []).filter((x) => all || !x.claimed)
    if (!list.length) { toast('כל התלמידים בכיתה כבר נכנסו.', 'info'); return }
    setBusy(true)
    try { setCards((await sch.issueCards(c.id, list.map((x) => ({ id: x.id, alias: x.alias })), c.slug)).map((x) => ({ ...x, className: cname }))); ros.reload(); onSaved() }
    catch (e) { toast(schoolErrorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="ui-stack">
      <label className="ui-field"><span className="ui-field__label">כיתה</span><select className="ui-input ui-select" value={gid} onChange={(e) => { setGid(e.target.value); setCode(null) }}>{s.classes.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.claimed}/{x.students} נכנסו)</option>)}</select></label>
      <div className="ui-card ui-stack">
        <b>כרטיס אישי לכל תלמיד (מומלץ)</b>
        <p className="sch__hint">לכל תלמיד קוד QR אישי. סורקים בטלפון ונכנסים ישר לפרופיל שלו, בלי לבחור שם. הכרטיסים מוצגים פעם אחת: הדפסה חוזרת יוצרת כרטיסים חדשים, והישנים מפסיקים לעבוד (מי שכבר נכנס נשאר מחובר).</p>
        <div className="ui-row">
          <Btn busy={busy} onClick={() => make(false)} disabled={ros.loading}><Printer /> כרטיסים למי שעוד לא נכנס</Btn>
          <Btn variant="ghost" busy={busy} onClick={() => make(true)} disabled={ros.loading}>לכל הכיתה</Btn>
        </div>
      </div>
      <div className="ui-card ui-stack">
        <b>קוד כיתה</b>
        <p className="sch__hint">קוד אחד לכל הכיתה: התלמיד מקליד אותו ובוחר את השם שלו מהרשימה. נוח לשיעור בזום. שם שכבר נבחר נעלם מהרשימה.</p>
        {code ? (
          <div className="sch-code">
            <b className="num" dir="ltr">{code}</b>
            <Qr value={classLink(publicBase(), c.slug, code)} label={`קוד הכיתה ${cname}`} fileName={`class-${cname}`} />
            <div className="ui-row">
              <Btn size="sm" variant="wa" href={waHref(`כיתה ${cname}: נכנסים לקמפיין "${c.name}" מהקישור, ובוחרים את השם שלכם. ${classLink(publicBase(), c.slug, code)} (קוד הכיתה: ${code})`)}><MessageCircle /> שליחה בוואטסאפ</Btn>
              <Btn size="sm" variant="ghost" onClick={async () => { await copyText(classLink(publicBase(), c.slug, code)); toast('הקישור הועתק', 'ok') }}><Copy /> העתקת הקישור</Btn>
            </div>
            <small>הקוד מוצג פעם אחת. אפשר ליצור קוד חדש בכל רגע (הקודם מפסיק לעבוד).</small>
          </div>
        ) : null}
        <div className="ui-row">
          <Btn variant={code ? 'ghost' : 'primary'} onClick={async () => { try { setCode(await sch.setClassCode(c.id, gid, true)); onSaved() } catch (e) { toast(schoolErrorText(e), 'err') } }}><KeyRound /> {s.classes.find((x) => x.id === gid)?.classCode ? 'קוד חדש' : 'יצירת קוד כיתה'}</Btn>
          {s.classes.find((x) => x.id === gid)?.classCode && <Btn variant="ghost" onClick={async () => { try { await sch.setClassCode(c.id, gid, false); setCode(null); onSaved() } catch (e) { toast(schoolErrorText(e), 'err') } }}>כיבוי הקוד</Btn>}
        </div>
      </div>
      {cards && <PrintCards cards={cards} campaignName={c.name} onClose={() => setCards(null)} />}
    </div>
  )
}

function Privacy({ c, s, sch, onSaved }: { c: Campaign; s: SchoolState; sch: SchoolsApi; onSaved: () => void }) {
  const toast = useToast()
  const people = useAsync(() => api.participants(c.id), [c.id])
  const [q, setQ] = useState(''), [gone, setGone] = useState<{ id: string; name: string } | null>(null), [busy, setBusy] = useState(false)
  const [cap, setCap] = useState(s.settings)
  const list = (people.data ?? []).filter((p) => q.trim().length >= 2 && p.name.includes(q.trim()) && p.name !== 'תלמיד/ה שהוסר/ה').slice(0, 20)
  return (
    <div className="ui-stack">
      <article className="ui-card ui-stack sch-privacy" aria-labelledby="sch-priv">
        <h3 id="sch-priv"><ShieldCheck aria-hidden="true" /> מה נשמר על התלמידים</h3>
        <dl>
          <dt>מה נשמר</dt><dd>{PRIVACY_NOTE.stored}</dd>
          <dt>פעילות</dt><dd>{PRIVACY_NOTE.activity}</dd>
          <dt>מי רואה</dt><dd>{PRIVACY_NOTE.who}</dd>
          <dt>כמה זמן</dt><dd>{PRIVACY_NOTE.retention}</dd>
          <dt>מחיקה</dt><dd>{PRIVACY_NOTE.deletion}</dd>
        </dl>
        <p className="sch__hint">אפשר להעתיק את הטקסט הזה להודעה להורים.</p>
        <Btn size="sm" variant="ghost" onClick={() => { navigator.clipboard?.writeText(Object.values(PRIVACY_NOTE).join('\n\n')).then(() => toast('הועתק', 'ok'), () => toast('לא הצלחנו להעתיק', 'err')) }}>העתקת הטקסט</Btn>
      </article>
      {s.scope.manage && (
        <>
          <form className="ui-card ui-stack" onSubmit={async (e) => { e.preventDefault(); try { await sch.saveSettings(c.id, cap); toast('נשמר', 'ok'); onSaved() } catch (x) { toast(schoolErrorText(x), 'err') } }}>
            <b>תקרת צ'ופרים וזמן ביטול</b>
            <div className="sch-caps">
              <label className="ui-field"><span className="ui-field__label">לתלמיד ביום</span><input className="ui-input num" type="number" min={1} max={200} required value={cap.bonusStudentDaily} onChange={(e) => setCap({ ...cap, bonusStudentDaily: Number(e.target.value) })} /></label>
              <label className="ui-field"><span className="ui-field__label">לכל מורה ביום</span><input className="ui-input num" type="number" min={1} max={5000} required value={cap.bonusTeacherDaily} onChange={(e) => setCap({ ...cap, bonusTeacherDaily: Number(e.target.value) })} /></label>
              <label className="ui-field"><span className="ui-field__label">דקות לביטול סימון</span><input className="ui-input num" type="number" min={1} max={120} required value={cap.undoMinutes} onChange={(e) => setCap({ ...cap, undoMinutes: Number(e.target.value) })} /></label>
            </div>
            <Btn type="submit" size="sm">שמירה</Btn>
          </form>
          <div className="ui-card ui-stack">
            <b>הסרת תלמיד וכל הנתונים שלו</b>
            <label className="ui-field"><span className="ui-field__label">חיפוש לפי שם (לפחות 2 אותיות)</span><input className="ui-input" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            {list.length > 0 && <ul className="sch-remove">{list.map((p) => <li key={p.profileId}><span>{p.name}</span><Btn size="sm" variant="ghost" onClick={() => setGone({ id: p.profileId, name: p.name })}><Trash2 /> הסרה</Btn></li>)}</ul>}
          </div>
        </>
      )}
      <Modal open={!!gone} onClose={() => setGone(null)} title={`להסיר את ${gone?.name ?? ''}?`} sub="השם וקוד הגישה נמחקים ואי אפשר לשחזר. הנקודות נשארות בלי שם, כדי שסכום הכיתה יישאר נכון. שם של זוכה בהגרלה שכבר נערכה נשאר ברישום ההגרלה."
        foot={<><Btn variant="danger" busy={busy} onClick={async () => { if (!gone) return; setBusy(true); try { await sch.removeStudent(c.id, gone.id); toast('התלמיד הוסר', 'ok'); setGone(null); people.reload(); onSaved() } catch (e) { toast(schoolErrorText(e), 'err') } finally { setBusy(false) } }}><Trash2 /> הסרה לצמיתות</Btn><Btn variant="ghost" onClick={() => setGone(null)}>ביטול</Btn></>} />
    </div>
  )
}

/** "שבוע מלא": a surprise box (R56) after 5 active days in a row: points + a badge + a greeting. Reuses the boxes engine. */
export const WEEK_BOX = { design: 'trophy' as const, title: 'שבוע מלא', teaser: '5 ימים ברצף של למידה', rewards: [{ kind: 'points' as const, amount: 20 }, { kind: 'badge' as const, name: 'שבוע מלא', icon: '🏅' }, { kind: 'greeting' as const, text: 'כל הכבוד על שבוע מלא של למידה!' }], trigger: { kind: 'streak' as const, value: 5 }, prizeStock: null, maxGrants: null, active: true }
function WeekBox({ c }: { c: Campaign }) {
  const toast = useToast()
  const bx = boxesFor(c)
  const list = useAsync(() => (bx ? bx.list(c.id) : Promise.resolve(null)), [c.id])
  const [busy, setBusy] = useState(false)
  if (!bx || !list.data?.canManage) return null
  const has = list.data.boxes.some((b) => b.trigger.kind === 'streak' && b.trigger.value === WEEK_BOX.trigger.value)
  return (
    <div className="ui-card ui-row sch-week">
      <Trophy aria-hidden="true" />
      <span><b>בונוס שבוע מלא</b><br /><small className="sch__hint">קופסת הפתעה אחרי 5 ימים ברצף: 20 נקודות, תג ומילה טובה. תוכן קבוע, בלי הגרלה.</small></span>
      {has ? <Badge tone="spark">פעיל</Badge> : <Btn size="sm" busy={busy} onClick={async () => { setBusy(true); try { await bx.save(c.id, WEEK_BOX); toast('הקופסה נוצרה', 'ok'); list.reload() } catch (e) { toast(schoolErrorText(e), 'err') } finally { setBusy(false) } }}>הפעלה</Btn>}
    </div>
  )
}
