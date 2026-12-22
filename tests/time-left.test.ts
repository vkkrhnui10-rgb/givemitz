import { describe, expect, it } from 'vitest'
import { timeLeft } from '../src/lib/timeLeft'
import { campaignFromAdmin } from '../src/api/live/mappers'

describe('time left, in words', () => {
  it.each([[0.2, 'פחות משעה'], [0.9, 'שעה'], [2, 'שעתיים'], [5, '5 שעות'], [47, '47 שעות'], [48, 'יומיים'], [170, '7 ימים']])('%s hours', (h, w) => expect(timeLeft(h)).toBe(w))
})
describe('a run that is over', () => {
  const rec = (ends_at: string | undefined, status = 'FREE_ACTIVE') => campaignFromAdmin({ id: 'x', name: 'x', slug: 'x', status, entitlement: { starts_at: '2026-01-01T00:00:00Z', ends_at } } as never).state
  it('shows as results even when the server has not closed it yet', () => expect(rec('2026-01-04T00:00:00Z')).toBe('results'))
  it('stays active before the end, and when no end is known', () => { expect(rec(new Date(Date.now() + 36e5).toISOString())).toBe('active'); expect(rec(undefined)).toBe('active') })
  it('does not touch a cancelled or a draft campaign', () => { expect(rec('2026-01-04T00:00:00Z', 'CANCELLED')).toBe('cancelled'); expect(rec('2026-01-04T00:00:00Z', 'DRAFT')).toBe('draft') })
})
