import { describe, expect, it } from 'vitest'
import { renewDelay } from '../src/features/quiz/sync'

describe('M2: live quiz channel tokens are renewed before they end', () => {
  it('asks a minute before the end, and never sooner than 30 seconds', () => {
    const now = 1_000_000
    expect(renewDelay(now + 15 * 60_000, now)).toBe(14 * 60_000)
    expect(renewDelay(now + 70_000, now)).toBe(30_000)
    expect(renewDelay(now - 5_000, now)).toBe(30_000)
  })
})
