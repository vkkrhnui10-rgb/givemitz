/**
 * #/qtv/<code>: the projector / TV screen. Public data only (the same view every player gets): join code and QR in the
 * lobby, question and answers, timer, results, race, podium. Never the correct answer before the reveal. `tools` is the
 * host's own strip in one-screen mode (HostPage): the same public screen, with the next button in its top bar. It plays music and effects (after one click) but NEVER the host's voice, so a projector in the same hall as
 * the host makes no echo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { quizForCode } from '../../api/quiz'
import { link } from '../../lib/router'
import type { PublicView } from './engine'
import { phaseOf, HostBadge, Paused, Qr, TeamsBoard, useRemaining } from './ui'
import { clockOffset, startSync } from './sync'
import { sound } from './sound'
import { quizErr } from './text'
import { ReactionRain } from './Reactions'
import { fit } from './beat'
import { RAIN } from './stagefx'
import { CountIn, Crowd, Finish, lookOf, QuestionCard, Race, Show, Tile, useFx, usePrevBoard, useReveal, useShowSound, type Fan } from './show'

export function ScreenPage({ code, tools }: { code: string; tools?: ReactNode }) {
  const qa = quizForCode(code)
  const [v, setV] = useState<PublicView | null>(null)
  const [liveRx, setLiveRx] = useState<NonNullable<PublicView['reactions']>>([])
  const [err, setErr] = useState('')
  const [offset, setOffset] = useState(0)
  const [soundOn, setSoundOn] = useState(false)
  const ver = useRef(0)
  const take = useCallback((x: PublicView) => { if (x.version < ver.current) return; ver.current = x.version; setV(x); setOffset((o) => { const n = clockOffset(x.serverNow); return Math.abs(n - o) > 120 ? n : o }) }, [])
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
  const { gone, done } = useReveal(v, (k) => sound.play('out', k))
  useShowSound(v, soundOn, done, true)
  const prev = usePrevBoard(v)
  // the lobby's faces stay on the stage for the whole game; whoever answers and was not in the sample joins them
  const [fans, setFans] = useState<Fan[]>([])
  useEffect(() => {
    if (!v) return
    if (v.state === 'LOBBY') { setFans(v.lobby); return }
    const fresh = v.answered?.recent ?? []
    if (fresh.length) setFans((f) => { const add = fresh.filter((p) => !f.some((x) => x.name === p.name)); return add.length ? [...f, ...add].slice(0, 24) : f })
  }, [v])
  const joined = useRef(0)
  useEffect(() => { if (v?.state !== 'LOBBY') return; if (joined.current && v.players > joined.current) sound.play('join'); joined.current = v.players }, [v?.players, v?.state])
  const wake = () => { sound.unlock(); setSoundOn(true); sound.apply({ ...sound.mix, voice: 0, music: Math.max(sound.mix.music, 0.5), fx: Math.max(sound.mix.fx, 0.8) }) }
  // one-screen mode is opened by a click, so the browser already allows sound
  const own = !!tools
  useEffect(() => { if (own) wake() }, [own]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <Show theme="classic" phase="lobby" look="lobby" className="qs-tv"><main className="qs-mid"><h1 className="sr-only">מסך החידון</h1><p className="qs-note" role="status">{err || 'טוענים…'}</p></main></Show>
  const look = lookOf(v, done, v.reveal ? v.reveal.dist.correct > 0 : null)
  return (
    <Show theme={v.theme} phase={phaseOf(v.state)} look={look} offset={offset} className="qs-tv" fuse={v.state === 'QUESTION_OPEN' && v.endsAt ? { endsAt: v.endsAt, totalMs: (v.question?.timeSec ?? 20) * 1000 } : null}>
      <header className="qs-top">
        <b className="qs-top__t">{v.title}</b>
        {v.media.mode !== 'none' && <HostBadge name={v.host.name} avatar={v.host.avatar} level={0} mic={v.media.live && v.media.micOn ? 'on' : 'off'} />}
        {!soundOn && <button className="qs-pill is-call" onClick={wake}>🔈 הפעלת המוזיקה</button>}
        {v.state !== 'LOBBY' && <span className="qs-pill">קוד <b className="num" dir="ltr">{v.code.slice(0, 3)} {v.code.slice(3)}</b></span>}
        {tools}
      </header>
      <Scene v={v} offset={offset} gone={gone} done={done} prev={prev} fans={fans} />
      {v.state === 'LOBBY' && <ReactionRain list={v.reactions?.length ? v.reactions : liveRx} />}
    </Show>
  )
}

function Scene({ v, offset, gone, done, prev, fans }: { v: PublicView; offset: number; gone: Set<string>; done: boolean; prev: PublicView['board']; fans: Fan[] }) {
  const fx = useFx()
  const remaining = useRemaining(v.endsAt, offset)
  const q = v.question
  const sec = Math.ceil(remaining / 1000), low = v.state === 'QUESTION_OPEN' && remaining > 0 && remaining <= 5000
  useEffect(() => { if (low) sound.play('tick') }, [low, sec])
  // answers landing: a note that climbs, one per new answer (a burst of answers stays one sound)
  const n = v.answered?.n ?? 0, was = useRef(0)
  useEffect(() => { if (n > was.current && v.state === 'QUESTION_OPEN') sound.play('pop', n); was.current = n }, [n, v.state])
  const [lit, setLit] = useState<Set<string>>(new Set())
  useEffect(() => { setLit(new Set()) }, [q?.index])
  useEffect(() => { const r = v.answered?.recent; if (r?.length) setLit((s) => (r.every((p) => s.has(p.name)) ? s : new Set([...s, ...r.map((p) => p.name)]))) }, [v.answered])
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!done || v.state !== 'ANSWER_REVEAL' || v.reveal?.voided) return
    sound.play(v.reveal!.dist.correct > 0 ? 'hit' : 'slam')
    const el = grid.current?.querySelector('.is-hit'); if (!el) return
    const r = el.getBoundingClientRect(); fx.current?.burst((r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight, RAIN, 130, 1.25)
  }, [done, v.state, q?.index]) // eslint-disable-line react-hooks/exhaustive-deps
  const url = link.quizUrl(v.code), host = useMemo(() => url.replace(/^https?:\/\//, '').replace(/#.*$/, '').replace(/\/$/, ''), [url])
  if (v.state === 'LOBBY') return (
    <main className="qs-lobby">
      <h1>{v.title}</h1>
      <div className="qs-join">
        <Qr text={url} size={260} />
        <div><small>סורקים, או נכנסים ל-<bdi dir="ltr">{host}/#/q</bdi> עם הקוד</small><b className="num" dir="ltr">{v.code.slice(0, 3)} {v.code.slice(3)}</b><span className="qs-join__n"><b className="num" key={v.players}>{v.players}</b> {v.players === 1 ? 'משתתף בחדר' : 'משתתפים בחדר'}</span></div>
      </div>
      <Crowd fans={fans.length ? fans : v.lobby} names />
    </main>
  )
  if (v.state === 'STARTING') return <main className="qs-mid"><h1 className="sr-only">{v.title}</h1><CountIn onStep={(k) => sound.play(k ? 'count' : 'go')} /></main>
  if (v.state === 'PAUSED') return <main className="qs-mid"><h1 className="sr-only">{v.title}</h1><Paused /></main>
  if (v.state === 'CANCELLED') return <main className="qs-mid"><h1 className="qs-big">החידון בוטל</h1></main>
  if (v.state === 'PODIUM' || v.state === 'COMPLETED') return <main className="qs-mid"><h1 className="sr-only">{v.title}: המנצחים</h1><Finish rows={v.board ?? []} /></main>
  if (v.state === 'LEADERBOARD') return (
    <main className="qs-boardpage">
      <h1>המרוץ</h1>
      <Race key={q?.index} rows={v.board ?? []} prev={prev} />
      {v.teams && <TeamsBoard teams={v.teams} name={(id) => id} />}
    </main>
  )
  if (!q) return null
  const rev = v.reveal, ask = v.state === 'QUESTION_INTRO', good = rev && rev.dist.eligible ? rev.dist.correct / rev.dist.eligible : 0
  return (
    <main className={`qs-q is-${v.state.toLowerCase()}${rev && done ? ' is-done' : ''}`}>
      {ask && <QuestionCard key={q.index} index={q.index} total={q.total} double={q.points === 'double'} />}
      <div className="qs-ask">
        <div className="qs-ask__meta"><span className="qs-pill num" dir="ltr">{q.index + 1} / {q.total}</span>{q.points === 'double' && <span className="qs-pill is-x2">ניקוד כפול</span>}{q.kind === 'multi' && <span className="qs-pill">כמה תשובות נכונות</span>}</div>
        {q.emoji && <span className="qs-ask__e" aria-hidden="true">{q.emoji}</span>}
        <h1 data-fit={fit(q.text)}>{q.text}</h1>
      </div>
      {v.state === 'QUESTION_OPEN' && (
        <div className={`qs-clock${low ? ' is-low' : ''}`}><b key={low ? sec : 'n'} className="num" role="timer" aria-label={`נותרו ${sec} שניות`}>{sec}</b><span role="status" aria-live="off"><b className="num">{n}</b> מתוך <span className="num">{v.players}</span> ענו</span></div>
      )}
      {v.state === 'QUESTION_LOCKED' && <p className="qs-stamp" role="status">הזמן נגמר!</p>}
      {rev && !rev.voided && <p className="qs-sum" role="status">{done ? <><b className="num">{rev.dist.correct}</b> מתוך <b className="num">{rev.dist.eligible}</b> צדקו</> : 'התשובה הנכונה היא…'}</p>}
      {rev?.voided && <p className="qs-sum">השאלה הזאת בוטלה, והיא לא נספרת לאף אחד.</p>}
      {q.options && <div ref={grid} className="qs-tiles" data-n={q.options.length} data-kind={q.kind}>{q.options.map((o, i) => <Tile key={o.id} o={o} i={i} state={!rev ? 'open' : done && rev.correct.includes(o.id) ? 'hit' : gone.has(o.id) ? 'out' : 'wait'} pct={rev && done && rev.dist.eligible ? Math.round(((rev.dist.counts[o.id] ?? 0) / rev.dist.eligible) * 100) : undefined} />)}</div>}
      {rev?.explanation && done && <p className="qs-why">{rev.explanation}</p>}
      {fans.length > 0 && <Crowd fans={fans} lit={v.state === 'QUESTION_OPEN' ? lit : undefined} mood={rev && done ? (good >= 0.5 ? 'happy' : 'wow') : low || (rev && !done) ? 'wow' : 'calm'} />}
    </main>
  )
}
