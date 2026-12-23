/** The show: stage, answers, reveal, race and podium. Used by the big screen and by the phones; every word is also readable without any motion. */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import type { PublicView, QOption, QuestionImage, Theme } from './engine'
import { Avatar, avatarColor } from './avatars'
import { CountUp, SHAPE_NAME } from './ui'
import { beatDelay, podiumActs, raceNews, raceRows, revealPlan } from './beat'
import { RAIN, StageFx, type Look } from './stagefx'
import { sound } from './sound'
import './show.css'

export const still = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
type BoardRow = NonNullable<PublicView['board']>[number]
const nf = (n: number) => n.toLocaleString('he-IL')

const Fx = createContext<RefObject<StageFx | null>>({ current: null })
export const useFx = () => useContext(Fx)

/**
 * The frame around the question is the time that is left: read on every frame from the same clock as the number (endsAt and
 * the server offset), and drawn along the edge itself, so half the time is half the way round on a tall phone and on a wide
 * screen alike. It is information, not decoration, so it also runs where animations are switched off.
 */
function Fuse({ endsAt, totalMs, offset }: { endsAt: number; totalMs: number; offset: number }) {
  const bar = useRef<SVGRectElement>(null)
  useLayoutEffect(() => {
    const total = Math.max(totalMs, endsAt - (Date.now() + offset), 1)
    let raf = 0
    const draw = () => {
      const left = Math.max(endsAt - (Date.now() + offset), 0), el = bar.current
      if (el) { el.style.strokeDashoffset = String(100 * (1 - left / total)); el.dataset.t = left <= 5000 ? 'low' : left > total / 2 ? 'full' : 'mid' }
      if (left > 0) raf = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [endsAt, totalMs, offset])
  return <svg className="qs-fuse" aria-hidden="true"><rect className="qs-fuse__track" width="100%" height="100%" /><rect ref={bar} width="100%" height="100%" pathLength={100} /></svg>
}

/** Stage frame, lights and the fuse. While a question is open the frame itself burns down: the whole hall sees how much time is left. */
export function Show({ theme, phase, look, offset = 0, fuse, className = '', style, children }: { theme: Theme; phase: string; look: Look; offset?: number; fuse?: { endsAt: number; totalMs: number } | null; className?: string; style?: CSSProperties; children: ReactNode }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const fx = useRef<StageFx | null>(null)
  useLayoutEffect(() => {
    if (!cv.current) return
    const f = (fx.current = new StageFx(cv.current, still()))
    f.paint(); f.start()
    const on = () => { f.size(); f.paint() }
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('resize', on); f.stop(); fx.current = null }
  }, [])
  useEffect(() => { fx.current?.theme(theme); sound.theme(theme) }, [theme])
  useEffect(() => { fx.current?.go(look); fx.current?.paint() }, [look, phase, theme])
  useEffect(() => { if (fx.current) fx.current.offset = offset; sound.clock(offset) }, [offset])
  // one shared beat for every pulsing thing on every device (set once per clock measurement, so nothing jumps while playing)
  const bd = useMemo(() => `${beatDelay(offset)}ms`, [offset])
  return (
    <Fx value={fx}>
      <div className={`qz-stage qs ${className}`} data-theme={theme} data-phase={phase} data-look={look} dir="rtl" style={{ '--bd': bd, ...style } as CSSProperties}>
        <canvas ref={cv} className="qs-lights" aria-hidden="true" />
        {fuse && <Fuse {...fuse} offset={offset} />}
        {children}
      </div>
    </Fx>
  )
}

const SHAPE_PATH = ['M50 12 92 86H8Z', 'M50 6 94 50 50 94 6 50Z', 'M50 8a42 42 0 1 0 0 84 42 42 0 1 0 0-84Z', 'M14 14h72v72H14Z', 'M50 5 63 37 97 39 70 60 80 94 50 75 20 94 30 60 3 39 37 37Z', 'M50 5 90 28V72L50 95 10 72V28Z']
export const Shape = ({ i, className }: { i: number; className?: string }) => <svg viewBox="0 0 100 100" className={className} aria-hidden="true"><path d={SHAPE_PATH[i % 6]} fill="currentColor" strokeLinejoin="round" stroke="currentColor" strokeWidth="7" /></svg>

export type TileState = 'open' | 'ready' | 'out' | 'hit' | 'wait'
/** One answer. Colour, shape and text always together; the state is also said in words. */
export function Tile({ o, i, state, mine, picked, pct, onClick, disabled }: { o: QOption; i: number; state: TileState; mine?: boolean; picked?: boolean; pct?: number; onClick?: () => void; disabled?: boolean }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} disabled={onClick ? disabled : undefined} aria-pressed={onClick ? !!picked : undefined} className={`qs-tile c${i + 1} is-${state}${picked ? ' is-picked' : ''}${mine ? ' is-mine' : ''}`} style={{ '--i': i, '--pct': `${pct ?? 0}%` } as CSSProperties}
      aria-label={`${SHAPE_NAME[i]}: ${o.text}${state === 'hit' ? ' (התשובה הנכונה)' : ''}${mine ? ' (התשובה שלך)' : ''}${pct !== undefined ? `, ${pct} אחוז` : ''}`}>
      {pct !== undefined && <i className="qs-tile__bar" />}
      <Shape i={i} className="qs-tile__shape" />
      <span className="qs-tile__text">{o.text}</span>
      {mine && <small className="qs-tile__mine">שלך</small>}
      {pct !== undefined && <b className="num qs-tile__pct"><CountUp to={pct} ms={700} />%</b>}
      {state === 'hit' && <span className="qs-tile__ok" aria-hidden="true">✓</span>}
    </Tag>
  )
}

