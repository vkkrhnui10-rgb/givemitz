import { describe, expect, it } from 'vitest'
import { createLiveExtras } from '../src/api/live/extras'
import { ForbiddenError, UnavailableError, UncertainError, RejectedError } from '../src/api/contracts'

const C = '11111111-1111-4111-8111-111111111111', P = '33333333-3333-4333-8333-333333333333', R = '22222222-2222-4222-8222-222222222222', Q = '55555555-5555-4555-8555-555555555555'
const counts = { enabled: true, mode: 'both', round: 1, books_done: 0, read: 3, reading: 1, free: 146 }
function mk(reply: (b: Record<string, unknown>) => { status: number; data: unknown }, own: (a: string, b: unknown) => unknown = () => ({})) {
  const sent: Record<string, unknown>[] = []
  const x = createLiveExtras({
    owner: async (_k, _id, action, body) => own(action, body),
    transport: async (b) => { sent.push(b); return reply(b) as { status: number; data: any } },
    findProfile: (_c, pid) => (pid === P ? { runId: R, profileId: P, deviceToken: 'a'.repeat(64) } : null),
  })
  return { x, sent }
}

describe('live extras client (R73/R74/R75)', () => {
  it('sends the device credential of this profile only, and maps the answer', async () => {
    const { x, sent } = mk(() => ({ status: 200, data: { ...counts, mine: 7, my_pending: 2, free_chapters: [1, 2] } }))
    const m = await x.tehillimMine(C, P)
    expect(m).toEqual({ enabled: true, mode: 'both', round: 1, booksDone: 0, read: 3, reading: 1, free: 146, mine: 7, myPending: 2, freeChapters: [1, 2] })
    expect(sent[0]).toMatchObject({ action: 'participant-tehillim-state', campaign_id: C, run_id: R, profile_id: P })
    await expect(x.tehillimMine(C, Q)).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('a server without the routes is "not connected", never a failure; a bad answer is uncertain', async () => {
    await expect(mk(() => ({ status: 409, data: { code: 'MODULE_LOCKED' } })).x.wheelSpin(C, P)).rejects.toBeInstanceOf(UnavailableError)
    await expect(mk(() => ({ status: 400, data: {} })).x.wheelSpin(C, P)).rejects.toBeInstanceOf(UnavailableError)
    await expect(mk(() => ({ status: 200, data: { slice: 99 } })).x.wheelSpin(C, P)).rejects.toBeInstanceOf(UncertainError)
    await expect(mk(() => ({ status: 409, data: { code: 'TAKEN' } })).x.tehillimBook(C, P, [1])).rejects.toMatchObject({ code: 'TAKEN' })
  })
  it('checks input before sending', async () => {
    const { x, sent } = mk(() => ({ status: 200, data: {} }))
    await expect(x.tehillimDone(C, P, 151)).rejects.toBeInstanceOf(RejectedError)
    await expect(x.tehillimBook(C, P, [2, 2])).rejects.toBeInstanceOf(RejectedError)
    await expect(x.wheelSave(C, { enabled: true, slices: [{ label: 'a', points: 5 }] })).rejects.toBeInstanceOf(RejectedError)
    expect(sent).toHaveLength(0)
  })
  it('owner calls map the database view', async () => {
    const { x } = mk(() => ({ status: 200, data: {} }), (a) => (a === 'admin-wheel-get' ? { enabled: true, slices: [{ label: 'x', points: 5 }, { label: 'y', points: 0 }], spun_today: 4 } : { configured: true, ...counts, pending: [{ id: Q, name: 'נועה', chapters: [5], at: null }] }))
    expect(await x.wheelOwner(C)).toEqual({ enabled: true, slices: [{ label: 'x', points: 5 }, { label: 'y', points: 0 }], spunToday: 4 })
    const t = await x.tehillimOwner(C)
    expect('pending' in t && t.pending[0]).toEqual({ id: Q, name: 'נועה', chapters: [5], at: null })
  })
})

describe('live tickets client (R78)', () => {
  const mine = { daily: 1, tasks: 3, manager: 5, total: 9, counts_in_final: true, final_tickets: 9, final_pool: 20, chance_pct: 45, grants: [{ tickets: 5, reason: 'עזרה', at: '2026-12-19T10:00:00Z' }] }
  it('maps my tickets by source and rejects a malformed answer', async () => {
    const { x, sent } = mk(() => ({ status: 200, data: mine }))
    expect(await x.myTickets(C, P)).toEqual({ daily: 1, tasks: 3, manager: 5, total: 9, countsInFinal: true, finalTickets: 9, finalPool: 20, chancePct: 45, grants: [{ tickets: 5, reason: 'עזרה', at: '2026-12-19T10:00:00Z' }], wins: [] })
    expect((await mk(() => ({ status: 200, data: { ...mine, wins: [{ prize: 'אופניים', day: null }] } })).x.myTickets(C, P)).wins).toEqual([{ prize: 'אופניים', day: null }])
    expect(sent[0]).toMatchObject({ action: 'participant-tickets', profile_id: P })
    await expect(mk(() => ({ status: 200, data: { ...mine, total: -1 } })).x.myTickets(C, P)).rejects.toBeInstanceOf(UncertainError)
    await expect(mk(() => ({ status: 200, data: { ...mine, counts_in_final: 'yes' } })).x.myTickets(C, P)).rejects.toBeInstanceOf(UncertainError)
  })
  it('manager table: search is trimmed and capped, rows are mapped', async () => {
    const seen: unknown[] = []
    const row = { profile_id: P, name: 'נועה', daily: 1, tasks: 2, manager: 3, total: 6 }
    const { x } = mk(() => ({ status: 200, data: {} }), (a, b) => { seen.push([a, b]); return { people: 1, tickets: 6, counts_in_final: false, rows: [row] } })
    expect(await x.ticketTable(C, R, '  ' + 'א'.repeat(50))).toEqual({ people: 1, tickets: 6, countsInFinal: false, rows: [{ profileId: P, name: 'נועה', daily: 1, tasks: 2, manager: 3, total: 6 }] })
    expect(seen[0]).toEqual(['admin-tickets', { run_id: R, q: 'א'.repeat(40) }])
    await x.ticketTable(C, R)
    expect(seen[1]).toEqual(['admin-tickets', { run_id: R }])
  })
  it('grant: checks input before sending, sends once, and maps the answer', async () => {
    const seen: unknown[] = []
    const { x } = mk(() => ({ status: 200, data: {} }), (a, b) => { seen.push([a, b]); return { tickets: 5, manual_total: 5, already_granted: false } })
    const ok = { runId: R, profileId: P, tickets: 5, reason: ' עזרה ', requestId: Q }
    for (const bad of [{ tickets: 0 }, { tickets: 101 }, { tickets: 1.5 }, { reason: '   ' }, { reason: 'א'.repeat(121) }, { profileId: 'x' }, { requestId: 'x' }])
      await expect(x.grantTickets(C, { ...ok, ...bad })).rejects.toBeInstanceOf(RejectedError)
    expect(seen).toHaveLength(0)
    expect(await x.grantTickets(C, ok)).toEqual({ tickets: 5, manualTotal: 5, alreadyGranted: false })
    expect(seen).toEqual([['admin-tickets-grant', { run_id: R, profile_id: P, request_id: Q, tickets: 5, reason: 'עזרה' }]])
  })
})
