/**
 * Jewish holidays from the platform's own Hebrew calendar (Intl, calendar "hebrew"): no hard-coded date tables.
 * Dates are Israel dates (one festival day). A holiday's first DAY is returned (Hanukkah day 1 = 25 Kislev; the first
 * candle is lit the evening before).
 */
import type { Occasion } from './types'
import { addDays } from './hebrew'
import { localDay } from '../../lib/localDay'

const fmt = (() => {
  try { return new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) } catch { return null }
})()

export function hebrewDate(day: string): { d: number; m: string; y: number } | null {
  if (!fmt) return null
  const parts = fmt.formatToParts(new Date(day + 'T12:00:00Z'))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const d = Number(get('day')), y = Number(get('year')), m = get('month')
  return d && y && m ? { d, m, y } : null
}

interface HolidaySpec { occasion: Occasion; month: string | string[]; day: number; days: number; label: string }
/** Adar in a regular year; Adar II in a leap year (Purim). */
const SPECS: HolidaySpec[] = [
  { occasion: 'hanukkah', month: 'Kislev', day: 25, days: 8, label: 'חנוכה' },
  { occasion: 'purim', month: ['Adar', 'Adar II'], day: 14, days: 1, label: 'פורים' },
  { occasion: 'pesach', month: 'Nisan', day: 15, days: 7, label: 'פסח' },
  { occasion: 'lag-baomer', month: 'Iyar', day: 18, days: 1, label: 'ל"ג בעומר' },
  { occasion: 'omer', month: 'Nisan', day: 16, days: 49, label: 'ספירת העומר' },
  { occasion: 'shavuot', month: 'Sivan', day: 6, days: 1, label: 'שבועות' },
  { occasion: 'elul', month: 'Elul', day: 1, days: 29, label: 'חודש אלול' },
  { occasion: 'tishrei', month: 'Tishri', day: 1, days: 22, label: 'חגי תשרי' },
  { occasion: 'tu-bishvat', month: 'Shevat', day: 15, days: 1, label: 'ט"ו בשבט' },
]

/** Next (or current) occurrence of a holiday from `today` (YYYY-MM-DD), scanning at most 400 days. */
export function holidayWindow(occasion: Occasion, today: string): { start: string; days: number; label: string; ongoing: boolean } | null {
  const spec = SPECS.find((s) => s.occasion === occasion)
  if (!spec || !fmt) return null
  const months = Array.isArray(spec.month) ? spec.month : [spec.month]
  // Look back over the holiday length first: if it is happening now, start today.
  for (let back = spec.days - 1; back >= 1; back--) {
    const day = addDays(today, -back), h = hebrewDate(day)
    if (h && months.includes(h.m) && h.d === spec.day) return { start: today, days: spec.days - back, label: spec.label, ongoing: true }
  }
  for (let i = 0; i <= 400; i++) {
    const day = addDays(today, i), h = hebrewDate(day)
    if (h && months.includes(h.m) && h.d === spec.day) return { start: day, days: spec.days, label: spec.label, ongoing: i === 0 }
  }
  return null
}

/** Today in Israel (the campaign day), not the browser's or the server's zone. */
export const todayLocal = () => localDay()
