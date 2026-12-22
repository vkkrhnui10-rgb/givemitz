/** Shared GiveMitz Live pieces used outside the show too: simple stage, answer tile, teams, host badge, pause, QR. The show itself is show.tsx. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { QOption, TeamStanding, Theme } from './engine'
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

export function CountUp({ to, ms = 900, from: first = 0 }: { to: number; ms?: number; from?: number }) {
  const [v, setV] = useState(reduced() ? to : first)
  const from = useRef(first)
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
