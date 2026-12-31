/**
 * #/host/<campaignId>/<runId>: the host's control room for one live run. One big button that says what happens next, on a
 * computer and on a phone; the pace is the host's choice (smart, automatic, manual; pace.ts). Everything rare sits in a menu.
 * Every action carries the version the host saw, so a double tap or a second host never moves the game twice.
 */
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Ban, Copy, Flag, Gauge, HelpCircle, Lock, LockOpen, Mic, MicOff, Monitor, PanelsTopLeft, Pause, Play, QrCode, RotateCcw, Share2, Smartphone, UserX, Users, Volume2, VolumeX, X } from 'lucide-react'
import { api } from '../../api'
import { quizFor, type QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { ForbiddenError, RateLimitedError, RejectedError, UnavailableError } from '../../api/contracts'
import { go, link } from '../../lib/router'
import { useWakeLock } from '../../lib/useWakeLock'
import { Btn, Modal, copyText, useToast, waHref } from '../../components/ui/kit'
import { FX, STATE_LABEL, type Fx, type HostAction, type HostView, type PublicView } from './engine'
import { Avatar } from './avatars'
import { Qr, useRemaining } from './ui'
import { startSync, untilItWorks } from './sync'
import { useServerClock } from './clock'
import { sound } from './sound'
import { HostVoice, useHostVoice } from './HostVoice'
import { QuizReport } from './QuizReport'
import { isRetryable, quizErr } from './text'
import { ReactionMeter } from './Reactions'
import { DOUBLE_TAP_MS, PACES, autoStep, mayQueue, mayRush, nextLabel, readPace, savePace, stepKey, type Pace } from './pace'
import { Ask, Menu, type Asked } from './parts'
import { readPractice, startPractice } from './practice'
import './host.css'

const Projected = lazy(() => import('./ScreenPage').then((m) => ({ default: m.ScreenPage })))
const ONE = 'givemitz:quiz:one-screen'
/** Where this host plays: from afar (everyone at home, hearing the host) or at an event with a big screen. Kept on this device. */
type Where = 'far' | 'event'
const WHERE = 'givemitz:quiz:where'
const readWhere = (): Where => { try { return localStorage.getItem(WHERE) === 'event' ? 'event' : 'far' } catch { return 'far' } }
const WHERES: { id: Where; label: string; text: string; icon: typeof Mic }[] = [
  { id: 'far', label: 'מרחוק', text: 'כל אחד בבית עם הטלפון, ושומעים אתכם.', icon: Smartphone },
  { id: 'event', label: 'באירוע', text: 'כולם יחד, מול מסך גדול.', icon: Monitor },
]
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

/** Is the game already past the moment this step was pressed for? Then another tap or host did it. Everything else (removing somebody, a cancelled question, the voice) is still wanted, wherever the game is now. */
function alreadyDone(a: HostAction, was: HostView, v: HostView): boolean {
  switch (a.t) {
    case 'start': case 'next': case 'close': return v.state !== was.state || v.intro?.shown !== was.intro?.shown || v.question?.index !== was.question?.index
    case 'pause': return v.state === 'PAUSED'
    case 'resume': return v.state !== 'PAUSED'
    case 'end': return was.state !== 'PODIUM' && (v.state === 'PODIUM' || v.state === 'COMPLETED')
    case 'cancel': return v.state === 'CANCELLED'
    default: return false
  }
}
const STEP: HostAction['t'][] = ['start', 'next', 'close']
const code = (e: unknown) => (e as { code?: string }).code

export function HostPage({ campaignId, runId }: { campaignId: string; runId: string }) {
  const [c, setC] = useState<Campaign | null | undefined>(undefined)
  useEffect(() => { let live = true; api.campaigns.get(campaignId).then((x) => live && setC(x), () => live && setC(null)); return () => { live = false } }, [campaignId])
  const qa = quizFor(c)
  if (c === undefined) return <main className="qh qh--wait"><p role="status">טוענים…</p></main>
  if (!c || !qa) return <main className="qh qh--wait"><h1>חדר הבקרה לא זמין</h1><p>אין הרשאה לקמפיין, או שהחידונים החיים עוד לא נפתחו בו.</p><a href="#/campaigns">לקמפיינים שלי</a></main>
  return <Control qa={qa} c={c} runId={runId} />
}

const FX_LABEL: Record<Fx, string> = { drum: 'תיפוף', clap: 'מחיאות כפיים', win: 'חגיגה', wow: 'וואו!' }
const FX_ICON: Record<Fx, string> = { drum: '🥁', clap: '👏', win: '🎉', wow: '😮' }
type Side = 'people' | 'voice'

function Control({ qa, c, runId }: { qa: QuizApi; c: Campaign; runId: string }) {
  const toast = useToast()
  /** a practice in this browser: it goes back to the campaign it was opened from */
  const local = useMemo(() => readPractice(runId), [runId])
  const back = local?.from === 'home' ? '#/' : link.dashboard(local?.from ?? c.id, 'quiz')
  const [v, setV] = useState<HostView | null>(null)
  const [liveRx, setLiveRx] = useState<NonNullable<PublicView['reactions']>>([])
  const [rxLive, setRxLive] = useState(false)
  const { offset, sample, now } = useServerClock()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [pace, setPace] = useState<Pace>(readPace)
  const [where, setWhere] = useState<Where>(readWhere)
  const [side, setSide] = useState<Side>(() => (readWhere() === 'far' ? 'voice' : 'people'))
  const playWhere = (w: Where) => { try { localStorage.setItem(WHERE, w) } catch { /* private window */ } setWhere(w); setSide(w === 'far' ? 'voice' : 'people') }
  const [sheet, setSheet] = useState<'' | 'join' | 'help' | 'report'>('')
  const [ask, setAsk] = useState<Asked | null>(null)
  const [hear, setHear] = useState(false)
  /** in the game the people and the microphone wait in a drawer, so the stage keeps the whole screen */
  const [drawer, setDrawer] = useState(false)
  const [down, setDown] = useState(false)
  const [pops, setPops] = useState<{ id: number; k: Fx }[]>([])
  /** one-screen mode: the big screen itself, with the next button in it, for a computer that is mirrored to the projector */
  const [one, setOne] = useState(() => { try { return sessionStorage.getItem(ONE) === runId } catch { return false } })
  const project = (on: boolean) => {
    try { if (on) sessionStorage.setItem(ONE, runId); else sessionStorage.removeItem(ONE) } catch { /* ignore */ }
    if (on) { sound.unlock(); void document.documentElement.requestFullscreen?.().catch(() => {}) }
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    setOne(on)
  }
  const newest = useRef<HostView | null>(null)
  const [skey, setSkey] = useState<string>()
  /** how the answers of a revealed question were split, as it was first told: a later read may come without it */
  const split = useRef<{ q?: number; dist: NonNullable<HostView['reveal']>['dist'] } | null>(null)
  const keepSplit = useCallback((x: PublicView) => { if (x.reveal?.dist.eligible) split.current = { q: x.question?.index, dist: x.reveal.dist } }, [])
  const take = useCallback((got: HostView) => {
    if (newest.current && got.version < newest.current.version) return
    keepSplit(got)
    const x = got.reveal && !got.reveal.dist.eligible && split.current?.q === got.question?.index ? { ...got, reveal: { ...got.reveal, dist: split.current!.dist } } : got
    newest.current = x; setV(x); sample(x.serverNow)
  }, [sample, keepSplit])
  const fetchNow = useCallback(async () => { const r = await qa.host(c.id, runId); take(r.view); return newest.current }, [qa, c.id, runId, take])
  useEffect(() => {
    let h: ReturnType<typeof startSync> | null = null
    const first = untilItWorks(() => qa.host(c.id, runId), (r) => { setSkey(r.screenKey); take(r.view); setErr(''); h = startSync(r.channel, fetchNow, keepSplit, { first: r.view, now,
      // my own steps come back with their answer; only what somebody else did is read
      readAfter: (x) => (newest.current && x.version <= newest.current.version ? null : 300),
      renew: async () => (await qa.host(c.id, runId)).channel, onReact: (x) => setLiveRx((l) => [...l.filter((y) => Date.now() - y.at < 8000), { e: x.e, name: '', avatar: x.avatar, at: x.at }].slice(-30)) }); setRxLive(!!r.channel?.rx) }, (e) => setErr(quizErr(e)), (e) => e instanceof ForbiddenError || e instanceof UnavailableError || (e instanceof RejectedError && !(e instanceof RateLimitedError)))
    // the host also reads the answered count (aggregated, never per answer): every 2 s only while a question is open. Joins: every 4 s.
    let beat = 0
    const t = setInterval(() => {
      beat++
      const s = newest.current?.state, every = s === 'QUESTION_OPEN' ? 1 : s === 'LOBBY' ? 2 : 6
      if (s && !document.hidden && s !== 'COMPLETED' && s !== 'CANCELLED' && beat % every === 0) void fetchNow().catch(() => {})
    }, 2000)
    return () => { first.stop(); h?.stop(); clearInterval(t) }
  }, [qa, c.id, runId, take, fetchNow, now, keepSplit])

  // One press may wait for the step before it, and only where it cannot jump over something nobody saw (pace.ts)
  const queued = useRef(false), lastPress = useRef(0)
  /** what is on its way now. One action at a time; everything that is not a step waits for its turn and is never dropped. */
  const doing = useRef({ line: Promise.resolve() as Promise<unknown>, n: 0, step: false })
  /** The same request id for both tries: an answer that was lost on the way back never does the thing twice. */
  const deliver = async (a: HostAction, expected: number) => {
    const request = crypto.randomUUID()
    try { return await qa.act(c.id, runId, a, expected, request) } catch (e) {
      if (!isRetryable(e)) throw e
      await new Promise((r) => setTimeout(r, 700))
      return qa.act(c.id, runId, a, expected, request)
    }
  }
  const work = async (a: HostAction, was: HostView, onQuestion?: number): Promise<boolean> => {
    setErr('')
    try {
      for (let i = 0; ; i++) {
        const v0 = newest.current!
        if (STEP.includes(a.t) && alreadyDone(a, was, v0)) return true // it moved while this one waited for its turn
        if (a.t === 'void' && onQuestion !== undefined && v0.question?.index !== onQuestion) throw new RejectedError('MOVED_ON', 'החידון כבר בשאלה הבאה, ולכן השאלה הקודמת לא בוטלה.')
        try { take(await deliver(a, v0.version)); return true } catch (e) {
          if (code(e) !== 'VERSION' || i > 2) throw e
          take((await qa.host(c.id, runId)).view)
          if (alreadyDone(a, was, newest.current!)) return true
        }
      }
    } catch (e) {
      void fetchNow().catch(() => {})
      if (a.t === 'close' && code(e) === 'BAD_STATE') return true // the time ran out a moment before the press
      setErr(quizErr(e)); return false
    }
  }
  /** true = it went through. onQuestion: the question the action is about, when the host was asked first. */
  const act = (a: HostAction, onQuestion?: number): Promise<boolean> => {
    const d = doing.current, step = STEP.includes(a.t), was = newest.current
    if (!was || (step && d.step)) return Promise.resolve(false)
    d.n++; if (step) d.step = true
    setBusy(true)
    const p = d.line.then(() => work(a, was, onQuestion)).finally(() => { d.n--; if (step) d.step = false; if (!d.n) setBusy(false) })
    d.line = p
    return p
  }
  const actRef = useRef(act); actRef.current = act

  // which steps this question already went through, so the button can say what is next
  const seen = useRef<{ q: number; s: Set<string> }>({ q: -1, s: new Set() })
  if (v && seen.current.q !== (v.question?.index ?? -1)) seen.current = { q: v.question?.index ?? -1, s: new Set() }
  if (v) seen.current.s.add(v.state)

  // the pace: the next step at the right moment. A step that failed is tried again, so an automatic quiz never gets stuck.
  const auto = v ? autoStep(v, pace) : null
  const [again, setAgain] = useState(0)
  const key = v ? stepKey(v, pace) : ''
  const autoRef = useRef(auto); autoRef.current = auto
  useEffect(() => {
    const step = autoRef.current
    if (!step) return
    const t = setTimeout(() => void actRef.current(step.a).then((ok) => { if (!ok) setTimeout(() => setAgain((n) => n + 1), 1200) }), again ? Math.min(step.ms, 1500) : step.ms)
    return () => clearTimeout(t)
  }, [key, again])
  useEffect(() => setAgain(0), [key])

  const remaining = useRemaining(v?.endsAt ?? null, offset)
  // the clock ran out: ask at once instead of waiting for the next poll
  const over = v?.state === 'QUESTION_OPEN' && v.endsAt !== null && remaining <= 0
  useEffect(() => { if (!over) return; const t = setTimeout(() => void fetchNow().catch(() => {}), 250); return () => clearTimeout(t) }, [over, fetchNow])

  const ended = v?.state === 'COMPLETED' || v?.state === 'CANCELLED'
  useWakeLock(!!v && !ended)
  // the microphone belongs to the room: it stays on in the big screen mode too, and closes with the room
  const voice = useHostVoice(qa, c.id, runId, v, act)
  const primary: HostAction | null = !v || ended ? null : v.state === 'QUESTION_OPEN' ? { t: 'close' } : v.state === 'LOBBY' ? { t: 'start' } : v.state === 'PAUSED' ? { t: 'resume' } : { t: 'next' }
  const blocked = v?.state === 'LOBBY' && v.players === 0
  const press = () => {
    if (!v || !primary || blocked) return
    const t = Date.now(), quick = t - lastPress.current < DOUBLE_TAP_MS
    lastPress.current = t
    if (doing.current.step) { if (mayQueue(v)) queued.current = true; return }
    if (doing.current.n) { queued.current = true; return } // an effect or the like is on its way: the step goes right after it
    if (quick && !mayRush(v)) return
    void act(primary)
  }
  const setPaceTo = (p: Pace) => { setPace(p); savePace(p) }

  const effect = (k: Fx) => {
    if (busy) return
    const id = Date.now()
    setPops((l) => [...l.slice(-5), { id, k }]); setTimeout(() => setPops((l) => l.filter((x) => x.id !== id)), 1100)
    void act({ t: 'fx', k })
  }
  /** the quiz is over only on purpose: with real points it asks first, wherever the press came from */
  const finish = () => { if (v?.practice) press(); else setAsk({ title: 'לסיים ולשמור?', text: 'הנקודות יעברו עכשיו לקמפיין, והחידון ייסגר.', yes: 'לסיים ולשמור', run: () => void act({ t: 'next' }) }) }
  const podiumAt = useRef(0)
  if (v?.state !== 'PODIUM') podiumAt.current = 0; else if (!podiumAt.current) podiumAt.current = Date.now()

  // keyboard: space = the big button, P = pause, M = my microphone and players, 1-4 = sound effects.
  // In the game space belongs to the big button alone, whatever was clicked last (a button that has the focus is pressed with Enter).
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e) => {
    const t = e.target as HTMLElement | null
    if (e.ctrlKey || e.metaKey || e.altKey || sheet || ask || t?.closest('[role=menu], [role=dialog]')) return
    const playing = !!v && !ended && v.state !== 'LOBBY'
    if (e.code === 'Space' && playing) {
      e.preventDefault() // also on the way up: that is when a browser clicks the focused button
      if (e.type === 'keyup') { setDown(false); return }
      if (e.repeat) return
      setDown(true)
      // presses that were meant for the last question must not end the quiz
      if (v.state === 'PODIUM') { if (Date.now() - podiumAt.current > 2500) finish() } else press()
      return
    }
    if (e.type === 'keyup' || e.repeat || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    if (/^Digit[1-4]$/.test(e.code)) { if (playing) effect(FX[Number(e.code.slice(5)) - 1]) }
    else if (e.code === 'KeyP' && playing) void act({ t: v.state === 'PAUSED' ? 'resume' : 'pause' })
    else if (e.code === 'Escape') setDrawer(false)
    else if (e.code === 'Space' && !(t && /^(BUTTON|A|SUMMARY)$/.test(t.tagName))) { e.preventDefault(); press() }
  }
  const primaryRef = useRef(primary); primaryRef.current = primary
  useEffect(() => { const on = (e: KeyboardEvent) => keyRef.current(e); window.addEventListener('keydown', on, true); window.addEventListener('keyup', on, true); return () => { window.removeEventListener('keydown', on, true); window.removeEventListener('keyup', on, true) } }, [])
  useEffect(() => { if (busy || !queued.current) return; queued.current = false; const a = primaryRef.current; if (a && v?.state !== 'PODIUM') void actRef.current(a) }, [busy, v?.state])

  const people = useMemo(() => {
    if (!v) return []
    const st = new Map(v.standings.map((s) => [s.playerId, s]))
    return v.playersList.filter((x) => !x.removed).map((p) => ({ ...p, s: st.get(p.id) })).sort((a, b) => (a.s?.rank ?? 1e9) - (b.s?.rank ?? 1e9))
  }, [v])

  if (!v) return <main className="qh qh--wait"><h1 className="sr-only">חדר הבקרה של החידון</h1><p role="status">{err || 'מתחברים לחדר הבקרה…'}</p>{err && <Btn onClick={() => location.reload()}>לנסות שוב</Btn>}</main>
  const q = v.question
  const joinUrl = link.quizUrl(v.code)
  const invite = `מצטרפים לחידון "${v.title}" עכשיו: ${joinUrl}`
  const share = () => { if (navigator.share) void navigator.share({ title: v.title, text: invite }).catch(() => {}); else void copyText(joinUrl).then((ok) => ok ? toast('הקישור הועתק.') : toast('ההעתקה נחסמה בדפדפן.', 'err')) }
  const canVoid = ['QUESTION_LOCKED', 'LEADERBOARD', 'ANSWER_REVEAL'].includes(v.state) && !v.questions[q?.index ?? 0]?.voided
  const scored = v.standings.some((s) => s.score > 0)
  const inGame = !ended && v.state !== 'LOBBY'
  const replay = async () => {
    try {
      if (local) { go(link.quizHost(c.id, await startPractice(local.from, local.quiz))); return }
      const x = await qa.list(c.id), quizId = x.runs.find((r) => r.runId === runId)?.quizId
      if (!quizId) throw new Error('NOT_FOUND')
      const r = await qa.startRun(c.id, quizId, v.practice)
      go(link.quizHost(c.id, r.runId))
    } catch (e) { toast(quizErr(e), 'err') }
  }

  const goBtn = (
    <button type="button" className={`qh__go${auto ? ' is-auto' : ''}${down ? ' is-down' : ''}${!auto && !blocked && !busy && v.state !== 'QUESTION_OPEN' ? ' is-call' : ''}`} disabled={blocked} aria-busy={busy} style={auto ? { ['--ms' as string]: `${auto.ms}ms` } : undefined} onClick={() => v.state === 'PODIUM' ? finish() : press()}>
      {auto && <i key={key} aria-hidden="true" />}
      <span>{v.state === 'PAUSED' ? <><Play /> ממשיכים</> : blocked ? 'מחכים למצטרפים…' : v.state === 'LOBBY' ? <><Play /> מתחילים ({v.players})</> : nextLabel(v, pace, seen.current.s)}</span>
      {!blocked && <kbd aria-hidden="true">רווח</kbd>}
    </button>
  )
  if (one) return (
    <Suspense fallback={<main className="qh qh--wait"><p role="status">פותחים את המסך…</p></main>}>
      <Projected code={v.code} k={skey} tools={
        <div className="qh1" role="group" aria-label="ניהול החידון">
          {err && <span className="qh1__err" role="alert">{err}</span>}
          {inGame && v.state !== 'PAUSED' && v.state !== 'PODIUM' && <button type="button" className="qh1__ic" disabled={busy} aria-label="השהיה" title="השהיה (P)" onClick={() => void act({ t: 'pause' })}><Pause /></button>}
          {ended ? <button type="button" className="qh__go" onClick={() => project(false)}>לתוצאות</button> : goBtn}
          {!ended && <button type="button" className="qh1__ic" aria-label="לחדר הבקרה" title="לחדר הבקרה" onClick={() => project(false)}><PanelsTopLeft /></button>}
        </div>
      } />
      <Ask q={ask} onClose={() => setAsk(null)} />
    </Suspense>
  )

  return (
    <main className={`qh is-${v.state.toLowerCase()}${ended ? ' is-over' : ''}${inGame ? ' is-game' : ''}`} dir="rtl">
      <header className="qh__head">
        <a className="qh__back" href={back} aria-label={local?.from === 'home' ? 'חזרה לדף הבית' : 'חזרה לחידונים'}><X /></a>
        <div className="qh__title"><h1>{v.title}</h1><small>{local ? 'משחק ניסיון עם משתתפים מדומים' : [qa.mode === 'demo' && 'הדגמה', v.practice && 'ניסיון, בלי נקודות לקמפיין'].filter(Boolean).join(' · ') || c.name}</small></div>
        {!ended && <button type="button" className="qh__codebtn" onClick={() => setSheet('join')} aria-label={`הצטרפות: קוד ${v.code}, הצגת ברקוד`}><QrCode /><b className="num">{v.code}</b>{v.locked && <Lock aria-label="החדר נעול" />}</button>}
        {inGame && <>
          <button type="button" className="qh__tool" aria-pressed={hear} title={where === 'far' ? 'עם אוזניות, כדי שהמוזיקה לא תיכנס למיקרופון' : undefined} onClick={() => setHear(!hear)}>{hear ? <Volume2 /> : <VolumeX />}<span>{hear ? 'להשתיק אצלי' : 'לשמוע את המוזיקה'}</span></button>
          <button type="button" className="qh__tool" aria-expanded={drawer && side === 'people'} aria-controls="qh-side" onClick={() => { setDrawer(!(drawer && side === 'people')); setSide('people') }}><Users /><span>משתתפים</span><b className="num">{v.players}</b></button>
          <button type="button" className={`qh__tool${v.media.live && v.media.micOn && voice.state !== 'lost' ? ' is-live' : ''}`} aria-expanded={drawer && side === 'voice'} aria-controls="qh-side" onClick={() => { setDrawer(!(drawer && side === 'voice')); setSide('voice') }}>{(v.media.live && !v.media.micOn) || voice.state === 'lost' ? <MicOff /> : <Mic />}<span>{voice.state === 'lost' ? 'הקול נקטע' : v.media.live ? (v.media.micOn ? 'משדרים' : 'מושתק') : 'הקול שלי'}</span></button>
        </>}
        <a className="qh__tv" aria-label="מסך גדול (נפתח בחלון חדש)" href={link.quizScreen(v.code, skey)} target="_blank" rel="noopener"><Monitor /><span>מסך גדול</span></a>
        <Menu label="עוד פעולות" items={[
          !ended && { label: v.locked ? 'פתיחת החדר למצטרפים' : 'נעילת החדר', note: v.locked ? undefined : 'בלי מצטרפים חדשים', icon: v.locked ? <LockOpen /> : <Lock />, run: () => void act({ t: 'lock', locked: !v.locked }) },
          canVoid && { label: 'ביטול השאלה הזאת', note: 'הניקוד שלה נמחק לכולם', icon: <Ban />, run: () => setAsk({ title: 'לבטל את השאלה?', text: 'הניקוד שלה יימחק לכולם, והדירוג יחושב מחדש.', yes: 'ביטול השאלה', danger: true, run: () => void act({ t: 'void' }, q?.index) }) },
          inGame && v.state !== 'PODIUM' && { label: 'לדלג לפודיום', icon: <Flag />, run: () => setAsk({ title: 'לעבור עכשיו לפודיום?', text: 'השאלות שנשארו לא יוצגו.', yes: 'לפודיום', run: () => void act({ t: 'end' }) }) },
          ...(inGame ? PACES.map((x) => ({ label: `קצב ${x.label}${x.id === pace ? ' ✓' : ''}`, note: x.text, icon: <Gauge />, run: () => setPaceTo(x.id) })) : []),
          { label: 'חיבור למקרן וקיצורי מקלדת', icon: <HelpCircle />, run: () => setSheet('help') },
          !ended && { label: 'ביטול החידון', note: 'בלי נקודות לקמפיין', icon: <X />, danger: true, run: () => setAsk({ title: 'לבטל את החידון?', text: 'המשחק ייסגר לכולם, ולא יעברו נקודות לקמפיין.', yes: 'ביטול החידון', danger: true, run: () => void act({ t: 'cancel' }) }) },
        ]} />
      </header>
      {v.questions.length > 0 && inGame && <ol className="qh__track" aria-label={`התקדמות: שאלה ${(q?.index ?? 0) + 1} מתוך ${v.questions.length}`}>{v.questions.map((x, n) => <li key={n} title={x.text} className={`${x.voided ? 'is-void ' : ''}${q && n < q.index || v.state === 'PODIUM' ? 'is-done' : q?.index === n ? 'is-now' : ''}`} />)}</ol>}
      {err && <p className="qh__err" role="alert">{err}</p>}

      <div className="qh__grid">
        <section className={`qh__stage${inGame ? ' is-show' : ''}`} aria-label="עכשיו במשחק">
          {ended ? (
            <div className="qh__end">
              <h2>{v.state === 'CANCELLED' ? 'החידון בוטל' : '🎉 החידון הסתיים'}</h2>
              {v.state === 'COMPLETED' && <><p>{v.practice ? 'זה היה ניסיון, ולכן הדירוג של הקמפיין לא השתנה.' : qa.mode === 'demo' ? 'בהדגמה הנקודות לא עוברות לקמפיין.' : 'הנקודות נשמרו בקמפיין.'}</p><ol>{v.standings.slice(0, 3).map((s) => <li key={s.playerId}><span>{['🥇', '🥈', '🥉'][s.rank - 1] ?? s.rank}</span><Avatar a={s.avatar} size={44} /><b>{s.name}</b><span className="num">{s.score.toLocaleString('he-IL')}</span></li>)}</ol></>}
              <div className="qh__btns">{v.state === 'COMPLETED' && <Btn onClick={() => setSheet('report')}>לדוח המלא</Btn>}<Btn variant="ghost" onClick={() => void replay()}><RotateCcw /> עוד סיבוב</Btn><Btn variant="ghost" href={back}>{local?.from === 'home' ? 'לדף הבית' : 'לחידונים שלי'}</Btn></div>
            </div>
          ) : v.state === 'LOBBY' ? (
            <div className="qh__lobby">
              {!local && <Qr text={joinUrl} size={190} />}
              <div className="qh__joinbox">
                {local && <p className="qh__muted">בניסיון השחקנים מדומים, ורק הדפדפן הזה רואה את החדר. טלפונים לא יכולים להיכנס, ולכן אין כאן קישור לשליחה. הקוד פועל רק בחלון נוסף בדפדפן הזה.</p>}
                {!local && <small>נכנסים ל-{joinUrl.replace(/^https?:\/\//, '').replace(/\/?#.*/, '')} עם הקוד</small>}
                <b className="qh__code num" dir="ltr">{spaced(v.code)}</b>
                {!local && <div className="qh__btns"><Btn variant="wa" size="sm" href={waHref(invite)}>וואטסאפ</Btn><Btn variant="ghost" size="sm" onClick={() => void copyText(joinUrl).then((ok) => ok ? toast('הקישור הועתק.') : toast('ההעתקה נחסמה בדפדפן.', 'err'))}><Copy /> העתקת קישור</Btn></div>}
              </div>
              <fieldset className="qh__where"><legend>איך משחקים?</legend>{WHERES.map((x) => <label key={x.id} className={where === x.id ? 'is-on' : ''}><input type="radio" name="qh-where" checked={where === x.id} onChange={() => playWhere(x.id)} /><x.icon aria-hidden="true" /><span><b>{x.label}</b><small>{x.text}</small></span></label>)}</fieldset>
              {where === 'far' ? <p className="qh__far"><Mic aria-hidden="true" /><span>שולחים את הקישור לקבוצה, ובודקים את המיקרופון לפני שמתחילים.</span><Btn size="sm" variant="ghost" onClick={() => { setSide('voice'); setTimeout(() => document.getElementById('qh-p-voice')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30) }}>למיקרופון</Btn></p> : <div className="qh__how" role="group" aria-label="איך מקרינים?">
                <b>איך מקרינים?</b>
                <button type="button" onClick={() => project(true)}><Monitor aria-hidden="true" /><span><b>מסך אחד</b><small>המקרן מראה את המחשב שלכם. מפעילים מתוך המסך עצמו.</small></span></button>
                <a href={link.quizScreen(v.code, skey)} target="_blank" rel="noopener"><PanelsTopLeft aria-hidden="true" /><span><b>שני מסכים</b><small>המסך הגדול בחלון נפרד, וחדר הבקרה נשאר אצלכם.</small></span></a>
              </div>}
              <fieldset className="qh__pace"><legend>מי מנהל את הקצב?</legend>{PACES.map((x) => <label key={x.id} className={pace === x.id ? 'is-on' : ''}><input type="radio" name="qh-pace" checked={pace === x.id} onChange={() => setPaceTo(x.id)} /><b>{x.label}</b><small>{x.text}</small></label>)}</fieldset>
              {(qa.react || rxLive) && <ReactionMeter list={v.reactions?.length ? v.reactions : liveRx} players={v.players} />}
            </div>
          ) : (
            // the host stands on the same stage as everybody: this is the big screen itself. Around it, only what the host alone may know.
            <>
              <h2 className="sr-only">{v.state === 'PAUSED' ? 'החידון מושהה' : v.state === 'PODIUM' ? 'הפודיום על המסך' : q ? `${STATE_LABEL[v.state] ?? ''}: ${q.text}` : 'מתחילים'}</h2>
              <Mirror code={v.code} k={skey} sound={hear} />
              {/* the picture above is not read aloud: the clock, the count and the answer are said here */}
              {v.state === 'QUESTION_OPEN' && <div className="sr-only"><span role="timer">{Math.ceil(remaining / 1000)} שניות</span><span>{v.answeredNow} מתוך {v.players} ענו</span></div>}
              {q?.options && v.reveal && !v.reveal.voided && <p className="sr-only">התשובה הנכונה: {q.options.filter((o) => v.reveal!.correct.includes(o.id)).map((o) => o.text).join(', ')}.{v.reveal.dist.eligible > 0 && ` צדקו ${v.reveal.dist.correct} מתוך ${v.reveal.dist.eligible}.`}</p>}
            </>
          )}
        </section>

        {!ended && <aside id="qh-side" className={`qh__side${drawer ? ' is-open' : ''}`} inert={inGame && !drawer}>
          {inGame && <button type="button" className="qh__close" aria-label="סגירה" onClick={() => setDrawer(false)}><X /></button>}
          <div className="qh__tabs" role="tablist" aria-label="פרטים">
            {([['people', `משתתפים (${v.players})`, Users], ['voice', 'קול', Mic]] as const).map(([k, l, I]) => <button key={k} type="button" role="tab" id={`qh-t-${k}`} aria-controls={`qh-p-${k}`} aria-selected={side === k} onClick={() => setSide(k)}><I aria-hidden="true" />{l}</button>)}
          </div>
          <div role="tabpanel" id="qh-p-people" aria-labelledby="qh-t-people" hidden={side !== 'people'}>
            {!people.length ? <p className="qh__empty">מחכים למצטרף הראשון. הציגו את הברקוד על המסך הגדול או שלחו קישור.</p> : (
              <ul className="qh__list">{people.slice(0, 200).map((x) => (
                <li key={x.id}>{scored && x.s && <span className="qh__rank num">{x.s.rank}</span>}<Avatar a={x.avatar} size={32} /><span className="qh__pname">{x.name}</span>{scored && x.s && <b className="num">{x.s.score.toLocaleString('he-IL')}</b>}<button type="button" aria-label={`הוצאת ${x.name} מהחידון`} title="הוצאה מהחידון" onClick={() => setAsk({ title: `להוציא את ${x.name}?`, text: 'אי אפשר לחזור לחידון הזה אחרי הוצאה.', yes: 'הוצאה', danger: true, run: () => void act({ t: 'kick', playerId: x.id }) })}><UserX /></button></li>
              ))}</ul>
            )}
            {people.length > 200 && <p className="qh__muted">מוצגים 200 הראשונים.</p>}
          </div>
          {/* stays mounted: leaving this tab must not cut the host's voice */}
          <div role="tabpanel" id="qh-p-voice" aria-labelledby="qh-t-voice" hidden={side !== 'voice'}><HostVoice x={voice} /></div>
        </aside>}
      </div>

      {!ended && (
        <footer className="qh__dock" aria-label="הנחיה">
          {inGame && <div className="qh__cue">
            {q?.options && v.currentCorrect && !v.reveal && !seen.current.s.has('ANSWER_REVEAL') ? <p className="qh__key"><Lock aria-hidden="true" /> <small>רק אצלך:</small> <b>{q.options.filter((o) => v.currentCorrect!.includes(o.id)).map((o) => o.text).join(', ')}</b></p>
              : v.state === 'PAUSED' ? <p>השעון עצר, והתשובות שמורות.</p>
              : v.state === 'PODIUM' ? <p>תנו לכולם רגע לחגוג, ואז סיימו.</p>
              : q && !q.options ? <p>זה הזמן להקריא את השאלה.</p>
              : v.next && <p className="qh__next"><small>הבאה:</small> <span>{v.next.text}</span></p>}
          </div>}
          {inGame && <div className="qh__fx" role="group" aria-label="אפקטים במסך הגדול">{FX.map((k, n) => <button key={k} type="button" title={`${FX_LABEL[k]} (מקש ${n + 1})`} aria-label={FX_LABEL[k]} onClick={() => effect(k)}><span>{FX_ICON[k]}</span>{pops.filter((x) => x.k === k).map((x) => <i key={x.id} aria-hidden="true">{FX_ICON[k]}</i>)}</button>)}</div>}
          <div className="qh__main">
            {v.state === 'QUESTION_OPEN' && <button type="button" className="qh__sec" disabled={busy} onClick={() => void act({ t: 'extend', sec: 10 })}>+10 שנ׳</button>}
            {inGame && v.state !== 'PAUSED' && v.state !== 'PODIUM' && <button type="button" className="qh__sec" disabled={busy} aria-label="השהיה" title="השהיה (P)" onClick={() => void act({ t: 'pause' })}><Pause /></button>}
            {goBtn}
          </div>
        </footer>
      )}

      {sheet === 'join' && <Modal open onClose={() => setSheet('')} title="הצטרפות לחידון" width={420}><div className="qh__join"><Qr text={joinUrl} size={240} /><b className="qh__code num" dir="ltr">{spaced(v.code)}</b><Btn block onClick={share}><Share2 /> שיתוף הקישור</Btn></div></Modal>}
      {sheet === 'help' && <Help onClose={() => setSheet('')} />}
      {sheet === 'report' && <QuizReport qa={qa} c={c} run={{ runId, title: v.title, practice: v.practice, createdAt: new Date().toISOString() }} onClose={() => setSheet('')} />}
      <Ask q={ask} onClose={() => setAsk(null)} />
    </main>
  )
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="חיבור למקרן או לטלוויזיה" width={560}>
      <ol className="qh__help">
        <li>מחברים את המקרן למחשב, לוחצים על מקש החלון ⊞ יחד עם P ובוחרים "הרחבה". לא "שכפול", כדי שהקהל לא יראה את חדר הבקרה.</li>
        <li>לוחצים "מסך גדול" למעלה, גוררים את החלון החדש למקרן ולוחצים F11.</li>
        <li>במסך הגדול לוחצים פעם אחת על "מוזיקה ואפקטים". בלי זה הדפדפן לא משמיע צליל.</li>
        <li>את חדר הבקרה משאירים אצלכם. אפשר לפתוח אותו גם בטלפון, מאותו חשבון.</li>
      </ol>
      <h3>מקלדת</h3>
      <p className="qh__kbd"><kbd>רווח</kbd> השלב הבא <kbd>P</kbd> השהיה והמשך <kbd>1</kbd>–<kbd>4</kbd> אפקטים</p>
      <p>במשחק, רווח תמיד עובר לשלב הבא. לא משנה על מה לחצתם לפני כן.</p>
    </Modal>
  )
}

/** What the players see, live: the real big screen in a scaled frame (same public view, so it can never leak host-only data). */
function Mirror({ code, k: skey, sound: on }: { code: string; k?: string; sound: boolean }) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null)
  const [at, setAt] = useState<[number, number]>([1280, 720])
  useLayoutEffect(() => {
    const el = box.current; if (!el) return
    const read = () => { if (el.clientWidth && el.clientHeight) setAt([el.clientWidth, el.clientHeight]) }
    const ro = new ResizeObserver(read); ro.observe(el); read()
    return () => ro.disconnect()
  }, [])
  const say = () => frame.current?.contentWindow?.postMessage({ t: 'qz-sound', on }, location.origin)
  useEffect(say, [on]) // eslint-disable-line react-hooks/exhaustive-deps
  // The screen gets this very space, so it lays itself out for it like on any other screen: no margins and nothing cut.
  // Where the space is small it is drawn on a larger page and made smaller, so it still looks like the big screen.
  const [w, h] = at, k = Math.min(1, w / (w < 640 ? 720 : 1100), h / (w < 640 ? 760 : 620))
  return (
    // a picture of the screen, not a place to work: inert keeps its buttons out of the Tab order
    <div className="qh__mirror" ref={box} inert>
      <iframe ref={frame} title="מסך המשתתפים" src={link.quizScreen(code, skey)} width={Math.round(w / k)} height={Math.round(h / k)} style={{ transform: `scale(${k})` }} onLoad={say} />
    </div>
  )
}
