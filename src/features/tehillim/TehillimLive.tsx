/**
 * Tehillim on a LIVE campaign (server R73 through campaign-api). Same look as the demo card. The server hands out a free
 * chapter (never the same one to two people), counts each read once and closes a whole book exactly once.
 */
import { useCallback, useEffect, useState } from 'react'
import { useReportAddon } from '../addons/report'
import type { Campaign } from '../../domain/app'
import { BookOpen } from 'lucide-react'
import { Btn, Toggle, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import type { ExtrasApi, TehillimMine, TehillimMode, TehillimOwner } from '../../api/extras'
import { gem } from './store'
import { ChapterText } from './ChapterText'
import { PeekButton } from '../peek/FeaturePeek'
import './tehillim.css'

const Stats = ({ s }: { s: { read: number; reading: number; free: number; booksDone: number; round: number } }) => (
  <>
    <div className="th__stat" aria-label={`ספר נוכחי: ${s.round}`}>
      <div className="th__s th__s--done"><b>{s.read}</b> {s.read === 1 ? 'פרק נקרא' : 'פרקים נקראו'}</div>
      <div className="th__s th__s--now"><b>{s.reading}</b> {s.reading === 1 ? 'פרק בקריאה' : 'פרקים בקריאה'}</div>
      <div className="th__s th__s--free"><b>{s.free}</b> {s.free === 1 ? 'פרק פנוי' : 'פרקים פנויים'}</div>
    </div>
    <div className="th__meta"><span>ספרים שהושלמו: <b>{s.booksDone}</b></span><span>ספר נוכחי: <b>{s.round}</b></span></div>
    <div className="th__bar" role="progressbar" aria-valuemin={0} aria-valuemax={150} aria-valuenow={s.read} aria-label="התקדמות בספר"><i style={{ width: `${(s.read / 150) * 100}%` }} /></div>
  </>
)

/** participant card (campaign page) */
export function TehillimLiveCard({ c, x, pid, onNeedProfile }: { c: Campaign; x: ExtrasApi; pid?: string; onNeedProfile?: () => void }) {
  const [st, setSt] = useState<TehillimMine | null>(null)
  const [pub, setPub] = useState<{ enabled: boolean } & Partial<TehillimMine> | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [pick, setPick] = useState<number[] | null>(null)
  const load = useCallback(async () => {
    try {
      if (pid) { const m = await x.tehillimMine(c.id, pid); setSt('round' in m ? m : null); setPub(m) }
      else setPub(await x.tehillimPublic(c.id))
    } catch { setPub(null) }
  }, [c.id, pid, x])
  useEffect(() => { void load() }, [load])
  if (!pub?.enabled) return null
  const s = (st ?? pub) as TehillimMine
  const act = async (f: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg('')
    try { await f(); if (ok) setMsg(ok) } catch (e) { setMsg(errorText(e)) } finally { setBusy(false); void load() }
  }
  const canSite = s.mode !== 'book', canBook = s.mode !== 'site'
  return (
    <section className="cp__card th" aria-labelledby="cp-th">
      <div className="cp__cardh"><h2 id="cp-th">📖 מבצע תהילים</h2></div>
      <p>משלימים ביחד ספר תהילים שלם. כל פעם מקבלים פרק אחר, כדי שלא יקראו אותו פרק פעמיים.{c.goal && c.tasks.some((t) => t.kind === 'tehillim') ? ' הספר הזה נספר לבד. כדי שהפרק ייכנס גם ליעד ולנקודות, מדווחים עליו במשימות.' : ''}</p>
      <Stats s={s} />
      {!pid ? <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" onClick={onNeedProfile}>נכנסים עם השם ומקבלים פרק</button></div> : (
        <>
          {canSite && !st?.mine && <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" disabled={busy} onClick={() => act(async () => { const r = await x.tehillimClaim(c.id, pid); if (r.state === 'all_taken') setMsg('כל הפרקים בספר הזה כבר נקראו או בקריאה. עוד מעט ייפתח ספר חדש.') })}>📖 קבל פרק לקריאה באתר</button></div>}
          {canSite && st?.mine && (
            <>
              <h3>תהילים פרק {gem(st.mine)}</h3>
              <ChapterText n={st.mine} />
              <div className="th__acts">
                <button type="button" className="ui-btn ui-btn--primary" disabled={busy} onClick={() => act(async () => { const r = await x.tehillimDone(c.id, pid, st.mine!); setMsg(r.bookCompleted ? 'מזל טוב! סיימנו עוד ספר תהילים שלם!' : r.counted ? `תודה! פרק ${gem(st.mine!)} נקרא.` : 'הפרק כבר נספר.') })}>קראתי ✓</button>
                <button type="button" className="ui-btn ui-btn--ghost" disabled={busy} onClick={() => act(async () => { await x.tehillimRelease(c.id, pid, st.mine!); const r = await x.tehillimClaim(c.id, pid); if (r.state === 'all_taken') setMsg('אין כרגע פרק פנוי אחר.') })}>פרק אחר</button>
              </div>
            </>
          )}
          {canBook && st && (
            <details className="th__book-form" open={!!pick} onToggle={(e) => setPick((e.target as HTMLDetailsElement).open ? pick ?? [] : null)}>
              <summary>קראתי מתוך ספר תהילים (בלי טלפון)</summary>
              <p className="th__muted">קראתם בספר? סמנו אילו פרקים, והמנהל יאשר.{st.myPending > 0 ? ` כבר מחכים לאישור: ${st.myPending} פרקים שלך.` : ''}</p>
              <div className="th__chips" role="group" aria-label="פרקים פנויים">
                {st.freeChapters.map((n) => { const on = !!pick?.includes(n); return <button type="button" key={n} aria-pressed={on} className={`th__chip${on ? ' is-on' : ''}`} onClick={() => setPick((p) => ((p ?? []).includes(n) ? (p ?? []).filter((v) => v !== n) : [...(p ?? []), n]))}>{gem(n)}</button> })}
              </div>
              <div className="th__acts"><button type="button" className="ui-btn ui-btn--primary" disabled={busy || !pick?.length} onClick={() => act(async () => { await x.tehillimBook(c.id, pid, pick!); setPick(null) }, 'נשלח לאישור. הפרקים ייספרו אחרי שהמנהל יאשר.')}>שליחה לאישור ({pick?.length ?? 0})</button></div>
            </details>
          )}
        </>
      )}
      {msg && <div className="th__done" role="status">{msg}</div>}
    </section>
  )
}

/** owner card (add-ons page) */
export function TehillimLiveOwner({ c, x }: { c: Campaign; x: ExtrasApi }) {
  const toast = useToast()
  const [st, setSt] = useState<TehillimOwner | { configured: false } | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { x.tehillimOwner(c.id).then(setSt, (e) => setErr(errorText(e))) }, [c.id, x])
  const on = !!st && st.configured && st.enabled, mode: TehillimMode = st && st.configured ? st.mode : 'both'
  const waiting = st && st.configured ? st.pending.length : 0
  useReportAddon(st ? { key: 'tehillim', on, status: waiting ? (waiting === 1 ? 'בקשה אחת מחכה לאישור' : `${waiting} בקשות מחכות לאישור`) : st.configured ? `${st.read === 1 ? 'פרק אחד נקרא' : `${st.read} פרקים נקראו`} בסבב הזה` : undefined, todo: waiting } : null)
  const save = async (v: { enabled: boolean; mode: TehillimMode }) => { setBusy(true); try { setSt(await x.tehillimSave(c.id, v)); toast(v.enabled ? 'מבצע התהילים פעיל' : 'מבצע התהילים כבוי') } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) } }
  const decide = async (id: string, approve: boolean) => { setBusy(true); try { setSt(await x.tehillimDecide(c.id, id, approve)); toast(approve ? 'אושר ונספר' : 'נדחה. הפרקים חזרו להיות פנויים') } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) } }
  return (
    <section aria-labelledby="ft-th"><h2 id="ft-th" className="ft__h">מבצע תהילים</h2>
      <article className={`ui-card ft th${on ? ' is-on' : ''}`} style={{ ['--c' as string]: 'var(--sky)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><BookOpen /></span>{st && !err && <Toggle checked={on} disabled={busy} label="מבצע תהילים פעיל" onChange={(v) => save({ enabled: v, mode })} />}</div>
        <h3>פרק תהילים עם כפתור "קראתי"</h3>
        <p>כל משתתף מקבל פרק פנוי, קורא אותו באתר ולוחץ "קראתי". המערכת סופרת ספר שלם, ומתחילה ספר חדש לבד.</p>
        {err ? <p className="ft__note">{err}</p> : !st ? <p className="ft__note">טוען…</p> : (
          <>
            <label className="ui-field"><span className="ui-field__label">איך קוראים</span><select className="ui-input ui-select" value={mode} disabled={busy} onChange={(e) => save({ enabled: on, mode: e.target.value as TehillimMode })}><option value="both">באתר או בספר (מומלץ)</option><option value="site">רק באתר</option><option value="book">רק בספר, עם אישור שלי</option></select></label>
            {st.configured && (
              <>
                {st.pending.length > 0 && (
                  <div><h4>ממתינים לאישור ({st.pending.length})</h4>
                    <ul className="th__ap">{st.pending.map((p) => <li key={p.id}><b>{p.name}</b> · פרקים {p.chapters.map(gem).join(', ')}
                      <Btn variant="primary" size="sm" disabled={busy} onClick={() => decide(p.id, true)}>אישור</Btn>
                      <Btn variant="ghost" size="sm" disabled={busy} onClick={() => decide(p.id, false)}>דחייה</Btn></li>)}</ul></div>
                )}
                <div className="th__meta"><span>ספרים שהושלמו: <b>{st.booksDone}</b></span><span>בספר הנוכחי: <b>{st.read}/150</b></span><span>בקריאה עכשיו: <b>{st.reading}</b></span></div>
              </>
            )}
          </>
        )}
        <div className="th__acts"><PeekButton id="tehillim" c={c} /></div>
      </article>
    </section>
  )
}
