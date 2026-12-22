/**
 * ws-glue: surprise boxes in the team view (a guide or co-manager with the 'review' permission). The server allows exactly this
 * inside their group scope (R56 gm_r56_box_grant / _grants / _redeem check gm_s42_review_allowed): give a box to a participant,
 * and hand over (or cancel) a physical prize. Participants are found through the server's own scoped list (R58 participants);
 * where that list is not available here, only the prize hand-over is shown, never a picker that cannot work.
 */
import { useEffect, useMemo, useState } from 'react'
import { Gift, PackageCheck, RefreshCw } from 'lucide-react'
import { boxesFor, type BoxDef, type BoxGrantRow } from '../../api/boxes'
import { opsFor, type ParticipantStat } from '../../api/ops'
import { UnavailableError } from '../../api/contracts'
import { Btn, Empty, Skel, useToast } from '../../components/ui/kit'
import { boxErrorText } from '../boxes/text'
import './glue.css'

export function StaffBoxes({ campaignId, demo, groupId }: { campaignId: string; demo: boolean; groupId?: string | null }) {
  const toast = useToast()
  const api = boxesFor({ demo })
  const ops = opsFor({ demo })
  const [boxes, setBoxes] = useState<BoxDef[] | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'off' | 'err'>('loading')
  const [pending, setPending] = useState<BoxGrantRow[]>([])
  const [boxId, setBoxId] = useState('')
  const [text, setText] = useState('')
  const [found, setFound] = useState<ParticipantStat[] | null>(null)
  const [pick, setPick] = useState<ParticipantStat | null>(null)
  const [busy, setBusy] = useState('')
  const [canSearch, setCanSearch] = useState(!!ops)
  const load = useMemo(() => () => {
    if (!api) { setState('off'); return }
    setState('loading')
    Promise.all([api.list(campaignId), api.grants(campaignId, 'pending')]).then(([l, g]) => { setBoxes(l.boxes.filter((b) => b.active)); setPending(g.grants); setState('ok') },
      (e) => setState(e instanceof UnavailableError ? 'off' : 'err'))
  }, [api, campaignId])
  useEffect(load, [load])
  useEffect(() => {
    if (!ops || !canSearch || pick) return
    const q = text.trim()
    const h = setTimeout(() => {
      ops.participants(campaignId, { q: q || undefined, sort: 'name', limit: 12, groupId: groupId ?? undefined }).then((p) => setFound(p.rows), (e) => { if (e instanceof UnavailableError) setCanSearch(false); setFound(null) })
    }, q ? 250 : 0)
    return () => clearTimeout(h)
  }, [ops, canSearch, campaignId, groupId, text, pick])

  if (!api || state === 'off') return null
  if (state === 'loading') return <section className="ui-card ui-stack" aria-busy="true"><Skel h={28} w={180} /><Skel h={52} /></section>
  if (state === 'err') return <section className="ui-card"><Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון את הקופסאות" action={<Btn variant="dark" onClick={load}>לנסות שוב</Btn>}>אפשר לנסות שוב בעוד רגע.</Empty></section>
  if (!boxes?.length && !pending.length) return null

  const grant = async () => {
    if (!pick || !boxId) return
    setBusy('grant')
    try {
      const r = await api.grant(campaignId, boxId, pick.profileId)
      toast(r.replayed ? 'הקופסה כבר ניתנה' : `הקופסה ניתנה ל${pick.alias}`)
      setPick(null); setText(''); load()
    } catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy('') }
  }
  const redeem = async (g: BoxGrantRow, s: 'REDEEMED' | 'CANCELLED') => {
    setBusy(g.grantId)
    try { await api.redeem(campaignId, g.grantId, s); toast(s === 'REDEEMED' ? 'סומן: הפרס נמסר' : 'הפרס בוטל והמלאי חזר'); setPending((x) => x.filter((y) => y.grantId !== g.grantId)) }
    catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy('') }
  }

  return (
    <section className="ui-card ui-stack" aria-labelledby="gl-sb-t">
      <h2 id="gl-sb-t" className="ui-card__title"><Gift size={20} aria-hidden="true" /> קופסאות הפתעה {demo && <small className="ui-muted">(הדגמה)</small>}</h2>
      {!!boxes?.length && (
        canSearch && ops ? (
          <div className="gl-sb">
            <label className="ui-field"><span className="ui-field__label">איזו קופסה</span>
              <select className="ui-input ui-select" value={boxId} onChange={(e) => setBoxId(e.target.value)}>
                <option value="">בחרו קופסה</option>
                {boxes.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            </label>
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="gl-sb-q">למי</label>
              {pick ? (
                <p className="gl-sb__pick"><b>{pick.alias}</b> <button type="button" className="ui-link" onClick={() => setPick(null)}>להחליף</button></p>
              ) : (
                <>
                  <input id="gl-sb-q" className="ui-input" placeholder="חיפוש לפי שם" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
                  {found && (found.length ? (
                    <ul className="gl-sb__list" aria-label="משתתפים">{found.map((p) => <li key={p.profileId}><button type="button" className="ui-chip" onClick={() => setPick(p)}>{p.alias} <small className="num">{p.points} נק׳</small></button></li>)}</ul>
                  ) : <small className="ui-field__hint">לא נמצאו משתתפים בקבוצה שלכם.</small>)}
                </>
              )}
            </div>
            <Btn variant="dark" busy={busy === 'grant'} disabled={!pick || !boxId} onClick={grant}><Gift /> לתת את הקופסה</Btn>
            <small className="ui-field__hint">התוכן קבוע מראש בקופסה, בלי הגרלה. הנקודות שבה נרשמות בדרך הרגילה, והפעולה מתועדת.</small>
          </div>
        ) : <p className="ui-muted">מתן קופסה מהצוות דורש את רשימת המשתתפים של השרת, שעוד לא מחוברת כאן. המארגנים יכולים לתת קופסה מהדשבורד.</p>
      )}
      <div>
        <h3 className="ui-h3"><PackageCheck size={18} aria-hidden="true" /> פרסים למסירה</h3>
        {!pending.length ? <p className="ui-muted">אין פרסים שמחכים למסירה.</p> : (
          <ul className="gl-sb__prizes">
            {pending.map((g) => (
              <li key={g.grantId}>
                <span><b>{g.prizeName}</b><small> · {g.alias}</small></span>
                <span className="gl-sb__acts">
                  <Btn size="sm" variant="ghost" disabled={busy === g.grantId} onClick={() => redeem(g, 'CANCELLED')} aria-label={`ביטול הפרס של ${g.alias}`}>ביטול</Btn>
                  <Btn size="sm" variant="dark" busy={busy === g.grantId} onClick={() => redeem(g, 'REDEEMED')} aria-label={`סימון שהפרס נמסר ל${g.alias}`}>נמסר</Btn>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
