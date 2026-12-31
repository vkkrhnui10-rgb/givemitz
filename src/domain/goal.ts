import type { OrgKind } from './app'

/**
 * A first goal people can reach: how many are likely to take part, how many days there are, and what one person does in a day.
 * (A family of four that opened a two-day campaign used to get "1,000 deeds" and to stay on 1% until the end.) The organiser can
 * change it before the campaign opens.
 */
export function firstGoal(label: string, hours: number, org: OrgKind | undefined, /** a city: how many schools and branches take part */ units = 0): number {
  const days = Math.max(1, Math.round(hours / 24))
  const people = units >= 5 ? units * 20 : org === 'family' ? 6 : hours <= 72 ? 20 : 40 // up to 72 hours starts on the free plan; many branches add people right after
  const daily = /תהילים/.test(label) ? 5 : /נקוד/.test(label) ? 30 : /שעות|דקות/.test(label) ? 1 : 2
  const n = people * days * daily
  const step = n < 100 ? 10 : n < 1000 ? 50 : 100
  return Math.max(step, Math.round(n / step) * step)
}
