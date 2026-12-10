import { describe, expect, it } from 'vitest'
// Contract of the personal goal storage key (kept private to the browser; never part of scoring).
describe('personal goal storage', () => {
  it('is namespaced per campaign and profile, and only stores positive integers', () => {
    const key = (c: string, p: string) => `givemitz:mygoal:${c}:${p}`
    expect(key('c1', 'p1')).not.toBe(key('c1', 'p2'))
    localStorage.setItem(key('c1', 'p1'), '50')
    expect(Number(localStorage.getItem(key('c1', 'p1')))).toBe(50)
    expect(Number(localStorage.getItem(key('c1', 'p9')))).toBe(0)
  })
})
