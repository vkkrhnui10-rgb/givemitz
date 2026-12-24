import { describe, expect, it } from 'vitest'
import { MOMENT, moments, write, type Facts, type Moment, type Voice } from '../src/features/messages/write'
import type { Campaign, Report, Snapshot } from '../src/domain/app'

const now = Date.parse('2026-12-24T17:30:00Z') // 19:30 in Israel
const task = (id: string, title: string, points: number) => ({ id, kind: 'custom', title, points, repeat: 'daily', approval: 'manual', active: true })
const camp = (x: object = {}) => ({ id: 'x', slug: 'orot', name: 'חנוכה של טוב', orgKind: 'youth', template: 'branch', description: 'מוסיפים אור', taskKinds: [], tasks: [task('1', 'עזרה בבית', 10), task('2', 'משנה', 15)], goal: { label: 'מעשים טובים', target: 500 }, groups: [{ id: 'a', name: 'שבט אש', color: 'sun' }, { id: 'b', name: 'שבט רוח', color: 'sky' }], competition: 'group', startsAt: '2026-12-21T08:00:00Z', durationHours: 240, state: 'active', entitlement: { plan: 'free', maxParticipants: 80, hours: 240, expiresAt: '2026-12-28T18:00:00Z' }, createdAt: '', demo: false, ...x }) as unknown as Campaign
const snap = (x: object = {}) => ({ participants: 38, approvedPoints: 4210, approvedReports: 412, goalValue: 412, groups: [{ id: 'a', points: 120 }, { id: 'b', points: 95 }], people: [{ name: 'דנה כהן', points: 90 }], feed: [], ...x }) as unknown as Snapshot
const reps = (ok: number, wait: number) => Array.from({ length: ok + wait }, (_, i) => ({ id: String(i), createdAt: now - 36e5, status: i < ok ? 'approved' : 'pending', profileName: 'דנה כהן' })) as unknown as Report[]
const facts = (c = camp(), s: Snapshot | null = snap(), r: (Report[] & { total?: number }) | null = reps(34, 6)): Facts => ({ c, snap: s, reports: r, now, url: (g) => `https://x.test/#/c/${c.slug}${g ? `/g/${g}` : ''}`, staffUrl: 'https://x.test/#/dashboard/x' })
const o = (x: object = {}) => ({ voice: 'warm' as Voice, full: true, emoji: true, take: 0, groupId: 'b', words: 'מחר בשש', ...x })
const on = camp({ doubleHour: { startsAt: '2026-12-25T18:00:00Z', endsAt: '2026-12-25T19:00:00Z' } })

describe('WhatsApp messages written from the campaign', () => {
  it('every moment, voice, length and wording is a whole message with one link and no hole in it', () => {
    const states = [facts(on), facts(camp({ state: 'ready', startsAt: '2026-12-26T18:00:00Z' })), facts(camp({ state: 'results' })), facts(on, null, null), facts(camp({ goal: undefined, groups: [], competition: 'none', tasks: [], description: '' }), snap({ groups: [], approvedReports: 0, participants: 0 }), [])]
    const seen = new Set<Moment>()
    for (const f of states) for (const m of moments(f).list) { seen.add(m); for (const voice of ['warm', 'lively', 'formal'] as Voice[]) for (const full of [true, false]) for (let take = 0; take < 4; take++) {
      const t = write(f, m, o({ voice, full, take, emoji: take % 2 === 0 }))
      expect(t, `${m} ${voice}`).not.toMatch(/undefined|NaN|null|\n\n\n|—/)
      expect(t.startsWith('*')).toBe(true)
      expect(t.match(/https:\/\//g)?.length, `${m} link`).toBe(1)
      expect(t).not.toContain('דנה') // never a participant's name
      if (take % 2) expect(t).not.toMatch(/\p{Extended_Pictographic}/u)
    } }
    expect([...seen].sort()).toEqual(Object.keys(MOMENT).sort())
  })
  it('the suggested moment follows the clock and the campaign', () => {
    expect(moments(facts()).list[0]).toBe('evening')
    expect(moments(facts(camp({ entitlement: { expiresAt: '2026-12-25T06:00:00Z' } }))).list[0]).toBe('last')
    expect(moments(facts(camp(), snap({ participants: 1 }))).list[0]).toBe('launch')
    expect(moments(facts(camp({ state: 'results' }))).list[0]).toBe('results')
    expect(moments(facts(camp({ competition: 'none' }))).list).not.toContain('race')
  })
  it('says the true numbers: today, the gap, what is missing', () => {
    expect(write(facts(), 'evening', o())).toContain('34 משימות')
    expect(write(facts(), 'group', o())).toContain('25 נקודות מפרידות')
    expect(write(facts(), 'goal', o())).toContain('נשארו 88')
    // the list was cut in the middle of today: no number rather than a wrong one
    const cut = Object.assign(reps(34, 6), { total: 900 })
    expect(write(facts(camp(), snap(), cut), 'evening', o())).not.toContain('34 משימות')
    // equal points, equal place
    expect(write(facts(camp(), snap({ groups: [{ id: 'a', points: 50 }, { id: 'b', points: 50 }] })), 'race', o()).match(/🥇/g)?.length).toBe(2)
  })
  it('a memorial campaign stays quiet: no emoji, no exclamation mark, no lively voice', () => {
    const f = facts(camp({ name: 'לימוד לעילוי נשמת סבא', competition: 'none' }))
    for (const m of ['launch', 'nudge', 'goal', 'last', 'evening'] as Moment[]) expect(write(f, m, o({ voice: 'lively' })).replace(/https\S+/, '')).not.toMatch(/!|\p{Extended_Pictographic}/u)
  })
  it('another wording really is another wording', () => {
    for (const m of ['launch', 'today', 'nudge', 'evening'] as Moment[]) expect(write(facts(), m, o({ take: 0 }))).not.toBe(write(facts(), m, o({ take: 1 })))
  })
  it('names cannot break the WhatsApp marks', () => {
    expect(write(facts(camp({ name: 'קמ*פיין_של~טוב' })), 'free', o()).split('\n')[0]).toBe('*קמ פיין של טוב* 📣')
  })
})
