import { useEffect, useState } from 'react'
import { NameAvatar } from '../../features/quiz/avatars'
import type { ActivityEvent, Group, Participant } from '../../domain/campaign'
import type { SimGroupRow } from '../../features/simulation/useCampaignSimulation'
import './campaign.css'

export const groupVar = (c: string) => `var(--${c})`

const fmt = new Intl.NumberFormat('he-IL')
export const n = (v: number) => fmt.format(v)

/* ---------------- leaderboard ---------------- */
export function Leaderboard({ rows, rowH = 52, lastGroup, compact = false }: { rows: SimGroupRow[]; rowH?: number; lastGroup?: string | null; compact?: boolean }) {
  const max = Math.max(...rows.map((r) => r.points), 1)
  return (
    <ol className={`lb ${compact ? 'lb--compact' : ''}`} style={{ height: rows.length * rowH }} aria-label="דירוג קבוצות">
      {rows.map((r) => (
        <li
          key={r.id}
          className={`lb__row ${lastGroup === r.id ? 'is-hit' : ''}`}
          style={{ transform: `translateY(${r.rank * rowH}px)`, height: rowH, ['--c' as string]: groupVar(r.color) }}
        >
          <span className="lb__rank num">{r.rank + 1}</span>
          <span className="lb__body">
            <span className="lb__top">
              <span className="lb__name">{r.name}</span>
              <span className="lb__pts num">{n(r.points)}</span>
            </span>
            <span className="lb__track">
              <span className="lb__bar" style={{ transform: `scaleX(${Math.max(0.06, r.points / max)})` }} />
            </span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/* ---------------- countdown ---------------- */
export function useCountdown(startSeconds: number, active = true) {
  const [s, setS] = useState(startSeconds)
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setS((v) => (v > 0 ? v - 1 : startSeconds)), 1000)
    return () => window.clearInterval(id)
  }, [active, startSeconds])
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), sec: s % 60 }
}

export function Countdown({ startSeconds = 12 * 86400 + 8 * 3600 + 41 * 60, tone = 'ink', active = true }: { startSeconds?: number; tone?: 'ink' | 'light'; active?: boolean }) {
  const t = useCountdown(startSeconds, active)
  const cells: [number, string][] = [
    [t.d, 'ימים'],
    [t.h, 'שעות'],
    [t.m, 'דקות'],
    [t.sec, 'שניות'],
  ]
  return (
    <div className={`cd cd--${tone}`} role="timer" aria-label="זמן שנותר לקמפיין">
      {cells.map(([v, l]) => (
        <span key={l} className="cd__cell">
          <span className="cd__v num">{String(v).padStart(2, '0')}</span>
          <span className="cd__l">{l}</span>
        </span>
      ))}
    </div>
  )
}

/* ---------------- goal progress ---------------- */
export function GoalBar({ value, goal, label }: { value: number; goal: number; label: string }) {
  const pct = Math.min(100, Math.round((value / goal) * 100))
  return (
    <div className="goal">
      <div className="goal__top">
        <span className="goal__v">
          <span className="num">{n(value)}</span> <span className="goal__of">/ {n(goal)} {label}</span>
        </span>
        <span className="goal__pct num">{pct}%</span>
      </div>
      <div className="goal__track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`התקדמות ליעד ${label}`}>
        <span className="goal__bar" style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
    </div>
  )
}

/* ---------------- avatar + feed ---------------- */
export function Avatar({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  return (
    <span className="av" style={{ width: size, height: size, ['--c' as string]: groupVar(color), fontSize: size * 0.42 }} aria-hidden="true">
      <NameAvatar name={name} size={size} />
    </span>
  )
}

export function FeedItem({ ev, participant, group }: { ev: ActivityEvent; participant?: Participant; group?: Group }) {
  if (!participant || !group) return null
  return (
    <li className={`feed__item ${ev.kind === 'surprise' ? 'is-surprise' : ''}`}>
      <Avatar name={participant.displayName} color={group.color} />
      <span className="feed__txt">
        <span className="feed__who">
          {participant.displayName} <span className="feed__grp">· {group.name}</span>
        </span>
        <span className="feed__what">{ev.taskTitle}</span>
      </span>
      <span className="feed__pts num" style={{ ['--c' as string]: groupVar(group.color) }}>
        +{ev.points}
      </span>
    </li>
  )
}
