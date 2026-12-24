/**
 * Task 5, part 9 ("time as the enemy"): the client's notion of "today", "ended", "up to N a day" and the clock, checked at the
 * instants where it can go wrong: Israeli midnight, the spring (26.3.2027, 23h) and autumn (31.10.2027, 25h) clock changes,
 * month end and year end, the last millisecond of a window, 1-, 3- and 30-day campaigns. Runs in both zones (Israel and UTC),
 * so nothing here may depend on the device's zone.
 *
 * The server side of the same instants is in backend/unified/tests/p9_time_pg17.sql: it asserts the very same day bounds
 * (DAY_BOUNDS below) with the server's own expression, so a change on either side breaks one of the two.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDay, clockAt, fromInputTime, inputTime, localDay, zonedTime } from '../../src/lib/localDay'
import { flashState, taskDone, todaysChallenge } from '../../src/domain/modules'
import { campaignDays } from '../../src/domain/rafflePlan'
import { windowState } from '../../src/components/campaign/DoubleHour'
import type { Campaign, Task } from '../../src/domain/app'

const T = (iso: string) => Date.parse(iso)
// campaign day → [start, end) in Asia/Jerusalem, hours. Same table as T1 in p9_time_pg17.sql.
const DAY_BOUNDS: Record<string, [string, string, number]> = {
  '2027-03-26': ['2027-03-25T22:00:00.000Z', '2027-03-26T21:00:00.000Z', 23],
  '2027-03-27': ['2027-03-26T21:00:00.000Z', '2027-03-27T21:00:00.000Z', 24],
  '2027-10-30': ['2027-10-29T21:00:00.000Z', '2027-10-30T21:00:00.000Z', 24],
  '2027-10-31': ['2027-10-30T21:00:00.000Z', '2027-10-31T22:00:00.000Z', 25],
  '2027-02-28': ['2027-02-27T22:00:00.000Z', '2027-02-28T22:00:00.000Z', 24],
  '2027-12-31': ['2027-12-30T22:00:00.000Z', '2027-12-31T22:00:00.000Z', 24],
  '2028-02-29': ['2028-02-28T22:00:00.000Z', '2028-02-29T22:00:00.000Z', 24],
}

/** The server's rule for "does campaign day d belong to the run" (gm_r29_daily_draw): day_start < ends_at and day_end > starts_at. */
function serverRunDays(startIso: string, hours: number): string[] {
  const s = T(startIso), e = s + hours * 3_600_000, out: string[] = []
  for (let d = localDay(s); zonedTime(d).getTime() < e; d = addDay(d, 1)) if (zonedTime(addDay(d, 1)).getTime() > s) out.push(d)
  return out
}

