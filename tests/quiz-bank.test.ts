import { describe, expect, it } from 'vitest'
import { BANK } from '../src/features/quiz/bank'
import { quizProblems } from '../src/features/quiz/engine'

describe('ready-quiz library', () => {
  it('every quiz is valid, ids are unique, and each has age, level and topic', () => {
    expect(BANK.length).toBeGreaterThanOrEqual(16)
    expect(new Set(BANK.map((b) => b.id)).size).toBe(BANK.length)
    for (const b of BANK) {
      expect(quizProblems({ ...b.quiz, id: 'x', campaignId: 'c', version: 1, updatedAt: '' } as never), b.id).toEqual([])
      expect(b.topic && b.age && b.level).toBeTruthy()
    }
  })
})
