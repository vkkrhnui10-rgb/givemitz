/**
 * Part 13 (quality of the tests): cases that kill mutants which survived Stryker on the big-screen finale ranking
 * (src/pages/screen/finale.ts) and the city board (computeBoard in src/api/city.ts). Each one would put the wrong
 * group on the podium, reveal places in the wrong order, or rank a unit by the wrong number.
 */
import { describe, expect, it } from 'vitest'
import type { Campaign, Snapshot } from '../src/domain/app'
import { columnsOf, contendersOf, isLit, planActs, rankContenders, type Act } from '../src/pages/screen/finale'
import { computeBoard } from '../src/api/city'

const G = (id: string, points: number) => ({ id, name: `קבוצה ${id}`, color: 'sky' as const, points })
const camp = (x: Partial<Campaign> = {}) => ({ id: 'c', slug: 's', name: 'קמפיין', groups: ['a', 'b', 'c'].map((id) => ({ id, name: `קבוצה ${id}`, color: 'sky' })), competition: 'group', privacy: 'full', demo: false, ...x }) as Campaign
const snap = (x: Partial<Snapshot> = {}) => ({ participants: 12, approvedPoints: 90, approvedReports: 30, groups: [{ id: 'a', points: 10 }, { id: 'b', points: 50 }, { id: 'c', points: 30 }], people: [{ name: 'יוסף כהן', points: 9 }, { name: 'מרים לוי', points: 7 }, { name: 'דן', points: 3 }, { name: 'רות', points: 1 }], feed: [], generatedAt: 0, campaignId: 'c', ...x }) as unknown as Snapshot

describe('who goes on stage', () => {
  it('groups when two or more groups compete ("group" or "both"); a group missing from the snapshot has zero', () => {
    expect(contendersOf(camp({ competition: 'both' }), snap()).map((x) => [x.id, x.rank])).toEqual([['b', 1], ['c', 2], ['a', 3]])
    expect(contendersOf(camp(), snap({ groups: [{ id: 'b', points: 5 }] } as Partial<Snapshot>)).map((x) => x.id)).toEqual(['b'])
    // one group is no group competition: the leading people are shown instead
    const one = contendersOf(camp({ groups: [{ id: 'a', name: 'א', color: 'sky' }] }), snap())
    expect(one.map((x) => [x.name, x.rank])).toEqual([['יוסף כהן', 1], ['מרים לוי', 2], ['דן', 3]])
    expect(new Set(one.map((x) => x.id)).size).toBe(3)
    expect(one.map((x) => x.color)).toEqual(['sun', 'sky', 'coral'])
  })
  it('people: nobody is shown if even one name is hidden by the privacy setting', () => {
    expect(contendersOf(camp({ competition: 'personal' }), snap()).length).toBe(3)
    expect(contendersOf(camp({ competition: 'personal' }), snap({ people: [{ name: 'יוסף כהן', points: 9 }, { name: '  ', points: 7 }] } as Partial<Snapshot>))).toEqual([])
  })
})

