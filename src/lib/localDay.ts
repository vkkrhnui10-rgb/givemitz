/**
 * Calendar days in the campaign's time zone (default Asia/Jerusalem), independent of the runtime's TZ.
 *
 * Why: `new Date().toISOString().slice(0, 10)` is the UTC day, so between 00:00 and 02:00/03:00 Israel time "today" was
 * yesterday; and `localMidnight.toISOString().slice(0, 10)` turned a picked day into the day before (review 12.12 19:30).
 * Rules:
 * - A date-only string ('YYYY-MM-DD') is a day already. It is never parsed with `new Date(day)` (that is UTC midnight)
 *   and never shifted: `localDay('2027-12-25')` is '2027-12-25' in every zone.
 * - A timestamp (Date, epoch ms, ISO string with a time) is read in `tz`.
 * - `zonedTime(day, h, m)` is the instant of that wall-clock time in `tz` (used for "starts at 00:00 / opens at 08:00").
 * The campaigns table has a `timezone` column (default Asia/Jerusalem); pass it when a record carries it.
 */
export const CAMPAIGN_TZ = 'Asia/Jerusalem'

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const fmts = new Map<string, Intl.DateTimeFormat>()
function fmt(tz: string) {
  let f = fmts.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    fmts.set(tz, f)
  }
  return f
}
function wall(t: number, tz: string) {
  const p: Record<string, number> = {}
  for (const x of fmt(tz).formatToParts(new Date(t))) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return { y: p.year, m: p.month, d: p.day, h: p.hour === 24 ? 0 : p.hour, mi: p.minute, s: p.second }
}
const pad = (n: number, w = 2) => String(n).padStart(w, '0')

/** True for a real calendar day written as YYYY-MM-DD. */
export function isDay(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = DAY_RE.exec(s)
  if (!m) return false
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  return new Date(t).toISOString().slice(0, 10) === s
}

/**
 * The calendar day (YYYY-MM-DD) of `d` in `tz`; with no argument at all, today. A date-only string comes back unchanged.
 * An explicit undefined / null / '' / unparsable value gives '' ("no day"), never today, so `localDay(x?.expiresAt)`
 * cannot invent a date.
 */
export function localDay(d?: Date | number | string | null, tz: string = CAMPAIGN_TZ): string {
  if (arguments.length === 0) d = new Date()
  if (d == null || d === '') return ''
  if (typeof d === 'string' && isDay(d)) return d
  const t = d instanceof Date ? d.getTime() : typeof d === 'number' ? d : Date.parse(d)
  if (!Number.isFinite(t)) return ''
  const w = wall(t, tz)
  return `${pad(w.y, 4)}-${pad(w.m)}-${pad(w.d)}`
}

/** Offset of `tz` from UTC at instant `t`, in ms (Israel: +2h winter, +3h summer). */
function offsetAt(t: number, tz: string) {
  const w = wall(t, tz)
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(t / 1000) * 1000
}

/**
 * The instant of wall-clock `day hour:minute` in `tz`, whatever the runtime's TZ. A time that a DST change skips or
 * repeats (Israel: 02:00–03:00 in spring, 01:00–02:00 in autumn) still gives one valid instant on that day; midnight
 * is never affected in Israel.
 */
export function zonedTime(day: string, hour = 0, minute = 0, tz: string = CAMPAIGN_TZ): Date {
  if (!isDay(day)) throw new RangeError(`not a day: ${day}`)
  const [y, m, d] = day.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, hour, minute)
  let t = guess - offsetAt(guess, tz)
  const o2 = offsetAt(t, tz)
  if (guess - o2 !== t) { const t2 = guess - o2; if (offsetAt(t2, tz) === o2) t = t2 }
  return new Date(t)
}

/**
 * A picked day or a timestamp → the ISO instant an API expects. A day becomes the start of that day in `tz`
 * (never UTC midnight); a timestamp is passed through. '' / invalid → ''.
 */
export function dayStartIso(v: string | null | undefined, tz: string = CAMPAIGN_TZ): string {
  if (!v) return ''
  if (isDay(v)) return zonedTime(v, 0, 0, tz).toISOString()
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : ''
}

/** "Valid until this day" = through the end of that day (23:59:59 in `tz`), as people read it. '' / invalid → ''. */
export function dayEndIso(v: string | null | undefined, tz: string = CAMPAIGN_TZ): string {
  const d = localDay(v, tz)
  return d ? new Date(zonedTime(addDay(d, 1), 0, 0, tz).getTime() - 1000).toISOString() : ''
}

/** `day` + n calendar days (pure calendar math, no time zone involved). */
export function addDay(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** Whole days since 2000-01-01 for a day (stable index for "of the day" rotations). */
export const dayNumber = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1)) / 864e5) }

/**
 * An instant → the value of an `<input type="datetime-local">` ('YYYY-MM-DDTHH:mm') on the campaign's clock (Israel time).
 * Why: `iso.slice(0, 16)` is the UTC wall clock, so a start at 00:00 Israel showed as 22:00 of the day before, and a time the
 * owner had just typed jumped back by two or three hours (part 9 of task 5); a date-only start ('YYYY-MM-DD') showed an
 * empty field. '' for no value.
 */
export function inputTime(v: string | number | Date | null | undefined, tz: string = CAMPAIGN_TZ): string {
  if (v == null || v === '') return ''
  if (typeof v === 'string' && isDay(v)) return `${v}T00:00` // a picked day (requested_start_date) starts at 00:00 there
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v)
  if (!Number.isFinite(t)) return ''
  const w = wall(t, tz)
  return `${pad(w.y, 4)}-${pad(w.m)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`
}

/** The value of a datetime-local input, read on the campaign's clock → an ISO instant. '' when empty or invalid. */
export function fromInputTime(v: string | null | undefined, tz: string = CAMPAIGN_TZ): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v ?? '')
  if (!m || !isDay(m[1]) || +m[2] > 23 || +m[3] > 59) return ''
  return zonedTime(m[1], +m[2], +m[3], tz).toISOString()
}

/** Time of day 'HH:mm' of an instant on the campaign's clock, whatever the device's zone (a screen PC set to UTC showed
 *  "ends at 18:00" for 20:00). '' for an invalid value. */
export function clockAt(v: string | number | Date, tz: string = CAMPAIGN_TZ): string {
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v)
  if (!Number.isFinite(t)) return ''
  const w = wall(t, tz)
  return `${pad(w.h)}:${pad(w.mi)}`
}
