// @vitest-environment jsdom
/** R107 in the app: the package lasts longer than the campaign. Lengths, "continue" instead of "buy", ending now. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { campaignFromAdmin } from '../src/api/live/mappers'
import { canBuy, canExtend, packageOpen } from '../src/pages/dashboard/ctx'
import { ExtendModal, PaidDays } from '../src/pages/dashboard/parts/RunLength'
import { ToastProvider } from '../src/components/ui/kit'
import { api } from '../src/api'
import type { Campaign } from '../src/domain/app'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const day = 864e5, at = (d: number) => new Date(Date.now() + d * day).toISOString()
const rec = (o: Record<string, unknown> = {}) => ({ id: 'eb41d073-4915-46ad-8f0c-785cdcbd81f1', name: 'בדיקה', slug: 'test-slug', status: 'DRAFT', plan_code: 'free', duration_hours: 72, created_at: '2026-12-13T14:23:20Z', ...o })
const map = (o: Record<string, unknown> = {}) => campaignFromAdmin(rec(o) as never)
const paid = (end: number, deadline: number, over: Record<string, unknown> = {}, plan = 'regular') =>
  map({ status: 'LIVE', plan_code: plan, entitlement: { participant_limit: 80, starts_at: at(-10), ends_at: at(end), entitlement_deadline_at: at(deadline), dates_fixed: false, ...over } })

describe('what the package allows', () => {
  it('a paid order that waits for activation opens its whole 30 days, a free draft its 72 hours', () => {
    expect(map().entitlement.hours).toBe(72)
    expect(map({ paid_credit: { order_id: '11111111-1111-4111-8111-111111111111', plan_code: 'regular', activate_by: at(20) } }).entitlement.hours).toBe(720)
  })
  it('a campaign that ended before its package can continue, and is not asked to pay', () => {
    const c = paid(-1, 19)
    expect(c.state).toBe('results')
    expect([packageOpen(c), canExtend(c)]).toEqual([true, true])
  })
  it('once the package is over there is nothing to continue, only to buy', () => {
    const c = paid(-1, -1)
    expect([packageOpen(c), canExtend(c), canBuy(c)]).toEqual([false, false, true])
    expect(canBuy(paid(-1, -1, {}, 'extended'))).toBe(true)
  })
  it('a campaign that runs to the end of its package has nothing to extend', () => {
    const c = paid(19, 19)
    expect(canExtend(c)).toBe(false)
    expect([canBuy(c), canBuy(paid(19, 19, {}, 'extended'))]).toEqual([true, false])
  })
  it('an approved raffle fixes the dates: no extension, and only a bigger package is for sale', () => {
    const c = paid(3, 19, { dates_fixed: true })
    expect([canExtend(c), canBuy(c), canBuy(paid(3, 19, { dates_fixed: true }, 'extended')), canBuy(paid(-1, -1, { dates_fixed: true }))]).toEqual([false, true, false, false])
  })
  it('a server before R107 sends no deadline: everything stays as it was', () => {
    const c = paid(-1, 19, { entitlement_deadline_at: undefined, dates_fixed: undefined })
    expect(c.entitlement.deadlineAt).toBeUndefined()
    expect([canExtend(c), canBuy(c)]).toEqual([false, true])
  })
})

describe('the two choices', () => {
  let root: Root | null = null, host: HTMLElement
  const show = async (node: React.ReactNode) => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<ToastProvider>{node}</ToastProvider>) }) }
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); vi.restoreAllMocks() })
  it('activation starts at the whole package and accepts a shorter time', async () => {
    const pick = vi.fn()
    await show(<PaidDays value={30} onChange={pick} />)
    const sel = document.querySelector('select')!
    expect(sel.value).toBe('30')
    expect(sel.options[0].textContent).toBe('כל החבילה, 30 ימים')
    await act(async () => { sel.value = '7'; sel.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(pick).toHaveBeenCalledWith(7)
  })
  it('one press continues to the last day of the package', async () => {
    const c = paid(-1, 19), back = { ...c, state: 'active' } as Campaign, done = vi.fn(), close = vi.fn()
    const ext = vi.spyOn(api.campaigns, 'extend').mockResolvedValue(back)
    await show(<ExtendModal c={c} onClose={close} onDone={done} />)
    expect(document.body.textContent).toContain('אין תשלום נוסף')
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'כן, להמשיך')!.click() })
    expect(ext).toHaveBeenCalledWith(c.id, c.entitlement.deadlineAt)
    expect(done).toHaveBeenCalledWith(back)
    expect(close).toHaveBeenCalled()
  })
  it('a refusal stays on the screen with its reason', async () => {
    const { RejectedError } = await import('../src/api/contracts')
    vi.spyOn(api.campaigns, 'extend').mockRejectedValue(new RejectedError('RAFFLE_DATES'))
    const close = vi.fn()
    await show(<ExtendModal c={paid(-1, 19)} onClose={close} onDone={() => {}} />)
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'כן, להמשיך')!.click() })
    expect(document.body.textContent).toContain('הגרלה')
    expect(close).not.toHaveBeenCalled()
  })
})
