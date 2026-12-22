/** Hours left, in words: "שעה", "שעתיים", "5 שעות", "3 ימים". Never "1 שעות". */
export function timeLeft(hours: number): string {
  const h = Math.round(hours)
  if (h < 1) return 'פחות משעה'
  if (h === 1) return 'שעה'
  if (h === 2) return 'שעתיים'
  if (h < 48) return `${h} שעות`
  const d = Math.round(hours / 24)
  return d === 2 ? 'יומיים' : `${d} ימים`
}
