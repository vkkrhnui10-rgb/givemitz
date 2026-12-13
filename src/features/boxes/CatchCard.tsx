/**
 * R71 daily catch. Participant: a quiet line most of the day; when the server says "live", a big button (or a flying fruit to cut).
 * The server decides who was first: this component only shows the phase it is told and sends one claim per tap.
 * Owner: CatchSettings, the window, the style and the box the winner gets.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Campaign } from '../../domain/app'
import { boxesFor, catchConfigError, type BoxDef, type CatchConfig, type CatchKind, type CatchState } from '../../api/boxes'
import { Btn, DemoBadge, useToast } from '../../components/ui/kit'
import { notifyBoxesChanged } from '../glue/boxEvents'
import { boxErrorText } from './text'
import './catch.css'

const FRUITS = ['🍉', '🍊', '🍎', '🍇', '🍓', '🍍', '🥭']
const fruitOfDay = () => FRUITS[new Date().getDate() % FRUITS.length]
const hh = (n: number) => `${String(n % 24).padStart(2, '0')}:00`

export function CatchCard({ c, profileId }: { c: Campaign; profileId: string }) {
  const api = boxesFor(c)
  const toast = useToast()
  const [st, setSt] = useState<CatchState | null>(null)
  const [busy, setBusy] = useState(false)
  const [cut, setCut] = useState(false)
  const sending = useRef(false)

  const load = useCallback(() => { api?.catchState(c.id, profileId).then(setSt, () => setSt(null)) }, [api, c.id, profileId])
  useEffect(() => { if (!api) return; load() }, [api, load])
  // poll faster only while something may happen; a hidden tab does not poll
  useEffect(() => {
    if (!api || !st || st.phase === 'off' || st.phase === 'missed' || st.phase === 'taken') return
    const t = setInterval(() => { if (!document.hidden) load() }, st.phase === 'live' ? 4000 : st.phase === 'waiting' ? 8000 : 60000)
    return () => clearInterval(t)
  }, [api, st, load])

  if (!api || !st || st.phase === 'off') return null
  const claim = async () => {
    if (sending.current) return
    sending.current = true; setBusy(true); setCut(st.kind === 'fruit')
    try {
      const r = await api.catchClaim(c.id, profileId)
      if (r.won) { toast('תפסת! קופסה חדשה מחכה לך 🎁'); notifyBoxesChanged() }
      else toast('מישהו הקדים אותך הפעם. מחר יש עוד הזדמנות.')
      load()
    } catch (e) { toast(boxErrorText(e), 'err'); setCut(false) } finally { sending.current = false; setBusy(false) }
  }
  const win = `${hh(st.startHour)} עד ${hh(st.endHour)}`
  return (
    <section className={`cg cg--${st.phase}`} aria-label="תפיסה יומית" aria-live="polite">
      {c.demo && <DemoBadge />}
      {st.phase === 'live' ? (
        st.kind === 'fruit' ? (
          <div className="cg__sky">
            <button type="button" className={`cg__fruit${cut ? ' is-cut' : ''}`} onClick={claim} disabled={busy} aria-label="חתכו את הפרי!">
              <span aria-hidden="true">{fruitOfDay()}</span>
            </button>
            <p className="cg__hint">פרי עף! חתכו אותו ראשונים</p>
          </div>
        ) : (
          <div className="cg__live">
            <button type="button" className="cg__btn" onClick={claim} disabled={busy}>🎯 לחצו עכשיו!</button>
            <p className="cg__hint">הראשון שלוחץ זוכה בקופסה</p>
          </div>
        )
      ) : st.phase === 'taken' ? (
        <p className="cg__line">{st.youWon ? '🏆 אתם תפסתם היום! הקופסה אצלכם.' : `🎯 ${st.winner || 'מישהו'} תפס/ה היום. מחר יש עוד הזדמנות.`}</p>
      ) : st.phase === 'missed' ? (
        <p className="cg__line">היום אף אחד לא תפס. מחר יש עוד הזדמנות.</p>
      ) : (
        <p className="cg__line">🎯 תפיסה יומית: היום בין {win} יופיע {st.kind === 'fruit' ? 'פרי עף' : 'כפתור'}. הראשון שתופס זוכה. הישארו בסביבה!</p>
      )}
    </section>
  )
}

export function CatchSettings({ c, onClose }: { c: Campaign; onClose: () => void }) {
  const api = boxesFor(c)
  const toast = useToast()
  const [cfg, setCfg] = useState<CatchConfig | null>(null)
  const [boxes, setBoxes] = useState<BoxDef[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!api) return
    let live = true
    Promise.all([api.catchGet(c.id), api.list(c.id)]).then(([g, l]) => { if (live) { setCfg(g); setBoxes(l.boxes.filter((b) => b.active)) } }, (e) => { toast(boxErrorText(e), 'err'); onClose() })
    return () => { live = false }
  }, [api, c.id, onClose, toast])
  if (!api) return null
  const set = (p: Partial<CatchConfig>) => setCfg((x) => (x ? { ...x, ...p } : x))
  const err = cfg ? catchConfigError(cfg) : null
  const save = async () => {
    if (!cfg || err) return
    setBusy(true)
    try { setCfg(await api.catchSave(c.id, cfg)); toast('נשמר'); onClose() } catch (e) { toast(boxErrorText(e), 'err') } finally { setBusy(false) }
  }
  const hours = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  return (
    <div className="cg-modal" role="dialog" aria-modal="true" aria-label="תפיסה יומית">
      <div className="cg-modal__box">
        <h3>🎯 תפיסה יומית</h3>
        {!cfg ? <p role="status">טוענים…</p> : (
          <>
            <p className="cg-modal__lead">פעם ביום מופיע כפתור (או פרי עף) בשעה אקראית בטווח שתבחרו. הראשון שתופס זוכה בקופסה שתבחרו.</p>
            <label className="cg-modal__row"><input type="checkbox" checked={cfg.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> פעיל</label>
            <fieldset className="cg-modal__row"><legend>סגנון</legend>
              {(['button', 'fruit'] as CatchKind[]).map((k) => (
                <label key={k}><input type="radio" name="cg-kind" checked={cfg.kind === k} onChange={() => set({ kind: k })} /> {k === 'button' ? 'כפתור' : 'פרי עף שחותכים'}</label>
              ))}
            </fieldset>
            <div className="cg-modal__row">
              <label>מהשעה <select value={cfg.startHour} onChange={(e) => set({ startHour: Number(e.target.value) })}>{hours(0, 23).map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select></label>
              <label>עד השעה <select value={cfg.endHour} onChange={(e) => set({ endHour: Number(e.target.value) })}>{hours(1, 24).map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select></label>
            </div>
            <label className="cg-modal__row">הזוכה מקבל
              <select value={cfg.boxId ?? ''} onChange={(e) => set({ boxId: e.target.value || null })}>
                <option value="">בחרו קופסה…</option>
                {boxes.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            </label>
            {!boxes.length && <p className="cg-modal__note">אין עדיין קופסה פעילה. צרו אחת ב"ניהול הקופסאות" (אפשר להגדיר בה נקודות, כרטיס הגרלה או פרס).</p>}
            {cfg.todayWinner && <p className="cg-modal__note">הזוכה היום: {cfg.todayWinner}</p>}
            {err && <p className="cg-modal__err" role="alert">{err}</p>}
            <div className="cg-modal__actions">
              <Btn onClick={save} busy={busy} disabled={!!err}>שמירה</Btn>
              <Btn variant="ghost" onClick={onClose}>סגירה</Btn>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
