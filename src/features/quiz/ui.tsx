/** Shared GiveMitz Live pieces: stage, timer, answer tiles, board, distribution, podium, confetti, countdown, host badge. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Distribution, PublicView, QOption, TeamStanding, Theme } from './engine'
import { Avatar } from './avatars'
import './quiz.css'

export const SHAPES = ['▲', '◆', '●', '■', '★', '⬢']
export const SHAPE_NAME = ['משולש', 'מעוין', 'עיגול', 'ריבוע', 'כוכב', 'משושה']
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** which neon colour the stage frame wears: calm violet in the lobby, hot pink while a question is open, blue at the reveal, gold on the podium */
export const phaseOf = (state: string | undefined) => state === 'QUESTION_OPEN' || state === 'QUESTION_LOCKED' || state === 'QUESTION_INTRO' ? 'question' : state === 'ANSWER_REVEAL' ? 'reveal' : state === 'PODIUM' || state === 'COMPLETED' ? 'podium' : state === 'LEADERBOARD' ? 'board' : 'lobby'
export function Stage({ theme, children, className = '', phase = 'lobby' }: { theme: Theme; children: ReactNode; className?: string; phase?: string }) {
  return <div className={`qz-stage ${className}`} data-theme={theme} data-phase={phase} dir="rtl"><span className="qz-chase" aria-hidden="true" /><span className="qz-lamps" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>{children}</div>
}

/** Remaining ms on THIS device, from the server's endsAt and the measured clock offset. Re-renders ~10 times a second. */
export function useRemaining(endsAt: number | null, offset: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (endsAt === null) return
    let raf = 0, last = 0
    const loop = (t: number) => { if (t - last > 100) { last = t; setNow(Date.now()) } raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [endsAt])
  return endsAt === null ? 0 : Math.max(endsAt - (now + offset), 0)
}

export function Timer({ remainingMs, totalSec, size = 92 }: { remainingMs: number; totalSec: number; size?: number }) {
  const s = Math.ceil(remainingMs / 1000)
  const f = Math.min(remainingMs / (totalSec * 1000), 1)
  const r = 42, c = 2 * Math.PI * r
  return (
    <div className={`qz-timer${s <= 5 && remainingMs > 0 ? ' is-low' : ''}`} style={{ width: size, height: size }} role="timer" aria-label={`נותרו ${s} שניות`}>
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r={r} className="qz-timer__bg" /><circle cx="50" cy="50" r={r} className="qz-timer__fg" strokeDasharray={c} strokeDashoffset={c * (1 - f)} /></svg>
      <b className="num">{s}</b>
    </div>
  )
}

export function Progress({ index, total }: { index: number; total: number }) {
  return (
    <div className="qz-progress" aria-label={`שאלה ${index + 1} מתוך ${total}`}>
      <span className="num">{index + 1}/{total}</span>
      <div className="qz-progress__bar"><i style={{ width: `${((index + 1) / total) * 100}%` }} /></div>
    </div>
  )
}

export function AnswerTile({ o, i, chosen, state, onClick, disabled, big, pct }: { o: QOption; i: number; chosen?: boolean; state?: 'right' | 'wrong' | 'dim' | null; onClick?: () => void; disabled?: boolean; big?: boolean; pct?: number }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} className={`qz-tile qz-tile--${i + 1}${chosen ? ' is-chosen' : ''}${state ? ` is-${state}` : ''}${big ? ' is-big' : ''}`} onClick={onClick} disabled={onClick ? disabled : undefined} style={{ '--i': i } as React.CSSProperties}
      aria-pressed={onClick ? !!chosen : undefined} aria-label={`${SHAPE_NAME[i]}: ${o.text}${state === 'right' ? ' (התשובה הנכונה)' : ''}`}>
      <span className="qz-tile__shape" aria-hidden="true">{SHAPES[i]}</span>
      <span className="qz-tile__text">{o.text}</span>
      {pct !== undefined && <span className="qz-tile__pct num" aria-label={`${pct} אחוז`}>{pct}%</span>}
      {state === 'right' && <span className="qz-tile__mark" aria-hidden="true">✓</span>}
    </Tag>
  )
}

export function Board({ rows, me }: { rows: NonNullable<PublicView['board']>; me?: string }) {
  if (!rows.length) return <p className="qz-sub qz-board__empty">עוד אף אחד לא צבר נקודות. השאלה הבאה פותחת את המרוץ! 🏁</p>
  return (
    <ol className="qz-board" aria-label="טבלת המובילים">
      {rows.map((r, i) => (
        <li key={r.name + r.rank} className={`qz-board__row${me && r.name === me ? ' is-me' : ''}`} style={{ animationDelay: `${i * 90}ms` }}>
          <span className="qz-board__rank num">{r.rank}</span>
          <Avatar a={r.avatar} size={40} />
          <span className="qz-board__name">{r.name}</span>
          {r.up > 0 && <span className="qz-board__up" aria-label={`עלה ${r.up} מקומות`}>▲{r.up}</span>}
          <b className="num qz-board__score"><CountUp to={r.score} /></b>
        </li>
      ))}
    </ol>
  )
}

