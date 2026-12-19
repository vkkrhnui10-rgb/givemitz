/** R78 screens on a live campaign, in jsdom with a fake extras API (no network): the participant card and the manager's table + grant form. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui/kit'
import { TicketsLiveCard, TicketsLiveOwner } from '../src/features/raffle/TicketsLive'
import type { ExtrasApi, MyTickets, TicketTable } from '../src/api/extras'
import type { Campaign } from '../src/domain/app'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const C = '11111111-1111-4111-8111-111111111111', R = '22222222-2222-4222-8222-222222222222', P = '33333333-3333-4333-8333-333333333333'
const camp = { id: C, runId: R, demo: false } as unknown as Campaign
const mine: MyTickets = { daily: 1, tasks: 3, manager: 5, total: 9, countsInFinal: true, finalTickets: 9, finalPool: 20, chancePct: 45, grants: [{ tickets: 5, reason: 'עזרה באירוע', at: null }] }
const table: TicketTable = { people: 2, tickets: 9, countsInFinal: false, rows: [{ profileId: P, name: 'נועה', daily: 1, tasks: 3, manager: 5, total: 9 }, { profileId: 'x', name: 'דוד', daily: 0, tasks: 0, manager: 0, total: 0 }] }
let root: Root | null = null
let host: HTMLElement | null = null
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
async function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<ToastProvider>{el}</ToastProvider>) }); await flush(); return host }
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null })

describe('TicketsLiveCard (participant)', () => {
  it('shows the total, the three sources, the odds and the reasons', async () => {
    const x = { myTickets: vi.fn(async () => mine) } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveCard c={camp} x={x} pid={P} />)
    expect(h.textContent).toContain('הכרטיסים שלך להגרלה')
    expect(h.textContent).toContain('סיכוי של 45%')
    expect(h.textContent).toContain('הפתעה יומית · 1')
    expect(h.textContent).toContain('משימות · 3')
    expect(h.textContent).toContain('מהמנהל · 5')
    expect(h.textContent).toContain('עזרה באירוע')
    expect(h.textContent).not.toContain('רק אם החוקים')
  })
  it('says task and manager tickets wait for the approved rules when the final draw does not count them yet', async () => {
    const x = { myTickets: vi.fn(async () => ({ ...mine, countsInFinal: false })) } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveCard c={camp} x={x} pid={P} />)
    expect(h.textContent).toContain('רק אם החוקים שאושרו')
  })
  it('renders nothing without a profile, with zero tickets, or when the server fails', async () => {
    const none = { myTickets: vi.fn(async () => ({ ...mine, total: 0, daily: 0, tasks: 0, manager: 0, grants: [] })) } as unknown as ExtrasApi
    expect((await mount(<TicketsLiveCard c={camp} x={none} pid={P} />)).textContent).toBe('')
    act(() => root?.unmount()); host?.remove()
    const x = { myTickets: vi.fn(async () => mine) } as unknown as ExtrasApi
    expect((await mount(<TicketsLiveCard c={camp} x={x} />)).textContent).toBe('')
    expect(x.myTickets).not.toHaveBeenCalled()
    act(() => root?.unmount()); host?.remove()
    const bad = { myTickets: vi.fn(async () => { throw new Error('x') }) } as unknown as ExtrasApi
    expect((await mount(<TicketsLiveCard c={camp} x={bad} pid={P} />)).textContent).toBe('')
  })
})

describe('TicketsLiveOwner (manager)', () => {
  it('lists everyone including people with no tickets, and gives tickets once with a reason', async () => {
    const grant = vi.fn(async () => ({ tickets: 7, manualTotal: 7, alreadyGranted: false }))
    const x = { ticketTable: vi.fn(async () => table), grantTickets: grant } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveOwner c={camp} x={x} />)
    expect(h.textContent).toContain('נועה'); expect(h.textContent).toContain('דוד')
    expect(h.textContent).toContain('רק אחרי שאישרתם')
    const btn = [...h.querySelectorAll('button')].find((b) => b.textContent?.includes('מתן כרטיסים')) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    const set = (el: Element, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) }
    await act(async () => { set(h.querySelector('select')!, P) })
    await act(async () => { set(h.querySelector('input[type=number]')!, '7') })
    await act(async () => { set(h.querySelector('input[placeholder*="עזרה"]')!, '  עזרה באירוע ') })
    expect(btn.disabled).toBe(false)
    await act(async () => { btn.click() }); await flush()
    expect(grant).toHaveBeenCalledTimes(1)
    const call = (grant.mock.calls[0] as unknown as [string, Record<string, unknown>])[1]
    expect(call).toMatchObject({ runId: R, profileId: P, tickets: 7, reason: '  עזרה באירוע ' })
    expect(typeof call.requestId).toBe('string')
    expect(x.ticketTable).toHaveBeenCalledTimes(2) // reloaded after the grant
  })
  it('a failed grant keeps the form and the same request id, so a retry cannot double-give', async () => {
    const grant = vi.fn(async () => { throw new Error('network') })
    const x = { ticketTable: vi.fn(async () => table), grantTickets: grant } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveOwner c={camp} x={x} />)
    const set = (el: Element, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) }
    await act(async () => { set(h.querySelector('select')!, P) })
    await act(async () => { set(h.querySelector('input[placeholder*="עזרה"]')!, 'עזרה') })
    const btn = () => [...h.querySelectorAll('button')].find((b) => b.textContent?.includes('מתן כרטיסים')) as HTMLButtonElement
    await act(async () => { btn().click() }); await flush()
    await act(async () => { btn().click() }); await flush()
    expect(grant).toHaveBeenCalledTimes(2)
    const ids = grant.mock.calls.map((c) => (c as unknown as [string, { requestId: string }])[1].requestId)
    expect(ids[0]).toBe(ids[1])
    expect((h.querySelector('input[placeholder*="עזרה"]') as HTMLInputElement).value).toBe('עזרה')
  })
  it('no active run: no table, no form, no request', async () => {
    const x = { ticketTable: vi.fn(), grantTickets: vi.fn() } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveOwner c={{ ...camp, runId: undefined } as Campaign} x={x} />)
    expect(h.textContent).toContain('ריצה פעילה')
    expect(h.querySelector('select')).toBeNull()
    expect(x.ticketTable).not.toHaveBeenCalled()
  })
})
