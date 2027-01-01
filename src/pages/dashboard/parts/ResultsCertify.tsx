/**
 * Approving the results of a finished campaign. The server certifies a HISTORICAL summary (points, groups,
 * participants as they are now). It is never presented as "final winners": corrections after approval
 * make the summary differ, and the organizer can approve again.
 */
import { count } from '../../../lib/count'
import { downloadCsv, toCsv } from '../../../lib/csv'
import { useEffect, useState } from 'react'
import { BadgeCheck, FileCheck2, Inbox, RefreshCw, TriangleAlert, Download } from 'lucide-react'
import { api, capsFor, UncertainError, type ResultsView } from '../../../api'
import { errorText } from '../../../lib/errors'
import { Badge, Banner, Btn, Modal, Skel, num, useToast } from '../../../components/ui/kit'
import { placeOf } from '../../../domain/place'
import { raffleDrawsFor } from '../../../api/raffleDraws'
import { useDash } from '../ctx'

const when = (iso: string) => new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

export function ResultsCertify() {
  const { c, go, people } = useDash()
  const toast = useToast()
  const [v, setV] = useState<ResultsView | null>(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const [ask, setAsk] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const can = capsFor(c.id).results && c.state === 'results'
  useEffect(() => {
    if (!can) return
    let live = true
    setErr('')
    api.results.preview(c.id).then((x) => live && setV(x), (x) => live && setErr(errorText(x)))
    return () => { live = false }
  }, [c.id, can, tick])
  // the server signs nothing while a promised draw has not happened: say which one, with the way to it
  const [drawFirst, setDrawFirst] = useState(false)
  useEffect(() => {
    const x = raffleDrawsFor(c)
    if (!can || !v || v.eligible || v.pending > 0 || !x || !c.runId) { setDrawFirst(false); return }
    let live = true
    x.state(c.id, c.runId).then((s) => { if (live) setDrawFirst(!!s.final.prizes?.length && !s.final.result) }, () => { /* the plain line below stays */ })
    return () => { live = false }
  }, [c.id, c.runId, can, v]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!can) return null

  const approve = async () => {
    if (!v?.digest) return
    setBusy(true)
    try {
      setV(await api.results.approve(c.id, { digest: v.digest, version: v.version }))
      setAsk(false); setChecked(false)
      toast('התוצאות אושרו ונחתמו', 'ok')
    } catch (x) {
      toast(x instanceof UncertainError ? 'לא בטוח שהאישור נקלט. לחצו שוב: זה בטוח, האישור לא יירשם פעמיים.' : errorText(x), 'err')
      if (!(x instanceof UncertainError)) { setAsk(false); setTick((t) => t + 1) }
    } finally { setBusy(false) }
  }

  const leaders = v ? v.groups.filter((g) => v.leaders.includes(g.id)) : []
  return (
    <section className="ui-card rc" aria-labelledby="rc-h" aria-busy={!v && !err}>
      <div className="rc__head">
        <span className="rc__ico" aria-hidden="true"><FileCheck2 /></span>
        <div>
          <h2 id="rc-h" className="ui-card__title">אישור התוצאות</h2>
          <p className="ui-card__sub">סיכום היסטורי חתום של הקמפיין, כפי שהנתונים נראים עכשיו.</p>
        </div>
        {v?.certificate && v.currentMatches && <Badge tone="spark"><BadgeCheck size={13} /> מאושר</Badge>}
      </div>

      {err ? (
        <Banner tone="danger" action={<Btn size="sm" variant="ghost" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{err}</Banner>
      ) : !v ? (
        <div className="rc__sk"><Skel h={18} w="60%" /><Skel h={18} w="40%" /></div>
      ) : (
        <>
          <dl className="rc__nums">
            <div><dt>משתתפים</dt><dd className="num">{num(v.participants)}</dd></div>
            <div><dt>משימות שאושרו</dt><dd className="num">{num(v.approved)}</dd></div>
            <div><dt>נקודות</dt><dd className="num">{num(v.points)}</dd></div>
            {leaders.length > 0 && <div><dt>{leaders.length > 1 ? 'שוויון במקום הראשון' : 'הקבוצה המובילה'}</dt><dd>{leaders.map((g) => g.name).join(' · ')}</dd></div>}
          </dl>

          {v.pending > 0 ? (
            <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => go('tasks')}><Inbox /> לדיווחים</Btn>}>
              לפני שמאשרים: יש <b>{count(v.pending, 'דיווח אחד שממתין', 'דיווחים שממתינים')}</b> להחלטה שלכם. מאשרים או דוחים, ואז אפשר לחתום את התוצאות.
            </Banner>
          ) : v.certificate && v.currentMatches ? (
            <div className="ui-stack">
              <p className="rc__ok">התוצאות אושרו ב-{when(v.certificate.approvedAt)} (גרסה <span className="num">{v.certificate.version}</span>). אם תתקנו ניקוד בהמשך, הסיכום ישתנה ותוכלו לאשר שוב.</p>
              <Btn variant="ghost" onClick={() => {
                const cert = v.certificate!
                const rows = [...v.groups].sort((a, b) => b.points - a.points).map((g) => [placeOf(v.groups, g), g.name, g.points, g.participants])
                const meta = [[], ['אושר בתאריך', new Date(cert.approvedAt).toLocaleString('he-IL')], ['גרסת אישור', cert.version], ['טביעת נתונים', cert.digest], ['סה"כ נקודות מאושרות', v.points], ['משתתפים', v.participants]]
                const persons = [...(people.data ?? [])].sort((a, b) => b.approvedPoints - a.approvedPoints)
                const list = persons.map((p) => [placeOf(persons.map((x) => ({ points: x.approvedPoints })), { points: p.approvedPoints }), p.name, p.approvedPoints, c.groups.find((g) => g.id === p.groupId)?.name ?? ''])
                downloadCsv(`${c.name} - תוצאות מאושרות`, toCsv(v.groups.length ? ['מקום', 'קבוצה', 'נקודות מאושרות', 'משתתפים'] : ['מקום', 'משתתף', 'נקודות מאושרות', ''], [...(v.groups.length ? [...rows, [], ['מקום', 'משתתף', 'נקודות מאושרות', 'קבוצה'], ...list] : list), ...meta]))
              }}><Download /> ייצוא התוצאות המאושרות</Btn>
            </div>
          ) : v.eligible ? (
            <div className="rc__go">
              {v.certificate && <Banner tone="warn"><TriangleAlert size={16} /> משהו השתנה מאז האישור הקודם (למשל תיקון ניקוד). כדאי לאשר שוב.</Banner>}
              <Btn variant="dark" onClick={() => setAsk(true)}><BadgeCheck /> {v.certificate ? 'אישור מחדש' : 'אישור התוצאות'}</Btn>
            </div>
          ) : drawFirst ? (
            <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => go('features')}>להגרלה הסופית</Btn>}><b>קודם קמפיינים את ההגרלה הסופית.</b> אחריה אפשר לאשר את התוצאות.</Banner>
          ) : (
            <p className="rc__muted">עוד לא אפשר לאשר. נסו שוב בעוד כמה דקות.</p>
          )}
        </>
      )}

      <Modal open={ask} onClose={() => !busy && setAsk(false)} title="לאשר את התוצאות?">
        <div className="ui-stack">
          <p>נחתום סיכום היסטורי של הקמפיין: <b>{count(v?.points ?? 0, 'נקודה אחת', 'נקודות')}</b>, <b>{count(v?.approved ?? 0, 'משימה אחת', 'משימות')}</b> ו-<b>{count(v?.participants ?? 0, 'משתתף אחד', 'משתתפים')}</b>.</p>
          <p className="rc__muted">זה לא "פסק דין סופי": תיקון אחרי האישור ישנה את הסיכום, ותצטרכו לאשר שוב.</p>
          <label className="rc__chk"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> בדקתי את הנתונים</label>
          <Btn variant="dark" size="lg" block busy={busy} disabled={!checked} onClick={approve}>אישור וחתימה</Btn>
        </div>
      </Modal>
    </section>
  )
}