/** The reveal in beats: who already left the stage, and whether the right answer was hit. Same rhythm on the screen and on the phones. */
export function useReveal(v: PublicView | null, onOut?: (k: number) => void): { gone: Set<string>; done: boolean } {
  const key = v?.state === 'ANSWER_REVEAL' && v.reveal && v.question?.options ? `${v.runId}:${v.question.index}` : ''
  const [st, setSt] = useState<{ key: string; n: number; done: boolean }>({ key: '', n: 0, done: false })
  const plan = useMemo(() => (key ? revealPlan(v!.question!.options!, v!.reveal!.correct, v!.reveal!.dist) : null), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const cb = useRef(onOut); cb.current = onOut
  const voided = !!v?.reveal?.voided
  useEffect(() => {
    if (!plan) return
    if (still() || voided) { setSt({ key, n: plan.out.length, done: true }); return }
    setSt({ key, n: 0, done: false })
    const ts = plan.out.map((o, k) => setTimeout(() => { setSt((s) => ({ ...s, n: k + 1 })); cb.current?.(k) }, o.at))
    ts.push(setTimeout(() => setSt((s) => ({ ...s, done: true })), plan.hitAt))
    return () => ts.forEach(clearTimeout)
  }, [key, plan, voided])
  if (!plan || st.key !== key) return { gone: new Set(), done: false }
  return { gone: new Set(plan.out.slice(0, st.n).map((o) => o.id)), done: st.done }
}

/** 3, 2, 1. The number lands on the whole stage. */
export function CountIn({ onStep }: { onStep?: (n: number) => void }) {
  const [n, setN] = useState(3)
  const cb = useRef(onStep); cb.current = onStep
  useEffect(() => { cb.current?.(n); if (n === 0) return; const t = setTimeout(() => setN(n - 1), 800); return () => clearTimeout(t) }, [n])
  return <div className="qs-count" data-n={n} aria-live="assertive"><i key={`r${n}`} aria-hidden="true" /><b key={n} className="num">{n || 'יאללה!'}</b></div>
}

/** "Question 3 of 7" slams in for a moment before the question itself. A double question announces itself here. */
export function QuestionCard({ index, total, double }: { index: number; total: number; double: boolean }) {
  const [on, setOn] = useState(!still())
  useEffect(() => { const t = setTimeout(() => setOn(false), double ? 2100 : 1500); return () => clearTimeout(t) }, [double])
  if (!on) return null
  return <div className={`qs-card${double ? ' is-double' : ''}`} aria-hidden="true"><div><small>שאלה</small><b className="num">{index + 1}</b><small className="num">{double ? 'ניקוד כפול' : index + 1 === total ? 'האחרונה!' : `מתוך ${total}`}</small></div></div>
}

export interface Fan { name: string; avatar: string }
/** The players' characters, standing on the stage floor and moving on the beat. */
export function Crowd({ fans }: { fans: Fan[] }) {
  const n = fans.length, size = n <= 7 ? 'l' : n <= 14 ? 'm' : 's'
  return (
    <ul className={`qs-crowd is-${size}`} aria-label="מי כאן">
      {fans.map((p, i) => <li key={p.name + p.avatar} style={{ '--k': i % 4 } as CSSProperties}><span><Avatar a={p.avatar} size={100} /></span><b>{p.name}</b></li>)}
    </ul>
  )
}

/**
 * Whoever answered: the name jumps in at the bottom, rises along the side of the stage and is gone. Many rise together, each in a
 * lane of its own, so names never cover each other; they pass behind the question and the answers. Under the answers a bar fills,
 * and until the first answer it says what to do. (The count beside the clock says it all to a screen reader.)
 */
// the two outer lanes go all the way up; the inner ones end under the question, so they never cross its words
const LANES = [{ right: '1.5%', '--up': '-66vh' }, { left: '1.5%', '--up': '-66vh' }, { right: '18%', '--up': '-40vh' }, { left: '18%', '--up': '-40vh' }] as CSSProperties[]
const LANE_GAP = 760
export function Names({ fresh, n, of }: { fresh: Fan[]; n: number; of: number }) {
  const seen = useRef(new Set<string>()), free = useRef(LANES.map(() => 0))
  const [up, setUp] = useState<{ k: number; name: string; color: string; lane: number; ms: number }[]>([])
  useEffect(() => {
    const now = performance.now()
    const add = fresh.filter((p) => !seen.current.has(p.name)).map((p, i) => {
      seen.current.add(p.name)
      // the lane that has been empty the longest; a crowd that answers together goes up one after the other
      const lane = free.current.indexOf(Math.min(...free.current)), at = Math.max(now + i * 90, free.current[lane])
      free.current[lane] = at + LANE_GAP
      return { k: seen.current.size, name: p.name, color: avatarColor(p.avatar), lane, ms: Math.round(at - now) }
    })
    if (add.length) setUp((l) => [...l, ...add])
  }, [fresh])
  const all = of > 0 && n >= of
  return (
    <>
      <ul className="qs-names" aria-hidden="true">{up.map((x) => <li key={x.k} style={{ ...LANES[x.lane], '--ms': `${x.ms}ms`, '--c': x.color } as CSSProperties} onAnimationEnd={() => setUp((l) => l.filter((y) => y.k !== x.k))}><i /><b>{x.name}</b></li>)}</ul>
      <div className="qs-in" aria-hidden="true">
        <span className="qs-in__bar"><i key={n} style={{ '--w': of ? Math.min(n / of, 1) : 0 } as CSSProperties} /></span>
        <p className={`qs-press${all ? ' is-all' : ''}`} key={all ? 'all' : n ? 'some' : 'none'}>{all ? 'כולם ענו! 🎉' : n === 0 && <><span>👆</span> עונים עכשיו בטלפון!</>}</p>
      </div>
    </>
  )
}

/** At the reveal: the names of whoever was right, the fastest first. */
export function RightNames({ names, total }: { names: string[]; total: number }) {
  const shown = names.slice(0, 8)
  if (!shown.length) return null
  return <ul className="qs-right" aria-label="מי צדק">{shown.map((x, i) => <li key={x} style={{ '--k': i } as CSSProperties}><b>{x}</b></li>)}{total > shown.length && <li style={{ '--k': shown.length } as CSSProperties} className="is-more">ועוד {total - shown.length}</li>}</ul>
}

/** The last screen: everybody's score, page after page. Everyone sees their own name up there. */
const PAGE = 15
export function AllScores({ rows }: { rows: NonNullable<PublicView['all']> }) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const [at, setAt] = useState(0)
  useEffect(() => { if (pages < 2) return; const t = setInterval(() => setAt((x) => (x + 1) % pages), 7000); return () => clearInterval(t) }, [pages])
  return (
    <div className="qs-all">
      <h2>הניקוד של כולם</h2>
      <ol key={at} style={{ '--rows': Math.ceil(Math.min(PAGE, rows.length) / 3) } as CSSProperties}>{rows.slice(at * PAGE, (at + 1) * PAGE).map((x, i) => <li key={x.name + i} style={{ '--k': i } as CSSProperties} className={x.rank <= 3 ? 'is-top' : ''}><i className="num">{x.rank}</i><b>{x.name}</b><span className="num">{nf(x.score)}</span></li>)}</ol>
      {pages > 1 && <p className="qs-all__dots" aria-hidden="true">{Array.from({ length: pages }, (_, i) => <i key={i} className={i === at ? 'is-on' : ''} />)}</p>}
    </div>
  )
}

