/**
 * Public / participant UI of the R52–R54 modules. Every piece renders only when the server reported its field
 * (or the campaign is the labelled demo). Nothing here grades, scores or reveals a quiz key.
 */
import { count } from '../../lib/count'
import { useEffect, useState } from 'react'
import { Camera, CalendarDays, Check, Lightbulb, Timer, X, Zap } from 'lucide-react'
import type { Campaign, Task } from '../../domain/app'
import { clockText, flashState, quizChoices, type FlashState } from '../../domain/modules'
import { modulesFor } from '../../api/modules'
import { errorText } from '../../lib/errors'
import { clockAt } from '../../lib/localDay'
import { RejectedError, UnavailableError } from '../../api/contracts'
import { Banner, Btn, DemoBadge, Modal, num, useToast } from '../ui/kit'
import './modules.css'

/** A clock that ticks only while something on screen counts down. */
export function useNow(active: boolean, ms = 1000) {
  const [t, setT] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setT(Date.now())
    const i = window.setInterval(() => setT(Date.now()), ms)
    return () => window.clearInterval(i)
  }, [active, ms])
  return t
}

/** Module-specific refusals in plain Hebrew; everything else goes through the app's one error text. */
export function moduleErrorText(e: unknown): string {
  if (e instanceof UnavailableError && e.code === 'MODULE_NOT_CONNECTED') return 'האפשרות הזאת עוד לא פתוחה.'
  if (e instanceof RejectedError) {
    if ((e.code === 'INVALID_QUIZ' || e.code === 'INVALID_FLASH_WINDOW') && e.message && e.message !== e.code) return e.message
    if (e.code === 'INVALID_FLASH_WINDOW') return 'חלון הזמן לא תקין: הסיום צריך להיות בעתיד, אחרי ההתחלה, ועד 7 ימים.'
    if (e.code === 'VERSION_CONFLICT') return 'המשימה השתנתה בינתיים (אולי בחלון אחר). רעננו את הדף ונסו שוב.'
    if (e.code === 'CONFLICT' || e.code === 'QUIZ_LOCKED') return 'כבר ענו על החידון הזה, ולכן אי אפשר לשנות אותו.'
    if (e.code === 'INVALID_INPUT') return 'הפרטים לא תקינים. בדקו ונסו שוב.'
    if (e.code === 'RATE_LIMITED') return 'יותר מדי בקשות ברגע. חכו רגע ונסו שוב.'
    if (e.code === 'FORBIDDEN') return 'אין הרשאה לפעולה הזאת.'
    if (e.code === 'SHOP_NOT_SET_UP') return 'קודם פותחים או סוגרים את החנות פעם אחת, ואז מוסיפים פריטים.'
  }
  return errorText(e)
}

/** Only the TYPE of proof a task needs (owner decision 10.12). Never any proof detail. */
export function ProofBadge({ task }: { task: Task }) {
  if (task.proof !== 'required') return null
  return <span className="md-proof"><Camera aria-hidden="true" /> דורש תמונה</span>
}

/** Flash task chip: opens soon / countdown / closed. Renders nothing for a normal task. */
export function FlashTag({ state }: { state: FlashState }) {
  // the countdown ticks here, so the page around it does not draw again every second
  const now = useNow(state.kind === 'open')
  if (state.kind === 'none') return null
  if (state.kind === 'soon') return <span className="md-flash is-soon"><Zap aria-hidden="true" /> משימת בזק · נפתחת ב-<span className="num">{clockAt(state.startsAt)}</span></span>
  if (state.kind === 'closed') return <span className="md-flash is-closed"><Timer aria-hidden="true" /> משימת הבזק נסגרה</span>
  const left = Math.max(0, state.endsAt - now)
  return (
    <span className={`md-flash${left < 5 * 60_000 ? ' is-last' : ''}`} role="timer" aria-label={`משימת בזק: עוד ${count(Math.ceil(left / 60_000), 'דקה אחת', 'דקות')}`}>
      <Zap aria-hidden="true" /> משימת בזק · <span className="num" aria-hidden="true">{clockText(left)}</span>
    </span>
  )
}

export { flashState }

