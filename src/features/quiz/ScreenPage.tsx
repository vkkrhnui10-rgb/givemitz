/**
 * #/qtv/<code>: the projector / TV screen. Public data only (the same view every player gets): join code and QR in the
 * lobby, question and answers, timer, results, race, podium. Never the correct answer before the reveal. `tools` is the
 * host's own strip in one-screen mode (HostPage): the same public screen, with the next button in its top bar. It plays music and effects (after one click) but NEVER the host's voice, so a projector in the same hall as
 * the host makes no echo.
 */
import { TeamNames, useTeamNames } from './teamNames'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { quizForCode } from '../../api/quiz'
import { RateLimitedError, RejectedError } from '../../api/contracts'
import { link } from '../../lib/router'
import { useWakeLock } from '../../lib/useWakeLock'
import { useServerClock } from './clock'
import type { PublicView } from './engine'
import { phaseOf, HostBadge, Paused, Qr, TeamsBoard, useRemaining } from './ui'
import { startSync, untilItWorks } from './sync'
import { sound } from './sound'
import { quizErr } from './text'
import { byCharacter } from './anon'
import { ReactionRain } from './Reactions'
import { fit } from './beat'
import { RAIN } from './stagefx'
import { AllScores, CountIn, Crowd, Finish, lookOf, Names, Picture, QuestionCard, Race, Show, Tile, useFx, usePrevBoard, useReveal, useShowSound } from './show'

