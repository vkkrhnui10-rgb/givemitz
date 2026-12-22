/**
 * #/host/<campaignId>/<runId>: the host's control room for one live run. Not a settings page: one big "next" button,
 * an emergency pause, and everything the host must see at a glance (who is here, how many answered, the correct
 * answer in private, time left, the order). Every action carries the version the host saw, so a double tap or a
 * second host never moves the game twice.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { quizFor, type QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { link } from '../../lib/router'
import { useToast } from '../../components/ui/kit'
import { FX, STATE_LABEL, type Fx, type HostAction, type HostView, type PublicView } from './engine'
import { Avatar } from './avatars'
import { AnswerTile, Qr, useRemaining, SHAPES } from './ui'
import { clockOffset, startSync } from './sync'
import { HostMedia, listDevices, type MediaMode } from './media'
import { quizErr } from './text'
import { ReactionMeter } from './Reactions'
import './host.css'

export function HostPage({ campaignId, runId }: { campaignId: string; runId: string }) {
  const [c, setC] = useState<Campaign | null | undefined>(undefined)
  useEffect(() => { let live = true; api.campaigns.get(campaignId).then((x) => live && setC(x), () => live && setC(null)); return () => { live = false } }, [campaignId])
  const qa = quizFor(c)
  if (c === undefined) return <main className="qh"><p role="status">טוענים…</p></main>
  if (!c || !qa) return <div className="qh"><h1>חדר הבקרה לא זמין</h1><p>אין הרשאה לקמפיין, או שהחידונים עוד לא הופעלו בשרת.</p><a href="#/campaigns">לקמפיינים שלי</a></div>
  return <Control qa={qa} c={c} runId={runId} />
}

const FX_LABEL: Record<Fx, string> = { drum: 'תיפוף', clap: 'מחיאות כפיים', win: 'חגיגה', wow: 'וואו!' }
const FX_ICON: Record<Fx, string> = { drum: '🥁', clap: '👏', win: '🎉', wow: '😮' }
const PRIMARY: Partial<Record<HostView['state'], string>> = {
  LOBBY: '▶ התחלת החידון', STARTING: 'לשאלה הראשונה', QUESTION_INTRO: '⏱️ פתיחת התשובות', QUESTION_OPEN: '⏹ סגירת השאלה עכשיו', QUESTION_LOCKED: 'המשך', LEADERBOARD: 'המשך', ANSWER_REVEAL: 'המשך', PODIUM: '✅ סיום ושמירת הנקודות',
}

function Control({ qa, c, runId }: { qa: QuizApi; c: Campaign; runId: string }) {
  const toast = useToast()
  const [v, setV] = useState<HostView | null>(null)
  const [liveRx, setLiveRx] = useState<NonNullable<PublicView['reactions']>>([])
  const [rxLive, setRxLive] = useState(false)
  const [offset, setOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ver = useRef(0)
  const take = useCallback((x: HostView) => { if (x.version < ver.current) return; ver.current = x.version; setV(x); setOffset(clockOffset(x.serverNow)) }, [])
  const fetchNow = useCallback(async () => { const r = await qa.host(c.id, runId); take(r.view); return r.view.state }, [qa, c.id, runId, take])
  useEffect(() => {
    let h: ReturnType<typeof startSync> | null = null, stop = false
    qa.host(c.id, runId).then((r) => { if (stop) return; take(r.view); h = startSync(r.channel, fetchNow, () => { void fetchNow() }, { renew: async () => (await qa.host(c.id, runId)).channel, onReact: (x) => setLiveRx((l) => [...l.filter((y) => Date.now() - y.at < 8000), { e: x.e, name: '', avatar: x.avatar, at: x.at }].slice(-30)) }); setRxLive(!!r.channel?.rx) }, (e) => setErr(quizErr(e)))
    // the host also polls the answered count (aggregated, every 2 s while a question is open), never per answer
    const t = setInterval(() => { if (ver.current && !document.hidden) void fetchNow().catch(() => {}) }, 2000)
    return () => { stop = true; h?.stop(); clearInterval(t) }
  }, [qa, c.id, runId, take, fetchNow])

  // Spaces pressed while the previous step is still on its way are kept (up to 6), so fast presses are never lost
  const queued = useRef(0)
  const act = async (a: HostAction, confirmText?: string) => {
    if (busy || !v) return
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(true); setErr('')
    try { take(await qa.act(c.id, runId, a, v.version, crypto.randomUUID())) }
    catch (e) {
      // someone joined or reacted a moment ago, so the version moved on. If the game itself is where the host saw it, do the step once more.
      const was = v.state, intro = v.intro?.shown
      if ((e as { code?: string }).code === 'VERSION') {
        try {
          const fresh = (await qa.host(c.id, runId)).view
          take(fresh)
          if (fresh.state === was && fresh.intro?.shown === intro) { take(await qa.act(c.id, runId, a, fresh.version, crypto.randomUUID())); return }
        } catch (e2) { setErr(quizErr(e2)); return }
      }
      setErr(quizErr(e)); void fetchNow().catch(() => {})
    }
    finally { setBusy(false) }
  }
  // Space = the big next-step button (open the answers, close, reveal, next), so the host can run the show without the mouse
  const spaceRef = useRef<() => void>(() => {})
  const fxRef = useRef<(k: Fx) => void>(() => {})
  useEffect(() => { if (!busy && queued.current > 0) { queued.current -= 1; spaceRef.current() } }, [busy])
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (!e.repeat && /^Digit[1-4]$/.test(e.code) && !(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) { fxRef.current(FX[Number(e.code.slice(5)) - 1]); return }
      if (e.code !== 'Space' || e.repeat || (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return
      e.preventDefault(); spaceRef.current()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  const primary = (): HostAction | null => {
    if (!v) return null
    if (v.state === 'QUESTION_OPEN') return { t: 'close' }
    if (v.state === 'LOBBY') return { t: 'start' }
    if (v.state === 'PAUSED' || v.state === 'COMPLETED' || v.state === 'CANCELLED') return null
    return { t: 'next' }
  }

  // STARTING: the 3-2-1 plays on every screen; the host moves on by itself after it
  // (keyed by state+version: the 2-second poll re-renders the page and must not restart the timer)
  const actRef = useRef(act); actRef.current = act
  useEffect(() => { if (v?.state === 'STARTING') { const t = setTimeout(() => void actRef.current({ t: 'next' }), 3200); return () => clearTimeout(t) } }, [v?.state, v?.version])
  // optional auto-advance after a reveal/board
  useEffect(() => {
    if (!v || !v.autoAdvanceSec || !['ANSWER_REVEAL', 'LEADERBOARD', 'QUESTION_LOCKED'].includes(v.state)) return
    const t = setTimeout(() => void actRef.current({ t: 'next' }), v.autoAdvanceSec * 1000)
    return () => clearTimeout(t)
  }, [v?.state, v?.version, v?.autoAdvanceSec])

  const remaining = useRemaining(v?.endsAt ?? null, offset)
  if (!v) return <main className="qh"><h1 className="sr-only">חדר הבקרה של החידון</h1><p role="status">{err || 'מתחברים לחדר הבקרה…'}</p></main>
  const q = v.question
  const p = primary()
  const joinUrl = link.quizUrl(v.code)
  const ended = v.state === 'COMPLETED' || v.state === 'CANCELLED'
  fxRef.current = (k) => { if (!busy && !ended && qa.mode === 'demo') void act({ t: 'fx', k }) }
  spaceRef.current = () => { if (busy) { queued.current = Math.min(queued.current + 1, 6); return } if (p && !(v.state === 'LOBBY' && v.players === 0) && v.state !== 'PODIUM') void act(p) }
  return (
    <main className="qh" dir="rtl">
      <header className="qh__head">
        <div><small>חדר בקרה{qa.mode === 'demo' ? ' · הדגמה' : ''}{v.practice ? ' · התנסות (לא משפיע על הקמפיין)' : ''}</small><h1>{v.title}</h1></div>
        <span className={`qh__state is-${v.state.toLowerCase()}`}>{STATE_LABEL[v.state]}</span>
        <div className="qh__links">
          <a href={link.quizScreen(v.code)} target="_blank" rel="noopener">🖥️ מסך הקרנה</a>
          <ProjectorHelp />
          <a href={link.dashboard(c.id, 'quiz')}>חזרה לחידונים</a>
        </div>
      </header>
      {err && <p className="qh__err" role="alert">{err}</p>}

      <section className="qh__bar" aria-label="פעולות" data-space-hint="רווח = השלב הבא">
        {p && <button className="qh__go" disabled={busy || (v.state === 'LOBBY' && v.players === 0)} onClick={() => void act(p, v.state === 'PODIUM' ? 'לסיים את החידון ולהעביר את הנקודות לקמפיין?' : undefined)}>{busy ? '…' : v.intro && v.intro.shown < v.intro.total ? `👁 להציג תשובה ${v.intro.shown + 1} מתוך ${v.intro.total}` : PRIMARY[v.state]}</button>}
        {v.state === 'PAUSED'
          ? <button className="qh__go" disabled={busy} onClick={() => void act({ t: 'resume' })}>▶ המשך מאותה נקודה</button>
          : !ended && v.state !== 'LOBBY' && <button className="qh__pause" disabled={busy} onClick={() => void act({ t: 'pause' })}>⏸ השהיית חירום</button>}
        {v.state === 'QUESTION_OPEN' && <button className="qh__sec" disabled={busy} onClick={() => void act({ t: 'extend', sec: 10 })}>+10 שניות</button>}
        {['QUESTION_LOCKED', 'LEADERBOARD', 'ANSWER_REVEAL'].includes(v.state) && !v.questions[q?.index ?? 0]?.voided && <button className="qh__sec" disabled={busy} onClick={() => void act({ t: 'void' }, 'לבטל את השאלה? הניקוד שלה יימחק לכולם והדירוג יחושב מחדש.')}>ביטול שאלה פגומה</button>}
        {!ended && <button className="qh__sec" disabled={busy} onClick={() => void act({ t: 'lock', locked: !v.locked })}>{v.locked ? '🔓 פתיחת החדר' : '🔒 נעילת החדר'}</button>}
        {!ended && v.state !== 'PODIUM' && v.state !== 'LOBBY' && <button className="qh__sec" disabled={busy} onClick={() => void act({ t: 'end' }, 'לעבור עכשיו לפודיום ולסיים?')}>לפודיום</button>}
        {!ended && <button className="qh__sec qh__danger" disabled={busy} onClick={() => void act({ t: 'cancel' }, 'לבטל את החידון? לא יועברו נקודות לקמפיין.')}>ביטול החידון</button>}
      </section>

      {!ended && qa.mode === 'demo' /* live: after the server accepts the 'fx' step (same engine, R74) */ && (
        <section className="qh__fx" aria-label="אפקטים למסך הגדול">
          <small>אפקטים למסך הגדול<span className="qh__keys"> (מקשים 1–4)</span>:</small>
          {FX.map((k, i) => <button key={k} type="button" disabled={busy} onClick={() => void act({ t: 'fx', k })}><span aria-hidden="true">{FX_ICON[k]}</span> {FX_LABEL[k]} <kbd className="num">{i + 1}</kbd></button>)}
        </section>
      )}

      <div className="qh__grid">
        <section className="qh__card qh__now" aria-label="עכשיו">
          <div className="qh__kpis">
            <div><b className="num">{v.players}</b><small>מחוברים</small></div>
            <div><b className="num">{v.answeredNow}/{v.players}</b><small>ענו</small></div>
            <div><b className="num">{v.state === 'QUESTION_OPEN' ? Math.ceil(remaining / 1000) : '—'}</b><small>שניות</small></div>
            <div><b className="num">{q ? `${q.index + 1}/${q.total}` : '—'}</b><small>שאלה</small></div>
          </div>
          {(qa.react || rxLive) && v.state === 'LOBBY' && <ReactionMeter list={v.reactions?.length ? v.reactions : liveRx} players={v.players} />}
          {q ? (
            <>
              <h2 className="qh__q">{q.emoji} {q.text}</h2>
              {v.currentCorrect && <p className="qh__private">🔒 רק את/ה רואה: התשובה הנכונה מסומנת</p>}
              <div className="qh__opts">
                {(q.options ?? []).map((o, i) => <AnswerTile key={o.id} o={o} i={i} state={v.currentCorrect?.includes(o.id) ? 'right' : null} />)}
                {!q.options && v.currentCorrect && <p className="qh__muted">התשובות יופיעו למשתתפים כשתפתחו את הטיימר. עכשיו זה הזמן להקריא את השאלה.</p>}
              </div>
              {v.next && <p className="qh__muted">הבאה: {v.next.text}</p>}
            </>
          ) : v.state === 'LOBBY' ? (
            <div className="qh__lobby">
              <div className="qh__code"><small>קוד משחק</small><b className="num">{v.code}</b></div>
              <Qr text={joinUrl} size={160} />
              <div className="qh__share">
                <button onClick={() => { void navigator.clipboard?.writeText(joinUrl); toast('הקישור הועתק') }}>📋 העתקת קישור</button>
                <a href={`https://wa.me/?text=${encodeURIComponent(`מצטרפים לחידון "${v.title}" עכשיו: ${joinUrl}`)}`} target="_blank" rel="noopener">שיתוף בוואטסאפ</a>
              </div>
              <p className="qh__muted">משתתפי הקמפיין נכנסים בלי להירשם שוב. מי שעוד לא בקמפיין יעבור קודם בהצטרפות הרגילה, ויחזור לכאן לבד.</p>
            </div>
          ) : <p className="qh__muted">{STATE_LABEL[v.state]}</p>}
        </section>

        <Mirror code={v.code} />

        {!ended && <MediaPanel qa={qa} c={c} runId={runId} v={v} act={act} />}

        <section className="qh__card" aria-label="דירוג">
          <h3>דירוג מלא <small>(רק אצלך)</small></h3>
          <ol className="qh__list">
            {v.standings.slice(0, 50).map((s) => <li key={s.playerId}><span className="num">{s.rank}</span><Avatar a={s.avatar} size={28} /><span>{s.name}</span><b className="num">{s.score.toLocaleString('he-IL')}</b></li>)}
          </ol>
        </section>

        <section className="qh__card" aria-label="משתתפים">
          <h3>משתתפים <small className="num">({v.players})</small></h3>
          <ul className="qh__list">
            {v.playersList.filter((x) => !x.removed).slice(0, 200).map((x) => (
              <li key={x.id}><Avatar a={x.avatar} size={28} /><span>{x.name}</span>{!ended && <button aria-label={`הוצאה מהחידון: ${x.name}`} onClick={() => void act({ t: 'kick', playerId: x.id }, `להוציא את ${x.name} מהחידון?`)}>הוצאה</button>}</li>
            ))}
          </ul>
        </section>
      </div>
      {ended && <p className="qh__muted" style={{ textAlign: 'center' }}><a href={link.dashboard(c.id, 'quiz') }>לדוח התוצאות</a></p>}
      <p className="qh__muted qh__legend" aria-hidden="true">{SHAPES.join(' ')}</p>
    </main>
  )
}