export function TeamsBoard({ teams, name }: { teams: TeamStanding[]; name: (id: string) => string }) {
  const max = Math.max(...teams.map((t) => t.score), 1)
  return (
    <ol className="qz-teams" aria-label="דירוג הקבוצות">
      {teams.slice(0, 6).map((t) => (
        <li key={t.teamId}><span className="num">{t.rank}</span><span>{name(t.teamId)}</span><div className="qz-teams__bar"><i style={{ width: `${(t.score / max) * 100}%` }} /></div><b className="num">{t.score}</b></li>
      ))}
    </ol>
  )
}

export function CountUp({ to, ms = 900 }: { to: number; ms?: number }) {
  const [v, setV] = useState(reduced() ? to : 0)
  const from = useRef(0)
  useEffect(() => {
    if (reduced()) { setV(to); return }
    const start = performance.now(), a = from.current
    let raf = 0
    const step = (t: number) => { const k = Math.min((t - start) / ms, 1); const e = 1 - Math.pow(1 - k, 3); setV(Math.round(a + (to - a) * e)); if (k < 1) raf = requestAnimationFrame(step); else from.current = to }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to, ms])
  return <>{v.toLocaleString('he-IL')}</>
}

/** Answer distribution: every option with count and percent of ELIGIBLE players (those in the room when it closed). */
export function DistChart({ options, dist, correct, sum = true }: { options: QOption[]; dist: Distribution; correct: string[]; sum?: boolean }) {
  const pct = (n: number) => (dist.eligible ? Math.round((n / dist.eligible) * 100) : 0)
  const max = Math.max(...options.map((o) => dist.counts[o.id] ?? 0), 1)
  return (
    <div className="qz-dist">
      <div className="qz-dist__bars" role="list" aria-label="התפלגות התשובות">
        {options.map((o, i) => {
          const n = dist.counts[o.id] ?? 0, ok = correct.includes(o.id)
          return (
            <div key={o.id} role="listitem" className={`qz-dist__col qz-tile--${i + 1}${ok ? ' is-right' : ''}`} aria-label={`${o.text}: ${n} (${pct(n)}%)${ok ? ', התשובה הנכונה' : ''}`}>
              <b className="num">{n}</b>
              <div className="qz-dist__bar"><i style={{ height: `${(n / max) * 100}%` }} /></div>
              <span className="qz-dist__shape" aria-hidden="true">{SHAPES[i]}{ok ? ' ✓' : ''}</span>
            </div>
          )
        })}
      </div>
      {sum && <RevealSum dist={dist} />}
    </div>
  )
}

/** Right after the answer is shown: how many were right, how many were wrong, how many did not answer. */
export function RevealSum({ dist, big }: { dist: Distribution; big?: boolean }) {
  const pct = (n: number) => (dist.eligible ? Math.round((n / dist.eligible) * 100) : 0)
  return (
    <p className={`qz-dist__sum${big ? ' qz-revsum' : ''}`}>
      <span className="is-ok">✓ צדקו <b className="num">{dist.correct}</b> ({pct(dist.correct)}%)</span>
      <span className="is-no">✗ טעו <b className="num">{dist.wrong}</b></span>
      <span>— לא ענו <b className="num">{dist.noAnswer}</b></span>
    </p>
  )
}

export function Countdown({ onDone }: { onDone?: () => void }) {
  const [n, setN] = useState(3)
  useEffect(() => {
    if (n === 0) { onDone?.(); return }
    const t = setTimeout(() => setN(n - 1), 800)
    return () => clearTimeout(t)
  }, [n, onDone])
  return <div className="qz-count" data-n={n} aria-live="assertive"><span key={n} className="num">{n || 'יאללה!'}</span></div>
}

/** Confetti on a canvas, drawn locally; stops by itself; nothing for reduced motion. */
export function Confetti({ run }: { run: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!run || reduced()) return
    const cv = ref.current, ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    const W = (cv.width = cv.clientWidth), H = (cv.height = cv.clientHeight)
    const colors = ['#ffd84d', '#ff5d7a', '#5b8def', '#3cc37c', '#b26ef0', '#ff8a3d']
    const ps = Array.from({ length: Math.min(160, Math.round(W / 6)) }, () => ({ x: Math.random() * W, y: -20 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, c: colors[Math.floor(Math.random() * colors.length)], s: 5 + Math.random() * 6 }))
    let raf = 0, frames = 0
    const draw = () => {
      ctx.clearRect(0, 0, W, H)
      for (const p of ps) { p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore() }
      if (++frames < 360) raf = requestAnimationFrame(draw); else ctx.clearRect(0, 0, W, H)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [run])
  return <canvas ref={ref} className="qz-confetti" aria-hidden="true" />
}

