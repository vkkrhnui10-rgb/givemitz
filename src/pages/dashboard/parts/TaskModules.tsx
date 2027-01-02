/**
 * Owner controls for the R54 per-task modules: flash window (admin-flash-window) and quiz key (admin-quiz).
 * Each section opens only when the server reports the capability (capabilities.flash_tasks / capabilities.quiz);
 * the labelled demo uses the local demo store. The quiz key is read from the owner's own record and shown only here.
 */
import { useEffect, useState } from 'react'
import { Lightbulb, Lock, Plus, Trash2, Zap } from 'lucide-react'
import { api } from '../../../api'
import type { Task } from '../../../domain/app'
import { capsOf, flashState } from '../../../domain/modules'
import { modulesFor, flashInputError, quizInputError, type QuizKey } from '../../../api/modules'
import { moduleErrorText } from '../../../components/campaign/modules'
import { Badge, Banner, Btn, DemoBadge, Field, Modal, Skel, useToast } from '../../../components/ui/kit'
import { fmtDate, useDash } from '../ctx'

/** datetime-local value (local time) ↔ ISO */
const toLocal = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null)

/** Small line under a task in the owner's list: what the modules do with it. */
export function TaskModuleTags({ t }: { t: Task }) {
  const f = flashState(t)
  if (f.kind === 'none' && !t.quiz && t.proof !== 'required') return null
  return (
    <span className="tk__mods">
      {f.kind !== 'none' && <Badge tone={f.kind === 'open' ? 'sun' : 'neutral'}><Zap size={12} /> {f.kind === 'open' ? `בזק עד ${fmtDate(t.availableUntil)}` : f.kind === 'soon' ? `בזק מ-${fmtDate(t.scheduledFrom)}` : 'בזק שנסגר'}</Badge>}
      {t.quiz && <Badge tone="spark"><Lightbulb size={12} /> חידון</Badge>}
      {t.proof === 'required' && <Badge tone="sky">דורש תמונה</Badge>}
    </span>
  )
}

/** Whether this task row offers module settings at all (server capability, or the labelled demo). */
export function hasTaskModules(c: Parameters<typeof capsOf>[0]) {
  const caps = capsOf(c)
  return !!caps && (caps.flashTasks || caps.quiz) && !!modulesFor(c)
}

export function TaskModulesModal({ task, onClose }: { task: Task; onClose: () => void }) {
  const { c, setC } = useDash()
  const caps = capsOf(c)
  // a refresh that fails after a successful save must not read as a failed save
  const reload = async () => { try { const fresh = await api.campaigns.get(c.id); if (fresh) setC(fresh) } catch { /* the next load refreshes */ } }
  return (
    <Modal open onClose={onClose} title={`אפשרויות מיוחדות: ${task.title}`} sub="שינוי כאן נשמר מיד, בנפרד מעריכת המשימה." width={560} foot={<Btn variant="ghost" onClick={onClose}>סגירה</Btn>}>
      <div className="ui-stack">
        {c.demo && <p className="md-demo-note"><DemoBadge /> בהדגמה הכל נשמר בדפדפן הזה בלבד.</p>}
        {caps?.flashTasks ? <FlashSection task={task} onSaved={reload} /> : <section className="tm"><h3><Zap size={17} /> משימת בזק</h3><Badge>בקרוב</Badge></section>}
        {caps?.quiz ? <QuizSection task={task} onSaved={reload} /> : <section className="tm"><h3><Lightbulb size={17} /> חידון</h3><Badge>בקרוב</Badge></section>}
      </div>
    </Modal>
  )
}

