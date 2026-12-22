/**
 * Grand finale of the big screen: the order of the show, the ranking and the geometry. Pure functions (tested in
 * tests/finale.test.tsx); the drawing is in FinaleStage. Every number comes from the public snapshot, nothing is computed anew.
 */
import type { Campaign, Color, Snapshot } from '../../domain/app'
import { boardName, privacyOf } from '../../domain/modules'

export interface Contender { id: string; name: string; points: number; color: Color; rank: number }
export type Act =
  | { kind: 'start' }
  | { kind: 'lights' }
  | { kind: 'number' }
  | { kind: 'goal' }
  /** columns of this rank and below are lit; `rank` is the one being revealed now (null = nobody yet) */
  | { kind: 'race'; rank: number | null }
  /** everyone but the first place is lit, the lights of the first place are circling */
  | { kind: 'drum' }
  | { kind: 'winner' }
  | { kind: 'thanks' }

const COLORS: Color[] = ['sun', 'sky', 'coral', 'spark']
const MAX_GROUPS = 5, MAX_PEOPLE = 3

/** Sorted, equal points share a rank, and a tie is never cut in the middle (better fewer columns than an unfair cut). */
export function rankContenders(items: Omit<Contender, 'rank'>[], max: number): Contender[] {
  const s = items.filter((x) => x.points > 0).sort((a, b) => b.points - a.points)
  let n = Math.min(max, s.length)
  while (n > 0 && n < s.length && s[n].points === s[n - 1].points) n--
  return s.slice(0, n).map((x) => ({ ...x, rank: 1 + s.filter((y) => y.points > x.points).length }))
}

/** Who is revealed: the groups when groups compete, otherwise the leading people, and only when the campaign shows names. */
export function contendersOf(c: Campaign, s: Snapshot): Contender[] {
  if (c.groups.length > 1 && (c.competition === 'group' || c.competition === 'both')) {
    return rankContenders(c.groups.map((g) => ({ id: g.id, name: g.name, color: g.color, points: s.groups.find((x) => x.id === g.id)?.points ?? 0 })), MAX_GROUPS)
  }
  const privacy = privacyOf(c)
  const people = s.people.map((p, i) => ({ id: `p${i}`, name: boardName(p.name, privacy) ?? '', points: p.points, color: COLORS[i % COLORS.length] }))
  return people.some((p) => !p.name) ? [] : rankContenders(people, MAX_PEOPLE)
}

export function planActs(o: { hasGoal: boolean; contenders: Contender[] }): Act[] {
  const acts: Act[] = [{ kind: 'start' }, { kind: 'lights' }, { kind: 'number' }]
  if (o.hasGoal) acts.push({ kind: 'goal' })
  const ranks = [...new Set(o.contenders.map((x) => x.rank))].sort((a, b) => b - a)
  if (ranks.length) {
    if (ranks.length > 1) acts.push({ kind: 'race', rank: null })
    for (const r of ranks) if (r !== 1) acts.push({ kind: 'race', rank: r })
    acts.push({ kind: 'drum' }, { kind: 'winner' })
  }
  acts.push({ kind: 'thanks' })
  return acts
}

export const isLit = (act: Act, rank: number) => act.kind === 'winner' || (act.kind === 'drum' && rank !== 1) || (act.kind === 'race' && act.rank !== null && rank >= act.rank)

export interface Column { id: string; x: number; width: number; base: number; height: number }
/** First place in the middle, second to its right, third to its left, and so on. */
export function columnsOf(list: Contender[], w: number, h: number): Column[] {
  const n = list.length
  if (!n) return []
  const mid = Math.floor((n - 1) / 2)
  const slot = (i: number) => (i === 0 ? mid : i % 2 ? mid + (i + 1) / 2 : mid - i / 2)
  const area = Math.min(w * 0.92, n * Math.min(w * 0.24, 420))
  const cell = area / n, left = (w - area) / 2
  const top = Math.max(1, list[0].points)
  const base = h * 0.76, max = h * 0.42
  return list.map((x, i) => ({ id: x.id, x: left + cell * (slot(i) + 0.5), width: cell * 0.56, base, height: Math.max(h * 0.05, max * (x.points / top)) }))
}

/** One light per approved deed. Above the limit a light stands for several, and the screen says how many. */
export function lightsFor(approved: number, limit: number): { lights: number; per: number } {
  const per = Math.max(1, Math.ceil(approved / limit))
  return { lights: Math.ceil(approved / per), per }
}