export function ScreenPage({ code, k, tools }: { code: string; k?: string; tools?: ReactNode }) {
  const qa = quizForCode(code)
  const [v, setV] = useState<PublicView | null>(null)
  // the campaign's own names of the groups: found by the code, only for a game of group against group
  const [slug, setSlug] = useState<string>(), teams = !!v?.teams
  useEffect(() => { if (!teams) return; let on = true; qa?.lookup(code).then((l) => { if (on && l) setSlug(l.slug) }, () => { /* the board says "group" */ }); return () => { on = false } }, [qa, code, teams])
  const teamName = useTeamNames(slug, teams)
  const [liveRx, setLiveRx] = useState<NonNullable<PublicView['reactions']>>([])
  const [err, setErr] = useState('')
  const { offset, sample, now } = useServerClock()
  const [soundOn, setSoundOn] = useState(false)
  const heard = useSyncExternalStore(sound.watch, sound.isOn)
  const newest = useRef<PublicView | null>(null)
  const again = useRef<(() => void) | null>(null)
  const take = useCallback((got: PublicView) => { const x = byCharacter(got); if (newest.current && x.version < newest.current.version) return; newest.current = x; setV(x); sample(x.serverNow) }, [sample])
  useEffect(() => {
    if (!qa) { setErr('החידון לא זמין.'); return }
    let h: ReturnType<typeof startSync> | null = null
    const fetchNow = async () => { const r = await qa.screen(code, k); take(r.view); return newest.current }
    const first = untilItWorks(() => qa.screen(code, k), (r) => { take(r.view); setErr(''); h = startSync(r.channel, fetchNow, take, { first: r.view, now, renew: async () => (await qa.screen(code, k)).channel, keepPolling: true, onReact: (x) => setLiveRx((l) => [...l.filter((y) => Date.now() - y.at < 8000), { e: x.e, name: '', avatar: x.avatar, at: x.at }].slice(-12)) }) }, (e, final) => { setErr(quizErr(e)); again.current = final ? null : first.now }, (e) => e instanceof RejectedError && !(e instanceof RateLimitedError))
    return () => { first.stop(); h?.stop(); sound.stopAll() }
  }, [qa, code, k, take, now])
  const framed = window.parent !== window
  useWakeLock(!!v && v.state !== 'COMPLETED' && v.state !== 'CANCELLED' && !framed)
  // a sound effect the host fired: played once, only when the screen's sound is on
  const lastFx = useRef(0)
  useEffect(() => { const f = v?.fx; if (!f || f.at === lastFx.current) return; lastFx.current = f.at; if (soundOn) sound.play(f.k) }, [v?.fx, soundOn])
  const { gone, done } = useReveal(v, (k) => sound.play('out', k))
  useShowSound(v, soundOn, done, true)
  const prev = usePrevBoard(v)
  const joined = useRef(0)
  useEffect(() => { if (v?.state !== 'LOBBY') return; if (joined.current && v.players > joined.current) sound.play('join'); joined.current = v.players }, [v?.players, v?.state])
  const wake = () => { sound.unlock(); setSoundOn(true); sound.apply({ ...sound.mix, voice: 0, music: Math.max(sound.mix.music, 0.5), fx: Math.max(sound.mix.fx, 0.8) }, false) }
  // the control room shows this screen inside it and may ask it to play (a click there counts as a click here)
  useEffect(() => {
    if (window.parent === window) return
    const on = (e: MessageEvent) => { if (e.origin !== location.origin || e.source !== window.parent || e.data?.t !== 'qz-sound') return; if (e.data.on) wake(); else { setSoundOn(false); sound.stopAll() } }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // one-screen mode is opened by a click, so the browser already allows sound
  const own = !!tools
  useEffect(() => { if (own) wake() }, [own]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <Show theme="classic" phase="lobby" look="lobby" className="qs-tv"><main className="qs-mid"><h1 className="sr-only">מסך החידון</h1><p className="qs-note" role="status">{err || 'טוענים…'}</p>{err && again.current && <p><button type="button" className="qs-btn" onClick={() => again.current?.()}>לנסות שוב</button></p>}</main></Show>
  const look = lookOf(v, done, v.reveal ? v.reveal.dist.correct > 0 : null)
  return (
    <TeamNames.Provider value={teamName}>
    <Show theme={v.theme} phase={phaseOf(v.state)} look={look} offset={offset} className="qs-tv" fuse={v.state === 'QUESTION_OPEN' && v.endsAt ? { endsAt: v.endsAt, totalMs: (v.question?.timeSec ?? 20) * 1000 } : null}>
      <header className="qs-top">
        <b className="qs-top__t">{v.title}</b>
        {v.media.mode !== 'none' && <HostBadge name={v.host.name} avatar={v.host.avatar} level={0} mic={v.media.live && v.media.micOn ? 'on' : 'off'} />}
        {(!soundOn || !heard) && !framed && <button className="qs-pill is-call" onClick={wake}>🔈 הפעלת המוזיקה</button>}
        {v.state !== 'LOBBY' && <span className="qs-pill">קוד <b className="num" dir="ltr">{v.code.slice(0, 3)} {v.code.slice(3)}</b></span>}
        {tools}
      </header>
      {v.namesHidden && <p className="qs-note qs-anon" role="note">מוצגות דמויות בלי שמות. לשמות, המנחה פותח את המסך מתוך חדר המנחה.</p>}
      <Scene v={v} offset={offset} gone={gone} done={done} prev={prev} />
      {v.state === 'LOBBY' && <ReactionRain list={v.reactions?.length ? v.reactions : liveRx} />}
    </Show>
    </TeamNames.Provider>
  )
}

function Scene({ v, offset, gone, done, prev }: { v: PublicView; offset: number; gone: Set<string>; done: boolean; prev: PublicView['board'] }) {
  const fx = useFx()
  const remaining = useRemaining(v.endsAt, offset)
  const q = v.question
  const sec = Math.ceil(remaining / 1000), low = v.state === 'QUESTION_OPEN' && remaining > 0 && remaining <= 5000
  useEffect(() => { if (low) sound.play('tick') }, [low, sec])
  // answers landing: a note that climbs, one per new answer (a burst of answers stays one sound)
  const n = v.answered?.n ?? 0, was = useRef(0)
  useEffect(() => { if (n > was.current && v.state === 'QUESTION_OPEN') sound.play('pop', n); was.current = n }, [n, v.state])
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
        <div><small>סורקים, או נכנסים ל-<bdi dir="ltr">{host}/#/q</bdi> עם הקוד</small>{v.host?.phone && <small>בלי אינטרנט? מתקשרים ל-<bdi className="num" dir="ltr">{v.host.phone}</bdi> ומקישים את הקוד</small>}<b className="num" dir="ltr">{v.code.slice(0, 3)} {v.code.slice(3)}</b><span className="qs-join__n"><b className="num" key={v.players}>{v.players}</b> {v.players === 1 ? 'משתתף בחדר' : 'משתתפים בחדר'}</span></div>
      </div>
      <Crowd fans={v.lobby} />
    </main>
  )
  if (v.state === 'STARTING') return <main className="qs-mid"><h1 className="sr-only">{v.title}</h1><CountIn onStep={(k) => sound.play(k ? 'count' : 'go')} /></main>
  if (v.state === 'PAUSED') return <main className="qs-mid"><h1 className="sr-only">{v.title}</h1><Paused /></main>
  if (v.state === 'CANCELLED') return <main className="qs-mid"><h1 className="qs-big">החידון בוטל</h1></main>
  if (v.state === 'COMPLETED' && v.all?.some((x) => x.score > 0)) return <main className="qs-mid"><h1 className="sr-only">{v.title}</h1><AllScores rows={v.all} /></main>
  if (v.state === 'PODIUM' || v.state === 'COMPLETED') return <main className="qs-mid"><h1 className="sr-only">{v.title}: המנצחים</h1><Finish rows={v.board ?? []} /></main>
  if (v.state === 'LEADERBOARD') return (
    <main className="qs-boardpage">
      <h1>המרוץ</h1>
      <Race key={q?.index} rows={v.board ?? []} prev={prev} />
      {v.teams && <TeamsBoard teams={v.teams} />}
    </main>
  )
  if (!q) return null
  const rev = v.reveal, ask = v.state === 'QUESTION_INTRO'
  return (
    <main className={`qs-q is-${v.state.toLowerCase()}${rev && done ? ' is-done' : ''}`}>
      {ask && <QuestionCard key={q.index} index={q.index} total={q.total} double={q.points === 'double'} />}
      <div className="qs-ask">
        <div className="qs-ask__meta"><span className="qs-pill num" dir="ltr">{q.index + 1} / {q.total}</span>{q.points === 'double' && <span className="qs-pill is-x2">ניקוד כפול</span>}{q.kind === 'multi' && <span className="qs-pill">כמה תשובות נכונות</span>}</div>
        {q.image ? <Picture image={q.image} /> : q.emoji && <span className="qs-ask__e" aria-hidden="true">{q.emoji}</span>}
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
      {v.state === 'QUESTION_OPEN' && <Names key={q.index} fresh={v.answered?.recent ?? []} n={n} of={v.players} />}
    </main>
  )
}
