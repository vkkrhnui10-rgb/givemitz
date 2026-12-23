import { readFileSync, globSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { taskDone } from '../src/domain/modules'
import { createDemoStudio } from '../src/api/demoStudio'
import type { Campaign, Report, Snapshot } from '../src/domain/app'

const day = Date.parse('2026-12-23T10:00:00+02:00')
const rep = (o: Partial<Report>): Report => ({ id: 'r', campaignId: 'c', taskId: 't', taskTitle: '', profileId: 'p', profileName: 'א', createdAt: day, points: 10, status: 'approved', ...o }) as Report

describe('a task that was already done', () => {
  it('once: any report that was not refused closes it; a refused one leaves it open', () => {
    const t = { id: 't', repeat: 'once' as const }
    expect(taskDone(t, [], day)).toBeNull()
    expect(taskDone(t, [rep({ status: 'pending' })], day)).toBe('once')
    expect(taskDone(t, [rep({ status: 'rejected' }), rep({ status: 'failed' })], day)).toBeNull()
  })
  it('daily: counts the Israel day and the task limit', () => {
    const t = { id: 't', repeat: 'daily' as const, dailyLimit: 2 }
    expect(taskDone(t, [rep({}), rep({ createdAt: Date.parse('2026-12-22T23:59:00+02:00') })], day)).toBeNull()
    expect(taskDone(t, [rep({}), rep({ createdAt: Date.parse('2026-12-23T00:01:00+02:00') })], day)).toBe('today')
    expect(taskDone({ id: 't', repeat: 'unlimited' }, [rep({}), rep({})], day)).toBeNull()
  })
})

it('the "today" flyer counts today only', async () => {
  const c = { id: 'c', name: 'ק', state: 'active', startsAt: new Date(Date.now() - 3 * 864e5).toISOString(), durationHours: 240, tasks: [], groups: [] } as unknown as Campaign
  const s = { approvedPoints: 999, approvedReports: 50, participants: 9 } as Snapshot
  const st = createDemoStudio({ get: async () => c, snap: async () => s, reports: async () => [rep({ createdAt: Date.now(), points: 15 }), rep({ createdAt: Date.now(), status: 'pending' }), rep({ createdAt: Date.now() - 2 * 864e5, points: 500 })] })
  const d = await st.draft('c', 'daily-summary')
  expect(d.metrics.map((m) => m.value)).toEqual(['15', '1'])
})

it('no screen of a customer talks about a server', () => {
  const skip = /pages\/control|LegalPage|features\/quiz\/bank|\.d\.ts$/
  const bad: string[] = []
  for (const f of globSync('src/**/*.{ts,tsx}')) {
    if (skip.test(f)) continue
    const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
    for (const m of code.matchAll(/(?<![א-ת])(?:ה|ב|ל|מה|וה|ש?ה)?שרת(?![א-ת'])/g)) bad.push(`${f}: ${code.slice(m.index - 40, m.index + 20).replace(/\s+/g, ' ')}`)
  }
  expect(bad.filter((b) => !/errors\.ts.*(ממשק הניהול|ממשק המפעיל|מול ה)/.test(b))).toEqual([])
})