/** The picture of a question. If it does not load, its description stays (the question can still be read and answered). */
export function Picture({ image }: { image: QuestionImage }) {
  const [bad, setBad] = useState(false)
  return bad ? (image.alt ? <p className="qs-note">{image.alt}</p> : null) : <img className="qs-ask__p" src={image.url} alt={image.alt} decoding="async" onError={() => setBad(true)} />
}

/** The board of the question before this one, so a race can start from where everybody stood. */
export function usePrevBoard(v: PublicView | null): BoardRow[] | null {
  const seen = useRef<{ q: number; prev: BoardRow[] | null; cur: BoardRow[] | null }>({ q: -1, prev: null, cur: null })
  if (v?.state === 'LEADERBOARD' && v.board && v.question && v.question.index !== seen.current.q) seen.current = { q: v.question.index, prev: seen.current.cur, cur: v.board }
  return seen.current.prev
}

/** The leaderboard as a race: everyone starts where they stood, then runs to the new place while the points count up. */
export function Race({ rows, prev, me, onGo }: { rows: BoardRow[]; prev: BoardRow[] | null; me?: string; onGo?: () => void }) {
  const list = useMemo(() => raceRows(prev, rows), [prev, rows])
  const [go, setGo] = useState(still())
  const cb = useRef(onGo); cb.current = onGo
  useEffect(() => { if (still()) return; const t = setTimeout(() => { setGo(true); cb.current?.() }, prev?.length ? 1000 : 250); return () => clearTimeout(t) }, [prev])
  if (!rows.length) return <p className="qs-note">עוד אף אחד לא צבר נקודות. השאלה הבאה פותחת את המרוץ!</p>
  const top = Math.max(...rows.map((r) => r.score), 1), was = Math.max(...list.map((r) => r.fromScore), 1), n = Math.max(rows.length, 3)
  const news = raceNews(prev, rows)
  return (
    <>
      <p className={`qs-news${go && news ? ' is-on' : ''}`} role="status">{go ? news : ''}</p>
      <ol className={`qs-race${go ? ' is-go' : ''}`} style={{ '--n': n } as CSSProperties} aria-label="טבלת המובילים">
        {list.map((r, i) => {
          const place = go ? i : r.fromPlace ?? n + list.slice(0, i).filter((x) => x.fromPlace === null).length, score = go ? r.score : r.fromScore
          return (
            <li key={r.name + r.avatar} className={`${r.name === me ? 'is-me' : ''}${go && i === 0 ? ' is-first' : ''}${!go && r.fromPlace === null ? ' is-new' : ''}`} style={{ '--p': place, '--w': go ? r.score / top : r.fromScore / was, '--lane': avatarColor(r.avatar) } as CSSProperties}>
              <b className="num qs-race__rank">{go ? r.rank : r.fromPlace === null ? '' : r.fromPlace + 1}</b>
              <div className="qs-race__lane"><span className="qs-race__name">{r.name}{go && r.up > 0 && <em className="num" aria-label={`עלה ${r.up} מקומות`}>▲{r.up}</em>}</span><i className="qs-race__bar"><span><Avatar a={r.avatar} size={100} mood={go && (r.up > 0 || i === 0) ? 'happy' : 'calm'} /></span></i></div>
              <b className="num qs-race__score"><CountUp from={r.fromScore} to={score} ms={1000} /></b>
            </li>
          )
        })}
      </ol>
    </>
  )
}

