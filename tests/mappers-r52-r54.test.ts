import { describe, expect, it } from 'vitest'
import { taskFromMission } from '../src/api/live/mappers'

describe('snapshot v2 mission fields (R52/R54)', () => {
  const base = { id: '00000000-0000-4000-8000-000000000011', title: 'T', task_kind: 'custom', repeat_mode: 'unlimited', points_per_step: 7 }
  it('maps points, proof type, flash end and quiz options; nothing when absent', () => {
    const t = taskFromMission({ ...base, proof_mode: 'REQUIRED', available_until: '2026-12-11T10:00:00.000Z', quiz: true, field_schema: [{ id: 'answer', options: ['א', 'ב'] }] })
    expect(t.points).toBe(7)
    expect(t.proof).toBe('required')
    expect(t.availableUntil).toBe('2026-12-11T10:00:00.000Z')
    expect(t.quiz).toBe(true)
    expect(t.quizOptions).toEqual(['א', 'ב'])
    const plain = taskFromMission(base)
    expect('proof' in plain || 'availableUntil' in plain || 'quiz' in plain).toBe(false)
    expect(taskFromMission({ ...base, proof_mode: 'bogus' }).proof).toBeUndefined()
  })
})

describe('R78: tickets per task', () => {
  it('reads entries_per_step as the task tickets, and leaves it absent when the server does not report it', async () => {
    const { taskFromMission } = await import('../src/api/live/mappers')
    const base = { id: 'a', title: 'משימה', task_kind: 'custom', points_per_step: 10, repeat_mode: 'UNLIMITED', verify_mode: 'MANUAL', is_active: true }
    expect(taskFromMission({ ...base, entries_per_step: 3 }).tickets).toBe(3)
    expect(taskFromMission({ ...base, entries_per_step: 0 }).tickets).toBe(0)
    expect('tickets' in taskFromMission(base)).toBe(false)
  })
})
