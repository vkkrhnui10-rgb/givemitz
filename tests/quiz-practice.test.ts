import { beforeEach, describe, expect, it } from 'vitest'
import { demoQuiz } from '../src/api/demoQuiz'
import { readPractice, startPractice } from '../src/features/quiz/practice'
import { SAMPLE_QUIZ } from '../src/features/quiz/samples'

const quiz = SAMPLE_QUIZ as Parameters<typeof startPractice>[1]
describe('practice in this browser', () => {
  beforeEach(() => localStorage.clear())
  it('opens a room with simulated players that is in no campaign list', async () => {
    const id = await startPractice('camp-7', quiz)
    const { view } = await demoQuiz.host('demo', id)
    expect(view.practice).toBe(true)
    expect(view.players).toBeGreaterThan(3)
    expect(readPractice(id)?.from).toBe('camp-7')
    expect((await demoQuiz.list('demo')).runs).toHaveLength(0)
    expect((await demoQuiz.list('camp-7')).quizzes).toHaveLength(0)
  })
  it('keeps one practice at a time, and the old code stops working', async () => {
    const a = await startPractice('c', quiz), code = readPractice(a)!.code
    const b = await startPractice('c', quiz)
    expect(readPractice(a)).toBeNull()
    expect(readPractice(b)).not.toBeNull()
    expect(await demoQuiz.lookup(code)).toBeNull()
    await expect(demoQuiz.host('demo', a)).rejects.toThrow()
  })
  it('refuses a quiz that is not finished, and keeps the previous practice', async () => {
    const a = await startPractice('c', quiz)
    await expect(startPractice('c', { ...quiz, questions: [] })).rejects.toMatchObject({ code: 'INVALID_QUIZ' })
    expect(readPractice(a)).not.toBeNull()
  })
})