/** Third, second, a drum roll with searching lights, and the winner. Ties share a step; only people who scored are on stage. */
export function Finish({ rows, quiet }: { rows: BoardRow[]; quiet?: boolean }) {
  const fx = useFx()
  const acts = useMemo(() => podiumActs(rows), [rows.length > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  const [k, setK] = useState(still() ? acts.length - 1 : 0)
  const act = acts[Math.min(k, acts.length - 1)].a
  useEffect(() => { const ms = acts[k]?.ms; if (!ms || k >= acts.length - 1) return; const t = setTimeout(() => setK(k + 1), ms); return () => clearTimeout(t) }, [k, acts])
  useEffect(() => {
    const f = fx.current
    f?.go(act === 'winner' ? 'winner' : act === 'drum' ? 'search' : 'podium')
    if (act === 'winner') { f?.burst(0.5, 0.42, RAIN, 170, 1.5); f?.rain(9000) } else if (act === 'second' || act === 'third') setTimeout(() => f?.burst(act === 'second' ? 0.7 : 0.3, 0.5, RAIN, 50, 0.8), 550)
    if (act === 'winner') { sound.setLoop('podium'); sound.play('win') } else sound.setLoop('suspense')
    if (quiet) return
    if (act === 'second' || act === 'third') sound.play('rise')
    if (act === 'drum') sound.play('drum', 3)
  }, [act, fx, quiet])
  const passed = (a: string) => acts.findIndex((x) => x.a === a) >= 0 && k >= acts.findIndex((x) => x.a === a)
  const at = (rank: number) => rows.filter((r) => r.rank === rank && r.score > 0)
  const spot = (rank: 1 | 2 | 3, on: boolean) => {
    const who = at(rank)
    if (!who.length) return <div className="qs-pod__p" aria-hidden="true" />
    return (
      <div className={`qs-pod__p r${rank}${on ? ' is-on' : ''}`}>
        <div className="qs-pod__who">{on && who.slice(0, 3).map((r) => <div key={r.name}><span className={who.length > 1 ? 'is-shared' : ''}><Avatar a={r.avatar} size={100} mood="happy" /></span><b>{r.name}</b><small className="num">{nf(r.score)}</small></div>)}{on && who.length > 3 && <small>ועוד {who.length - 3}</small>}</div>
        <div className="qs-pod__block"><b className="num">{rank}</b></div>
      </div>
    )
  }
  const win = at(1), rest = rows.filter((r) => r.rank > 3 && r.score > 0)
  if (!win.length) return <div className="qs-pod"><h2 className="qs-pod__title">כל הכבוד לכולם!</h2><p className="qs-note">תודה ששיחקתם.</p></div>
  return (
    <div className={`qs-pod is-${act}`} aria-live="polite">
      <h2 className="qs-pod__title">{act === 'winner' ? (win.length > 1 ? 'המקום הראשון, יחד!' : win[0].name) : act === 'drum' ? 'ובמקום הראשון…' : 'המנצחים'}</h2>
      <div className="qs-pod__row">{spot(2, passed('second'))}{spot(1, act === 'winner')}{spot(3, passed('third'))}</div>
      {rest.length > 0 && <ul className={`qs-pod__rest${passed('rest') ? ' is-on' : ''}`}>{passed('rest') && rest.map((r) => <li key={r.name}><b className="num">{r.rank}</b><Avatar a={r.avatar} size={36} /><span>{r.name}</span><small className="num">{nf(r.score)}</small></li>)}</ul>}
    </div>
  )
}
/** how long the whole podium takes, for what comes after it */
export const finishMs = (rows: BoardRow[]) => podiumActs(rows).reduce((s, a) => s + a.ms, 0)

const BIG: Partial<Record<PublicView['state'], Look>> = { LOBBY: 'lobby', STARTING: 'suspense', QUESTION_INTRO: 'listen', QUESTION_OPEN: 'question', QUESTION_LOCKED: 'locked', LEADERBOARD: 'board', PODIUM: 'podium', COMPLETED: 'podium', PAUSED: 'locked' }
export const lookOf = (v: PublicView, done: boolean, right?: boolean | null): Look => (v.state === 'ANSWER_REVEAL' ? (!done ? 'suspense' : right === false ? 'wrong' : 'right') : BIG[v.state] ?? 'lobby')

/** Music and effects per phase. `solo` = this device is the only speaker (a player at home); in the hall the screen carries the show. */
export function useShowSound(v: PublicView | null, on: boolean, done: boolean, solo: boolean) {
  const last = useRef('')
  const state = v?.state, idx = v?.question?.index ?? -1
  useEffect(() => {
    if (!v || !on) return
    sound.deadline(v.state === 'QUESTION_OPEN' ? v.endsAt : null, (v.question?.timeSec ?? 0) * 1000)
  }, [v, on])
  useEffect(() => {
    if (!v || !on) return
    const key = `${state}:${idx}`; if (key === last.current) return
    last.current = key
    if (state === 'LOBBY') sound.setLoop('lobby')
    else if (state === 'STARTING' || state === 'ANSWER_REVEAL') sound.setLoop('suspense')
    else if (state === 'QUESTION_INTRO') { sound.setLoop('listen'); if (solo) sound.play(v.question?.points === 'double' ? 'double' : 'slam') }
    else if (state === 'QUESTION_OPEN') { sound.setLoop('question'); if (solo) sound.play('go') }
    else if (state === 'QUESTION_LOCKED') { sound.setLoop(null); if (solo) sound.play('lock') }
    else if (state === 'LEADERBOARD') { sound.setLoop('board'); if (solo) sound.play('board') }
    else if (state === 'PAUSED' || state === 'CANCELLED') sound.setLoop(null)
  }, [v, on, state, idx, solo])
  useEffect(() => { if (on && done && state === 'ANSWER_REVEAL') sound.setLoop('listen') }, [on, done, state])
}
