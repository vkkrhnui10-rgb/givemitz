import { NameAvatar } from '../../features/quiz/avatars'
import './campaign.css'

export const groupVar = (c: string) => `var(--${c})`

const fmt = new Intl.NumberFormat('he-IL')
export const n = (v: number) => fmt.format(v)

/* ---------------- leaderboard ---------------- */
interface GroupRow { id: string; name: string; color: string; points: number; rank: number; delta: number }
export function Leaderboard({ rows, rowH = 52, lastGroup, compact = false }: { rows: GroupRow[]; rowH?: number; lastGroup?: string | null; compact?: boolean }) {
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
              <span className="lb__bar" style={{ transform: `scaleX(${r.points ? Math.max(0.06, r.points / max) : 0})` }} />
            </span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/* ---------------- avatar ---------------- */
export function Avatar({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  return (
    <span className="av" style={{ width: size, height: size, ['--c' as string]: groupVar(color), fontSize: size * 0.42 }} aria-hidden="true">
      <NameAvatar name={name} size={size} />
    </span>
  )
}
