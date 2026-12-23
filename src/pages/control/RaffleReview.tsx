/**
 * Operator approval of a campaign's raffle (R27 rules, R29 daily plan, R36 final plan), read through R79.
 * The server approves only a DRAFT with no run, private progress on, and lines it finds verbatim in the saved rules.
 * Approving freezes the rules for good, so the operator reads the full text and confirms explicitly.
 */
import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck, Trophy } from 'lucide-react'
import type { RaffleDrawsApi, RaffleReview } from '../../api/raffleDraws'
import { Badge, Banner, Btn, Skel, useToast } from '../../components/ui/kit'
import { useSensitive } from './admin/Sensitive'
import { errorText } from '../../lib/errors'
import { approvalOf, hasPlan, parseRules, planProblems } from '../../domain/rafflePlan'

export function RaffleReviewSection({ id, r }: { id: string; r: RaffleDrawsApi }) {
  const toast = useToast(); const sensitive = useSensitive()
  const [rev, setRev] = useState<RaffleReview | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { setErr(null); r.operatorReview(id).then(setRev, setErr) }, [id, r])
  useEffect(load, [load])
  if (err) return <section className="ctl__raffle"><h3><Trophy size={16} /> הגרלה</h3><p className="ui-field__hint">{errorText(err)}</p><Btn size="sm" variant="ghost" onClick={load}>לנסות שוב</Btn></section>
  if (!rev) return <Skel h={60} />
  const plan = parseRules(rev.rules)
  if (!hasPlan(plan) && !rev.approval) return <section className="ctl__raffle"><h3><Trophy size={16} /> הגרלה</h3><p className="ui-field__hint">אין הגרלה בתקנון של הקמפיין הזה.</p></section>
  const probs = planProblems(plan)
  const blockers = [
    rev.status !== 'DRAFT' || rev.hasRun ? 'הקמפיין כבר יצא לדרך. מאשרים הגרלה רק לפני ההפעלה.' : null,
    !rev.privateProgress ? 'ההתקדמות האישית בקמפיין לא פרטית.' : null,
    ...probs,
  ].filter(Boolean) as string[]
  const a = approvalOf(plan)
  const approve = async () => {
    const rules = rev.rules
    if (!rules) return
    setBusy(true)
    try { if (!(await sensitive(async () => { setRev(await r.operatorApprove(id, { rules, ...a })) }))) return; toast('ההגרלה אושרה והתקנון ננעל', 'ok'); setOk(false) }
    catch (e) { toast(errorText(e), 'err'); load() } finally { setBusy(false) }
  }
  return (
    <section className="ctl__raffle ui-stack">
      <h3><Trophy size={16} /> הגרלה {rev.approval ? <Badge tone="spark"><ShieldCheck size={12} /> אושרה</Badge> : <Badge>ממתינה לאישור</Badge>}</h3>
      <details open={!rev.approval}><summary>התקנון המלא כפי שנשמר (כולל השורות שהשרת בודק)</summary><pre dir="rtl" className="ctl__rules">{(rev.rules ?? '').split('\n').map((l, i) => <span key={i} dir="auto" className="ctl__line">{l || '\u00a0'}</span>)}</pre></details>
      <dl className="ctl__dl">
        <div><dt>פרס ההגרלה</dt><dd>{rev.approval?.prize ?? (a.prize || '–')}</dd></div>
        <div><dt>ימי הגרלה</dt><dd className="num">{a.daily ? Object.keys(a.daily).length : 0}</dd></div>
        <div><dt>סופית</dt><dd>{a.final ? a.final.join(', ') : '–'}</dd></div>
        <div><dt>כל הכרטיסים בסופית</dt><dd>{plan.allTickets ? 'כן' : 'רק הפתעה יומית'}</dd></div>
      </dl>
      {a.daily && <ul className="ctl__days">{Object.entries(a.daily).map(([d, p]) => <li key={d}><b className="num">{d}</b> {p.join(' · ')}</li>)}</ul>}
      {rev.approval ? <p className="ui-field__hint">אושר ב-{new Date(rev.approval.at).toLocaleString('he-IL')}. התקנון נעול.</p> : blockers.length ? (
        <Banner tone="warn"><b>אי אפשר לאשר עכשיו:</b> {blockers.join(' ')}</Banner>
      ) : (
        <>
          <label className="ctl__check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> קראתי את התקנון. ידוע לי שהאישור נועל אותו ושההגרלות ייעשו לפיו.</label>
          <Btn variant="dark" busy={busy} disabled={!ok} onClick={approve}><ShieldCheck /> אישור ההגרלה</Btn>
        </>
      )}
    </section>
  )
}
