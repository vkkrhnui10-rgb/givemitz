import { noQuestion } from '../../../domain/modules'
import { participantKitFor } from '../../../api/participantKit'
import { markUndone, undone, undoRequestId } from '../../../lib/undoReport'
import { count } from '../../../lib/count'
import { useSubTab } from '../useSubTab'
import { analyticsSoon } from '../../../features/ops/useAnalytics'
import { useMemo, useState } from 'react'
import { Lightbulb, ArrowDown, ArrowUp, Check, ClipboardList, History, Pencil, Plus, Search, Sparkles, Star, Trash2, X, Zap, UserCheck , Undo2 } from 'lucide-react'
import { api, capsFor } from '../../../api'
import { errorText, reasonText, decideText } from '../../../lib/errors'
import type { Report, ReportStatus, Task, TaskKind } from '../../../domain/app'
import { TASK_LABEL } from '../../../domain/app'
import { KindIcon, TASK_META } from '../../../components/app/common'
import { Banner, Badge, Btn, Empty, Field, IconBtn, Modal, Seg, Skel, SubTabs, Toggle, ago, useToast } from '../../../components/ui/kit'
import { fmtDate, useDash } from '../ctx'
import { TaskModuleTags, TaskModulesModal, hasTaskModules } from '../parts/TaskModules'
import { proofAccepted } from '../../../api/live/proof'
import { fromInputTime, inputTime } from '../../../lib/localDay'
// ---- ws-participant ----
import { ProofViewer, RuleSummary, TaskRulesEditor, useOwnerRules } from '../../../features/participant/OwnerCards'
import type { OwnerMissionRule } from '../../../api/participantKit'
import { Camera } from 'lucide-react'

/** A task that asks for a photo stays on manual approval (server rule: proof_mode NONE or verify MANUAL). */
const hasProof = (t: Task) => t.proof === 'required' || t.proof === 'optional'
/** D6: the owner may set the photo mode only on a live campaign whose server reports it and whose deployment accepted private proof. */
export const proofEditable = (c: { demo?: boolean; tasks: Task[] }) => !!c.demo || (proofAccepted() && c.tasks.some((t) => t.proof !== undefined)) // ws-participant: the demo simulates it

const REPEAT = { once: 'פעם אחת', daily: 'פעם ביום', unlimited: 'ללא הגבלה' } as const
const STATUS: Record<ReportStatus, { l: string; t: 'neutral' | 'spark' | 'sun' | 'coral' | 'sky' }> = {
  queued: { l: 'ממתין לחיבור', t: 'neutral' }, sending: { l: 'נשלח', t: 'sky' }, pending: { l: 'ממתין לאישור', t: 'sun' },
  approved: { l: 'אושר', t: 'spark' }, rejected: { l: 'נדחה', t: 'coral' }, failed: { l: 'נכשל', t: 'coral' },
}

export function TasksTab() {
  const [sub, setSub] = useSubTab('tasks', ['tasks', 'reports', 'history'] as const) // the bell and the overview lead here also when this tab is already open
  const { reports } = useDash()
  const pending = (reports.data ?? []).filter((r) => r.status === 'pending').length
  return (
    <div className="ui-stack">
      <SubTabs label="משימות ודיווחים" value={sub} onChange={setSub} items={[{ id: 'tasks', label: 'משימות' }, { id: 'reports', label: pending ? `דיווחים (${pending})` : 'דיווחים' }, { id: 'history', label: 'היסטוריה' }]} />
      {sub === 'tasks' && <TaskList />}
      {sub === 'reports' && <Reports />}
      {sub === 'history' && <HistoryList />}
    </div>
  )
}

