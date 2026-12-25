/**
 * ws-fix-app R2 (D6): useParticipant().report(taskId, { id, before }) — the photo upload runs first with the report's
 * own id, and a failed upload queues nothing. Demo campaign (no network, api mocked); the demo simulates the photo flow.
 * jsdom only, no browser.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Report } from '../src/domain/app'

let history: Report[] = []
const submit = vi.fn(async (r: Report, _more?: string[]) => ({ ...r, status: 'pending' as const }))
vi.mock('../src/api', async (orig) => {
  const real = await orig<typeof import('../src/api')>()
  return {
    ...real,
    api: {
      ...real.api,
      reports: { ...real.api.reports, submit: (r: Report, more?: string[]) => submit(r, more), forProfile: async () => history },
      profiles: { ...real.api.profiles, register: async (_c: string, p: unknown) => p },
    },
  }
})
const { useParticipant } = await import('../src/features/participant/useParticipant')

const RID = '00000000-0000-4000-8000-0000000000e9'
const camp = { id: 'demo-opts', slug: 'demo-opts', name: 'x', demo: true, tasks: [{ id: 't1', title: 'משימה', points: 10 }], groups: [] } as unknown as Campaign

let root: Root | null = null
let el: HTMLDivElement
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; el?.remove(); localStorage.clear(); submit.mockClear() })

function mount() {
  const ref: { me: ReturnType<typeof useParticipant> | null } = { me: null }
  function H() { ref.me = useParticipant(camp); return null }
  el = document.createElement('div'); document.body.append(el)
  root = createRoot(el)
  act(() => root!.render(<H />))
  return ref
}

describe('report with options', () => {
  it('before() runs first with the fixed id; the report is sent with that same id; the demo simulates the photo flow (proofReady)', async () => {
    const ref = mount()
    expect(ref.me!.proofReady).toBe(true)
    await act(async () => { await ref.me!.createProfile('דנה') })
    const order: string[] = []
    submit.mockImplementationOnce(async (r: Report) => { order.push('submit:' + r.id); return { ...r, status: 'pending' as const } })
    let out: Report | null = null
    await act(async () => { out = await ref.me!.report('t1', { id: RID, before: async (id) => { order.push('before:' + id) } }) })
    expect(order).toEqual(['before:' + RID, 'submit:' + RID])
    expect(out!.id).toBe(RID)
  })
  it('a failing before() rejects and queues nothing', async () => {
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('דנה') })
    await act(async () => { await expect(ref.me!.report('t1', { before: async () => { throw new Error('upload unsure') } })).rejects.toThrow('upload unsure') })
    expect(submit).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem('givemitz:outbox:demo-opts') ?? '[]')).toEqual([])
  })
  it('five chapters in one tap: five reports, the first call carries the ids of the others; what the server refused is not counted', async () => {
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('דנה') })
    let i = 0
    submit.mockImplementation(async (r: Report) => ({ ...r, status: ++i === 5 ? 'rejected' : 'approved' }) as never)
    let out: { done: number; r: Report } | null = null
    await act(async () => { out = await ref.me!.reportMany('t1', 5) })
    expect(submit).toHaveBeenCalledTimes(5)
    expect(submit.mock.calls[0][1]).toEqual(submit.mock.calls.slice(1).map((x) => x[0].id))
    expect(new Set(submit.mock.calls.map((x) => x[0].id)).size).toBe(5)
    expect(out!.done).toBe(4)
    expect(out!.r.points).toBe(40)
  })
  it('after a reload a waiting report is worth the points of its task, and an approved one what the server gave', async () => {
    history = [{ id: 'h1', campaignId: 'demo-opts', taskId: 't1', profileId: 'p', profileName: 'דנה', createdAt: 1, points: 0, status: 'pending' }, { id: 'h2', campaignId: 'demo-opts', taskId: 't1', profileId: 'p', profileName: 'דנה', createdAt: 2, points: 20, status: 'approved' }] as unknown as Report[]
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('דנה') })
    await act(async () => { await ref.me!.refresh() })
    expect(ref.me!.waiting).toBe(10)
    expect(ref.me!.approved).toBe(20)
    history = []
  })
})