/** What the players see, live: the real projector screen in a scaled frame (same public view, so it can never leak host-only data). */
/** "?" button: the projector set-up guide, closed by default and opened only when the host needs it. */
function ProjectorHelp() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="qh__help" aria-expanded={open} aria-label="עזרה: חיבור למקרן" onClick={() => setOpen(!open)}>?</button>
      {open && (
        <section className="qh__card qh__helpbox" role="dialog" aria-label="חיבור למקרן">
          <h3>חיבור למקרן או לטלוויזיה <button className="qh__sec" onClick={() => setOpen(false)}>סגירה</button></h3>
          <ol>
            <li>מחברים את המקרן למחשב ובוחרים תצוגה מורחבת: Win + P ואז "הרחבה" (Extend). לא "שכפול", כדי שהקהל לא יראה את חדר הבקרה.</li>
            <li>לוחצים "מסך הקרנה" למעלה. נפתח חלון חדש. גוררים אותו למסך המקרן (או Win + Shift + חץ), ולוחצים F11 למסך מלא.</li>
            <li>את החלון הזה, חדר הבקרה, משאירים במסך המחשב. משם שולטים והקהל לא רואה.</li>
            <li>במסך ההקרנה לוחצים פעם אחת "מוזיקה ואפקטים", אחרת הדפדפן לא יפעיל צליל.</li>
            <li>המסך לא משמיע את הקול שלך, כך שאין הד באולם. הסאונד של המקרן הוא מוזיקה ואפקטים בלבד.</li>
          </ol>
        </section>
      )}
    </>
  )
}