function FlashSection({ task, onSaved }: { task: Task; onSaved: () => Promise<void> }) {
  const { c } = useDash()
  const toast = useToast()
  const m = modulesFor(c)!
  const [start, setStart] = useState(task.availableUntil ? toLocal(task.scheduledFrom) : '')
  const [end, setEnd] = useState(toLocal(task.availableUntil))
  const [busy, setBusy] = useState(false)
  const err = end ? flashInputError(fromLocal(start), fromLocal(end)!) : null
  const on = !!task.availableUntil
  const save = async (clear: boolean) => {
    setBusy(true)
    try {
      const r = await m.flashWindow(c.id, task.id, clear ? { startsAt: null, endsAt: null } : { startsAt: fromLocal(start), endsAt: fromLocal(end) })
      toast(clear ? 'המשימה חזרה להיות רגילה' : r.changed ? 'חלון הבזק נשמר' : 'לא השתנה כלום', 'info')
      if (clear) { setStart(''); setEnd('') }
      await onSaved()
    } catch (e) { toast(moduleErrorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <section className="tm" aria-labelledby={`tm-f-${task.id}`}>
      <h3 id={`tm-f-${task.id}`}><Zap size={17} /> משימת בזק</h3>
      <p className="tm__d">המשימה פתוחה רק בחלון הזמן הזה. המשתתפים רואים שעון עצר, ואחרי הסיום אי אפשר לדווח עליה. עד 7 ימים.</p>
      <div className="ui-grid-2">
        <Field label="מתחילה (ריק = מעכשיו)">{(id) => <input id={id} className="ui-input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
        <Field label="נגמרת" error={end ? err ?? undefined : undefined}>{(id) => <input id={id} className="ui-input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
      </div>
      <div className="tm__acts">
        {on && <Btn variant="ghost" size="sm" busy={busy} onClick={() => save(true)}>ביטול הבזק</Btn>}
        <Btn variant="dark" size="sm" busy={busy} disabled={!end || !!err} onClick={() => save(false)}>{on ? 'עדכון החלון' : 'הפיכה למשימת בזק'}</Btn>
      </div>
    </section>
  )
}

function QuizSection({ task, onSaved }: { task: Task; onSaved: () => Promise<void> }) {
  const { c } = useDash()
  const toast = useToast()
  const m = modulesFor(c)!
  const [key, setKey] = useState<QuizKey | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [opts, setOpts] = useState<string[]>(['', ''])
  const [correct, setCorrect] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    m.quizRead(c.id, task.id).then((k) => {
      if (!live) return
      setKey(k)
      if (k.configured) { setOpts(k.options); setCorrect(k.correct ? k.options.indexOf(k.correct) : null) }
    }, (e) => live && setLoadErr(moduleErrorText(e)))
    return () => { live = false }
  }, [c.id, task.id, m])
  const proofBlocks = task.proof === 'required' || task.proof === 'optional'
  const err = correct === null ? 'סמנו איזו תשובה נכונה.' : quizInputError(opts, opts[correct] ?? '')
  const save = async () => {
    if (!key || correct === null || err) return
    setBusy(true)
    try { const k = await m.quizSave(c.id, task.id, { options: opts, correct: opts[correct], version: key.version }); setKey(k); toast('החידון נשמר', 'info'); await onSaved() }
    catch (e) { toast(moduleErrorText(e), 'err') } finally { setBusy(false) }
  }
  const clear = async () => {
    if (!key) return
    setBusy(true)
    try { const k = await m.quizClear(c.id, task.id, key.version); setKey(k); setOpts(['', '']); setCorrect(null); toast('החידון הוסר מהמשימה', 'info'); await onSaved() }
    catch (e) { toast(moduleErrorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <section className="tm" aria-labelledby={`tm-q-${task.id}`}>
      <h3 id={`tm-q-${task.id}`}><Lightbulb size={17} /> חידון</h3>
      <p className="tm__d">כל משתתף עונה פעם אחת. תשובה נכונה מאושרת מיד ומקבלת את הנקודות של המשימה. התשובה הנכונה נשמרת רק אצלכם ולא מוצגת למשתתפים. את השאלה עצמה כותבים בשם המשימה או בתיאור שלה.</p>
      {loadErr ? <Banner tone="warn">{loadErr}</Banner> : !key ? <Skel h={90} /> : key.locked && !key.configured ? (
        <Banner tone="info"><Lock size={14} /> כבר דיווחו על המשימה הזאת, ולכן אי אפשר להפוך אותה לחידון. הסתירו אותה ופתחו משימה חדשה.</Banner>
      ) : key.locked ? (
        <Banner tone="info"><Lock size={14} /> כבר ענו על החידון, ולכן אי אפשר לשנות אותו. התשובות: {key.options.join(' · ')}</Banner>
      ) : proofBlocks && !key.configured ? (
        <Banner tone="info">משימה שדורשת הוכחה לא יכולה להיות חידון.</Banner>
      ) : (
        <>
          <fieldset className="tm__opts">
            <legend>התשובות (2 עד 6). סמנו את הנכונה.</legend>
            {opts.map((o, i) => (
              <div key={i} className="tm__opt">
                <input type="radio" name={`tm-correct-${task.id}`} checked={correct === i} onChange={() => setCorrect(i)} aria-label={`תשובה ${i + 1} נכונה`} />
                <input className="ui-input" value={o} maxLength={80} aria-label={`תשובה ${i + 1}`} onChange={(e) => setOpts((x) => x.map((v, j) => (j === i ? e.target.value : v)))} />
                {opts.length > 2 && <button type="button" className="ui-icon-btn" aria-label={`מחיקת תשובה ${i + 1}`} onClick={() => { setOpts((x) => x.filter((_, j) => j !== i)); setCorrect((k) => (k === i ? null : k !== null && k > i ? k - 1 : k)) }}><Trash2 /></button>}
              </div>
            ))}
            {opts.length < 6 && <Btn variant="ghost" size="sm" onClick={() => setOpts((x) => [...x, ''])}><Plus /> תשובה נוספת</Btn>}
          </fieldset>
          {err && opts.some((o) => o.trim()) && <p className="tm__err" role="alert">{err}</p>}
          <div className="tm__acts">
            {key.configured && <Btn variant="ghost" size="sm" busy={busy} onClick={clear}>הסרת החידון</Btn>}
            <Btn variant="dark" size="sm" busy={busy} disabled={!!err} onClick={save}>{key.configured ? 'עדכון החידון' : 'הפיכה לחידון'}</Btn>
          </div>
        </>
      )}
    </section>
  )
}