function TaskList() {
  const { c, save } = useDash()
  const toast = useToast()
  const [edit, setEdit] = useState<Task | 'new' | null>(null)
  const [mods, setMods] = useState<string | null>(null)
  const [rulesTick, setRulesTick] = useState(0)
  const owned = useOwnerRules(c, rulesTick) // ws-participant: advanced task rules (R59)
  const ruleOf = (id: string) => (owned && typeof owned === 'object' ? owned.rules.find((r) => r.taskId === id) : undefined)
  const withMods = hasTaskModules(c)
  const tasks = c.tasks
  const put = (next: Task[], msg?: string) => save({ tasks: next }, msg)
  const move = (i: number, d: -1 | 1) => { const n = [...tasks]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; put(n, 'הסדר עודכן') }
  const canAuto = capsFor(c.id).autoApproval
  const graded = tasks.filter((t) => !t.quiz)
  const apMode: 'auto' | 'manual' | 'mixed' = graded.length && graded.every((t) => t.approval === 'auto') ? 'auto' : graded.every((t) => t.approval === 'manual') ? 'manual' : 'mixed'
  // A quiz task (R54) is graded by the server and stays "manual" (the grader decides), so bulk changes skip it.
  const setAll = (v: 'auto' | 'manual' | 'mixed') => { if (v === 'mixed' || v === apMode) return; put(tasks.map((t) => (t.quiz || (v === 'auto' && hasProof(t)) ? t : { ...t, approval: v })), v === 'auto' ? 'מעכשיו כל דיווח נספר מיד' : 'מעכשיו כל דיווח מחכה לאישור שלכם') }
  const flip = (t: Task) => put(tasks.map((x) => (x.id === t.id ? { ...x, approval: x.approval === 'auto' ? 'manual' : 'auto' } : x)), t.approval === 'auto' ? `"${t.title}": מעכשיו באישור שלכם` : `"${t.title}": מעכשיו נספרת מיד`)

  return (
    <section className="ui-card">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title">משימות הקמפיין</h2><p className="ui-card__sub">הסדר כאן הוא הסדר שהמשתתפים רואים.</p></div>
        <Btn variant="dark" onClick={() => setEdit('new')}><Plus /> משימה חדשה</Btn>
      </div>
      {canAuto && tasks.length > 0 && (
        <div className="tk__appr">
          <div className="tk__apprt"><b>אישור דיווחים</b><small>{apMode === 'auto' ? 'כל דיווח נספר מיד. אפשר לשנות לכל משימה בנפרד.' : apMode === 'manual' ? 'כל דיווח מחכה לאישור שלכם, והנקודות נספרות רק אחריו.' : 'חלק מהמשימות נספרות מיד, וחלק מחכות לאישור. לחצו על התווית בכל משימה כדי להחליף.'}</small></div>
          <Seg label="אישור דיווחים לכל המשימות" value={apMode} onChange={setAll} items={[{ id: 'auto', label: 'הכל אוטומטי' }, { id: 'manual', label: 'הכל ידני' }, { id: 'mixed', label: 'לפי משימה' }]} />
        </div>
      )}
      {tasks.length === 0 ? (
        <Empty icon={<ClipboardList />} title="עוד אין משימות" action={<Btn variant="primary" onClick={() => setEdit('new')}><Plus /> הוספת משימה ראשונה</Btn>}>משימה היא מה שהמשתתפים מדווחים עליו: פרק תהילים, מעשה טוב, הגעה לפעולה.</Empty>
      ) : (
        <ul className="tk">
          {tasks.map((t, i) => (
            <li key={t.id} className={t.active ? '' : 'is-off'}>
              <span className="tk__ord">
                <IconBtn label="הזזה למעלה" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></IconBtn>
                <IconBtn label="הזזה למטה" disabled={i === tasks.length - 1} onClick={() => move(i, 1)}><ArrowDown /></IconBtn>
              </span>
              <KindIcon kind={t.kind} size={40} />
              <span className="tk__t">
                <b><span className="ui-ellipsis">{t.title}</span>{t.special && <Star className="tk__star" aria-label="משימה מיוחדת" />}</b>{/* B7: the title shrinks, the star stays */}
                <small><span className="num">+{t.points}</span> · {t.repeat === 'daily' && (t.dailyLimit ?? 1) > 1 ? `עד ${t.dailyLimit} פעמים ביום` : REPEAT[t.repeat]}{!canAuto && <> · אישור ידני</>}{t.scheduledFrom ? ` · נפתחת ${fmtDate(t.scheduledFrom)}` : ''}</small>
                <TaskModuleTags t={t} />
                {withMods && noQuestion(t) && <button type="button" className="tk__ap" onClick={() => setMods(t.id)}><Lightbulb aria-hidden="true" /> חסרה שאלה. להוסיף שאלה ותשובות</button>}
                <RuleSummary r={ruleOf(t.id)} c={c} />
                {canAuto && !t.quiz && !hasProof(t) && <button type="button" className={`tk__ap${t.approval === 'auto' ? ' is-auto' : ''}`} aria-label={`${t.approval === 'auto' ? 'נספר מיד' : 'באישור שלכם'}: ${t.title}. לחיצה מחליפה`} onClick={() => flip(t)}>{t.approval === 'auto' ? <><Zap aria-hidden="true" /> נספר מיד</> : <><UserCheck aria-hidden="true" /> באישור שלכם</>}</button>}
              </span>
              <span className="tk__end">
                <Toggle checked={t.active} label={`המשימה ${t.title}`} onChange={(v) => put(tasks.map((x) => (x.id === t.id ? { ...x, active: v } : x)), v ? 'המשימה הופעלה' : 'המשימה הוסתרה')} />
                {withMods && <IconBtn label={`בזק וחידון: ${t.title}`} onClick={() => setMods(t.id)}><Sparkles /></IconBtn>}
                <IconBtn label={`עריכת ${t.title}`} onClick={() => setEdit(t)}><Pencil /></IconBtn>
              </span>
            </li>
          ))}
        </ul>
      )}
      {mods && tasks.some((x) => x.id === mods) && <TaskModulesModal task={tasks.find((x) => x.id === mods)!} onClose={() => setMods(null)} />}
      {edit && (
        <TaskModal task={edit === 'new' ? null : edit} rule={edit === 'new' ? undefined : ruleOf(edit.id)} waiting={edit === 'new' || !owned || typeof owned !== 'object' ? [] : owned.rules.filter((x) => x.requires.includes(edit.id)).map((x) => tasks.find((y) => y.id === x.taskId)?.title ?? '').filter(Boolean)} rulesOn={!!owned && typeof owned === 'object'} onRulesSaved={() => setRulesTick((x) => x + 1)} onClose={() => setEdit(null)}
          onSave={(t) => { put(edit === 'new' ? [...tasks, t] : tasks.map((x) => (x.id === t.id ? t : x)), edit === 'new' ? 'המשימה נוספה' : 'המשימה עודכנה'); setEdit(null) }}
          onDelete={edit === 'new' ? undefined : async () => {
            // a task that waited for this one would stay locked for good: it stops waiting first
            const kit = participantKitFor(c), id = (edit as Task).id
            try { if (kit && owned && typeof owned === 'object') for (const x of owned.rules.filter((y) => y.requires.includes(id))) await kit.rulesSave(c.id, x.taskId, { kind: x.kind, steps: x.steps, target: x.target, requires: x.requires.filter((y) => y !== id) }, x.version) } catch (e) { toast(errorText(e), 'err'); return }
            put(tasks.filter((x) => x.id !== (edit as Task).id), 'המשימה נמחקה'); setEdit(null) }} />
      )}
    </section>
  )
}

