/**
 * ws-participant: owner-side pieces. Each opens only when the server (or the demo store) provides it:
 *  - AdvancedTasksCard: multi-step / unlocked-by / group / shared tasks (R59). Shows "בקרוב" only when this deployment has
 *    no R59 (the read is refused as not connected), never when it works.
 *  - ProofPolicyCard: photo retention (30 days after the end, server constant) and the delete-on-reject choice.
 *  - TaskRulesEditor: the "advanced" section of the task editor (progressive disclosure: closed by default).
 *  - ProofViewer: a private photo of one report, shown from memory (object URL revoked on close), never saved.
 */
import { count } from '../../lib/count'
import { useEffect, useMemo, useState } from 'react'
import { Camera, Clock3, Globe2, Layers, Lock, Timer, Users } from 'lucide-react'
import type { Campaign, Task } from '../../domain/app'
import { Badge, Banner, Btn, DemoBadge, Modal, Seg, Skel, Toggle, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { UnavailableError } from '../../api/contracts'
import { participantKitFor, isPlain, ruleInputError, PLAIN_RULE, type OwnerMissionRule, type ProofPolicy, type RuleInput } from '../../api/participantKit'
import './participant.css'

/** Owner rules for a campaign: { rules } once read; 'off' when this deployment has no R59; null while loading. */
export function useOwnerRules(c: Campaign, tick = 0) {
  const [state, setState] = useState<{ rules: OwnerMissionRule[]; retentionDays: number } | 'off' | 'error' | null>(null)
  const demo = c.demo, id = c.id
  useEffect(() => {
    const kit = participantKitFor({ demo })
    if (!kit) { setState('off'); return }
    let live = true
    kit.rulesRead(id).then((r) => live && setState(r), (e) => live && setState(e instanceof UnavailableError ? 'off' : 'error'))
    return () => { live = false }
  }, [id, demo, tick])
  return state
}

/** Short owner tag for a task with rules (task list). */
export function RuleSummary({ r, c }: { r: OwnerMissionRule | undefined; c: Campaign }) {
  if (!r) return null
  const req = r.requires.map((id) => c.tasks.find((t) => t.id === id)?.title).filter(Boolean)
  const best = r.kind === 'group' ? Math.max(0, ...r.groups.map((g) => g.done)) : r.done ?? 0
  return (
    <span className="md-tags">
      {r.steps > 1 && <span className="md-flash"><Layers aria-hidden="true" /> <span className="num">{r.steps}</span> שלבים</span>}
      {r.kind === 'group' && <span className="md-flash"><Users aria-hidden="true" /> קבוצתית · יעד <span className="num">{r.target}</span> · המובילה <span className="num">{best}</span></span>}
      {r.kind === 'shared' && <span className="md-flash"><Globe2 aria-hidden="true" /> משותפת · <span className="num">{best}/{r.target}</span></span>}
      {req.length > 0 && <span className="md-flash"><Lock aria-hidden="true" /> נפתחת אחרי {req.join(', ')}</span>}
    </span>
  )
}

export function AdvancedTasksCard({ c, onOpenTasks }: { c: Campaign; onOpenTasks: () => void }) {
  const s = useOwnerRules(c)
  const n = s && typeof s === 'object' ? s.rules.length : 0
  return (
    <article className={`ui-card ft ${s === 'off' ? 'is-locked' : n ? 'is-on' : ''}`} style={{ ['--c' as string]: 'var(--sky)' }}>
      <div className="ft__top"><span className="ft__ico" aria-hidden="true"><Layers /></span>
        {s === null ? <Skel w={44} h={26} r={99} /> : s === 'off' ? <Badge><Clock3 size={12} /> בקרוב</Badge> : s === 'error' ? <Badge>לא נטען</Badge> : c.demo ? <DemoBadge /> : <Badge tone="spark">זמין</Badge>}
      </div>
      <h3>משימות מתקדמות</h3>
      <p>משימה בכמה שלבים, משימה שנפתחת אחרי משימה אחרת, משימה קבוצתית עם יעד משותף, ואתגר אחד לכל הקמפיין.</p>
      {s === 'off'
        ? <p className="ft__note">האפשרות עוד לא פתוחה בקמפיין הזה. אין צורך לעשות כלום.</p>
        : s && typeof s === 'object' && <><p className="ft__note">{n ? `${count(n, 'משימה אחת', 'משימות')} עם כללים מתקדמים.` : 'קמפיין בסיסי לא צריך את זה. מגדירים רק אם רוצים, בעריכת משימה ← "אפשרויות מתקדמות".'}</p>
          <Btn size="sm" variant="ghost" onClick={onOpenTasks}>לעריכת המשימות</Btn></>}
    </article>
  )
}

export function DoubleHourCard({ onOpen }: { onOpen: () => void }) {
  return (
    <article className="ui-card ft" style={{ ['--c' as string]: 'var(--sun)' }}>
      <div className="ft__top"><span className="ft__ico" aria-hidden="true"><Timer /></span><Badge tone="spark">זמין</Badge></div>
      <h3>שעת כפל</h3>
      <p>מפעילים שעה שבה כל דיווח שנשלח ומאושר שווה פי 2. עד 5 פעמים בקמפיין.</p>
      <Btn size="sm" variant="ghost" onClick={onOpen}>מפעילים בלשונית הסקירה</Btn>
    </article>
  )
}

export function ProofPolicyCard({ c }: { c: Campaign }) {
  const kit = participantKitFor(c)
  const toast = useToast()
  const [p, setP] = useState<ProofPolicy | 'off' | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!kit?.proofPolicy) { setP('off'); return }
    let live = true
    kit.proofPolicy(c.id).then((x) => live && setP(x), () => live && setP('off'))
    return () => { live = false }
  }, [kit, c.id])
  if (p === 'off') return null
  const set = async (on: boolean) => {
    if (!kit?.proofSetPolicy || !p) return
    setBusy(true)
    try { setP(await kit.proofSetPolicy(c.id, on, p.version)); toast(on ? 'תמונה של דיווח שנדחה תימחק מיד' : 'תמונות יימחקו בסוף תקופת השמירה', 'info') }
    catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <article className="ui-card ft" style={{ ['--c' as string]: 'var(--coral)' }}>
      <div className="ft__top"><span className="ft__ico" aria-hidden="true"><Camera /></span>{p === null ? <Skel w={44} h={26} r={99} /> : <Toggle checked={p.deleteOnReject} disabled={busy} label="מחיקת תמונה מיד כשדיווח נדחה" onChange={set} />}</div>
      <h3>תמונות בדיווחים</h3>
      <p>התמונות פרטיות: רק אתם ומי שמאשר דיווחים של אותה קבוצה רואים אותן. הן לא מופיעות בשום דף ציבורי.</p>
      {p && <p className="ft__note">נמחקות אוטומטית {p.retentionDays} יום אחרי סוף הקמפיין. המתג: למחוק תמונה מיד כשדוחים את הדיווח שלה.</p>}
      {c.demo && <p className="ft__note">בהדגמה התמונות נשמרות רק בדפדפן הזה.</p>}
    </article>
  )
}

