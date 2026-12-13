import { describe, expect, it } from 'vitest'
import { catchConfigError, demoCatchOpensAt } from '../src/api/boxes'
import { catchView, catchConfig } from '../backend/unified/supabase/functions/_shared/surprise-boxes.mjs'

describe('daily catch (R71)', () => {
  it('config rules', () => {
    expect(catchConfigError({ enabled: true, startHour: 9, endHour: 18, boxId: 'x' })).toBeNull()
    expect(catchConfigError({ enabled: true, startHour: 18, endHour: 9, boxId: 'x' })).toMatch(/אחרי/)
    expect(catchConfigError({ enabled: true, startHour: 9, endHour: 18, boxId: null })).toMatch(/קופסה/)
    expect(catchConfigError({ enabled: false, startHour: 9, endHour: 18, boxId: null })).toBeNull()
  })
  it('appearance minute is stable per day and inside the window', () => {
    const a = demoCatchOpensAt('c1', '2026-12-14', 9, 12)
    expect(a).toBe(demoCatchOpensAt('c1', '2026-12-14', 9, 12))
    expect(a).toBeGreaterThanOrEqual(9 * 60); expect(a).toBeLessThan(12 * 60)
  })
  it('server views are allowlisted', () => {
    expect(catchView({ phase: 'taken', kind: 'button', start_hour: 9, end_hour: 12, winner: 'דנה', you_won: false, secret: 1 }, false)).toEqual({ phase: 'taken', kind: 'button', start_hour: 9, end_hour: 12, winner: 'דנה', you_won: false })
    expect(catchView({ phase: 'taken', won: false, grant: 'x' }, true)).toEqual({ phase: 'taken', won: false })
    expect(() => catchView({ phase: 'weird' }, false)).toThrow()
    expect(catchConfig({ configured: false })).toEqual({ configured: false })
  })
})
