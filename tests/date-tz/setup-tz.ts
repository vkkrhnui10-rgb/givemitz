/**
 * Guard for the two time-zone projects in vitest.config.ts: fail the whole file unless this worker really runs in the
 * zone the project asked for (env TZ, the ICU default zone and the Date offset all agree). Without this, a runner that
 * ignored TZ would make the "both zones" runs two copies of the machine's zone.
 */
const want = process.env.GM_EXPECT_TZ
if (!want) throw new Error('date-tz setup: GM_EXPECT_TZ is not set (run through vitest.config.ts projects)')
if (process.env.TZ !== want) throw new Error(`date-tz setup: TZ is ${process.env.TZ}, expected ${want}`)
const icu = Intl.DateTimeFormat().resolvedOptions().timeZone
const same = (a: string) => (a === 'Etc/UTC' || a === 'Etc/GMT' ? 'UTC' : a)
if (same(icu) !== same(want)) throw new Error(`date-tz setup: Intl zone is ${icu}, expected ${want}`)
// 13.12.2026 local noon: Israel is UTC+2 in winter (offset -120), UTC is 0.
const offset = new Date(2026, 11, 13, 12).getTimezoneOffset()
const expected: Record<string, number> = { 'Asia/Jerusalem': -120, UTC: 0 }
if (want in expected && offset !== expected[want]) throw new Error(`date-tz setup: Date offset ${offset}, expected ${expected[want]} for ${want}`)
