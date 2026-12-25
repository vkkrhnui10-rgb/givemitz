/** Daily wheel on a LIVE campaign (server R74). The SERVER picks the slice and pays the points once; the page only turns to it. */
import { count } from '../../lib/count'
import { useEffect, useRef, useState } from 'react'
import { useReportAddon } from '../addons/report'
import type { Campaign } from '../../domain/app'
import { Dices } from 'lucide-react'
import { Btn, Toggle, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import type { ExtrasApi, WheelOwner, WheelSlice, WheelState } from '../../api/extras'
import { WheelSvg } from './Wheel'
import { DEFAULT_SLICES } from './wheelStore'
import { PeekButton } from '../peek/FeaturePeek'
import './wheel.css'

export function WheelLiveCard({ c, x, pid, onNeedProfile }: { c: Campaign; x: ExtrasApi; pid?: string; onNeedProfile?: () => void }) {
  const [st, setSt] = useState<WheelState | null>(null)
  const [turn, setTurn] = useState(0)
  const [res, setRes] = useState<{ label: string; points: number } | null>(null)
  const [err, setErr] = useState('')
  const busy = useRef(false)
  useEffect(() => { if (pid) x.wheelState(c.id, pid).then(setSt, () => setSt(null)) }, [c.id, pid, x])
  if (!pid || !st?.enabled) return null
  const spin = async () => {
    if (busy.current || st.mine) return
    busy.current = true; setErr('')
    try {
      const r = await x.wheelSpin(c.id, pid)
      const n = st.slices.length, a = 360 / n, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      setTurn((t) => t - (t % 360) + 360 * (reduce ? 0 : 6) + (360 - (r.slice * a + a / 2)))
      setTimeout(() => { setRes(r); setSt({ ...st, mine: r }); busy.current = false }, reduce ? 50 : 4200)
    } catch (e) { setErr(errorText(e)); busy.current = false }
  }
  void onNeedProfile
  return (
    <section className="cp__card wh" aria-labelledby="cp-wheel">
      <div className="cp__cardh"><h2 id="cp-wheel">🎡 גלגל המזל היומי</h2></div>
      <WheelSvg slices={st.slices} turn={turn} />
      {res ? <p className="wh__res" role="status">🎉 יצא לך: <b>{res.label}</b>{res.points ? ` (+${res.points} נקודות)` : ''}</p>
        : st.mine ? <p className="wh__res">כבר סובבת היום ({st.mine.label}). מחר עוד סיבוב!</p>
        : <Btn block onClick={spin}>סיבוב אחד להיום</Btn>}
      {err && <p className="wh__res" role="alert">{err}</p>}
      {st.recent.length > 0 && <ul className="wh__last">{st.recent.map((r, i) => <li key={i}><b>{r.name}</b> · {r.label}</li>)}</ul>}
    </section>
  )
}

export function WheelLiveOwner({ c, x }: { c: Campaign; x: ExtrasApi }) {
  const toast = useToast()
  const [st, setSt] = useState<WheelOwner | null>(null)
  const [draft, setDraft] = useState<WheelSlice[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { x.wheelOwner(c.id).then((w) => { setSt(w); setDraft(w.slices.length ? w.slices : DEFAULT_SLICES) }, (e) => setErr(errorText(e))) }, [c.id, x])
  const save = async (enabled: boolean, slices: WheelSlice[]) => { setBusy(true); try { const w = await x.wheelSave(c.id, { enabled, slices }); setSt(w); setDraft(w.slices); toast('נשמר') } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) } }
  // the switch saves only on/off with the slices the server already has; unsaved slice edits stay in the editor
  const toggle = async (enabled: boolean) => { if (!st) return; setBusy(true); try { const w = await x.wheelSave(c.id, { enabled, slices: st.slices.length ? st.slices : DEFAULT_SLICES }); setSt(w); if (!dirty) setDraft(w.slices); toast(enabled ? 'גלגל המזל פעיל' : 'גלגל המזל כבוי') } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) } }
  useReportAddon(st ? { key: 'wheel', on: st.enabled, status: `${st.spunToday} סיבובים היום` } : null)
  const set = (i: number, p: Partial<WheelSlice>) => setDraft((d) => (d ?? []).map((s, k) => (k === i ? { ...s, ...p } : s)))
  const dirty = !!st && !!draft && JSON.stringify(draft) !== JSON.stringify(st.slices)
  return (
    <section aria-labelledby="ft-wheel"><h2 id="ft-wheel" className="ft__h">גלגל מזל</h2>
      <article className={`ui-card ft wh-own${st?.enabled ? ' is-on' : ''}`} style={{ ['--c' as string]: 'var(--coral)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><Dices /></span>{st && draft && !err && <Toggle checked={st.enabled} disabled={busy} label="גלגל המזל פעיל בדף הקמפיין" onChange={toggle} />}</div>
        <h3>סיבוב יומי לכל משתתף</h3>
        <p>כל משתתף מסובב פעם ביום ויכול לזכות בנקודות קטנות או במילה טובה. התוצאה אקראית, לכל משבצת אותו סיכוי, והנקודות נכנסות פעם אחת.</p>
        {err ? <p className="ft__note">{err}</p> : !st || !draft ? <p className="ft__note">טוען…</p> : (
          <>
            <details><summary>עריכת המשבצות ({draft.length})</summary>
              <ul className="wh__edit">{draft.map((s, i) => (
                <li key={i}><input className="ui-input" aria-label={`משבצת ${i + 1}: מה כתוב`} value={s.label} maxLength={14} onChange={(e) => set(i, { label: e.target.value })} />
                  <input className="ui-input num" type="number" min={0} max={100} aria-label={`משבצת ${i + 1}: נקודות`} value={s.points} onChange={(e) => set(i, { points: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) })} /></li>
              ))}</ul>
              <div className="ui-row"><Btn size="sm" disabled={!dirty || busy} onClick={() => save(st.enabled, draft)}>שמירת המשבצות</Btn><Btn size="sm" variant="ghost" onClick={() => setDraft(DEFAULT_SLICES)}>חזרה לברירת המחדל</Btn></div>
            </details>
            <p className="ft__note">היום {st.spunToday === 1 ? 'סובב' : 'סובבו'} <b>{count(st.spunToday, 'משתתף אחד', 'משתתפים')}</b>.</p>
          </>
        )}
        <PeekButton id="wheel" c={c} />
      </article>
    </section>
  )
}
