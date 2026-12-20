/** R80: the guide/teacher ticket card, the owner switch, and the live client's checks (jsdom, fake API, no network). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui/kit'
import { StaffTickets } from '../src/features/raffle/StaffTickets'
import { TicketsLiveOwner } from '../src/features/raffle/TicketsLive'
import { createLiveExtras } from '../src/api/live/extras'
import { ForbiddenError, RejectedError, UncertainError } from '../src/api/contracts'
import type { ExtrasApi, StaffTicketView, TicketTable } from '../src/api/extras'
import type { Campaign } from '../src/domain/app'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const C = '11111111-1111-4111-8111-111111111111', R = '22222222-2222-4222-8222-222222222222', P = '33333333-3333-4333-8333-333333333333', P2 = '44444444-4444-4444-8444-444444444444', G = '66666666-6666-4666-8666-666666666666', Q = '55555555-5555-4555-8555-555555555555'
const view: StaffTicketView = { enabled: true, groupId: G, givenToday: 4, leftToday: 26, perStudentDay: 5, perGrant: 5, rows: [{ profileId: P, name: 'נועה', manual: 7, mineToday: 2 }, { profileId: P2, name: 'דוד', manual: 0, mineToday: 5 }] }
let root: Root | null = null, host: HTMLElement | null = null
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
async function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<ToastProvider>{el}</ToastProvider>) }); await flush(); return host }
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; root = null; host = null })
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click() }); await flush() }
const byText = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(t))

describe('StaffTickets (guide / teacher)', () => {
  it('shows what is left today, one row per person, and blocks a person who already got 5 today', async () => {
    const x = { staffTickets: vi.fn(async () => view) } as unknown as ExtrasApi
    const h = await mount(<StaffTickets campaignId={C} runId={R} x={x} />)
    expect(h.textContent).toContain('נשארו לך היום 26 כרטיסים')
    expect(h.textContent).toContain('7 כרטיסים מצוות הקמפיין')
    expect(h.textContent).toContain('ממך היום 2')
    expect((h.querySelector('[aria-label="לתת כרטיסים לדוד"]') as HTMLButtonElement).disabled).toBe(true)
    expect((h.querySelector('[aria-label="לתת כרטיסים לנועה"]') as HTMLButtonElement).disabled).toBe(false)
  })
  it('offers only what is left for that person, sends one request id, and a retry reuses it', async () => {
    const sent: { tickets: number; requestId: string; reason: string }[] = []
    let fail = true
    const x = { staffTickets: vi.fn(async () => view), staffGrant: vi.fn(async (_c: string, v: { tickets: number; requestId: string; reason: string }) => { sent.push(v); if (fail) { fail = false; throw new UncertainError() } return { tickets: v.tickets, leftToday: 23, alreadyGranted: false } }) } as unknown as ExtrasApi
    await mount(<StaffTickets campaignId={C} runId={R} x={x} />)
    await click(document.querySelector('[aria-label="לתת כרטיסים לנועה"]'))
    const sizes = [...document.querySelectorAll('.st__chips')[0].querySelectorAll('input')].length
    expect(sizes).toBe(3) // got 2 today from me: 3 left for her
    await click([...document.querySelectorAll('.st__chips')[0].querySelectorAll('input')][2])
    await click(byText('לתת 3 כרטיסים'))
    expect(document.body.textContent).toContain('לא בטוח שהפעולה נקלטה')
    await click(byText('לתת 3 כרטיסים'))
    expect(sent).toHaveLength(2); expect(sent[0].requestId).toBe(sent[1].requestId); expect(sent[0]).toMatchObject({ tickets: 3, reason: 'השתתפות פעילה' })
  })
  it('says the manager has not switched it on; renders nothing for someone without a group', async () => {
    const off = { staffTickets: vi.fn(async () => ({ ...view, enabled: false })) } as unknown as ExtrasApi
    expect((await mount(<StaffTickets campaignId={C} runId={R} x={off} />)).textContent).toContain('עוד לא הפעיל')
    act(() => root?.unmount()); document.body.innerHTML = ''
    const no = { staffTickets: vi.fn(async () => { throw new ForbiddenError() }) } as unknown as ExtrasApi
    expect((await mount(<StaffTickets campaignId={C} runId={R} x={no} />)).textContent).toBe('')
  })
})

describe('owner switch (TicketsLiveOwner)', () => {
  const table: TicketTable = { people: 0, tickets: 0, countsInFinal: false, rows: [] }
  it('shows the switch when the server answers, and saves it', async () => {
    const set = vi.fn(async (_c: string, v: boolean) => v)
    const x = { ticketTable: vi.fn(async () => table), staffTicketsOn: vi.fn(async () => false), setStaffTickets: set } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveOwner c={{ id: C, runId: R, demo: false } as unknown as Campaign} x={x} />)
    const sw = h.querySelector('[aria-label="מורים ומדריכים נותנים כרטיסים לקבוצה שלהם"]') as HTMLButtonElement
    expect(sw.getAttribute('aria-checked')).toBe('false')
    await click(sw)
    expect(set).toHaveBeenCalledWith(C, true); expect(sw.getAttribute('aria-checked')).toBe('true')
  })
  it('hides the switch before the server has the route', async () => {
    const x = { ticketTable: vi.fn(async () => table), staffTicketsOn: vi.fn(async () => { throw new RejectedError('MODULE_LOCKED') }) } as unknown as ExtrasApi
    const h = await mount(<TicketsLiveOwner c={{ id: C, runId: R, demo: false } as unknown as Campaign} x={x} />)
    expect(h.querySelector('[role="switch"]')).toBeNull()
  })
})

describe('live client (R80 routes)', () => {
  const mk = (own: (a: string, b: Record<string, unknown>) => unknown) => createLiveExtras({ owner: async (_k, _c, a, b) => own(a, b), transport: async () => ({ status: 500, data: {} }), findProfile: () => null })
  it('maps the staff view and refuses a bad answer', async () => {
    const x = mk(() => ({ enabled: true, group_id: G, given_today: 4, left_today: 26, per_student_day: 5, per_grant: 5, rows: [{ profile_id: P, name: 'נועה', manual: 7, mine_today: 2 }] }))
    expect(await x.staffTickets(C, R)).toEqual({ enabled: true, groupId: G, givenToday: 4, leftToday: 26, perStudentDay: 5, perGrant: 5, rows: [{ profileId: P, name: 'נועה', manual: 7, mineToday: 2 }] })
    await expect(mk(() => ({ enabled: true, group_id: 'x', rows: [] })).staffTickets(C, R)).rejects.toBeInstanceOf(UncertainError)
  })
  it('checks the grant before sending (1..5, reason), and sends the request id', async () => {
    const seen: Record<string, unknown>[] = []
    const x = mk((a, b) => { seen.push({ a, ...b }); return { grant_id: Q, tickets: 2, manual_total: 9, given_today: 6, left_today: 24, already_granted: false } })
    await expect(x.staffGrant(C, { runId: R, profileId: P, tickets: 6, reason: 'כן', requestId: Q })).rejects.toMatchObject({ code: 'INVALID_STAFF_GRANT' })
    await expect(x.staffGrant(C, { runId: R, profileId: P, tickets: 2, reason: '  ', requestId: Q })).rejects.toMatchObject({ code: 'INVALID_STAFF_GRANT' })
    expect(seen).toHaveLength(0)
    expect(await x.staffGrant(C, { runId: R, profileId: P, tickets: 2, reason: 'עזרה', requestId: Q })).toEqual({ tickets: 2, leftToday: 24, alreadyGranted: false })
    expect(seen[0]).toEqual({ a: 'staff-tickets-grant', run_id: R, profile_id: P, request_id: Q, tickets: 2, reason: 'עזרה' })
    expect(await mk(() => ({ enabled: true })).setStaffTickets(C, true)).toBe(true)
  })
})
