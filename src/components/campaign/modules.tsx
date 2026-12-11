/**
 * Public / participant UI of the R52–R54 modules. Every piece renders only when the server reported its field
 * (or the campaign is the labelled demo). Nothing here grades, scores or reveals a quiz key.
 */
import { useEffect, useState } from 'react'
import { Camera, CalendarDays, Check, Lightbulb, ShoppingBag, Timer, X, Zap } from 'lucide-react'
import type { Campaign, Task } from '../../domain/app'
import { clockText, flashState, quizChoices, type FlashState } from '../../domain/modules'
import { modulesFor, type ShopView } from '../../api/modules'
import { errorText } from '../../lib/errors'
import { RejectedError, UnavailableError } from '../../api/contracts'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Skel, num, useToast } from '../ui/kit'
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
  if (e instanceof UnavailableError && e.code === 'MODULE_NOT_CONNECTED') return 'האפשרות הזאת עוד לא פתוחה בשרת הזה.'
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
  if (state.kind === 'none') return null
  if (state.kind === 'soon') return <span className="md-flash is-soon"><Zap aria-hidden="true" /> משימת בזק · נפתחת ב-<span className="num">{new Date(state.startsAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</span></span>
  if (state.kind === 'closed') return <span className="md-flash is-closed"><Timer aria-hidden="true" /> משימת הבזק נסגרה</span>
  return (
    <span className={`md-flash${state.left < 5 * 60_000 ? ' is-last' : ''}`} role="timer" aria-label={`משימת בזק: נשארו ${Math.ceil(state.left / 60_000)} דקות`}>
      <Zap aria-hidden="true" /> משימת בזק · <span className="num" aria-hidden="true">{clockText(state.left)}</span>
    </span>
  )
}

export { flashState }

/** Daily challenge card on the public page: today's task, worth x2 once approved (server rule R54). */
export function DailyChallengeCard({ task, demo, endsAt, now, live, onDo, kind }: { task: Task; demo: boolean; endsAt?: string; now: number; live: boolean; onDo: () => void; kind: 'report' | 'quiz' }) {
  const left = endsAt ? Date.parse(endsAt) - now : null
  return (
    <section className="cp__daily md-daily" aria-labelledby="cp-daily">
      <span className="cp__dailyico"><CalendarDays /></span>
      <div>
        <small id="cp-daily">האתגר של היום {demo && <DemoBadge />}</small>
        <b>{task.title}</b>
        <span><span className="md-x2 num">×2</span> היום כל דיווח שווה <span className="num">{num(task.points * 2)}</span> נקודות, אחרי אישור{left !== null && left > 0 ? <> · מתחלף בעוד <span className="num">{clockText(left)}</span></> : null}</span>
      </div>
      <button className="cp__dailybtn" disabled={!live} onClick={onDo}>{kind === 'quiz' ? 'לענות' : 'עשיתי!'}</button>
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
      {c.demo && <p className="md-demo-note"><DemoBadge /> בהדגמה הבדיקה נעשית בדפדפן הזה. בקמפיין אמיתי השרת בודק.</p>}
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

/**
 * Reward shop entry. Shown only when the public snapshot says the shop is on (campaign.reward_shop === true).
 * The catalog is credential-gated: it opens for a participant profile on this device. Buying never lowers ranking.
 */
export function RewardShop({ c, profileId, onNeedProfile }: { c: Campaign; profileId?: string; onNeedProfile: () => void }) {
  const toast = useToast()
  const m = modulesFor(c)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<ShopView | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ShopView['items'][number] | null>(null)
  const [busy, setBusy] = useState(false)
  const canOpen = !!m?.shopView
  useEffect(() => {
    if (!open || !profileId || !m?.shopView) return
    let live = true
    setView(null); setErr(null)
    m.shopView(c.id, profileId).then((v) => live && setView(v), (e) => live && setErr(moduleErrorText(e)))
    return () => { live = false }
  }, [open, profileId, c.id, m])
  const buy = async () => {
    if (!confirm || !profileId || !m?.shopBuy) return
    setBusy(true)
    try {
      const r = await m.shopBuy(c.id, profileId, { id: confirm.id, version: confirm.version })
      toast(r.replayed ? 'ההזמנה כבר נקלטה קודם.' : `הוזמן: ${confirm.name}. המארגנים ימסרו לך אותו.`)
      setConfirm(null)
      setView((v) => (v ? { ...v, wallet: r.wallet } : v))
      if (m.shopView) setView(await m.shopView(c.id, profileId))
    } catch (e) { toast(moduleErrorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <section className="md-shop" aria-labelledby="md-shop-t">
      <span className="md-shop__ico" aria-hidden="true"><ShoppingBag /></span>
      <div>
        <h2 id="md-shop-t">חנות הפרסים פתוחה</h2>
        <p>מממשים נקודות שצברתם בפרסים. הקנייה לא מורידה אתכם בדירוג.</p>
      </div>
      {canOpen
        ? <Btn size="sm" variant="dark" onClick={() => (profileId ? setOpen(true) : onNeedProfile())}>לחנות</Btn>
        : <Badge>בקרוב</Badge>}
      <Modal open={open} onClose={() => setOpen(false)} title="חנות הפרסים" sub="הנקודות שבדירוג לא משתנות. בחנות רואים רק כמה נשאר לממש." width={520}>
        {err ? <Banner tone="warn">{err}</Banner> : !view ? <div className="ui-stack"><Skel h={48} /><Skel h={48} /></div> : (
          <div className="ui-stack">
            <p className="md-shop__wallet">אפשר לממש עכשיו: <b className="num">{num(view.wallet.available)}</b> נקודות</p>
            {!view.enabled || !view.items.length ? <Empty icon={<ShoppingBag />} title="עוד אין פרסים בחנות">המארגנים יוסיפו פרסים בקרוב.</Empty> : (
              <ul className="md-shop__list">
                {view.items.map((i) => (
                  <li key={i.id}>
                    {i.imageUrl && <img src={i.imageUrl} alt="" width={56} height={56} loading="lazy" />}
                    <span><b>{i.name}</b>{i.description && <small>{i.description}</small>}<small>{i.available > 0 ? <>נשארו <span className="num">{i.available}</span></> : 'אזל'}</small></span>
                    <Btn size="sm" disabled={!view.canBuy || i.available < 1 || view.wallet.available < i.points} onClick={() => setConfirm(i)}><span className="num">{num(i.points)}</span> נק׳</Btn>
                  </li>
                ))}
              </ul>
            )}
            {view.orders.length > 0 && <p className="ui-muted md-shop__orders">ההזמנות שלך: {view.orders.map((o) => o.itemName).join(', ')}</p>}
          </div>
        )}
      </Modal>
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title="לממש את הפרס?" sub={confirm ? <>"{confirm.name}" תמורת <b className="num">{num(confirm.points)}</b> נקודות מהחנות. הדירוג שלך לא משתנה.</> : undefined} width={420}
        foot={<><Btn variant="ghost" onClick={() => setConfirm(null)}>ביטול</Btn><Btn busy={busy} onClick={buy}>כן, לממש</Btn></>} />
    </section>
  )
}
