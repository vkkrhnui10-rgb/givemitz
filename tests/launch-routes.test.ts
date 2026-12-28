import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brand } from '../src/config/brand'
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
  it('a link with a broken % code is a page that does not exist, not a crash; a good Hebrew one still opens', () => {
    for (const h of ['#/c/%E0%A4%A', '#/c/%', '#/%zz', '#/c/camp/g/%E0', '#/dashboard/x/%D7']) expect(parse(h)).toEqual({ name: 'notfound' })
    expect(parse('#/c/%D7%90?ref=%')).toEqual({ name: 'campaign', slug: 'א' })
  })
})

describe('our WhatsApp number', () => {
  it('is written in one place (config/brand.ts), so changing it changes every link', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|tsx)$/.test(f))
    const phone = brand.waHref.replace(/\D/g, '')
    expect(phone).toMatch(/^972\d{9}$/)
    expect(files.filter((f) => readFileSync(join('src', f), 'utf8').includes(phone)).map((f) => f.replaceAll('\\', '/'))).toEqual(['config/brand.ts'])
  })
})

describe('buyer details for the receipt', () => {
  it('normalises spaces and phone punctuation, and refuses what the payment server would refuse', () => {
    expect(cleanBuyer({ name: ' דנה   כהן ', phone: '(050) 123-4567' })).toEqual({ name: 'דנה כהן', phone: '0501234567' })
    expect(cleanBuyer({ name: 'Dana Cohen', phone: '+972501234567' }).phone).toBe('0501234567')
    expect(() => cleanBuyer({ name: `x${'x'.repeat(50)} ${'x'.repeat(50)}`, phone: '0501234567' })).toThrow()
    expect(() => cleanBuyer({ name: 'דנה כהן', phone: '050-12' })).toThrow('BUYER_PHONE')
    expect(() => cleanBuyer({ name: 'דנה כהן', phone: 'abc12345678' })).toThrow('BUYER_PHONE')
    for (const name of ['דנה', 'ד כהן', 'דנה כ', '"" כהן']) expect(() => cleanBuyer({ name, phone: '0501234567' })).toThrow('BUYER_NAME')
    expect(() => cleanBuyer({ name: 'דנה כהן', phone: '03-1234567' })).toThrow('BUYER_PHONE')
    expect(cleanBuyer({ name: "ז'קלין בן-דוד", phone: '0501234567' }).name).toBe("ז'קלין בן-דוד")
  })
})

import { creditState } from '../src/pages/dashboard/ctx'
describe('paid purchase waiting for activation (owner rule 13.12.2026, R69)', () => {
  const by = '2027-01-09T22:00:00.000Z', t = Date.parse(by)
  const c = { entitlement: { plan: 'free', maxParticipants: 10, hours: 72, paidPending: { orderId: 'x', plan: 'regular', activateBy: by } } } as any
  it('never expires: open before, after and long after the old window', () => {
    for (const at of [t - 1, t + 1, t + 30 * 864e5, t + 400 * 864e5]) expect(creditState(c, at)).toBe('open')
    expect(creditState({ entitlement: { ...c.entitlement, paidPending: undefined } } as any, t)).toBe(null)
  })
})
