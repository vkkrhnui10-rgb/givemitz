/**
 * Part 13 (quality of the tests): cases that kill mutants which survived Stryker on the client-side scoring rules:
 * today's double-points task and task limits (src/domain/modules.ts), the rank ladder (src/domain/app.ts) and the demo
 * campaign's score board (realSnapshot in src/api/demoAdapter.ts, reached through demoAdapter.snapshot). Each one would
 * give double points on the wrong task, let a task be reported again, or add up the board wrongly.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { taskDone, todaysChallenge, flashState, withModules, quizChoices, boardName } from '../src/domain/modules'
import { DEFAULT_LEVELS, normalizeLevels, type Campaign, type Report, type Task } from '../src/domain/app'
import { demoAdapter } from '../src/api/demoAdapter'
import { dayNumber, localDay } from '../src/lib/localDay'

const NOW = Date.parse('2026-12-11T12:00:00.000Z')
const task = (p: Partial<Task> = {}): Task => ({ id: 't1', kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'auto', active: true, ...p })
const camp = (p: Partial<Campaign> = {}): Campaign => ({
  id: 'c1', slug: 's', name: 'ק', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [], groups: [], competition: 'group',
  startsAt: '2026-12-10T00:00:00.000Z', durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 }, createdAt: '', demo: false, ...p,
} as Campaign)

describe("today's challenge (double points)", () => {
  it('demo: only special, open, non-quiz tasks take turns, one per Israel day, starting from the day number', () => {
    const special = (id: string, p: Partial<Task> = {}) => task({ id, special: true, ...p })
    const tasks = [task({ id: 'plain' }), special('s1'), special('closed', { active: false }), special('quiz', { quiz: true }), special('later', { scheduledFrom: '2026-12-11T12:00:00.001Z' }), special('ended', { availableUntil: '2026-12-11T12:00:00.000Z' }), special('s2'), special('s3', { scheduledFrom: '2026-12-11T12:00:00.000Z', availableUntil: '2026-12-11T12:00:00.001Z' })]
    const c = camp({ demo: true, tasks })
    // at NOW the pool is s1, s2 and s3 (s3 is open for exactly that millisecond); the day number picks one
    const want = ['s1', 's2', 's3'][dayNumber(localDay(NOW)) % 3]
    expect(todaysChallenge(c, { demoOn: true, now: NOW })).toEqual({ task: tasks.find((x) => x.id === want), multiplier: 2, demo: true })
    const two = camp({ demo: true, tasks: [special('a'), special('b'), task({ id: 'x' })] })
    const days = [0, 1, 2, 3].map((k) => todaysChallenge(two, { demoOn: true, now: NOW + k * 864e5 })?.task.id)
    expect(new Set(days)).toEqual(new Set(['a', 'b']))
    expect(days[0]).toBe(['a', 'b'][dayNumber(localDay(NOW)) % 2])
    expect(days[1]).not.toBe(days[0])
    expect(todaysChallenge(camp({ demo: true, tasks: [task(), special('q', { quiz: true })] }), { demoOn: true, now: NOW })).toBeNull()
  })
  it('live: the server window decides, start included and end excluded, and the task must still be open', () => {
    const dc = (missionId: string, startsAt: string, endsAt: string) => withModules(camp({ tasks: [task({ id: 'm' }), task({ id: 'off', active: false })] }), { dailyChallenge: { multiplier: 2, days: [{ missionId, startsAt, endsAt }] } })
    const live = dc('m', '2026-12-11T12:00:00.000Z', '2026-12-12T00:00:00.000Z')
    expect(todaysChallenge(live, { demoOn: false, now: NOW })).toEqual({ task: live.tasks[0], endsAt: '2026-12-12T00:00:00.000Z', multiplier: 2, demo: false })
    expect(todaysChallenge(live, { demoOn: false, now: NOW - 1 })).toBeNull()
    expect(todaysChallenge(dc('off', '2026-12-11T00:00:00.000Z', '2026-12-12T00:00:00.000Z'), { demoOn: false, now: NOW })).toBeNull()
    expect(todaysChallenge(dc('gone', '2026-12-11T00:00:00.000Z', '2026-12-12T00:00:00.000Z'), { demoOn: false, now: NOW })).toBeNull()
  })
})

describe('flash tasks and task limits', () => {
  it('a flash task is "soon" until its start (not at it), open until its end, and a bad end is no flash task', () => {
    const t = task({ scheduledFrom: '2026-12-11T12:00:00.000Z', availableUntil: '2026-12-11T13:00:00.000Z' })
    expect(flashState(t, NOW - 1).kind).toBe('soon')
    expect(flashState(t, NOW)).toEqual({ kind: 'open', left: 3600_000, endsAt: NOW + 3600_000 })
    expect(flashState(task({ availableUntil: 'never' }), NOW)).toEqual({ kind: 'none' })
    expect(flashState(task({ scheduledFrom: undefined, availableUntil: '2026-12-11T13:00:00.000Z' }), NOW).kind).toBe('open')
  })
  it('a daily limit counts only this task, and other tasks never close it', () => {
    const rep = (taskId: string, status = 'approved') => ({ taskId, status, createdAt: NOW })
    const t = { id: 't1', repeat: 'daily' as const, dailyLimit: 2 }
    expect(taskDone(t, [rep('t1'), rep('other'), rep('other')], NOW)).toBeNull()
    expect(taskDone(t, [rep('t1'), rep('t1', 'pending')], NOW)).toBe('today')
    expect(taskDone({ id: 't1', repeat: 'once' }, [rep('other')], NOW)).toBeNull()
    expect(taskDone({ id: 't1', repeat: 'daily' }, [rep('t1')], NOW)).toBe('today') // no limit set = once a day
  })
  it('quiz options: only for a quiz task, only real text, at most six', () => {
    expect(quizChoices(task({ quiz: false, quizOptions: ['א', 'ב'] }))).toEqual([])
    expect(quizChoices(task({ quiz: true, quizOptions: ['א', '', 5 as unknown as string, 'ב', 'ג', 'ד', 'ה', 'ו', 'ז'] }))).toEqual(['א', 'ב', 'ג', 'ד', 'ה', 'ו'])
    expect(quizChoices(task({ quiz: true }))).toEqual([])
  })
  it('initials on a public board: extra spaces never make an empty initial', () => {
    expect(boardName('  יוסף   כהן  ', 'initials')).toBe('י. כ.')
    expect(boardName('  יוסף  ', 'full')).toBe('יוסף')
    expect(boardName('"" יוסף', 'initials')).toBe('י.')
  })
})

describe('rank ladder', () => {
  it('needs at least two named ranks; names and icons are trimmed', () => {
    expect(normalizeLevels([{ at: 0, name: 'א', icon: '' }])).toBe(DEFAULT_LEVELS)
    expect(normalizeLevels([{ at: 0, name: 'א', icon: '' }, { at: 10, name: '   ', icon: '' }])).toBe(DEFAULT_LEVELS)
    expect(normalizeLevels([{ at: 0, name: ' א ', icon: ' 🌱 ' }, { at: 10, name: 'ב', icon: '' }])).toEqual([{ at: 0, name: 'א', icon: '🌱' }, { at: 10, name: 'ב', icon: '' }])
    expect(normalizeLevels([{ at: 5, name: 'א', icon: '' }, { at: 10, name: 'ב', icon: '' }])[0].at).toBe(0)
  })
})

describe('demo board totals (what the demo screen shows)', () => {
  const KEY = 'givemitz:db:v1'
  afterEach(() => localStorage.clear())
  const R = (o: Partial<Report>): Report => ({ id: Math.random().toString(36).slice(2), campaignId: 'tst', taskId: 'a', taskTitle: '', profileId: 'p1', profileName: 'אבי', groupId: 'g1', createdAt: 1000, points: 10, status: 'approved', ...o }) as Report
  it('only approved reports of this campaign count, per person, per group, best first, newest activity first', async () => {
    const c = camp({ id: 'tst', slug: 'tst', demo: true, groups: [{ id: 'g1', name: 'ארזים', color: 'spark' }, { id: 'g2', name: 'אלונים', color: 'sky' }], tasks: [task({ id: 'a', title: 'משימה א', tickets: 3 }), task({ id: 'b', title: 'משימה ב' })] })
    const reports = [
      R({ points: 10, createdAt: 1 }),
      R({ points: 15, createdAt: 5, taskId: 'b' }),
      R({ profileId: 'p2', profileName: 'בתיה', groupId: 'g2', points: 40, createdAt: 3 }),
      R({ profileId: 'p3', profileName: 'גיל', groupId: 'g2', points: 5, createdAt: 2, taskId: 'gone' }),
      R({ points: 100, status: 'pending' }),
      R({ points: 200, status: 'rejected' }),
      R({ points: 300, campaignId: 'other' }),
    ]
    localStorage.setItem(KEY, JSON.stringify({ account: null, campaigns: [c], reports, profiles: { tst: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }] }, features: {} }))
    const s = await demoAdapter.snapshot('tst')
    expect(s).toMatchObject({ campaignId: 'tst', participants: 3, approvedPoints: 70, approvedReports: 4, demo: true })
    expect(s.groups).toMatchObject([{ id: 'g1', points: 25 }, { id: 'g2', points: 45 }])
    expect(s.people.map((p) => [p.name, p.points])).toEqual([['בתיה', 40], ['אבי', 25], ['גיל', 5]])
    expect(s.feed.map((f) => [f.name, f.task, f.points, f.tickets])).toEqual([['אבי', 'משימה ב', 15, 1], ['בתיה', 'משימה א', 40, 3], ['גיל', '', 5, 1], ['אבי', 'משימה א', 10, 3]])
  })
  it('the board keeps the top ten people and the twelve newest deeds', async () => {
    const c = camp({ id: 'tst', slug: 'tst', demo: true, tasks: [task({ id: 'a' })] })
    const reports = Array.from({ length: 13 }, (_, i) => R({ profileId: `p${i}`, profileName: `שם ${i}`, points: i + 1, createdAt: i }))
    localStorage.setItem(KEY, JSON.stringify({ account: null, campaigns: [c], reports, profiles: {}, features: {} }))
    const s = await demoAdapter.snapshot('tst')
    expect(s.participants).toBe(0)
    expect(s.people).toHaveLength(10)
    expect(s.people[0]).toMatchObject({ name: 'שם 12', points: 13 })
    expect(s.feed).toHaveLength(12)
    expect(s.feed[0].name).toBe('שם 12')
  })
})
