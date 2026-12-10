import { describe, expect, it } from 'vitest'
import { parse } from '../src/lib/router'
import { cleanBuyer } from '../src/api/live/billing'

describe('launch routes', () => {
  it('opens the payment return page with or without an order id', () => {
    expect(parse('#/pay/00000000-0000-4000-8000-000000000030')).toEqual({ name: 'pay', orderId: '00000000-0000-4000-8000-000000000030' })
    expect(parse('#/pay')).toEqual({ name: 'pay', orderId: undefined })
    expect(parse('#/pay/00000000-0000-4000-8000-000000000030?status=1')).toMatchObject({ name: 'pay' })
  })
  it('opens the pricing, legal and schools pages', () => {
    for (const n of ['pricing', 'terms', 'privacy', 'accessibility', 'schools'] as const) expect(parse(`#/${n}`)).toEqual({ name: n })
  })
})

describe('buyer details for the receipt', () => {
  it('normalises spaces and phone punctuation, and refuses what the payment server would refuse', () => {
    expect(cleanBuyer({ name: ' דנה   כהן ', phone: '(050) 123-4567' })).toEqual({ name: 'דנה כהן', phone: '0501234567' })
    expect(cleanBuyer({ name: 'Dana', phone: '+972501234567' }).phone).toBe('+972501234567')
    expect(() => cleanBuyer({ name: 'x'.repeat(101), phone: '0501234567' })).toThrow()
    expect(() => cleanBuyer({ name: 'דנה', phone: '050-12' })).toThrow()
    expect(() => cleanBuyer({ name: 'דנה', phone: 'abc12345678' })).toThrow()
  })
})

import { creditState, lateEndOf } from '../src/pages/dashboard/ctx'
describe('paid purchase waiting for activation (owner rule, Dec 10)', () => {
  const by = '2027-01-09T22:00:00.000Z', t = Date.parse(by)
  const c = { entitlement: { plan: 'free', maxParticipants: 10, hours: 72, paidPending: { orderId: 'x', plan: 'regular', activateBy: by } } } as any
  it('is open until the window ends, then late for 30 days, then closed', () => {
    expect(creditState(c, t - 1)).toBe('open')
    expect(creditState(c, t + 1)).toBe('late')
    expect(creditState(c, t + 30 * 864e5 - 1)).toBe('late')
    expect(creditState(c, t + 30 * 864e5)).toBe('closed')
    expect(lateEndOf(by)).toBe('2027-02-08T22:00:00.000Z')
  })
})
