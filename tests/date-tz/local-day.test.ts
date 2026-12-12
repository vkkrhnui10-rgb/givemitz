/**
 * Campaign days in Israel, checked under TZ=Asia/Jerusalem AND TZ=UTC (two vitest projects, see vitest.config.ts and
 * setup-tz.ts). Review 12.12 19:30: a generator campaign started one day before the picked day, and "today" was the
 * UTC day between 00:00 and 02:00/03:00 Israel time. The same expectations must hold in both zones.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDay, dayNumber, dayStartIso, isDay, localDay, zonedTime } from '../../src/lib/localDay'
import { analyze } from '../../src/features/generator/analyze'
import { buildBlueprint } from '../../src/features/generator/build'
import { planOf, toCampaignInput } from '../../src/features/generator/apply'
import { todayLocal } from '../../src/features/generator/calendar'
import { draftFromInput } from '../../src/api/live/mappers'
import { createLiveAdapter } from '../../src/api/live/liveAdapter'

const ZONE = process.env.TZ
const TODAY = '2026-11-20'
const bp = () => buildBlueprint(analyze('מבצע חנוכה לסניף לשבוע, שישה שבטים, תחרות ביניהם, משימות יומיות', TODAY), TODAY)
const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }
afterEach(() => { vi.useRealTimers() })

describe(`campaign days (runtime TZ=${ZONE})`, () => {
  it('runs in the zone the project asked for', () => {
    expect(['Asia/Jerusalem', 'UTC']).toContain(ZONE)
    expect(new Date(2026, 11, 13, 12).getTimezoneOffset()).toBe(ZONE === 'UTC' ? 0 : -120)
  })

  it('generator start day 2027-12-25 stays 2027-12-25 end to end (apply → live draft)', () => {
    const input = toCampaignInput({ ...bp(), startDate: '2027-12-25' }, TODAY, 'hanukkah-op')
    expect(input.startsAt).toBe('2027-12-24T22:00:00.000Z') // 00:00 on 25.12 in Israel, whatever the runtime zone
    expect(localDay(input.startsAt)).toBe('2027-12-25')
    expect(draftFromInput(input).start_mode).toBe('2027-12-25')
    // A scheduled task opens at 08:00 Israel time on its day.
    for (const t of input.tasks) if (t.scheduledFrom) expect(new Date(t.scheduledFrom).getUTCHours()).toBe(6)
  })

  it('double hours are Israel wall-clock hours on the campaign days', () => {
    const b = { ...bp(), startDate: '2027-07-01', doubleHours: [{ day: 0, hour: 20 }] }
    const plan = planOf(b, TODAY, Date.parse('2026-11-20T10:00:00Z'))
    expect(plan.double_hours).toEqual([{ starts_at: '2027-07-01T17:00:00.000Z', ends_at: '2027-07-01T18:00:00.000Z' }]) // IDT = UTC+3
  })

  it('"today" at 2026-12-12T22:30Z is 13.12 in Israel (00:30), not the UTC day', () => {
    at('2026-12-12T22:30:00Z')
    expect(localDay()).toBe('2026-12-13')
    expect(todayLocal()).toBe('2026-12-13')
    expect(localDay(new Date(), 'UTC')).toBe('2026-12-12')
    const base = toCampaignInput({ ...bp(), startDate: undefined }, '2026-12-13', 's')
    // Picking 13.12 at 00:30 on 13.12 is "start now", and 14.12 is a future date (the old UTC "today" said 12.12).
    expect(draftFromInput({ ...base, startsAt: new Date().toISOString() }).start_mode).toBe('now')
    expect(draftFromInput({ ...base, startsAt: '2026-12-13' }).start_mode).toBe('now')
    expect(draftFromInput({ ...base, startsAt: zonedTime('2026-12-14').toISOString() }).start_mode).toBe('2026-12-14')
    at('2026-12-12T21:59:59Z') // 23:59:59 on 12.12 in Israel
    expect(localDay()).toBe('2026-12-12')
  })

  it('DST edges around midnight in Israel (spring 26.3.2027, autumn 31.10.2027)', () => {
    expect(localDay('2027-03-25T21:59:59Z')).toBe('2027-03-25')
    expect(localDay('2027-03-25T22:00:00Z')).toBe('2027-03-26') // 00:00 IST
    expect(localDay('2027-03-26T20:59:59Z')).toBe('2027-03-26') // 23:59:59 IDT after the 02:00 jump
    expect(localDay('2027-03-26T21:00:00Z')).toBe('2027-03-27')
    expect(localDay('2027-10-30T20:59:59Z')).toBe('2027-10-30')
    expect(localDay('2027-10-30T21:00:00Z')).toBe('2027-10-31') // 00:00 IDT
    expect(localDay('2027-10-31T21:59:59Z')).toBe('2027-10-31') // 23:59:59 IST after the fall back
    expect(localDay('2027-10-31T22:00:00Z')).toBe('2027-11-01')
    expect(zonedTime('2027-03-26').toISOString()).toBe('2027-03-25T22:00:00.000Z')
    expect(zonedTime('2027-03-27').toISOString()).toBe('2027-03-26T21:00:00.000Z')
    expect(zonedTime('2027-10-31').toISOString()).toBe('2027-10-30T21:00:00.000Z')
    expect(zonedTime('2027-11-01').toISOString()).toBe('2027-10-31T22:00:00.000Z')
    // Times inside the DST change still land on that day.
    expect(localDay(zonedTime('2027-03-26', 2, 30))).toBe('2027-03-26')
    expect(localDay(zonedTime('2027-10-31', 1, 30))).toBe('2027-10-31')
    for (const d of ['2027-03-26', '2027-10-31']) {
      const draft = draftFromInput({ ...toCampaignInput({ ...bp(), startDate: d }, TODAY, 's') })
      expect(draft.start_mode).toBe(d)
    }
  })

  it('a date-only string is never shifted', () => {
    for (const d of ['2027-12-25', '2027-03-26', '2027-10-31', '2026-01-01']) {
      expect(localDay(d)).toBe(d)
      expect(localDay(d, 'Pacific/Kiritimati')).toBe(d)
      expect(localDay(d, 'America/Los_Angeles')).toBe(d)
      expect(localDay(dayStartIso(d))).toBe(d)
    }
    expect(dayStartIso('2027-12-25')).toBe('2027-12-24T22:00:00.000Z')
    expect(dayStartIso('2027-07-01')).toBe('2027-06-30T21:00:00.000Z')
    expect(dayStartIso('2027-07-01T09:15:00Z')).toBe('2027-07-01T09:15:00.000Z') // a timestamp passes through
    expect([dayStartIso(''), localDay(''), localDay('not a date'), localDay(undefined)]).toEqual(['', '', '', ''])
    expect(isDay('2027-02-30')).toBe(false)
    expect(addDay('2027-12-31', 1)).toBe('2028-01-01')
    expect(dayNumber('2000-01-02')).toBe(1)
    expect(() => zonedTime('25/12/2027')).toThrow(RangeError)
  })

  it('live update: moving the start compares Israel days and sends the picked day unchanged', async () => {
    at('2026-12-12T22:30:00Z')
    const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const CAMPAIGN = U(10)
    const record = { id: CAMPAIGN, slug: 's-2026', name: 'קמפיין', status: 'DRAFT', org_kind: 'youth', plan_code: 'free', competition: 'none', theme_key: 'branch', description: '', name_privacy: 'hidden', version: 3, created_at: '2026-12-01T10:00:00Z', duration_hours: 72, requested_start_date: '2027-03-26', groups: [], entitlement: { plan_code: 'free', participant_limit: 10, starts_at: null, ends_at: null, run_id: U(11), run_status: 'ACTIVE' } }
    const sent: Record<string, any>[] = []
    const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'content-type': 'application/json' } })
    const fetchImpl = (async (_u: RequestInfo | URL, init: RequestInit = {}) => {
      const body = init.body ? JSON.parse(String(init.body)) : {}
      if (body.action === 'get-admin-campaign') return json({ campaign: record })
      if (body.action === 'admin-mission-catalog') return json({ catalog: { campaign_id: CAMPAIGN, editable: true, missions: [] } })
      if (body.action === 'admin-update-campaign') { sent.push(body); return json({ campaign: { ...record, version: 4 } }) }
      return new Response(JSON.stringify({ error: 'unexpected ' + body.action }), { status: 400 })
    }) as unknown as typeof fetch
    const mem = () => { const m = new Map<string, string>(); return { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) } } as Storage }
    const api = createLiveAdapter({
      projectUrl: 'https://abcdefghijklmnop.supabase.co/', publishableKey: 'sb_publishable_test_key_123', turnstileSiteKey: null, publicOrigin: null, accepted: {} as any,
    } as any, {
      fetchImpl, local: mem(), tab: mem(),
      session: { read: async () => ({ userId: U(1), sessionId: U(2), accessToken: 'h.p.s', email: 'a@b.co', emailVerified: true, name: 'מנהלת' }), signInWithGoogle: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn(), signOut: vi.fn() } as any,
    } as any)
    const c = (await api.campaigns.get(CAMPAIGN))!
    expect(c.startsAt).toBe('2027-03-26')
    // The same day picked again (as Israel midnight) is no change: the old UTC slice read it as 25.3 and moved the start.
    await api.campaigns.update(CAMPAIGN, { name: 'קמפיין', startsAt: zonedTime('2027-03-26').toISOString() })
    expect(sent.at(-1)!.patch).toEqual({ name: 'קמפיין' })
    await api.campaigns.update(CAMPAIGN, { startsAt: zonedTime('2027-03-27').toISOString() })
    expect(sent.at(-1)!.patch).toEqual({ start_mode: '2027-03-27' })
    // 13.12 is today in Israel at 00:30 → "now".
    await api.campaigns.update(CAMPAIGN, { startsAt: zonedTime('2026-12-13').toISOString() })
    expect(sent.at(-1)!.patch).toEqual({ start_mode: 'now' })
  })
})