/** 3rd, then 2nd, then a drumroll, then the winner. Ties share a step. */
export function Podium({ rows, onStep }: { rows: NonNullable<PublicView['board']>; onStep?: (s: number) => void }) {
  const [step, setStep] = useState(reduced() ? 4 : 0)
  useEffect(() => {
    if (step >= 4) return
    const t = setTimeout(() => setStep((s) => s + 1), step === 2 ? 2200 : 1500)
    return () => clearTimeout(t)
  }, [step])
  useEffect(() => { onStep?.(step) }, [step, onStep])
  // a podium place shows up to 3 players (true ties share it) and only players who scored
  const at = (rank: number) => rows.filter((r) => r.rank === rank && r.score > 0)
  const place = (rank: number, show: boolean, cls: string, medal: string) => (
    <div className={`qz-pod__place ${cls}${show ? ' is-on' : ''}`}>
      <div className="qz-pod__who">
        {show && at(rank).slice(0, 3).map((r, _i, all) => (<div key={r.name} className="qz-pod__p"><Avatar a={r.avatar} size={(rank === 1 ? 92 : 72) / (all.length > 1 ? 1.4 : 1)} /><b>{r.name}</b><span className="num">{r.score.toLocaleString('he-IL')}</span></div>))}
        {show && at(rank).length > 3 && <small className="qz-pod__more">ועוד {at(rank).length - 3}</small>}
      </div>
      <div className="qz-pod__block"><span aria-hidden="true">{medal}</span><b className="num">{rank}</b></div>
    </div>
  )
  return (
    <div className="qz-pod" aria-live="polite">
      <div className="qz-pod__beams" aria-hidden="true"><i /><i /><i /><i /></div>
      <h2 className="qz-pod__title">המנצחים</h2>
      {step === 2 && <p className="qz-pod__drum">ו… המקום הראשון</p>}
      <div className="qz-pod__row">
        {place(4, step >= 1, 'is-4', '')}
        {place(2, step >= 2, 'is-2', '🥈')}
        {place(1, step >= 3, 'is-1', '👑')}
        {place(3, step >= 1, 'is-3', '🥉')}
        {place(5, step >= 1, 'is-5', '')}
      </div>
      <Confetti run={step >= 3} />
    </div>
  )
}

/** The host as the audience sees them: name, character, a live voice wave, mic on/off. */
export function HostBadge({ name, avatar, level, mic, video }: { name: string; avatar: string; level: number; mic: 'on' | 'off' | 'none'; video?: ReactNode }) {
  return (
    <div className={`qz-host${mic === 'on' ? ' is-on' : ''}`} aria-label={`המנחה ${name}${mic === 'on' ? ', מדבר/ת עכשיו' : mic === 'off' ? ', המיקרופון כבוי' : ''}`}>
      {video ?? <Avatar a={avatar} size={40} />}
      <span className="qz-host__name">{name}</span>
      {mic !== 'none' && (
        <span className="qz-host__wave" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ transform: `scaleY(${mic === 'on' ? Math.max(0.15, Math.min(1, level * (1.6 - Math.abs(i - 2) * 0.3))) : 0.15})` }} />)}
        </span>
      )}
      {mic === 'off' && <span className="qz-host__muted">🔇</span>}
    </div>
  )
}

export function Paused() {
  return (
    <div className="qz-paused" role="status">
      <span aria-hidden="true">⏸️</span>
      <h2>הפסקה קצרה</h2>
      <p>החידון מושהה. התשובות שכבר נשלחו שמורות, והזמן עוצר. ממשיכים מאותה נקודה.</p>
      <small>אם נשמעת אזעקה: עקבו אחר הנחיות פיקוד העורף. החידון לא מחליף מערכת התרעה.</small>
    </div>
  )
}

export function Qr({ text, size = 180 }: { text: string; size?: number }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    import('qrcode-generator').then((m) => { const qr = m.default(0, 'M'); qr.addData(text); qr.make(); if (live) setSvg(qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }).replace('<svg', '<svg aria-hidden="true" focusable="false"')) })
    return () => { live = false }
  }, [text])
  return <div className="qz-qr" style={{ width: size, height: size }} role="img" aria-label="קוד QR להצטרפות" dangerouslySetInnerHTML={{ __html: svg }} />
}
