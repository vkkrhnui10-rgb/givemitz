/**
 * R71 daily catch. Participant: a quiet line most of the day; when the server says "live", a big button (or a flying fruit to cut).
 * The server decides who was first: this component only shows the phase it is told and sends one claim per tap.
 * Owner: CatchSettings, the window, the style and the box the winner gets.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Campaign } from '../../domain/app'
import { boxesFor, catchConfigError, type BoxDef, type CatchConfig, type CatchKind, type CatchState } from '../../api/boxes'
import { Btn, DemoBadge, Modal, Seg, Skel, Toggle, useToast } from '../../components/ui/kit'
import { notifyBoxesChanged } from '../glue/boxEvents'
import { boxErrorText } from './text'
import { FruitCut } from './FruitCut'
import { thriftyPoll } from '../../lib/thriftyPoll'
import './catch.css'

const FRUITS = ['🍉', '🍊', '🍎', '🍇', '🍓', '🍍', '🥭']
const fruitOfDay = () => FRUITS[new Date().getDate() % FRUITS.length]
const hh = (n: number) => `${String(n % 24).padStart(2, '0')}:00`

/** 0 = nothing more today */
export const nextCatchRead = (s: CatchState | undefined): number => (!s ? 60_000 : s.phase === 'live' ? 5000 : s.phase === 'waiting' ? 30_000 : s.phase === 'off' || s.phase === 'missed' || s.phase === 'taken' ? 0 : 5 * 60_000)

export function CatchCard({ c, profileId }: { c: Campaign; profileId: string }) {
  const api = boxesFor(c)
  const toast = useToast()
  const [st, setSt] = useState<CatchState | null>(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  const load = useCallback(() => { api?.catchState(c.id, profileId).then(setSt, () => setSt(null)) }, [api, c.id, profileId])
  // often only while the catch is on; a hidden or abandoned page does not ask at all (lib/thriftyPoll)
  useEffect(() => (api ? thriftyPoll(() => api.catchState(c.id, profileId), setSt, nextCatchRead, 20_000) : undefined), [api, c.id, profileId])

  if (!api || !st || st.phase === 'off') return null
  const claim = async () => {
    if (sending.current) return
    sending.current = true; setBusy(true)
    try {
      const r = await api.catchClaim(c.id, profileId)
      if (r.won) { toast('תפסת! קופסה חדשה מחכה לך 🎁'); notifyBoxesChanged() }
      else toast('מישהו הקדים אותך הפעם. מחר יש עוד הזדמנות.')
      load()
    } catch (e) { toast(boxErrorText(e), 'err') } finally { sending.current = false; setBusy(false) }
  }
  const win = `${hh(st.startHour)} עד ${hh(st.endHour)}`
  return (
    <section className={`cg cg--${st.phase}`} aria-label="תפיסה יומית" aria-live="polite">
      {c.demo && <DemoBadge />}
      {st.phase === 'live' ? (
        st.kind === 'fruit' ? (
          <FruitCut emoji={fruitOfDay()} onCut={claim} disabled={busy} />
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
    <Modal open onClose={onClose} title="תפיסה יומית" sub="פעם ביום מופיע כפתור (או פרי עף) בשעה אקראית בטווח שתבחרו. הראשון שתופס זוכה בקופסה שתבחרו." width={480}
      foot={cfg ? <><Btn variant="ghost" onClick={onClose}>סגירה</Btn><Btn variant="dark" onClick={save} busy={busy} disabled={!!err}>שמירה</Btn></> : undefined}>
      {!cfg ? <Skel h={160} /> : (
        <div className="ui-stack">
          <div className="ft__row"><Toggle checked={cfg.enabled} label="תפיסה יומית פעילה" onChange={(v) => set({ enabled: v })} /><span>{cfg.enabled ? 'פעילה בקמפיין' : 'כבויה'}</span></div>
          <Seg<CatchKind> label="סגנון" value={cfg.kind} onChange={(k) => set({ kind: k })} items={[{ id: 'button', label: 'כפתור' }, { id: 'fruit', label: 'פרי עף שחותכים' }]} />
          <div className="ui-grid-2">
            <label className="ui-field"><span className="ui-field__label">מהשעה</span><select className="ui-input ui-select" value={cfg.startHour} onChange={(e) => set({ startHour: Number(e.target.value) })}>{hours(0, 23).map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select></label>
            <label className="ui-field"><span className="ui-field__label">עד השעה</span><select className="ui-input ui-select" value={cfg.endHour} onChange={(e) => set({ endHour: Number(e.target.value) })}>{hours(1, 24).map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select></label>
          </div>
          <label className="ui-field"><span className="ui-field__label">הזוכה מקבל</span>
            <select className="ui-input ui-select" value={cfg.boxId ?? ''} onChange={(e) => set({ boxId: e.target.value || null })}>
              <option value="">בחרו קופסה…</option>
              {boxes.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
          </label>
          {!boxes.length && <p className="ui-field__hint">אין עדיין קופסה פעילה. צרו אחת ב"ניהול הקופסאות" (אפשר להגדיר בה נקודות, כרטיס הגרלה או פרס).</p>}
          {cfg.todayWinner && <p className="ui-field__hint">הזוכה היום: {cfg.todayWinner}</p>}
          {err && <p className="ui-field__err" role="alert">{err}</p>}
        </div>
      )}
    </Modal>
  )
}