describe('campaign day bounds agree with the server (DST, month end, year end)', () => {
  it('each day starts at local 00:00 and lasts 23, 24 or 25 hours', () => {
    for (const [day, [a, b, h]] of Object.entries(DAY_BOUNDS)) {
      expect(zonedTime(day).toISOString(), day).toBe(a)
      expect(zonedTime(addDay(day, 1)).toISOString(), day).toBe(b)
      expect((T(b) - T(a)) / 3_600_000, day).toBe(h)
      expect(localDay(T(b) - 1), day).toBe(day)
      expect(localDay(T(b)), day).toBe(addDay(day, 1))
    }
    expect(addDay('2027-12-31', 1)).toBe('2028-01-01')
    expect(addDay('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDay('2027-02-28', 1)).toBe('2027-03-01')
  })
})

describe('"up to N a day": the client closes and reopens the task exactly at Israeli midnight', () => {
  const t: Task = { id: 'm1', kind: 'custom', title: 'עד 1 ביום', points: 10, repeat: 'daily', dailyLimit: 1, approval: 'manual', active: true }
  const two: Task = { ...t, id: 'm2', dailyLimit: 2 }
  for (const day of ['2027-03-26', '2027-10-31', '2027-12-31', '2027-02-28']) {
    it(`last millisecond of ${day} vs the first of the next day`, () => {
      const [, next] = DAY_BOUNDS[day]
      const mine = [{ taskId: 'm1', status: 'pending', createdAt: T(next) - 1 }]
      expect(taskDone(t, mine, T(next) - 1)).toBe('today')
      expect(taskDone(t, mine, T(next))).toBe(null)
      // a rejected report never uses the quota; a second allowed report only after two
      expect(taskDone(t, [{ ...mine[0], status: 'rejected' }], T(next) - 1)).toBe(null)
      expect(taskDone(two, [{ ...mine[0], taskId: 'm2' }], T(next) - 1)).toBe(null)
    })
  }
  it('the device zone does not matter: 01:30 Israel is already the new day (UTC still says yesterday)', () => {
    const at = T('2027-01-10T23:30:00Z') // 01:30 on 11.1 in Israel
    expect(new Date(at).toISOString().slice(0, 10)).toBe('2027-01-10')
    expect(taskDone(t, [{ taskId: 'm1', status: 'pending', createdAt: T('2027-01-10T20:00:00Z') }], at)).toBe(null)
  })
})

describe('raffle days: the client lists exactly the days the server will draw', () => {
  const cases: [string, string, number][] = [
    ['1 day from 21:00', '2027-01-10T19:00:00.000Z', 24],
    ['1 day from 00:00', '2027-01-09T22:00:00.000Z', 24],
    ['3 days over the spring change', '2027-03-25T19:00:00.000Z', 72],
    ['3 days over the autumn change', '2027-10-29T19:00:00.000Z', 72],
    ['3 days over year end', '2027-12-30T20:00:00.000Z', 72],
    ['30 days over the autumn change', '2027-10-15T18:00:00.000Z', 720],
    ['30 days over month end in February', '2028-02-10T08:00:00.000Z', 720],
  ]
  for (const [name, start, hours] of cases) it(name, () => expect(campaignDays(start, hours)).toEqual(serverRunDays(start, hours)))
  it('a 1-day campaign started at 21:00 has two campaign days, a 30-day one 31', () => {
    expect(campaignDays('2027-01-10T19:00:00.000Z', 24)).toEqual(['2027-01-10', '2027-01-11'])
    expect(campaignDays('2027-10-15T18:00:00.000Z', 720)).toHaveLength(31)
  })
})

describe('windows end on the same instant as on the server', () => {
  it('flash task: open until the last millisecond, closed at availableUntil (server: now >= available_until)', () => {
    const task = { id: 'f', availableUntil: '2027-10-31T21:59:59.000Z', scheduledFrom: '2027-10-31T20:00:00.000Z' } as Task
    expect(flashState(task, T('2027-10-31T19:59:59.999Z')).kind).toBe('soon')
    expect(flashState(task, T('2027-10-31T20:00:00.000Z')).kind).toBe('open')
    expect(flashState(task, T('2027-10-31T21:59:58.999Z')).kind).toBe('open')
    expect(flashState(task, T('2027-10-31T21:59:59.000Z')).kind).toBe('closed')
  })
  it('double hour: on until its end (exclusive), like the server bonus window', () => {
    const w = { startsAt: '2027-03-26T20:30:00.000Z', endsAt: '2027-03-26T21:30:00.000Z' }
    expect(windowState(w, T(w.startsAt) - 1)).toBe('soon')
    expect(windowState(w, T(w.startsAt))).toBe('on')
    expect(windowState(w, T(w.endsAt) - 1)).toBe('on')
    expect(windowState(w, T(w.endsAt))).toBe('none')
  })
  it('daily challenge on the 23h and 25h days: the server list decides, at local midnight', () => {
    const days = ['2027-03-26', '2027-03-27', '2027-10-31', '2027-11-01'].map((d, i) => ({ missionId: `c${i}`, startsAt: zonedTime(d).toISOString(), endsAt: zonedTime(addDay(d, 1)).toISOString() }))
    const tasks = days.map((d) => ({ id: d.missionId, kind: 'custom', title: d.missionId, points: 5, repeat: 'daily', approval: 'auto', active: true, special: true })) as Task[]
    const c = { demo: false, tasks, modules: { dailyChallenge: { days } } } as unknown as Campaign
    const at = (iso: string) => todaysChallenge(c, { demoOn: false, now: T(iso) })?.task.id
    expect(at('2027-03-26T20:59:59.999Z')).toBe('c0') // 23:59:59.999 on the short day
    expect(at('2027-03-26T21:00:00.000Z')).toBe('c1')
    expect(at('2027-10-31T21:59:59.999Z')).toBe('c2') // 23:59:59.999 on the long day (UTC is already 21:59)
    expect(at('2027-10-31T22:00:00.000Z')).toBe('c3')
    expect(todaysChallenge(c, { demoOn: false, now: T('2027-03-26T21:00:00.000Z') })?.endsAt).toBe('2027-03-27T21:00:00.000Z')
  })
})

describe('the campaign clock shown to people is Israel time on every device', () => {
  it('clockAt: double hour and flash start show Israeli time, also on a device set to UTC', () => {
    expect(clockAt('2027-01-10T18:00:00.000Z')).toBe('20:00')
    expect(clockAt('2027-07-10T18:00:00.000Z')).toBe('21:00')
    expect(clockAt('2027-10-31T00:30:00.000Z')).toBe('02:30') // after the fall back (IST)
    expect(clockAt('nope')).toBe('')
  })
  it('datetime-local value round-trips on the Israeli clock, winter and summer', () => {
    expect(inputTime('2027-03-01T22:00:00.000Z')).toBe('2027-03-02T00:00')
    expect(inputTime('2027-06-30T21:00:00.000Z')).toBe('2027-07-01T00:00')
    expect(inputTime('2027-12-31T21:59:00.000Z')).toBe('2027-12-31T23:59')
    expect(inputTime('2027-01-10')).toBe('2027-01-10T00:00') // a picked day, not UTC midnight
    expect(inputTime(undefined)).toBe('')
    for (const v of ['2027-01-10T08:00', '2027-07-01T08:00', '2027-10-31T00:00', '2027-12-31T23:59', '2028-02-29T12:30']) expect(inputTime(fromInputTime(v))).toBe(v)
    expect(fromInputTime('2027-01-10T08:00')).toBe('2027-01-10T06:00:00.000Z')
    expect(fromInputTime('2027-07-01T08:00')).toBe('2027-07-01T05:00:00.000Z')
    expect(fromInputTime('')).toBe('')
    expect(fromInputTime('2027-02-30T08:00')).toBe('')
  })
})

describe('task editor: "opens on" keeps the time the owner typed (was shown 2-3 hours earlier)', () => {
  let root: Root | null = null
  afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })
  const tick = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))
  it('shows 08:00 for a task that opens at 08:00 Israel time, and a typed 08:00 stays 08:00', async () => {
    const { Ctx } = await import('../../src/pages/dashboard/ctx')
    const { ToastProvider } = await import('../../src/components/ui/kit')
    const { TasksTab } = await import('../../src/pages/dashboard/tabs/Tasks')
    const task: Task = { id: '00000000-0000-4000-8000-0000000009a1', kind: 'custom', title: 'משימה מתוזמנת', points: 10, repeat: 'daily', approval: 'manual', active: true, scheduledFrom: '2027-01-10T06:00:00.000Z' }
    const c = { id: '00000000-0000-4000-8000-0000000009c1', slug: 'p9-camp', name: 'זמן', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [task], groups: [], competition: 'none',
      startsAt: '2027-01-09T22:00:00.000Z', durationHours: 72, state: 'draft', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 }, createdAt: '', demo: false, source: 'owner', privacy: 'hidden' } as Campaign
    const as = <V,>(data: V) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as never
    const ctx = { c, setC: () => {}, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as never
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root!.render(<ToastProvider><Ctx.Provider value={ctx}><TasksTab /></Ctx.Provider></ToastProvider>) })
    await tick()
    const edit = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === `עריכת ${task.title}`)!
    await act(async () => { edit.click() }); await tick()
    const input = document.querySelector<HTMLInputElement>('input[type="datetime-local"]')!
    expect(input.value).toBe('2027-01-10T08:00')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => { setter.call(input, '2027-07-01T08:00'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    await tick()
    expect(document.querySelector<HTMLInputElement>('input[type="datetime-local"]')!.value).toBe('2027-07-01T08:00')
  })
})
