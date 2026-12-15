/**
 * #/qtv/<code>: the projector / TV screen. Public data only (the same view every player gets): join code and QR in the
 * lobby, question and answers, timer, results, board, podium. Never host tools, never the correct answer before the
 * reveal. It plays music and effects (after one click) but NEVER the host's voice, so a projector in the same hall as
 * the host makes no echo.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { quizForCode } from '../../api/quiz'
import { link } from '../../lib/router'
import type { PublicView } from './engine'
import { Avatar } from './avatars'
import './answering.css'
import { phaseOf, AnswerTile, RevealSum, Board, Countdown, DistChart, HostBadge, Paused, Podium, Progress, Qr, Stage, TeamsBoard, Timer, useRemaining } from './ui'
import { clockOffset, startSync } from './sync'
import { sound } from './sound'
import { quizErr } from './text'
import { ReactionRain } from './Reactions'

const musicFor = (st: string) => (st === 'LOBBY' || st === 'STARTING' ? 'lobby' : st === 'QUESTION_INTRO' || st === 'QUESTION_OPEN' || st === 'QUESTION_LOCKED' ? 'question' : st === 'LEADERBOARD' || st === 'ANSWER_REVEAL' ? 'board' : st === 'PODIUM' || st === 'COMPLETED' ? 'podium' : 'lobby') as 'lobby' | 'question' | 'board' | 'podium'

export function ScreenPage({ code }: { code: string }) {
  const qa = quizForCode(code)
  const [v, setV] = useState<PublicView | null>(null)
  const [liveRx, setLiveRx] = useState<NonNullable<PublicView['reactions']>>([])
  const [err, setErr] = useState('')
  const [offset, setOffset] = useState(0)
  const [soundOn, setSoundOn] = useState(false)
  const ver = useRef(0)
  const take = useCallback((x: PublicView) => { if (x.version < ver.current) return; ver.current = x.version; setV(x); setOffset(clockOffset(x.serverNow)) }, [])
  useEffect(() => {
    if (!qa) { setErr('החידון לא זמין.'); return }
    let h: ReturnType<typeof startSync> | null = null, stop = false
    const fetchNow = async () => { const r = await qa.screen(code); take(r.view); return r.view.state }
    qa.screen(code).then((r) => { if (stop) return; take(r.view); h = startSync(r.channel, fetchNow, take, { keepPolling: true, onReact: (x) => setLiveRx((l) => [...l.filter((y) => Date.now() - y.at < 8000), { e: x.e, name: '', avatar: x.avatar, at: x.at }].slice(-12)) }) }, (e) => setErr(quizErr(e)))
    return () => { stop = true; h?.stop(); sound.stopAll() }
  }, [qa, code, take])
  // a sound effect the host fired: played once, only when the screen's sound is on
  const lastFx = useRef(0)
  useEffect(() => { const f = v?.fx; if (!f || f.at === lastFx.current) return; lastFx.current = f.at; if (soundOn) sound.play(f.k) }, [v?.fx, soundOn])
  const last = useRef('')
  useEffect(() => {
    if (!v || !soundOn || v.state === last.current) return
    last.current = v.state
    // music never stops: every phase has its loop (the host's voice is never played here)
    sound.setLoop(musicFor(v.state))
    if (v.state === 'ANSWER_REVEAL') sound.play('reveal')
    if (v.state === 'LEADERBOARD') sound.play('board')
    if (v.state === 'QUESTION_LOCKED') sound.play('lock')
  }, [v, soundOn])
  const remaining = useRemaining(v?.endsAt ?? null, offset)
  if (!v) return <Stage theme="classic"><div className="qz-center"><p className="qz-sub">{err || 'טוענים…'}</p></div></Stage>
  const q = v.question
  const url = link.quizUrl(v.code)
  return (
    <Stage theme={v.theme} className="qz-tv" phase={phaseOf(v.state)}>
      <header className="qz-top">
        <span className="qz-top__title">{v.title}</span>
        {v.media.mode !== 'none' && <HostBadge name={v.host.name} avatar={v.host.avatar} level={0} mic={v.media.live && v.media.micOn ? 'on' : 'off'} />}
        {!soundOn && <button className="qz-pill" onClick={() => { sound.unlock(); setSoundOn(true); sound.mix.voice = 0 }}>🔈 מוזיקה ואפקטים</button>}
        <span className="qz-pill">קוד: <b className="num">{v.code}</b> · <span className="num">{v.players}</span> משתתפים</span>
      </header>
      <main className="qz-main" style={{ width: 'min(1400px, 100%)' }}>
        {v.state === 'LOBBY' && (
          <div className="qz-center">
            <div style={{ display: 'grid', gap: 24, justifyItems: 'center' }}>
              <h1 className="qz-h1">{v.title}</h1>
              <div className="qz-joincard">
                <div className="qz-joincard__qr"><Qr text={url} size={220} /></div>
                <div className="qz-joincard__code"><small>הצטרפו עם קוד</small><b className="num">{v.code}</b></div>
              </div>
              <div><span className="qz-count-n num">{v.players}</span><p className="qz-sub">כבר בחדר</p></div>
              <div className="qz-crowd">{v.lobby.map((p, i) => <div key={p.name + i} className="qz-crowd__p"><Avatar a={p.avatar} size={64} /><span>{p.name}</span></div>)}</div>
            </div>
          </div>
        )}
        {v.state === 'STARTING' && <Countdown />}
        {v.state === 'PAUSED' && <Paused />}
        {(v.state === 'PODIUM' || v.state === 'COMPLETED') && <Podium rows={v.board ?? []} onStep={(s) => { if (!soundOn) return; if (s === 2) sound.play('drum'); if (s === 3) sound.play('win') }} />}
        {v.state === 'LEADERBOARD' && <><h2 className="qz-h1" style={{ textAlign: 'center' }}>🏆 המובילים</h2>{v.board && <Board rows={v.board} />}{v.teams && <TeamsBoard teams={v.teams} name={(id) => id} />}</>}
        {q && ['QUESTION_INTRO', 'QUESTION_OPEN', 'QUESTION_LOCKED', 'ANSWER_REVEAL'].includes(v.state) && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <Progress index={q.index} total={q.total} />
              {v.state === 'QUESTION_OPEN' && <Timer remainingMs={remaining} totalSec={q.timeSec} size={120} />}
            </div>
            {v.state === 'QUESTION_OPEN' && v.answered && <Answering n={v.answered.n} total={v.players} recent={v.answered.recent} />}
            {q.emoji && <span className="qz-q__emoji" aria-hidden="true">{q.emoji}</span>}
            <h1 className="qz-q" style={{ fontSize: 'clamp(28px, 4vw, 60px)' }}>{q.text}</h1>
            {v.reveal && <RevealSum dist={v.reveal.dist} big />}
            <div className={v.reveal ? 'qz-tv__reveal' : undefined}>
              {q.options && <div className="qz-tiles">{q.options.map((o, i) => <AnswerTile key={o.id} o={o} i={i} big state={v.reveal ? (v.reveal.correct.includes(o.id) ? 'right' : 'dim') : null} pct={v.reveal && v.reveal.dist.eligible ? Math.round(((v.reveal.dist.counts[o.id] ?? 0) / v.reveal.dist.eligible) * 100) : undefined} />)}</div>}
              {v.reveal && q.options && <DistChart options={q.options} dist={v.reveal.dist} correct={v.reveal.correct} sum={false} />}
            </div>
            {v.reveal?.explanation && <p className="qz-explain">💡 {v.reveal.explanation}</p>}
            {v.state === 'QUESTION_LOCKED' && <p className="qz-sub" style={{ textAlign: 'center' }}>⏱️ הזמן נגמר</p>}
          </>
        )}
        {v.state === 'CANCELLED' && <div className="qz-center"><h1 className="qz-h1">החידון בוטל</h1></div>}
      </main>
      {v.state === 'LOBBY' && <ReactionRain list={v.reactions?.length ? v.reactions : liveRx} />}
    </Stage>
  )
}

/** "X answered" and the latest names popping in, so the room feels the game is alive. */
function Answering({ n, total, recent }: { n: number; total: number; recent: { name: string; avatar: string }[] }) {
  return (
    <div className="qz-ans" role="status" aria-live="off">
      <span className="qz-pill">✍️ ענו <b className="num">{n}</b>/<span className="num">{total}</span></span>
      <span className="qz-ans__who">{recent.map((p, i) => <span key={p.name + n + i} className="qz-ans__p"><Avatar a={p.avatar} size={36} />{p.name}</span>)}</span>
    </div>
  )
}
