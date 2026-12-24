import { expect, it } from 'vitest'
import { emptyClasses } from '../src/domain/app'
const g = (id: string, members?: number, points = 0) => ({ id, members, points })
it('a class nobody is in leaves the board of a school with real classes; a tribe at 0 and an older server stay as they are', () => {
  const groups = [g('a', 24, 100), g('b', 24), g('c', 0), g('d', 0, 5)]
  expect([...emptyClasses({ orgKind: 'school' }, { groups })]).toEqual(['c'])
  expect(emptyClasses({ orgKind: 'youth' }, { groups }).size).toBe(0)
  expect(emptyClasses({ orgKind: 'school' }, { groups: [g('a', 3), g('c', 0)] }).size).toBe(0)
  expect(emptyClasses({ orgKind: 'school' }, { groups: [g('a'), g('b'), g('c')] }).size).toBe(0)
})
