import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Campaign } from '../src/domain/app'

/** e2e-stack F-1b-06: an order made while the organiser's shop screen was open never showed under "למסירה" until it was reopened. */
describe('shop manager: the delivery tab reads the orders again', () => {
  it('opening "למסירה" asks the server for the orders again', async () => {
    const { api } = await import('../src/api')
    const { Ctx } = await import('../src/pages/dashboard/ctx')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { RewardShopManager, ownerShopFor } = await import('../src/pages/dashboard/parts/RewardShop')
    const c = (await api.campaigns.bySlug('demo')) as Campaign
    const shop = ownerShopFor(c)!
    expect(shop).toBeTruthy()
    const orders = vi.spyOn(shop, 'shopOrders')
    const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, refresh: () => {}, set: () => {} }) as any
    const ctx = { c, setC: () => {}, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
    const el = document.body.appendChild(document.createElement('div'))
    await act(async () => { createRoot(el).render(<ToastProvider><Ctx.Provider value={ctx}><RewardShopManager /></Ctx.Provider></ToastProvider>) })
    for (let i = 0; i < 40 && !el.querySelector('[role="tab"]'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    const first = orders.mock.calls.length
    expect(first).toBeGreaterThan(0)
    const tab = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.startsWith('למסירה'))!
    await act(async () => { tab.click() })
    expect(orders.mock.calls.length).toBe(first + 1)
  })
})
