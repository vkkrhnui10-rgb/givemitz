import { describe, expect, it } from 'vitest'
import { cloneToDraft } from '../src/pages/start/cloneDraft'
import type { Campaign } from '../src/domain/app'

const src = {
  id: 'c1', slug: 'old', name: 'מלחמת השבטים', orgKind: 'youth', template: 'goodday', description: 'תיאור', taskKinds: ['good-deed'],
  tasks: [
    { id: 'x1', kind: 'good-deed', title: 'מילה טובה', points: 5, repeat: 'daily', approval: 'auto', active: true, scheduledFrom: '2026-01-01T00:00:00Z' },
    { id: 'x2', kind: 'volunteer', title: 'כבוי', points: 1, repeat: 'once', approval: 'manual', active: false },
  ],
  goal: { label: 'מעשים', target: 900 }, groups: [{ id: 'gA', name: 'אש', color: 'spark' }, { id: 'gB', name: 'מים', color: 'sky' }],
  competition: 'group', startsAt: '2026-01-01T00:00:00Z', durationHours: 240, state: 'active',
  entitlement: { plan: 'big', maxParticipants: 500, hours: 240 }, coverUrl: 'https://x/y.png', createdAt: '', demo: false,
} as unknown as Campaign

describe('campaign clone', () => {
  it('copies configuration only, with fresh ids, reset dates and the free plan', () => {
    const d = cloneToDraft(src)
    expect(d.name).toBe('מלחמת השבטים (עותק)')
    expect(d.tasks).toHaveLength(1)
    expect(d.tasks[0]).toMatchObject({ id: 't1', approval: 'auto', points: 5 })
    expect(d.tasks[0].scheduledFrom).toBeUndefined()
    expect(d.groups.map((g) => g.id)).toEqual(['g1', 'g2'])
    expect(d).toMatchObject({ plan: 'free', durationHours: 72, startMode: 'now', cloneOf: 'מלחמת השבטים', template: 'goodday', description: 'תיאור' })
    expect(JSON.stringify(d)).not.toContain('https://x/y.png')
    expect(JSON.stringify(d)).not.toContain('c1')
  })
})
