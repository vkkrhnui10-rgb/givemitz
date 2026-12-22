/**
 * #/q/<code>: the player's game. Same participant as in the campaign (no new sign-up, no name typing): the device's
 * active profile for that campaign. A device without a profile goes through the campaign's own join flow first
 * (#/c/<slug>?quiz=<code>), which keeps every join rule of the campaign, and comes back here by itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api'
import { avatarKey, quizForCode, type CodeLookup, type QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { useParticipant } from '../participant/useParticipant'
import { ReactionBar } from './Reactions'
import { link } from '../../lib/router'
import type { MyView, PublicView } from './engine'
import { ACCESSORIES, ACC_LABEL, Avatar, KINDS, KIND_LABEL, PALETTE, avatarString, parseAvatar, randomAvatar, validAvatar } from './avatars'
import { phaseOf, AnswerTile, Board, Confetti, Countdown, CountUp, DistChart, HostBadge, Paused, Podium, Progress, Stage, TeamsBoard, Timer, useRemaining } from './ui'
import { clockOffset, startSync } from './sync'
import { sound, type Mix } from './sound'
import { ListenerMedia } from './media'
import { isRetryable, quizErr } from './text'
import { downloadCard } from './card'

type Pending = { q: number; choice: string[]; status: 'sending' | 'waiting' | 'ok' | 'late' | 'error'; msg?: string }

export function PlayPage({ code }: { code: string }) {
  const qa = quizForCode(code)
  const [look, setLook] = useState<CodeLookup | null | undefined>(undefined)
  const [camp, setCamp] = useState<Campaign | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!qa) { setLook(null); return }
    let live = true
    qa.lookup(code).then(async (l) => {
      if (!live) return
      setLook(l)
      if (l) { const c = await api.campaigns.bySlug(l.slug).catch(() => null); if (live) setCamp(c) }
    }, (e) => live && (setErr(quizErr(e)), setLook(null)))
    return () => { live = false }
  }, [qa, code])
  if (look === undefined || (look && !camp && !err)) return <Stage theme="classic"><main className="qz-center" aria-busy="true"><h1 className="sr-only">חידון</h1><p className="qz-sub" role="status">מתחברים לחידון…</p></main></Stage>
  if (!qa || !look || !camp) return (
    <Stage theme="classic"><main className="qz-center"><div><h1 className="qz-h1">😕 החידון לא נמצא</h1><p className="qz-sub">{err || 'בדקו את הקוד או את הקישור, או שהחידון כבר נסגר.'}</p><p><a className="qz-btn qz-btn--ghost" href="#/">לדף הבית</a></p></div></main></Stage>
  )
  return <Player qa={qa} look={look} camp={camp} code={code} />
}

function Player({ qa, look, camp, code }: { qa: QuizApi; look: CodeLookup; camp: Campaign; code: string }) {
  const me = useParticipant(camp)
  const pid = me.active?.id
  const [avatar, setAvatar] = useState(() => { try { const a = localStorage.getItem(avatarKey(camp.id)) ?? ''; return validAvatar(a) ? a : randomAvatar() } catch { return randomAvatar() } })
  const [joined, setJoined] = useState(false)
  const [view, setView] = useState<PublicView | null>(null)
  const [mine, setMine] = useState<MyView | null>(null)
  const [offset, setOffset] = useState(0)
  const [joinErr, setJoinErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [soundOn, setSoundOn] = useState(sound.on)
  const ver = useRef(0)
  const lastState = useRef<string>('')

  // no profile on this device for the campaign: the campaign's own join flow, then back here
  useEffect(() => { if (!pid) location.hash = `${link.campaign(camp.slug)}?quiz=${code}` }, [pid, camp.slug, code])

  const take = useCallback((v: PublicView, m?: MyView) => {
    if (v.version < ver.current) return
    ver.current = v.version
    setView(v); setOffset(clockOffset(v.serverNow))
    if (m) setMine(m)
  }, [])
  const fetchNow = useCallback(async () => {
    if (!pid) return null
    const s = await qa.state(camp.id, pid, look.runId)
    take(s.view, s.me)
    return s.view.state
  }, [qa, camp.id, pid, look.runId, take])

  const join = async () => {
    if (!pid) return
    sound.unlock(); setSoundOn(sound.on); sound.play('join')
    setBusy(true); setJoinErr('')
    try {
      try { localStorage.setItem(avatarKey(camp.id), avatar) } catch { /* ignore */ }
      const s = await qa.join(camp.id, pid, look.runId, avatar)
      take(s.view, s.me); setJoined(true)
      syncRef.current?.stop()
      syncRef.current = startSync(s.channel, fetchNow, (v) => {
        take(v)
        // personal numbers only when they change (after a reveal/board), spread over ~1.5 s so 500 phones do not read at once
        if (['ANSWER_REVEAL', 'LEADERBOARD', 'PODIUM', 'QUESTION_INTRO', 'COMPLETED'].includes(v.state)) setTimeout(() => { void fetchNow() }, Math.random() * 1500)
      }, { renew: qa.renew ? () => qa.renew!(camp.id, pid, look.runId) : undefined })
    } catch (e) { setJoinErr(quizErr(e)) } finally { setBusy(false) }
  }
  const syncRef = useRef<ReturnType<typeof startSync> | null>(null)
  // live reactions (R76): the bar appears once the reactions topic is joined (demo: always)
  const [rxOn, setRxOn] = useState(false)
  useEffect(() => { const iv = setInterval(() => setRxOn(!!syncRef.current?.canReact()), 1500); return () => clearInterval(iv) }, [])
  useEffect(() => () => { syncRef.current?.stop(); sound.stopAll() }, [])

  // sounds per phase (all local)
  useEffect(() => {
    if (!view || view.state === lastState.current) return
    const st = view.state; lastState.current = st
    if (st === 'LOBBY') sound.setLoop('lobby')
    else if (st === 'QUESTION_OPEN') { sound.setLoop('question'); sound.play('go') }
    else if (st === 'QUESTION_INTRO' || st === 'QUESTION_LOCKED') sound.setLoop('question')
    else if (st === 'LEADERBOARD' || st === 'ANSWER_REVEAL') sound.setLoop('board')
    else if (st === 'PODIUM' || st === 'COMPLETED') sound.setLoop('podium')
    else sound.setLoop('lobby')
    if (st === 'QUESTION_LOCKED') sound.play('lock')
    if (st === 'ANSWER_REVEAL') sound.play('reveal')
    if (st === 'LEADERBOARD') sound.play('board')
    if (st === 'PAUSED') sound.stopAll()
    if (st === 'QUESTION_INTRO') setPending(null)
  }, [view])
  useEffect(() => { if (view?.state === 'ANSWER_REVEAL' && mine?.last) sound.play(mine.last.correct ? 'right' : 'wrong') }, [view?.state, mine?.last])

  // host voice: listen only while the host is live; failure never touches the game
  const media = useRef<ListenerMedia | null>(null)
  const [mState, setMState] = useState<'off' | 'connecting' | 'on' | 'failed'>('off')
  const [showVideo, setShowVideo] = useState(true)
  const [, force] = useState(0)
  const hostLive = !!view && view.media.live && view.media.mode !== 'none' && joined && soundOn
  useEffect(() => {
    if (!hostLive || !pid) { media.current?.stop(); setMState('off'); return }
    const m = (media.current ??= new ListenerMedia())
    m.onChange = () => { setMState(m.state); force((x) => x + 1) }
    let tries = 0, stop = false
    const go = () => m.start(qa.listenMedia(camp.id, pid, look.runId), view!.media.mode === 'camera' && showVideo).catch(() => { if (!stop && tries++ < 4) setTimeout(go, 1500 * 2 ** tries + Math.random() * 1000) })
    go()
    return () => { stop = true; m.stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostLive, view?.media.mode, pid])
  const [level, setLevel] = useState(0)
  useEffect(() => { if (mState !== 'on') return; const t = setInterval(() => setLevel(media.current?.level() ?? 0), 120); return () => clearInterval(t) }, [mState])

  const send = async (choice: string[], q: number) => {
    if (!pid || pending?.q === q && pending.status !== 'error' && pending.status !== 'waiting') return
    sound.play('tap')
    const req = crypto.randomUUID()
    setPending({ q, choice, status: 'sending' })
    for (let attempt = 0; attempt < 5; attempt++) {
      try { await qa.answer(camp.id, pid, look.runId, q, choice, req); setPending({ q, choice, status: 'ok' }); return }
      catch (e) {
        if (!isRetryable(e)) { setPending({ q, choice, status: /CLOSED/.test(String((e as { code?: string }).code)) ? 'late' : 'error', msg: quizErr(e) }); return }
        setPending({ q, choice, status: 'waiting' })
        await new Promise((r) => setTimeout(r, 600 * 2 ** attempt + Math.random() * 400))
      }
    }
    setPending({ q, choice, status: 'error', msg: 'לא הצלחנו לשלוח. בדקו את החיבור.' })
  }

  if (!pid) return <Stage theme="classic"><main className="qz-center"><h1 className="sr-only">הצטרפות לחידון</h1><p className="qz-sub" role="status">מעבירים להצטרפות לקמפיין…</p></main></Stage>
  if (!joined || !view) return <AvatarPick name={me.active?.name ?? ''} title={look.title} avatar={avatar} setAvatar={setAvatar} onJoin={join} busy={busy} err={joinErr} demo={look.demo} campaignName={camp.name} />

  const theme = view.theme
  return (
    <Stage theme={theme} phase={phaseOf(view.state)}>
      <header className="qz-top">
        <span className="qz-top__title">{view.title}</span>
        {view.media.mode !== 'none' && <HostBadge name={view.host.name} avatar={view.host.avatar} level={level} mic={view.media.live && view.media.micOn ? 'on' : 'off'} />}
        {look.demo && <span className="qz-pill qz-pill--demo">הדגמה</span>}
        {!soundOn && <button className="qz-pill" onClick={() => { sound.unlock(); setSoundOn(sound.on) }}>🔈 הפעלת קול</button>}
      </header>
      {mState === 'failed' && view.media.live && <p className="qz-sub" style={{ textAlign: 'center' }} role="status">השידור של המנחה מתחבר מחדש. החידון ממשיך כרגיל.</p>}
      {media.current?.video && showVideo && <VideoTile stream={media.current.video} onHide={() => { setShowVideo(false); void media.current?.hideVideo(qa.listenMedia(camp.id, pid, look.runId)) }} />}
      <main className="qz-main">
        <Phase view={view} mine={mine} offset={offset} pending={pending} onSend={send} me={me.active?.name ?? ''} bar={!!qa.react || rxOn} />
        {(qa.react || rxOn) && pid && view.state === 'LOBBY' && <ReactionBar onSend={async (e) => { sound.play('tap'); if (qa.react) return qa.react(camp.id, pid, look.runId, e); syncRef.current?.react(e, avatar) }} />}
      </main>
      <MixBar />
      {(view.state === 'PODIUM' || view.state === 'COMPLETED') && mine && <Summary view={view} mine={mine} back={link.campaign(camp.slug)} campaignName={camp.name} />}
    </Stage>
  )
}

