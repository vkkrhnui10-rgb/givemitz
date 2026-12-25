/**
 * "יום בחיי קמפיין" (סבב 2): רכזת הזמינה את אותו מדריך לשני שבטים. השרת שומר לכל אדם שורה אחת בצוות של קמפיין,
 * ולכן ההזמנה השנייה החליפה את הראשונה בשקט, ושבט אחד נשאר בלי מדריך. הטופס מזהיר עכשיו כבר כשמקלידים את הכתובת.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign } from '../src/domain/app'
import { pendingInviteFor } from '../src/domain/team'

const G1 = '00000000-0000-4000-8000-0000000000e1', G2 = '00000000-0000-4000-8000-0000000000e2'
const camp = { id: '00000000-0000-4000-8000-0000000000c1', slug: 'snif', name: 'סניף', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [],
  groups: [{ id: G1, name: 'שבט הרוח', color: 'sky' }, { id: G2, name: 'שבט האדמה', color: 'sun' }], competition: 'group', durationHours: 72, state: 'active',
  entitlement: { plan: 'free', maxParticipants: 10, hours: 72 }, createdAt: '', demo: false } as unknown as Campaign
let root: Root | null = null
const tick = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; document.documentElement.dir = 'rtl' })
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = '' })

describe('team invite: a second invite to the same email', () => {
  it('pendingInviteFor matches the email whatever its case and spaces, and nothing for a new one', () => {
    const inv = [{ email: 'ron@example.com', role: 'guide' as const, groupId: G1 }]
    expect(pendingInviteFor('  Ron@Example.com ', inv)).toBe(inv[0])
    expect(pendingInviteFor('dana@example.com', inv)).toBeNull()
    expect(pendingInviteFor('', inv)).toBeNull()
  })
  it('the form warns, with the role and tribe of the waiting invite, as soon as the email is typed', async () => {
    const { api } = await import('../src/api')
    vi.spyOn(api.team, 'list').mockResolvedValue({ staff: [{ userId: 'u1', role: 'guide', groupId: G2, permissions: ['read', 'review'], active: true, email: 'gil@example.com' }], invites: [{ id: 'i1', email: 'ron@example.com', role: 'guide', groupId: G1, expiresAt: new Date(Date.now() + 864e5).toISOString() }] })
    const { Ctx } = await import('../src/pages/dashboard/ctx')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { TeamPanel } = await import('../src/pages/dashboard/parts/TeamPanel')
    const host = document.createElement('div'); document.body.append(host)
    root = createRoot(host)
    await act(async () => { root!.render(<ToastProvider><Ctx.Provider value={{ c: camp } as any}><TeamPanel /></Ctx.Provider></ToastProvider>) })
    await tick()
    const input = document.querySelector<HTMLInputElement>('input[type="email"]')!
    const type = async (v: string) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await act(async () => { set.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })) })
    }
    await type('dana@example.com')
    expect(document.body.textContent).not.toContain('כבר מחכה הזמנה')
    await type('RON@example.com')
    expect(document.body.textContent).toContain('לכתובת הזו כבר מחכה הזמנה: מדריך/ה של קבוצה · שבט הרוח')
    expect(document.body.textContent).toContain('היא תחליף את הקודמת')
    await type('gil@example.com')
    expect(document.body.textContent).toContain('הכתובת הזו כבר בצוות: מדריך/ה של קבוצה · שבט האדמה')
  })
})