function TaskModal({ task, onClose, onSave, onDelete, rule, rulesOn, onRulesSaved, waiting = [] }: { /** tasks that open only after this one */ waiting?: string[]; task: Task | null; onClose: () => void; onSave: (t: Task) => void; onDelete?: () => void; rule?: OwnerMissionRule; rulesOn?: boolean; onRulesSaved?: () => void }) {
  const dash = useDash()
  // the server keeps what a reported task was worth: said here, not after a refused save
  const fixed = !!task && !dash.c.demo && (dash.reports.data ?? []).some((r) => r.taskId === task.id)
  const [t, setT] = useState<Task>(() => task ?? { id: Math.random().toString(36).slice(2, 9), kind: 'good-deed', title: '', points: 15, repeat: 'daily', approval: capsFor(dash.c.id).autoApproval ? 'auto' : 'manual', active: true })
  const [del, setDel] = useState(false)
  const set = (p: Partial<Task>) => setT((x) => ({ ...x, ...p }))
  const pickKind = (k: TaskKind) => set({ kind: k, title: t.title || TASK_META[k].title, points: task ? t.points : TASK_META[k].points })
  const ok = t.title.trim().length > 1 && t.points > 0
  return (
    <Modal open onClose={onClose} title={task ? 'עריכת משימה' : 'משימה חדשה'} width={620}
      foot={<>
        {onDelete && (del ? <Btn variant="danger" onClick={onDelete}><Trash2 /> כן, למחוק</Btn> : <Btn variant="ghost" onClick={() => setDel(true)}><Trash2 /> מחיקה</Btn>)}
        <span style={{ flex: 1 }} />
        <Btn variant="ghost" onClick={onClose}>ביטול</Btn>
        <Btn variant="dark" disabled={!ok} onClick={() => onSave({ ...t, title: t.title.trim() })}>{task ? 'שמירה' : 'הוספה'}</Btn>
      </>}>
      <div className="ui-stack">
        {del && waiting.length > 0 && <Banner tone="warn">המשימה הזאת פותחת את: {waiting.join(' · ')}. אחרי המחיקה הן יהיו פתוחות לכולם.</Banner>}
        <div className="tk__kinds" role="radiogroup" aria-label="סוג משימה">
          {(Object.keys(TASK_LABEL) as TaskKind[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={t.kind === k} onClick={() => pickKind(k)}><KindIcon kind={k} size={30} /><span>{TASK_LABEL[k]}</span></button>
          ))}
        </div>
        <Field label="שם המשימה">{(id) => <input id={id} className="ui-input" value={t.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: פרק תהילים" />}</Field>
        <Field label="הסבר קצר (לא חובה)">{(id) => <input id={id} className="ui-input" value={t.description ?? ''} maxLength={120} onChange={(e) => set({ description: e.target.value || undefined })} placeholder="מה בדיוק עושים, ואיך מדווחים" />}</Field>
        <div className="ui-grid-2">
          <Field label="נקודות" hint={fixed ? 'כבר דיווחו על המשימה הזאת, ולכן הניקוד, הכרטיסים והתדירות שלה קבועים. לניקוד אחר מוסיפים משימה חדשה.' : 'כמה שווה כל דיווח שאושר. עד 1,000'}>{(id, h) => <input id={id} aria-describedby={h} disabled={fixed} className="ui-input num" type="number" min={1} max={1000} value={t.points} onChange={(e) => set({ points: Math.max(0, Math.min(1000, Math.round(Number(e.target.value) || 0))) })} />}</Field>
          <Field label="כרטיסי הגרלה לדיווח" hint="0 = המשימה לא נותנת כרטיסים">{(id, h) => <input id={id} aria-describedby={h} disabled={fixed} className="ui-input num" type="number" min={0} max={20} value={t.tickets ?? (dash.c.demo ? 1 : 0)} onChange={(e) => set({ tickets: Math.max(0, Math.min(20, Math.round(Number(e.target.value) || 0))) })} />}</Field>
        </div>
        <Field label="נפתחת בתאריך (לא חובה)" hint="ריק = זמינה מיד">{(id, h) => <input id={id} aria-describedby={h} className="ui-input" type="datetime-local" value={inputTime(t.scheduledFrom)} onChange={(e) => set({ scheduledFrom: fromInputTime(e.target.value) || undefined })} />}</Field>
        <div className="ui-field"><span className="ui-field__label">כמה פעמים אפשר לדווח</span><Seg label="תדירות" value={t.repeat} onChange={(v) => set({ repeat: v, dailyLimit: v === 'daily' ? t.dailyLimit ?? 1 : undefined })} items={[{ id: 'once', label: REPEAT.once }, { id: 'daily', label: 'כל יום' }, { id: 'unlimited', label: REPEAT.unlimited }]} /></div>
        {t.repeat === 'daily' && <Field label="מכסה יומית למשתתף">{(id) => <input id={id} className="ui-input num" type="number" min={1} max={50} value={t.dailyLimit ?? 1} onChange={(e) => set({ dailyLimit: Math.max(1, Number(e.target.value)) })} />}</Field>}
        {capsFor(dash.c.id).autoApproval && !(hasProof(t) && !proofEditable(dash.c))
          ? <div className="ui-field"><span className="ui-field__label">אישור דיווחים</span><Seg label="אישור" value={t.approval} onChange={(v) => set({ approval: v, ...(v === 'auto' && hasProof(t) && proofEditable(dash.c) ? { proof: 'none' as const } : {}) })} items={[{ id: 'auto', label: 'אוטומטי' }, { id: 'manual', label: 'ידני, על ידי המארגנים' }]} /><span className="ui-field__hint">{t.approval === 'manual' ? 'הנקודות נספרות רק אחרי שאתם מאשרים.' : 'הנקודות נספרות מיד.'}</span></div>
          : <div className="ui-field"><span className="ui-field__label">אישור דיווחים</span><span className="ui-field__hint">כל דיווח מחכה לאישור שלכם, והנקודות נספרות רק אחרי האישור. אפשר לאשר כמה דיווחים בלחיצה אחת.</span></div>}
        {proofEditable(dash.c) && !t.quiz && (
          <div className="ui-field"><span className="ui-field__label">תמונה בדיווח</span>
            <Seg label="תמונה בדיווח" value={t.proof ?? 'none'} onChange={(v) => set({ proof: v, ...(v !== 'none' ? { approval: 'manual' as const } : {}) })} items={[{ id: 'none', label: 'בלי תמונה' }, { id: 'optional', label: 'אפשר לצרף' }, { id: 'required', label: 'חובה לצרף' }]} />
            <span className="ui-field__hint">התמונה נשמרת בפרטיות ורק המארגנים רואים אותה. בדף הקמפיין מופיע רק שהמשימה דורשת תמונה. משימה עם תמונה תמיד באישור שלכם.</span>
          </div>
        )}
        <label className="tk__chk"><input type="checkbox" checked={!!t.special} onChange={(e) => set({ special: e.target.checked || undefined })} /> משימה מיוחדת (מודגשת בדף הקמפיין)</label>
        {rulesOn && <TaskRulesEditor c={dash.c} task={task} current={rule} repeatOnce={(task ?? t).repeat === 'once'} onSaved={() => onRulesSaved?.()} />}
      </div>
    </Modal>
  )
}

function Reports() {
  const { c, reports, snap, people } = useDash()
  const toast = useToast()
  const [f, setF] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [reject, setReject] = useState<string[] | null>(null)
  const [reason, setReason] = useState('')
  const shortReason = reason.trim().length > 0 && reason.trim().length < 3 // the server keeps a reason from 3 letters
  const [back, setBack] = useState<Report | null>(null) // an approved report to take back
  const [gone, setGone] = useState(() => undone(c.id))
  const takeBack = async (r: Report) => {
    setBusy(true)
    try {
      const title = (c.tasks.find((t) => t.id === r.taskId)?.title ?? r.taskTitle ?? 'משימה').slice(0, 120)
      const x = await api.profiles.adjust(c.id, r.profileId, -r.points, `ביטול דיווח: ${title}`, await undoRequestId(r.id))
      setGone(markUndone(c.id, r.id)); setBack(null)
      toast(x.replayed ? 'הדיווח הזה כבר בוטל קודם.' : `הדיווח בוטל, ו־${r.points} נקודות ירדו ל${r.profileName}.`, x.replayed ? 'info' : 'ok')
    } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
    reports.reload(); snap.reload(); people.reload(); analyticsSoon(c.id)
  }
  const [photo, setPhoto] = useState<{ id: string; who: string } | null>(null) // ws-participant: private photo review
  const all = reports.data ?? []
  const rows = useMemo(() => all.filter((r) => (f === 'all' || r.status === f) && (!q || r.profileName.includes(q) || (c.tasks.find((t) => t.id === r.taskId)?.title ?? '').includes(q))), [all, f, q, c.tasks])
  const count = (s: string) => all.filter((r) => s === 'all' || r.status === s).length
  const decided = all.length - count('pending') // a live campaign loads the 50 latest reports: beyond that there is no total to show
  const pendRows = rows.filter((r) => r.status === 'pending')
  const allSel = pendRows.length > 0 && pendRows.every((r) => sel.includes(r.id))
  const decide = async (ids: string[], d: 'approved' | 'rejected', why?: string) => {
    setBusy(true)
    try {
      const res = await api.reports.decide(c.id, ids, d, why)
      const m = decideText(res, d)
      toast(d === 'rejected' && !res.retry.length && !res.skipped.length ? `${m.text} ${why ? 'המשתתף יראה את הסיבה.' : 'המשתתף יראה שהדיווח לא אושר.'}` : m.text, m.tone)
      setSel([]); setReject(null); setReason('')
    } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
    reports.reload(); snap.reload(); people.reload(); analyticsSoon(c.id)
  }
  const g = (id?: string) => c.groups.find((x) => x.id === id)

  return (
    <section className="ui-card">
      <div className="rp__bar">
        <Seg label="סינון לפי מצב" value={f} onChange={(v) => { setF(v); setSel([]) }} items={[{ id: 'pending', label: `ממתינים (${count('pending')})` }, { id: 'approved', label: decided < 50 ? `אושרו (${count('approved')})` : 'אושרו' }, { id: 'rejected', label: decided < 50 ? `נדחו (${count('rejected')})` : 'נדחו' }, { id: 'all', label: 'הכול' }]} />
        <label className="rp__search"><Search aria-hidden="true" /><input className="ui-input" type="search" placeholder="חיפוש לפי שם או משימה" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש דיווחים" /></label>
      </div>
      {/* on a phone the table head, with its "select all" box, is out of sight */}
      {!sel.length && f === 'pending' && pendRows.length > 1 && <button type="button" className="rp__all" onClick={() => setSel(pendRows.map((r) => r.id))}>בחירת כל ה-{pendRows.length}</button>}
      {sel.length > 0 && (
        <div className="rp__bulk" role="region" aria-label="פעולות על הנבחרים">
          <b><span className="num">{sel.length}</span> נבחרו</b>
          <Btn size="sm" variant="ghost" onClick={() => setReject(sel)} disabled={busy}><X /> דחייה</Btn>
          <Btn size="sm" variant="dark" busy={busy} onClick={() => decide(sel, 'approved')}><Check /> אישור הכול</Btn>
        </div>
      )}
      {reports.loading && !reports.data ? <div className="ui-stack"><Skel h={48} /><Skel h={48} /><Skel h={48} /></div> : rows.length === 0 ? (
        <Empty icon={f === 'pending' ? <Check /> : <ClipboardList />} title={f === 'pending' ? 'הכול מאושר, אין דיווחים שמחכים' : q ? 'לא נמצאו דיווחים' : 'אין דיווחים להצגה'}>{f === 'pending' ? 'דיווחים על משימות עם אישור ידני יופיעו כאן.' : 'כשמשתתפים ידווחו, תראו את זה כאן.'}</Empty>
      ) : (
        <div className="ui-scroll-x">
          <table className={`ui-table rp__table${f === 'pending' ? ' is-wait' : ''}`}>
            <thead><tr>
              <th style={{ width: 36 }}>{f !== 'approved' && f !== 'rejected' && pendRows.length > 0 && <input type="checkbox" aria-label="בחירת כל הממתינים" checked={allSel} onChange={() => setSel(allSel ? [] : pendRows.map((r) => r.id))} />}</th>
              <th>משתתף</th><th>משימה</th><th>נק׳</th><th>מתי</th><th>מצב</th><th><span className="sr-only">פעולות</span></th>
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const t = c.tasks.find((x) => x.id === r.taskId)
                return (
                  <tr key={r.id} className={sel.includes(r.id) ? 'is-sel' : ''}>
                    <td>{r.status === 'pending' && <input type="checkbox" aria-label={`בחירת הדיווח של ${r.profileName}`} checked={sel.includes(r.id)} onChange={() => setSel((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]))} />}</td>
                    <td><b>{r.profileName}</b>{r.profileId && all.some((x) => x.profileId && x.profileId !== r.profileId && x.profileName === r.profileName && x.groupId === r.groupId) && <small className="ui-muted"> <span dir="ltr">#{r.profileId.slice(-3)}</span></small>}{g(r.groupId) && <small className="rp__g" style={{ ['--c' as string]: `var(--${g(r.groupId)!.color})` }}>{g(r.groupId)!.name}</small>}</td>
                    <td><span className="rp__task">{t && <KindIcon kind={t.kind} size={26} />}<span>{t?.title ?? r.taskTitle ?? 'משימה שנמחקה'}</span></span></td>
                    <td className="num">{r.points}</td>
                    <td className="rp__when">{ago(r.createdAt)}</td>
                    <td>{gone.includes(r.id) ? <Badge tone="coral">בוטל</Badge> : <Badge tone={STATUS[r.status].t}>{STATUS[r.status].l}</Badge>}{r.reason && <small className="rp__why">{reasonText(r.reason)}</small>}</td>
                    <td className="rp__act">{r.hasProof && <button className="ov__no" aria-label={`התמונה בדיווח של ${r.profileName}`} onClick={() => setPhoto({ id: r.id, who: r.profileName })}><Camera /></button>}{r.status === 'pending' && <>
                      <button className="ov__no" aria-label="דחייה" disabled={busy} onClick={() => setReject([r.id])}><X /></button>
                      <button className="ov__yes" aria-label="אישור" disabled={busy} onClick={() => decide([r.id], 'approved')}><Check /></button>
                    </>}{r.status === 'approved' && r.points > 0 && r.points <= 5000 && r.taskId !== 'bonus' && !gone.includes(r.id) && <button className="ov__no" aria-label={`ביטול הדיווח של ${r.profileName}`} title="ביטול הדיווח" disabled={busy} onClick={() => setBack(r)}><Undo2 /></button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <ProofViewer c={c} reportId={photo?.id ?? null} who={photo?.who} onClose={() => setPhoto(null)} />
      <Modal open={!!back} onClose={() => setBack(null)} title="לבטל דיווח שאושר?" sub={back ? `${back.profileName} · ${c.tasks.find((t) => t.id === back.taskId)?.title ?? back.taskTitle ?? 'משימה'}` : undefined}
        foot={<><Btn variant="ghost" onClick={() => setBack(null)}>להשאיר</Btn><Btn variant="danger" busy={busy} onClick={() => back && takeBack(back)}>לבטל ולהוריד נקודות</Btn></>}>
        <p>{back?.points} נקודות ירדו למשתתף ולקבוצה שלו. הפעולה נרשמת ביומן. מספר הדיווחים שאושרו לא משתנה.</p>
      </Modal>
      <Modal open={!!reject} onClose={() => setReject(null)} title={reject && reject.length > 1 ? `לדחות ${reject.length} דיווחים?` : 'לדחות את הדיווח?'} sub="המשתתף יראה שהדיווח נדחה. סיבה קצרה עוזרת לו לתקן."
        foot={<><Btn variant="ghost" onClick={() => setReject(null)}>ביטול</Btn><Btn variant="danger" busy={busy} disabled={shortReason} onClick={() => decide(reject!, 'rejected', reason.trim() || undefined)}>דחייה</Btn></>}>
        <Field label="סיבה (לא חובה)" hint={shortReason ? 'כתבו לפחות 3 אותיות, או השאירו ריק.' : undefined}>{(id) => <input id={id} className="ui-input" value={reason} maxLength={80} onChange={(e) => setReason(e.target.value)} placeholder="למשל: דווח פעמיים" />}</Field>
      </Modal>
    </section>
  )
}

function HistoryList() {
  const { c, reports } = useDash()
  const rows = (reports.data ?? []).slice(0, 60)
  return (
    <section className="ui-card">
      <div className="ui-card__head"><h2 className="ui-card__title"><History size={18} /> היסטוריית פעולות</h2><span className="ui-muted" style={{ fontSize: 14 }}><span>{count(reports.data?.length ?? 0, 'דיווח אחד', 'דיווחים')}</span></span></div>
      {rows.length === 0 ? <Empty icon={<History />} title="עוד אין היסטוריה">כל דיווח, אישור ודחייה יירשמו כאן.</Empty> : (
        <ol className="hs">
          {rows.map((r) => (
            <li key={r.id}>
              <i className={`hs__dot hs__dot--${r.status}`} aria-hidden="true" />
              <span><b>{r.profileName}</b> דיווח/ה על <b>{c.tasks.find((t) => t.id === r.taskId)?.title ?? r.taskTitle ?? 'משימה'}</b></span>
              <Badge tone={STATUS[r.status].t}>{STATUS[r.status].l}</Badge>
              <time dateTime={new Date(r.createdAt).toISOString()}>{fmtDate(new Date(r.createdAt).toISOString())}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