function VideoTile({ stream, onHide }: { stream: MediaStream; onHide: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current) ref.current.srcObject = stream }, [stream])
  return <div className="qz-video"><video ref={ref} autoPlay playsInline muted /><button className="qz-pill" style={{ position: 'absolute', top: 6, insetInlineEnd: 6 }} onClick={onHide}>הסתרה</button></div>
}

function Phase({ view, mine, offset, pending, onSend, me, bar }: { view: PublicView; mine: MyView | null; offset: number; pending: Pending | null; onSend: (c: string[], q: number) => void; me: string; bar?: boolean }) {
  const remaining = useRemaining(view.endsAt, offset)
  const [multi, setMulti] = useState<string[]>([])
  const q = view.question
  useEffect(() => setMulti([]), [q?.index])
  const answered = (pending && pending.q === q?.index ? pending.choice : null) ?? mine?.answeredCurrent ?? null
  const low = view.state === 'QUESTION_OPEN' && remaining > 0 && remaining <= 5000
  const sec = Math.ceil(remaining / 1000)
  useEffect(() => { if (low) sound.play('tick') }, [low, sec])
  const won = view.state === 'ANSWER_REVEAL' && !!mine?.last?.correct
  useEffect(() => { if (view.state === 'ANSWER_REVEAL') navigator.vibrate?.(won ? [40, 40, 90] : 25) }, [view.state, q?.index, won])
  switch (view.state) {
    case 'LOBBY': return <Lobby view={view} bar={bar} />
    case 'STARTING': return <Countdown onDone={() => sound.play('go')} />
    case 'PAUSED': return <Paused />
    case 'CANCELLED': return <div className="qz-center"><div><h1 className="qz-h1">החידון בוטל</h1><p className="qz-sub">החידון נסגר על ידי המנחה.</p></div></div>
    case 'PODIUM': case 'COMPLETED': return <Podium rows={view.board ?? []} onStep={(s) => { if (s === 2) sound.play('drum'); if (s === 3) sound.play('win') }} />
    case 'LEADERBOARD': return (
      <>
        <h2 className="qz-h1" style={{ textAlign: 'center' }}>המובילים</h2>
        {view.board && <Board rows={view.board} me={me} />}
        {view.teams && <TeamsBoard teams={view.teams} name={(id) => id} />}
        {mine && !mine.score && <p className="qz-sub" style={{ textAlign: 'center' }}>עוד אין לך נקודות. בשאלה הבאה זה מתחיל! 💪</p>}
        {mine?.rank && mine.score > 0 && mine.rank > 5 && <p className="qz-sub" style={{ textAlign: 'center' }}>את/ה במקום <b className="num">{mine.rank}</b>, עם <b className="num">{mine.score.toLocaleString('he-IL')}</b> נקודות. ממשיכים!</p>}
      </>
    )
  }
  if (!q) return null
  return (
    <>
      {low && <div className="qz-alarm" aria-hidden="true" />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Progress index={q.index} total={q.total} />
        {view.state === 'QUESTION_OPEN' && <Timer remainingMs={remaining} totalSec={q.timeSec} size={72} />}
      </div>
      {q.points === 'double' && <p style={{ textAlign: 'center', margin: 0 }}><span className="qz-pill">שאלת בונוס: ניקוד כפול</span></p>}
      {q.emoji && <span className="qz-q__emoji" aria-hidden="true">{q.emoji}</span>}
      <h1 className="qz-q">{q.text}</h1>
      {view.state === 'QUESTION_INTRO' && <p className="qz-sub" style={{ textAlign: 'center' }} role="status">🎙️ מקשיבים לשאלה… התשובות יופיעו מיד</p>}
      {q.options && view.state !== 'ANSWER_REVEAL' && (
        <>
          <div className="qz-tiles">
            {q.options.map((o, i) => {
              const chosen = answered ? answered.includes(o.id) : multi.includes(o.id)
              const open = view.state === 'QUESTION_OPEN' && !answered && remaining > 0
              return <AnswerTile key={o.id} o={o} i={i} chosen={chosen} disabled={!open} onClick={() => (q.kind === 'multi' ? setMulti((m) => (m.includes(o.id) ? m.filter((x) => x !== o.id) : [...m, o.id])) : onSend([o.id], q.index))} />
            })}
          </div>
          {q.kind === 'multi' && !answered && view.state === 'QUESTION_OPEN' && <button className="qz-btn" disabled={!multi.length} onClick={() => onSend(multi, q.index)}>שליחה ({multi.length})</button>}
          <p className={`qz-ack${pending?.status === 'waiting' || pending?.status === 'sending' ? ' is-wait' : ''}`} role="status" aria-live="polite">
            {pending?.q === q.index ? (pending.status === 'sending' ? 'שולחים…' : pending.status === 'waiting' ? '⏳ ממתינה לשליחה (בעיית חיבור). מנסים שוב…' : pending.status === 'ok' ? '✓ התשובה נקלטה. מחכים לכולם…' : pending.msg) : mine?.answeredCurrent ? '✓ התשובה נקלטה. מחכים לכולם…' : view.state === 'QUESTION_LOCKED' ? '⏱️ הזמן נגמר' : q.kind === 'multi' ? 'אפשר לבחור כמה תשובות' : ''}
          </p>
        </>
      )}
      {view.state === 'ANSWER_REVEAL' && view.reveal && q.options && (
        <>
          {view.reveal.voided ? <p className="qz-explain">השאלה הזאת בוטלה, והיא לא נספרת לאף אחד.</p> : (
            <div style={{ textAlign: 'center' }}>
              {mine?.last && <span className={`qz-result ${mine.last.correct ? 'is-right' : 'is-wrong'}`}>{mine.last.correct ? <>✓ נכון! <span className="qz-result__pts">+<CountUp to={mine.last.points} /></span></> : answered ? 'לא הפעם. הבאה שלך!' : 'לא ענית הפעם'}</span>}
              {mine && mine.streak >= 2 && <p className="qz-streak"><span aria-hidden="true">🔥</span> רצף של <b className="num">{mine.streak}</b></p>}
            </div>
          )}
          <div className="qz-tiles">{q.options.map((o, i) => <AnswerTile key={o.id} o={o} i={i} chosen={!!answered?.includes(o.id)} state={view.reveal!.correct.includes(o.id) ? 'right' : 'dim'} pct={view.reveal!.dist.eligible ? Math.round(((view.reveal!.dist.counts[o.id] ?? 0) / view.reveal!.dist.eligible) * 100) : 0} />)}</div>
          <DistChart options={q.options} dist={view.reveal.dist} correct={view.reveal.correct} />
          {view.reveal.explanation && <p className="qz-explain">💡 {view.reveal.explanation}</p>}
          <Confetti run={!!mine?.last?.correct} />
        </>
      )}
    </>
  )
}

function Lobby({ view, bar }: { view: PublicView; bar?: boolean }) {
  const [floats, setFloats] = useState<{ k: number; e: string; x: number }[]>([])
  const react = (e: string) => { sound.play('tap'); const k = Date.now() + Math.random(); setFloats((f) => [...f.slice(-10), { k, e, x: 10 + Math.random() * 80 }]); setTimeout(() => setFloats((f) => f.filter((x) => x.k !== k)), 1900) }
  return (
    <div className="qz-center">
      <div style={{ display: 'grid', gap: 18, justifyItems: 'center' }}>
        <span className="qz-pill">⏳ חדר המתנה</span>
        <h1 className="qz-h1">{view.title}</h1>
        <div><span className="qz-count-n num">{view.players}</span><p className="qz-sub">משתתפים בחדר</p></div>
        <div className="qz-crowd" aria-label="מי כבר כאן">
          {view.lobby.map((p, i) => <div key={p.name + i} className="qz-crowd__p"><Avatar a={p.avatar} size={30} /><span>{p.name}</span></div>)}
        </div>
        {bar ? <p className="qz-sub">מחכים שהחידון יתחיל. שלחו חיוך למסך הגדול, כדי להראות שאתם כאן 👇</p> : <><p className="qz-sub">מחכים שהחידון יתחיל. בינתיים אפשר לשלוח עידוד:</p>
        <div className="qz-react">{['👏', '🔥', '😄', '💪', '🎉'].map((e) => <button key={e} onClick={() => react(e)} aria-label={`עידוד ${e}`}>{e}</button>)}</div></>}
      </div>
      <div className="qz-floaters" aria-hidden="true">{floats.map((f) => <span key={f.k} style={{ insetInlineStart: `${f.x}%` }}>{f.e}</span>)}</div>
    </div>
  )
}

function AvatarPick({ name, title, avatar, setAvatar, onJoin, busy, err, demo, campaignName }: { name: string; title: string; avatar: string; setAvatar: (a: string) => void; onJoin: () => void; busy: boolean; err: string; demo: boolean; campaignName: string }) {
  const p = parseAvatar(avatar)
  const set = (k: Partial<typeof p>) => { const n = { ...p, ...k }; setAvatar(avatarString(n.kind, n.color, n.acc)) }
  return (
    <Stage theme="classic">
      <main className="qz-main">
        <div className="qz-pick">
          <div style={{ textAlign: 'center' }}>
            {demo && <span className="qz-pill qz-pill--demo">הדגמה</span>}
            <p className="qz-sub">{campaignName}</p>
            <h1 className="qz-h1">{title}</h1>
            <p className="qz-sub">שלום {name}! בחרו דמות למשחק:</p>
          </div>
          <div className="qz-pick__hero"><Avatar a={avatar} size={140} label={`הדמות שלך: ${KIND_LABEL[p.kind]}`} /></div>
          <div className="qz-pick__grid" role="group" aria-label="דמות">
            {KINDS.map((k) => <button key={k} type="button" className="qz-chip" aria-pressed={p.kind === k} aria-label={KIND_LABEL[k]} onClick={() => set({ kind: k })}><Avatar a={avatarString(k, p.color, 0)} size={40} /></button>)}
          </div>
          <div className="qz-pick__row" role="group" aria-label="צבע">
            {PALETTE.map((c, i) => <button key={i} type="button" className="qz-swatch" aria-pressed={p.color === i} aria-label={`צבע ${i + 1}`} onClick={() => set({ color: i })}><svg viewBox="0 0 10 10" width="100%" height="100%" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={c[0]} /></svg></button>)}
          </div>
          <div className="qz-pick__row" role="group" aria-label="אביזר">
            {ACCESSORIES.map((_, i) => <button key={i} type="button" className="qz-chip" style={{ paddingInline: 12 }} aria-pressed={p.acc === i} onClick={() => set({ acc: i })}>{ACC_LABEL[i]}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="qz-btn qz-btn--ghost" type="button" onClick={() => setAvatar(randomAvatar())}>🎲 אקראי</button>
            <button className="qz-btn" type="button" onClick={onJoin} disabled={busy}>{busy ? 'נכנסים…' : 'כניסה לחידון 🔊'}</button>
          </div>
          {err && <p className="qz-ack is-wait" role="alert">{err}</p>}
          <p className="qz-sub" style={{ textAlign: 'center', fontSize: 'var(--fs-xs)' }}>הכניסה מפעילה צלילים במכשיר. אפשר לכבות אותם בכל רגע. אין צורך במצלמה או במיקרופון.</p>
        </div>
      </main>
    </Stage>
  )
}

function MixBar() {
  const [open, setOpen] = useState(false)
  const [m, setM] = useState<Mix>(sound.mix)
  const set = (k: keyof Mix, v: number) => { const n = { ...m, [k]: v }; setM(n); sound.apply(n) }
  return (
    <div style={{ padding: '0 16px 16px', display: 'grid', justifyItems: 'center', gap: 8 }}>
      <button className="qz-pill" onClick={() => setOpen((o) => !o)} aria-expanded={open}>🎚️ עוצמות</button>
      {open && (
        <div className="qz-mix">
          {([['voice', 'קול המנחה'], ['music', 'מוזיקה'], ['fx', 'אפקטים']] as const).map(([k, l]) => (
            <label key={k}>{l}<input type="range" min={0} max={1} step={0.05} value={m[k]} onChange={(e) => set(k, Number(e.target.value))} /></label>
          ))}
        </div>
      )}
    </div>
  )
}

function Summary({ view, mine, back, campaignName }: { view: PublicView; mine: MyView; back: string; campaignName: string }) {
  const [show, setShow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setShow(true), view.state === 'COMPLETED' ? 0 : 7000); return () => clearTimeout(t) }, [view.state])
  const total = view.question?.total ?? 0
  const data = useMemo(() => ({ name: mine.name, avatar: mine.avatar, quiz: view.title, campaign: campaignName, score: mine.score, correct: mine.correctCount, total, rank: mine.rank, achievements: mine.achievements }), [mine, view.title, campaignName, total])
  if (!show) return null
  return (
    <section className="qz-main" aria-label="הסיכום שלך">
      <div className="qz-summary">
        <Avatar a={mine.avatar} size={84} />
        <h2 style={{ margin: 0 }}>כל הכבוד, {mine.name}!</h2>
        <div className="qz-stats">
          <div><b className="num">{mine.score.toLocaleString('he-IL')}</b><small>נקודות בחידון</small></div>
          <div><b className="num">{mine.correctCount}{total ? `/${total}` : ''}</b><small>תשובות נכונות</small></div>
          <div><b className="num">{mine.rank ?? '—'}</b><small>מקום</small></div>
        </div>
        {mine.achievements.length > 0 && <ul>{mine.achievements.map((a) => <li key={a}>{a}</li>)}</ul>}
        {view.practice ? <p className="qz-sub">חידון התנסות: הנקודות לא נכנסות לקמפיין.</p> : mine.award ? <p><b>+{mine.award}</b> נקודות נכנסות לקמפיין{view.state === 'COMPLETED' ? '' : ' כשהמנחה יסיים את החידון'}</p> : null}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="qz-btn qz-btn--ghost" onClick={() => void downloadCard(data)}>⬇️ כרטיס הישג</button>
          <a className="qz-btn" href={back}>חזרה לקמפיין</a>
        </div>
      </div>
    </section>
  )
}