function Mirror({ code }: { code: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640)
  const [open, setOpen] = useState(true)
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth || 640)); ro.observe(el); setW(el.clientWidth || 640)
    return () => ro.disconnect()
  }, [open])
  return (
    <section className="qh__card qh__mirror" aria-label="מה המשתתפים רואים">
      <h3>מה המשתתפים רואים <small>(בזמן אמת)</small> <button className="qh__sec" onClick={() => setOpen(!open)}>{open ? 'הסתרה' : 'הצגה'}</button></h3>
      {open && (
        // finish 4: a picture of the screen, not a place to work: inert keeps its buttons out of the Tab order (no tabindex=-1 frame with focusable content)
        <div ref={box} className="qh__mirrorbox" style={{ height: (w * 9) / 16 }} inert>
          <iframe title="מסך המשתתפים" src={link.quizScreen(code)} width={1280} height={720} style={{ transform: `scale(${w / 1280})` }} />
        </div>
      )}
    </section>
  )
}

function MediaPanel({ qa, c, runId, v, act }: { qa: QuizApi; c: Campaign; runId: string; v: HostView; act: (a: HostAction) => Promise<void> }) {
  const m = useRef<HostMedia | null>(null)
  const [mode, setMode] = useState<MediaMode>(v.media.mode === 'none' ? 'mic' : v.media.mode)
  const [devs, setDevs] = useState<{ mics: MediaDeviceInfo[]; cams: MediaDeviceInfo[] }>({ mics: [], cams: [] })
  const [mic, setMic] = useState('')
  const [level, setLevel] = useState(0)
  const [state, setState] = useState<'idle' | 'testing' | 'live' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const [micOn, setMicOn] = useState(true)
  const preview = useRef<HTMLVideoElement>(null)
  useEffect(() => () => { void m.current?.stop() }, [])
  useEffect(() => { if (state === 'idle') return; const t = setInterval(() => setLevel(m.current?.level() ?? 0), 100); return () => clearInterval(t) }, [state])
  const test = async () => {
    setMsg('')
    try {
      const h = (m.current ??= new HostMedia())
      const s = await h.capture(mode === 'none' ? 'mic' : mode, mic || undefined)
      setDevs(await listDevices()); setState('testing')
      if (preview.current) preview.current.srcObject = s.getVideoTracks().length ? s : null
    } catch { setState('error'); setMsg('אין גישה למיקרופון. אשרו בדפדפן ונסו שוב.') }
  }
  const goLive = async () => {
    setMsg('')
    try {
      await m.current!.publish(qa.hostMedia(c.id, runId)); setState('live'); setMicOn(true)
      await act({ t: 'media', mode, live: true, micOn: true })
    } catch (e) { setMsg(quizErr(e)); setState('testing') }
  }
  const toggleMic = async () => { const n = !micOn; m.current?.setMic(n); setMicOn(n); await act({ t: 'media', mode, live: true, micOn: n }) }
  const stop = async () => { await m.current?.stop(qa.hostMedia(c.id, runId)); setState('idle'); await act({ t: 'media', mode: 'none', live: false, micOn: false }) }
  return (
    <section className="qh__card" aria-label="שידור המנחה">
      <h3>🎙️ שידור המנחה</h3>
      <div className="qh__modes" role="radiogroup" aria-label="מצב שידור">
        {([['mic', 'מיקרופון בלבד (מומלץ)'], ['camera', 'מצלמה ומיקרופון ⭐'], ['none', 'בלי שידור']] as const).map(([k, l]) => (
          <label key={k}><input type="radio" name="qh-mode" checked={mode === k} disabled={state === 'live'} onChange={() => setMode(k)} /> {l}</label>
        ))}
      </div>
      {mode === 'camera' && <p className="qh__muted">⭐ מצלמה היא תוספת פרימיום. אם היא לא כלולה בחשבון, השרת יחזיר אתכם למיקרופון בלבד.</p>}
      {mode !== 'none' && (
        <>
          {devs.mics.length > 1 && <label className="qh__row">מיקרופון <select value={mic} onChange={(e) => setMic(e.target.value)}>{devs.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'מיקרופון'}</option>)}</select></label>}
          <div className="qh__meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} aria-label="עוצמת הקול שלך"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
          {state !== 'idle' && state !== 'error' && <p className="qh__muted" role="status" aria-live="polite">{!micOn ? '🔇 המיקרופון מושתק' : level > 0.04 ? '🟢 המיקרופון שומע אתכם' : '⚪ לא שומע כלום. דברו, או בדקו מיקרופון'}</p>}
          {mode === 'camera' && <video ref={preview} className="qh__preview" autoPlay playsInline muted />}
          <div className="qh__row">
            {state === 'idle' || state === 'error' ? <button onClick={() => void test()}>בדיקת שמע</button> : null}
            {state === 'testing' && <button className="qh__live" onClick={() => void goLive()}>🔴 התחלת שידור</button>}
            {state === 'live' && <><button onClick={() => void toggleMic()}>{micOn ? '🔇 השתקה' : '🎙️ ביטול השתקה'}</button><button onClick={() => void stop()}>סיום שידור</button></>}
          </div>
          <p className="qh__muted">{state === 'live' ? (micOn ? '🔴 משדרים. המוזיקה אצל המשתתפים יורדת כשאתם מדברים.' : 'המיקרופון מושתק.') : 'דברו, ובדקו שהפס זז. לא מקליטים את השידור.'}</p>
          <p className="qh__muted">מסך ההקרנה לא משמיע את קולכם, כדי שלא יהיה הד באולם.</p>
        </>
      )}
      {msg && <p className="qh__err" role="alert">{msg}</p>}
    </section>
  )
}
