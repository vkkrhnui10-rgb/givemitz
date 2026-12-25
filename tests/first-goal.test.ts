import { expect, test } from 'vitest'
import { firstGoal } from '../src/domain/goal'

test('the first goal fits the people and the days', () => {
  expect(firstGoal('מעשי חסד', 48, 'family')).toBe(20)
  expect(firstGoal('מעשי חסד', 48, 'youth')).toBe(80)
  expect(firstGoal('נקודות לשבטים', 72, 'youth')).toBe(1800)
  expect(firstGoal('פרקי תהילים', 72, 'community')).toBe(300)
  expect(firstGoal('מעשים טובים', 7 * 24, 'school')).toBe(550)
  expect(firstGoal('שעות לימוד', 24, undefined)).toBe(20)
})
