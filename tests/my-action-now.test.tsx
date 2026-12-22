import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFeedStream, withMine } from '../src/features/live/liveFeel'
import type { Report, Snapshot } from '../src/domain/app'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
/** the feed as a component would show it */
function mount(first: Snapshot['feed']) {
  const out: { shown: Snapshot['feed'] } = { shown: [] }
  const Probe = ({ f }: { f: Snapshot['feed'] }) => { out.shown = useFeedStream(f, 90_000).shown; return null }
  const root = createRoot(document.createElement('div'))
  const show = (f: Snapshot['feed']) => act(() => root.render(<Probe f={f} />))
  show(first)
  return { out, show }
}
const T = 1_800_000_000_000
const snap = (o: Partial<Snapshot> = {}): Snapshot => ({ campaignId: 'c', generatedAt: T, participants: 5, approvedPoints: 100, approvedReports: 10, goalValue: 10, groups: [{ id: 'a', points: 60 }, { id: 'b', points: 40 }], people: [], feed: [], demo: false, ...o })
const me = { id: 'p', name: 'נועה כהן', groupId: 'b' }
const rep = (o: Partial<Report> = {}): Report => ({ id: 'r1', campaignId: 'c', taskId: 't', profileId: 'p', profileName: 'נועה כהן', groupId: 'b', createdAt: T + 20_000, points: 30, status: 'approved', ...o }) as Report
const title = () => 'פרק תהילים'

describe('my own approved report, on my screen, before the shared snapshot has it', () => {
  it('moves the totals, my group, the goal and the feed', () => {
    const s = withMine(snap(), [rep()], me, title)
    expect([s.approvedPoints, s.approvedReports, s.goalValue]).toEqual([130, 11, 11])
    expect(s.groups).toEqual([{ id: 'a', points: 60 }, { id: 'b', points: 70 }])
    expect(s.feed[0]).toMatchObject({ name: 'נועה כהן', task: 'פרק תהילים', points: 30 })
  })
  it('never counts a report that waits, was refused, belongs to someone else or is already in the snapshot', () => {
    const base = snap()
    for (const r of [rep({ status: 'pending' }), rep({ status: 'rejected' }), rep({ profileId: 'x' }), rep({ createdAt: T - 1 })]) expect(withMine(base, [r], me, title)).toBe(base)
    expect(withMine(base, [rep()], undefined, title)).toBe(base)
  })
  it('does not guess a goal that counts something else', () => expect(withMine(snap({ goalValue: 400 }), [rep()], me, title).goalValue).toBe(400))
})
describe('the feed shows it once', () => {
  beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers())
  it('when the shared snapshot brings the same report back with a short name and a rounded time', () => {
    const { out, show } = mount(snap().feed)
    show(withMine(snap(), [rep()], me, title).feed)
    act(() => { vi.advanceTimersByTime(2000) })
    expect(out.shown).toHaveLength(1)
    const shared = (id: string, task = 'פרק תהילים') => ({ id, name: 'נ.', groupId: 'b', task, points: 30, at: T })
    show([shared('m:0'), shared('m:1', 'ביקור חולים')])
    act(() => { vi.advanceTimersByTime(20_000) })
    expect(out.shown.map((x) => x.task)).toEqual(['ביקור חולים', 'פרק תהילים'])
  })
})
