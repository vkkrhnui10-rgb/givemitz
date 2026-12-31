/** Findings of the walk on the real server (23.12): the texts and lists say what really happens. */
import { describe, expect, it } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import { groupTasks } from '../src/features/participant/MyArea'
import { taskDone } from '../src/domain/modules'
import { cloneToDraft } from '../src/pages/start/cloneDraft'
import { withCampaignLink } from '../src/pages/dashboard/studio/MessageStudio'
import { startPassed } from '../src/features/ops/AutomationsView'
import { groupsLocked } from '../src/pages/dashboard/tabs/People'
import { recommend } from '../src/features/ops/recommend'
import type { Analytics } from '../src/api/ops'
import { buildPreview, classKey } from '../src/features/schools/rosterFile'
import { analyze } from '../src/features/generator/analyze'
import { buildBlueprint } from '../src/features/generator/build'
import { dayEndIso, localDay } from '../src/lib/localDay'

const NOW = Date.parse('2026-12-23T10:00:00Z')
const task = (id: string, x: Partial<Task> = {}): Task => ({ id, kind: 'custom', title: id, points: 5, repeat: 'daily', dailyLimit: 1, approval: 'auto', active: true, ...x })

describe('what the screens say is what happens', () => {
  it('a WhatsApp message always carries the campaign link, once', () => {
    const url = 'https://givemitz.app/c/x'
    expect(withCampaignLink('כנסו לקמפיין\n', url)).toBe(`כנסו לקמפיין\n\n${url}`)
    expect(withCampaignLink(`כנסו: ${url}`, url)).toBe(`כנסו: ${url}`)
  })
  it('a task already done today is not offered again in the personal area; a refused report opens it', () => {
    const mine = (status: string) => [{ taskId: 'a', status, createdAt: NOW - 1000 }]
    const g = (status: string) => groupTasks([task('a')], {}, NOW, () => false, (t) => !!taskDone(t, mine(status), NOW))
    expect([g('approved').now.length, g('approved').done.length]).toEqual([0, 1])
    expect(g('rejected').now).toHaveLength(1)
  })
  it('a copy takes the 12 tasks a new campaign accepts and says how many stayed, and that a quiz lost its question', () => {
    const c = { id: 'c', name: 'מקור', tasks: Array.from({ length: 15 }, (_, i) => task(`t${i}`, { quiz: i === 2 })), groups: [], durationHours: 72 } as unknown as Campaign
    expect(cloneToDraft(c)).toMatchObject({ cloneLeft: 3, cloneQuiz: true })
    expect(cloneToDraft(c).tasks).toHaveLength(12)
  })
  it('"when the campaign starts" is over in a running campaign, unless its delay is still ahead', () => {
    const c = { demo: false, state: 'active' as const, startsAt: new Date(NOW - 36e5).toISOString() }
    expect(startPassed(c, { trigger: 'campaign_start', triggerParams: {} }, NOW)).toBe(true)
    expect(startPassed(c, { trigger: 'campaign_start', triggerParams: { after_minutes: 120 } }, NOW)).toBe(false)
    expect(startPassed({ ...c, state: 'ready' }, { trigger: 'campaign_start', triggerParams: {} }, NOW)).toBe(false)
    expect(startPassed(c, { trigger: 'campaign_end', triggerParams: {} }, NOW)).toBe(false)
  })
  it('groups can change until the end: while it runs they are renamed and added (the server refuses a removal)', () => {
    expect((['draft', 'ready', 'active', 'results', 'cancelled'] as const).map((state) => groupsLocked({ demo: false, state }))).toEqual([false, false, false, true, true])
  })
  it('no complaint about a task that opens only later', () => {
    const a = { available: true, totals: { participants: 2, activeParticipants: 2, reports: 30, pending: 0, dormantParticipants: 0 }, groups: [], byDay: [], goal: { amount: null, progress: null }, tasks: [{ id: 'f', title: 'מחר', active: true, reports: 0 }] } as unknown as Analytics
    expect(recommend(a, NOW).map((r) => r.id)).toContain('never-reported')
    expect(recommend(a, NOW, new Set(['f']))).toEqual([])
  })
  it('a class written a little differently in the file is the class that already exists', () => {
    expect(['ד', 'כיתה ד׳', "כתה ד'"].map(classKey)).toEqual(['ד', 'ד', 'ד'])
    expect(classKey('ד1')).not.toBe(classKey('ד2'))
    const p = buildPreview([['ד', 'נועה'], ['ד׳', 'יוסי'], ['ה', 'דן'], ['כיתה ה', 'טל']], { header: false, roles: ['class', 'name'] }, ['כיתה ד׳'])
    expect(p.classes).toEqual([{ name: 'ה', count: 2 }, { name: 'כיתה ד׳', count: 2 }])
  })
  it('"valid until" a day lasts through that day, also when saved again', () => {
    expect(dayEndIso('2026-12-31')).toBe('2026-12-31T21:59:59.000Z')
    expect(localDay(dayEndIso('2026-12-31'))).toBe('2026-12-31')
    expect(dayEndIso(dayEndIso('2026-12-31'))).toBe('2026-12-31T21:59:59.000Z')
    expect(dayEndIso('')).toBe('')
  })
  it('a generated plan longer than the free 3 days never promises participants a length', () => {
    const week = buildBlueprint(analyze('מבצע מעשים טובים לשבוע לילדים, שלוש קבוצות, הודעות לכל יום', '2027-01-10'), '2027-01-10')
    expect(week.days).toBe(7)
    const pub = [week.name, week.description, week.rules, week.messages.opening, ...week.messages.daily.map((d) => d.text), ...week.flyers.map((f) => f.sub)].join('\n')
    expect(pub).not.toMatch(/(^|[\s:])שבוע(?![א-ת])|7 ימים|מתוך 7/)
    expect(week.rules).toContain('עד מועד הסיום שמופיע בדף הקמפיין')
    expect(week.notes.join(' ')).toContain('3 הימים הראשונים')
    const short = buildBlueprint(analyze('מבצע מעשים טובים לשלושה ימים', '2027-01-10'), '2027-01-10')
    expect(short.rules).toContain('משך: 3 ימים')
  })
})
