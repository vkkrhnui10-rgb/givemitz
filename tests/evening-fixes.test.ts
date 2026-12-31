/** Findings of 31.12.2026, evening: each rule that a small change could bring back. */
import { describe, expect, it } from 'vitest'
import { PRESETS } from '../src/domain/presets'
import { undoRequestId } from '../src/lib/undoReport'
import { due } from '../src/features/schools/markQueue'
import { groupTasks } from '../src/features/participant/MyArea'
import type { Task } from '../src/domain/app'

describe('ready-made campaigns', () => {
  it('a task that is counted at once always has a daily limit', () => {
    for (const p of PRESETS) for (const t of p.tasks) {
      const auto = (t.approval ?? (t.kind === 'volunteer' || t.kind === 'group' ? 'manual' : 'auto')) === 'auto'
      if (auto) expect(t.repeat ?? 'daily', `${p.id}: ${t.title}`).not.toBe('unlimited')
    }
  })
  it('the starred tasks (the daily challenge) can be done again tomorrow, and none asks for a week', () => {
    for (const p of PRESETS) { for (const t of p.tasks) { if (t.special) expect(t.repeat, `${p.id}: ${t.title}`).not.toBe('once'); expect(t.title).not.toMatch(/שבוע/) } expect(p.nameIdea).not.toMatch(/שבוע/) }
  })
  it('the school model has a task for the teacher to mark', () => { expect(PRESETS.find((p) => p.id === 'school-remote')!.tasks.filter((t) => t.marker === 'teacher')).toHaveLength(1) })
})
it('taking back a report always has the same request id, and a different one for another report', async () => {
  const a = await undoRequestId('AAAAAAAA-0000-4000-8000-000000000001'), b = await undoRequestId('aaaaaaaa-0000-4000-8000-000000000001')
  expect(a).toBe(b); expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(await undoRequestId('aaaaaaaa-0000-4000-8000-000000000002')).not.toBe(a)
})
it('teacher marks: leaving the page sends now; marks of another day are handed back, not lost', () => {
  const op = (day: string, at: number) => ({ op: 'mark' as const, taskId: 't', studentId: 's' + at, day, at })
  expect(due([op('d1', 1000)], 'd1', 1500).ready).toHaveLength(0)
  expect(due([op('d1', 1000)], 'd1', 1500, 0).ready).toHaveLength(1)
  expect(due([op('d0', 1000)], 'd1', 9e9).stale).toHaveLength(1)
})
it('a task the teacher marks is not offered to the participant', () => {
  const t = { id: 'x', kind: 'event', title: 'נוכחות', points: 10, repeat: 'daily', approval: 'manual', active: true } as Task
  expect(groupTasks([t], {}, Date.now(), () => false).now).toHaveLength(1)
  expect(groupTasks([{ ...t, marker: 'teacher' }], {}, Date.now(), () => false).now).toHaveLength(0)
})