describe('the order of the show', () => {
  it('reveals from the last place up: third, then second, then the drum roll and the winner', () => {
    const acts = planActs({ hasGoal: false, contenders: rankContenders([G('a', 9), G('b', 5), G('c', 3)], 5) })
    expect(acts.map((a) => a.kind + ('rank' in a ? a.rank : ''))).toEqual(['start', 'lights', 'number', 'racenull', 'race3', 'race2', 'drum', 'winner', 'thanks'])
    // a single contender needs no race, only the drum and the winner
    expect(planActs({ hasGoal: false, contenders: rankContenders([G('a', 9)], 5) }).map((a) => a.kind)).toEqual(['start', 'lights', 'number', 'drum', 'winner', 'thanks'])
  })
  it('lights: everybody at the winner, everybody but the first at the drum, and from the revealed place down during the race', () => {
    const at = (act: Act) => [1, 2, 3].map((r) => isLit(act, r))
    expect(at({ kind: 'winner' })).toEqual([true, true, true])
    expect(at({ kind: 'drum' })).toEqual([false, true, true])
    expect(at({ kind: 'race', rank: 2 })).toEqual([false, true, true])
    expect(at({ kind: 'race', rank: 3 })).toEqual([false, false, true])
    expect(at({ kind: 'race', rank: null })).toEqual([false, false, false])
    expect(at({ kind: 'thanks' })).toEqual([false, false, false])
    expect(at({ kind: 'start' })).toEqual([false, false, false])
  })
  it('columns: the winner in the middle and the tallest, heights in proportion to points', () => {
    expect(columnsOf([], 1000, 1000)).toEqual([])
    const list = rankContenders([G('a', 100), G('b', 50), G('c', 25)], 5)
    const [w, s, t] = columnsOf(list, 1000, 1000)
    // three cells of 240 px centred in 1000: the winner in the middle cell, second to its right, third to its left
    expect([w.x, s.x, t.x]).toEqual([500, 740, 260])
    expect(w.width).toBeCloseTo(240 * 0.56)
    expect([w.base, w.height, s.height, t.height]).toEqual([760, 420, 210, 105])
    // tiny scores still get a visible stub (5% of the height), never more than the winner
    const stub = columnsOf(rankContenders([G('a', 1000), G('b', 1)], 5), 1000, 1000)
    expect(stub[1].height).toBe(50)
    // wide screens cap each cell at 420 px
    const wide = columnsOf(rankContenders([G('a', 10)], 5), 4000, 1000)
    expect(wide[0].width).toBeCloseTo(420 * 0.56)
    // below one point the top is treated as one point
    expect(columnsOf([{ id: 'z', name: 'z', color: 'sky', points: 0.5, rank: 1 }], 1000, 1000)[0].height).toBe(210)
  })
})

describe('city board', () => {
  const row = (key: string, participants: number, approved: number, points: number, impact: number, population: number | null = null) => ({ key, name: `יחידה ${key}`, kind: 'school' as const, participants, points, approved, impact, population, pending: false })
  const SPEC = { mode: 'schools' as const, metric: 'approved' as const, normalization: 'none' as const, minParticipants: 5, goalAmount: null }
  it('each metric ranks by its own number', () => {
    const rows = [row('a', 10, 1, 90, 5), row('b', 10, 9, 10, 1), row('c', 10, 5, 50, 9)]
    expect(computeBoard(SPEC, rows).units.map((u) => u.key)).toEqual(['b', 'c', 'a'])
    expect(computeBoard({ ...SPEC, metric: 'points' }, rows).units.map((u) => u.key)).toEqual(['a', 'c', 'b'])
    expect(computeBoard({ ...SPEC, metric: 'impact' }, rows).units.map((u) => u.key)).toEqual(['c', 'a', 'b'])
  })
  it('per participant: exactly the minimum counts; zero participants is never ranked', () => {
    const b = computeBoard({ ...SPEC, normalization: 'per_participant' }, [row('min', 5, 10, 0, 0), row('under', 4, 40, 0, 0), row('zero', 0, 0, 0, 0)])
    expect(b.units.map((u) => [u.key, u.score, u.rank])).toEqual([['min', 2, 1], ['under', null, null], ['zero', null, null]])
    expect(computeBoard({ ...SPEC, normalization: 'per_participant', minParticipants: 0 }, [row('zero', 0, 3, 0, 0)]).units[0].score).toBeNull()
  })
  it('units that are not ranked are listed by their total, the bigger first', () => {
    const b = computeBoard({ ...SPEC, normalization: 'per_capita' }, [row('small', 1, 2, 0, 0), row('big', 1, 9, 0, 0)])
    expect(b.units.map((u) => u.key)).toEqual(['big', 'small'])
  })
  it('a goal milestone is reached exactly at its share', () => {
    const g = computeBoard({ ...SPEC, mode: 'city_goal', goalAmount: 400 }, [row('a', 1, 100, 0, 0), row('b', 1, 100, 0, 0)])
    expect(g.goal!.milestones.map((m) => m.reached)).toEqual([true, true, false, false])
  })
})
