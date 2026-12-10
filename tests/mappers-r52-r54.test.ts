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
