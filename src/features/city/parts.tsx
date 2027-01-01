/** City campaigns (ws-city): the board, the goal meter and the fairness line, shared by the organiser and public screens. */
import { Building2, Flag, Scale, School, Tent, Trophy } from 'lucide-react'
import type { CityMetric, CityMode, CityNorm, PublicUnit, UnitKind } from '../../api/city'
import { KIND_LABEL, NORM_LABEL, fairnessLine, metricName } from '../../api/city'
import { num } from '../../components/ui/kit'
import { score } from './text'

export const KindIcon = ({ kind, size = 18 }: { kind: UnitKind; size?: number }) => (kind === 'school' ? <School size={size} aria-hidden="true" /> : kind === 'movement' ? <Tent size={size} aria-hidden="true" /> : <Building2 size={size} aria-hidden="true" />)

/** "משתתף אחד", "12 משתתפים" */
export const Many = ({ n, one, many }: { n: number; one: string; many: string }) => (n === 1 ? <>{one}</> : <><span className="num">{num(n)}</span> {many}</>)

type CityLike = { mode: CityMode; metric: CityMetric; impactUnit: string | null; normalization: CityNorm; minParticipants: number }

export function Fairness({ c }: { c: CityLike }) {
  return <p className="cty__fair"><Scale size={16} aria-hidden="true" /><span><b>איך מחושב הדירוג: </b>{fairnessLine(c)}</span></p>
}

export function GoalMeter({ value, amount, label, milestones, big }: { value: number; amount: number; label: string; milestones: { pct: number; reached: boolean }[]; big?: boolean }) {
  const p = amount > 0 ? Math.min(1, value / amount) : 0
  return (
    <div className={`cty__goal${big ? ' cty__goal--big' : ''}`}>
      <div className="cty__goalhead"><Flag size={big ? 28 : 18} aria-hidden="true" /><b className="num">{num(Math.round(value))}</b><span>מתוך <span className="num">{num(amount)}</span> {label}</span></div>
      <div className="cty__bar" role="progressbar" aria-label={`התקדמות ליעד העירוני: ${Math.round(p * 100)}%`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ transform: `scaleX(${Math.max(0.005, p)})` }} />
        {milestones.map((m) => <span key={m.pct} className={`cty__ms${m.reached ? ' is-on' : ''}`} style={{ insetInlineStart: `${m.pct}%` }} aria-hidden="true" />)}
      </div>
      <ul className="cty__mslist" aria-label="אבני דרך">
        {milestones.map((m) => <li key={m.pct} className={m.reached ? 'is-on' : ''}><span className="num">{m.pct}%</span> {m.reached ? 'הושג' : 'עוד לא'}</li>)}
      </ul>
    </div>
  )
}

/** The leaderboard: aggregates only. In city_goal mode: contributions in alphabetical order, no ranks, no winner. */
export function UnitBoard({ c, units, max = 200 }: { c: CityLike; units: PublicUnit[]; max?: number }) {
  const goalMode = c.mode === 'city_goal'
  const list = goalMode ? [...units].sort((a, b) => a.name.localeCompare(b.name, 'he')) : units
  const top = Math.max(1e-9, ...list.map((u) => (goalMode ? u.value : u.score ?? 0)))
  const unitLabel = c.normalization === 'none' || goalMode ? metricName(c) : `${metricName(c)} · ${NORM_LABEL[c.normalization]}`
  if (!list.length) return <p className="ui-muted">עוד אין יחידות פעילות בקמפיין.</p>
  return (
    <ol className={`cty__board${goalMode ? ' cty__board--goal' : ''}`} aria-label={goalMode ? 'התרומה של כל יחידה' : 'דירוג היחידות'}>
      {list.slice(0, max).map((u) => {
        const v = goalMode ? u.value : u.score
        return (
          <li key={u.key} className={u.rank === 1 ? 'is-first' : ''} style={{ ['--p' as string]: v === null ? 0 : Math.max(0.02, v / top) }}>
            {!goalMode && <span className="cty__place num" aria-label={u.rank ? `מקום ${u.rank}` : 'לא מדורג'}>{u.rank ?? '–'}{u.rank === 1 && <Trophy size={14} aria-hidden="true" />}</span>}
            <span className="cty__uname"><KindIcon kind={u.kind} /><span className="ui-ellipsis">{u.name}</span><small>{KIND_LABEL[u.kind]} · <Many n={u.participants} one="משתתף אחד" many="משתתפים" />{u.population ? <> · <span className="num">{num(u.population)}</span> רשומים</> : null}</small></span>
            <span className="cty__val"><b className="num">{score(v)}</b><small>{v === null ? (c.normalization === 'per_capita' ? 'לא נמסר מספר רשומים' : c.minParticipants > 1 ? `פחות מ־${c.minParticipants} משתתפים` : 'עוד אין משתתפים') : unitLabel}</small></span>
            <i className="cty__ubar" aria-hidden="true" />
          </li>
        )
      })}
    </ol>
  )
}
