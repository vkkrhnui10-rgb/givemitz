import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_MS, thriftyPoll } from '../src/lib/thriftyPoll'
import { nextTeaserRead } from '../src/features/quiz/Teaser'

const MIN = 60_000
let hidden = false
beforeEach(() => { vi.useFakeTimers(); hidden = false; Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }) })
afterEach(() => vi.useRealTimers())
const touch = () => window.dispatchEvent(new Event('pointerdown'))

describe('thriftyPoll', () => {
  it('a page left open for an hour asks a handful of times, not 60', async () => {
    const read = vi.fn(async () => [])
    const stop = thriftyPoll(read, () => {}, nextTeaserRead)
    await vi.advanceTimersByTimeAsync(60 * MIN)
    expect(read.mock.calls.length).toBeLessThanOrEqual(2)
    touch(); await vi.advanceTimersByTimeAsync(0)
    expect(read.mock.calls.length).toBeLessThanOrEqual(3) // someone is back: one fresh read
    stop()
  })
  it('a hidden tab never asks, and coming back asks once', async () => {
    const read = vi.fn(async () => 1)
    const stop = thriftyPoll(read, () => {}, () => MIN)
    await vi.advanceTimersByTimeAsync(0); hidden = true
    await vi.advanceTimersByTimeAsync(8 * MIN); expect(read).toHaveBeenCalledTimes(1)
    hidden = false; document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
    stop(); touch(); await vi.advanceTimersByTimeAsync(IDLE_MS); expect(read).toHaveBeenCalledTimes(2)
  })
  it('0 means never again, and a failed read keeps going', async () => {
    const once = vi.fn(async () => 1); const a = thriftyPoll(once, () => {}, () => 0)
    await vi.advanceTimersByTimeAsync(0); touch(); await vi.advanceTimersByTimeAsync(20 * MIN); expect(once).toHaveBeenCalledTimes(1); a()
    let n = 0; const got = vi.fn(); const b = thriftyPoll(async () => { if (!n++) throw new Error('x'); return n }, got, () => MIN)
    await vi.advanceTimersByTimeAsync(MIN + 1); expect(got).toHaveBeenCalledWith(2); b()
  })
})
describe('when the quiz card asks again', () => {
  const q = (o: object) => ({ quizId: 'q', title: 't', coverEmoji: '🎯', scheduledAt: null, live: null, lastResult: null, ...o }) as never
  it('rarely with no quiz, often around one', () => {
    expect(nextTeaserRead([], 0)).toBe(10 * MIN)
    expect(nextTeaserRead([q({ scheduledAt: new Date(3 * MIN).toISOString() })], 0)).toBe(MIN)
    expect(nextTeaserRead([q({ scheduledAt: new Date(9 * MIN).toISOString() })], 0)).toBe(5 * MIN)
    expect(nextTeaserRead([q({ live: { code: '123456', state: 'LOBBY', players: 3 } })], 0)).toBe(1.5 * MIN)
  })
})
