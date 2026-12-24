// סיום 3, חלק ב: מבחני העומס (scripts/load) רצים רק על מסד מקומי, והאחוזונים שהם מדפיסים נכונים.
import { describe, expect, it } from 'vitest'
// @ts-expect-error: קובץ JS של סקריפט node, בלי טיפוסים
import { isLocalHost, isLocalStackUrl, pct } from '../scripts/load/stats.mjs'

describe('scripts/load', () => {
  it('runs only against a local database', () => {
    for (const h of ['127.0.0.1', 'localhost', 'LOCALHOST', '::1', '/tmp/gm-load-db']) expect(isLocalHost(h)).toBe(true)
    for (const h of ['db.example.supabase.co', '10.0.0.5', '', undefined, 'localhost.evil.test']) expect(isLocalHost(h)).toBe(false)
  })
  it('the full-stack load scripts (stack-*.mjs) accept only the local gateway', () => {
    for (const u of ['https://gmlocal0000000000000.supabase.co', 'https://gmlocal0000000000000.supabase.co/functions/v1/campaign-api', 'https://localhost', 'https://localhost/__log'])
      expect(isLocalStackUrl(u)).toBe(true)
    for (const u of ['https://abcdefghijklmnopqrst.supabase.co', 'http://gmlocal0000000000000.supabase.co', 'https://gmlocal0000000000000.supabase.co.evil.test',
      'https://gmlocal000000000000.supabase.co', 'https://user:pw@localhost', 'https://localhost.evil.test', 'not a url', ''])
      expect(isLocalStackUrl(u)).toBe(false)
  })
  it('computes nearest-rank percentiles', () => {
    const t = Array.from({ length: 100 }, (_, i) => 100 - i) // 1..100 in reverse
    expect(pct(t, 50)).toBe(50)
    expect(pct(t, 95)).toBe(95)
    expect(pct(t, 99)).toBe(99)
    expect(pct([7], 99)).toBe(7)
    expect(pct([], 50)).toBeNull()
  })
})
