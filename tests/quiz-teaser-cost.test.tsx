// @vitest-environment jsdom
/** R113: a campaign without quizzes never asks the server for one; an older server (no field) and a campaign with a quiz still do. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import type { Campaign } from '../src/domain/app'

const teasers = vi.fn(async () => [])
const qa = { teasers }
vi.mock('../src/api/quiz', async (orig) => ({ ...(await orig<object>()), quizFor: () => qa }))
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => teasers.mockClear())

const reads = async (hasQuiz?: boolean) => {
  const { QuizTeaserCard } = await import('../src/features/quiz/Teaser')
  const el = document.createElement('div')
  const root = createRoot(el)
  await act(async () => { root.render(<QuizTeaserCard c={{ id: 'c1', hasQuiz } as Campaign} />) })
  await act(async () => { root.unmount() })
  return teasers.mock.calls.length
}
test('no quiz: no question', async () => { expect(await reads(false)).toBe(0) })
test('a quiz: asks', async () => { expect(await reads(true)).toBe(1) })
test('an older server: asks', async () => { expect(await reads(undefined)).toBe(1) })