/** "Advanced" section of the task editor. Saved separately (own version), only for a task that already exists. */
export function TaskRulesEditor({ c, task, current, repeatOnce, onSaved }: { c: Campaign; task: Task | null; current?: OwnerMissionRule; repeatOnce: boolean; onSaved: () => void }) {
  const kit = participantKitFor(c)
  const toast = useToast()
  const [r, setR] = useState<RuleInput>(() => current ? { kind: current.kind, steps: current.steps, target: current.target, requires: current.requires } : PLAIN_RULE)
  const [busy, setBusy] = useState(false)
  const others = useMemo(() => c.tasks.filter((t) => t.id !== task?.id && t.active), [c.tasks, task?.id])
  if (!kit) return null
  const err = task ? ruleInputError(r, { taskId: task.id, repeatOnce, quiz: !!task.quiz, groups: c.groups.length, taskIds: c.tasks.map((t) => t.id) }) : null
  const same = current ? current.kind === r.kind && current.steps === r.steps && current.target === r.target && JSON.stringify(current.requires) === JSON.stringify(r.requires) : isPlain(r)
  const save = async () => {
    if (!task || err) return
    setBusy(true)
    try { await kit.rulesSave(c.id, task.id, r, current?.version ?? 0); toast(isPlain(r) ? 'הכללים המתקדמים הוסרו' : 'הכללים המתקדמים נשמרו', 'info'); onSaved() }
    catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <details className="ow-rules ui-field" open={!!current}>
      <summary className="ui-field__label">אפשרויות מתקדמות (לא חובה)</summary>
      {!task ? <p className="ui-field__hint">אחרי שמוסיפים את המשימה אפשר להגדיר לה שלבים, תנאי פתיחה או יעד קבוצתי.</p> : <>
        <div className="ui-field"><span className="ui-field__label">סוג</span>
          <Seg label="סוג משימה מתקדמת" value={r.kind} onChange={(k) => setR((x) => ({ ...x, kind: k, steps: k === 'solo' ? x.steps : 1, target: k === 'solo' ? null : x.target ?? 10 }))}
            items={[{ id: 'solo', label: 'אישית' }, ...(c.groups.length ? [{ id: 'group' as const, label: 'קבוצתית' }] : []), { id: 'shared', label: 'משותפת לכולם' }]} />
          <span className="ui-field__hint">{r.kind === 'solo' ? 'כל משתתף לעצמו.' : r.kind === 'group' ? 'כל הקבוצה עובדת יחד עד היעד. כל דיווח מאושר עדיין נותן נקודות למי שדיווח.' : 'כל המשתתפים בקמפיין עובדים יחד עד היעד.'}</span>
        </div>
        {r.kind === 'solo'
          ? <label className="ui-field"><span className="ui-field__label">כמה שלבים</span><input className="ui-input num" type="number" min={1} max={10} value={r.steps} onChange={(e) => setR((x) => ({ ...x, steps: Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 1))) }))} /><span className="ui-field__hint">1 = משימה רגילה. כל שלב הוא דיווח, וכל שלב שמאושר נותן את הנקודות של המשימה.</span></label>
          : <label className="ui-field"><span className="ui-field__label">יעד: כמה דיווחים מאושרים</span><input className="ui-input num" type="number" min={1} max={r.kind === 'group' ? 100000 : 1000000} value={r.target ?? ''} onChange={(e) => setR((x) => ({ ...x, target: e.target.value ? Math.max(1, Math.round(Number(e.target.value))) : null }))} /></label>}
        {others.length > 0 && (
          <fieldset className="ui-field"><legend className="ui-field__label">נפתחת רק אחרי שמסיימים (עד 3)</legend>
            <div className="ow-rules__req">{others.map((t) => (
              <label key={t.id}><input type="checkbox" checked={r.requires.includes(t.id)} disabled={!r.requires.includes(t.id) && r.requires.length >= 3} onChange={(e) => setR((x) => ({ ...x, requires: e.target.checked ? [...x.requires, t.id] : x.requires.filter((y) => y !== t.id) }))} />{t.title}</label>
            ))}</div>
            <span className="ui-field__hint">"מסיימים" = דיווח שאושר (במשימה עם שלבים: כל השלבים; במשימה קבוצתית: הקבוצה הגיעה ליעד).</span>
          </fieldset>
        )}
        {err && <Banner tone="warn">{err}</Banner>}
        <Btn size="sm" variant="dark" busy={busy} disabled={!!err || same} onClick={save}>שמירת האפשרויות המתקדמות</Btn>
      </>}
    </details>
  )
}

export function ProofViewer({ c, reportId, who, onClose }: { c: Pick<Campaign, 'id' | 'demo'>; reportId: string | null; who?: string; onClose: () => void }) {
  const kit = participantKitFor(c)
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setUrl(null); setErr(null)
    if (!reportId || !kit?.proofView) return
    let live = true, made: string | null = null
    kit.proofView(c.id, reportId).then((b) => { if (!live) return; made = URL.createObjectURL(b); setUrl(made) }, (e) => live && setErr(errorText(e)))
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [kit, c.id, reportId])
  return (
    <Modal open={!!reportId} onClose={onClose} title="התמונה בדיווח" sub={who ? `של ${who}. פרטית: לא נשמרת אצלכם ולא מופיעה בשום דף.` : undefined} width={560}>
      <div className="pa-pv">
        {err ? <Banner tone="warn">{err}</Banner> : url ? <img src={url} alt="התמונה שצורפה לדיווח" /> : <Skel h={240} r={12} />}
        <p className="ui-fine">אחרי אישור או דחייה התמונה נמחקת לפי מדיניות הקמפיין.</p>
      </div>
    </Modal>
  )
}