/** Daily challenge card on the public page: today's task, worth x2 once approved (server rule R54). */
export function DailyChallengeCard({ task, demo, endsAt, live, done, onDo, kind }: { /** done: this person already did it today */ done?: boolean; task: Task; demo: boolean; endsAt?: string; live: boolean; onDo: () => void; kind: 'report' | 'quiz' }) {
  const now = useNow(!!endsAt)
  const left = endsAt ? Date.parse(endsAt) - now : null
  return (
    <section className="cp__daily md-daily" aria-labelledby="cp-daily">
      <span className="cp__dailyico"><CalendarDays /></span>
      <div>
        <small id="cp-daily">האתגר של היום {demo && <DemoBadge />}</small>
        <b>{task.title}</b>
        <span><span className="md-x2 num">×2</span> היום כל דיווח שווה <span className="num">{num(task.points * 2)}</span> נקודות{task.approval === 'manual' ? ', אחרי אישור' : ''}{left !== null && left > 0 ? <> · מתחלף בעוד <span className="num">{clockText(left)}</span></> : null}</span>
      </div>
      <button className="cp__dailybtn" disabled={!live || done} onClick={onDo}>{done ? 'נעשה להיום ✓' : kind === 'quiz' ? 'לענות' : 'עשיתי!'}</button>
    </section>
  )
}

/**
 * Quiz: one answer per participant, graded on the server. The sheet shows the options, sends one answer, and shows
 * only right or wrong for THIS answer. The correct answer is never part of the page.
 */
export function QuizSheet({ c, task, profileId, onClose, onDone }: { c: Campaign; task: Task | null; profileId?: string; onClose: () => void; onDone: (r: { correct: boolean; points: number }) => void }) {
  const toast = useToast()
  const [pick, setPick] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ correct: boolean; points: number } | null>(null)
  useEffect(() => { setPick(null); setResult(null) }, [task?.id])
  const m = modulesFor(c)
  const prior = task && profileId && m ? m.quizAnswered(c.id, profileId, task.id) : null
  const options = task ? quizChoices(task) : []
  const send = async () => {
    if (!task || !profileId || !m || !pick) return
    setBusy(true)
    try {
      const r = await m.answerQuiz(c.id, profileId, task.id, pick)
      setResult({ correct: r.correct, points: r.points })
      onDone({ correct: r.correct, points: r.points })
    } catch (e) {
      toast(e instanceof RejectedError && e.code === 'DAILY_LIMIT_REACHED' ? 'כבר ענית על החידון הזה. אפשר לענות רק פעם אחת.' : moduleErrorText(e), 'err')
    } finally { setBusy(false) }
  }
  const shown = result ?? (prior ? { correct: prior.correct, points: prior.correct ? task?.points ?? 0 : 0 } : null)
  return (
    <Modal open={!!task} onClose={onClose} title={task ? task.title : ''} sub={shown ? undefined : 'תשובה אחת בלבד. גם תשובה לא נכונה סוגרת את החידון.'} width={460}
      foot={shown ? <Btn onClick={onClose}>סגירה</Btn> : <><Btn variant="ghost" onClick={onClose}>ביטול</Btn><Btn busy={busy} disabled={!pick || !m || !options.length} onClick={send}>שליחת התשובה</Btn></>}>
      {c.demo && <p className="md-demo-note"><DemoBadge /> זו הדגמה, והתשובה נבדקת רק כאן אצלכם.</p>}
      {shown ? (
        <div className={`md-quiz__res ${shown.correct ? 'is-ok' : 'is-no'}`} role="status">
          {shown.correct ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
          <b>{shown.correct ? 'תשובה נכונה!' : 'לא הפעם'}</b>
          <span>{shown.correct ? <>נוספו <span className="num">+{num(shown.points)}</span> נקודות</> : 'התשובה לא נכונה, ולכן לא נוספו נקודות.'}</span>
        </div>
      ) : !options.length ? (
        <Banner tone="info">החידון עוד לא מוכן. נסו שוב מאוחר יותר.</Banner>
      ) : (
        <fieldset className="md-quiz">
          <legend className="sr-only">בחרו תשובה</legend>
          {options.map((o) => (
            <label key={o} className={`md-quiz__opt${pick === o ? ' is-on' : ''}`}>
              <input type="radio" name={`quiz-${task!.id}`} value={o} checked={pick === o} onChange={() => setPick(o)} />
              <span>{o}</span>
            </label>
          ))}
        </fieldset>
      )}
    </Modal>
  )
}

/** Quiz badge on a task card. */
export function QuizTag({ answered }: { answered: { correct: boolean } | null }) {
  return <span className={`md-quizt${answered ? (answered.correct ? ' is-ok' : ' is-no') : ''}`}><Lightbulb aria-hidden="true" /> {answered ? (answered.correct ? 'ענית נכון' : 'ענית') : 'חידון · תשובה אחת'}</span>
}

// ws-shop: the participant reward shop moved to src/features/shop/ParticipantShop.tsx (ShopEntry / ShopSheet).
