/**
 * ws-participant: the offline report queue. A report made offline (or whose answer was lost) stays in this device's
 * queue with its ORIGINAL id and is replayed when the connection returns (and on load), for demo and live campaigns.
 * The fake server keeps one report per id (like submissions' unique (run, profile, client_request_id)), so a replay
 * never creates a second report, and points are counted from the server's approved reports only. jsdom, api mocked.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Report } from '../src/domain/app'
import { NetworkError, UncertainError } from '../src/api/contracts'

const S = vi.hoisted(() => ({ store: new Map<string, Report>(), calls: [] as string[], down: false, lostAnswer: false }))
vi.mock('../src/api', async (orig) => {
  const real = await orig<typeof import('../src/api')>()
  const submit = async (r: Report) => {
    S.calls.push(r.id)
    if (S.down) throw new NetworkError()
    const had = S.store.get(r.id)
    const saved = had ?? { ...r, status: 'approved' as const }
    S.store.set(r.id, saved)
    if (S.lostAnswer) { S.lostAnswer = false; throw new UncertainError() } // landed, but the answer never came back
    return saved
  }
  return { ...real, api: { ...real.api, reports: { ...real.api.reports, submit, forProfile: async (_c: string, pid: string) => [...S.store.values()].filter((r) => r.profileId === pid) }, profiles: { ...real.api.profiles, register: async (_c: string, p: unknown) => p } } }
})
const { useParticipant } = await import('../src/features/participant/useParticipant')

const camp = { id: 'demo-offline', slug: 'demo-offline', name: 'x', demo: true, tasks: [{ id: 't1', title: 'משימה', points: 10 }], groups: [] } as unknown as Campaign
let root: Root | null = null
let el: HTMLDivElement
const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v })
const flushAll = () => act(() => new Promise((r) => setTimeout(r, 30)))
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; el?.remove(); localStorage.clear(); S.store.clear(); S.calls.length = 0; S.down = false; S.lostAnswer = false; setOnline(true) })

function mount() {
  const ref: { me: ReturnType<typeof useParticipant> | null } = { me: null }
  function H() { ref.me = useParticipant(camp); return null }
  el = document.createElement('div'); document.body.append(el)
  root = createRoot(el)
  act(() => root!.render(<H />))
  return ref
}

describe('offline report queue (replay with the same id, no lost report, no double points)', () => {
  it('offline: queued with its id, nothing sent; back online: replayed once with the SAME id', async () => {
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('דנה') })
    setOnline(false)
    let r: Report | null = null
    await act(async () => { r = await ref.me!.report('t1') })
    expect(r!.status).toBe('queued')
    expect(S.calls).toEqual([])
    expect(ref.me!.mine.map((x) => x.status)).toEqual(['queued'])
    expect(JSON.parse(localStorage.getItem('givemitz:outbox:demo-offline')!)).toHaveLength(1) // survives a reload
    setOnline(true)
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await flushAll()
    expect(S.calls).toEqual([r!.id])
    expect(S.store.size).toBe(1)
    expect(ref.me!.mine.map((x) => x.status)).toEqual(['approved'])
    expect(ref.me!.approved).toBe(10)
    expect(JSON.parse(localStorage.getItem('givemitz:outbox:demo-offline')!)).toEqual([])
  })
  it('the answer was lost after the server saved it: the replay carries the same id and the server keeps ONE report (points once)', async () => {
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('נועם') })
    S.lostAnswer = true
    let r: Report | null = null
    await act(async () => { r = await ref.me!.report('t1') })
    expect(r!.status).toBe('queued')
    expect(S.store.size).toBe(1) // it did land
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await flushAll()
    await act(async () => { await ref.me!.retry() }) // an explicit retry too: still the same report
    expect(new Set(S.calls)).toEqual(new Set([r!.id]))
    expect(S.store.size).toBe(1)
    await act(async () => { await ref.me!.refresh() })
    expect(ref.me!.approved).toBe(10)
  })
  it('a report queued before a reload is replayed on load with its id', async () => {
    const queued: Report = { id: '00000000-0000-4000-8000-0000000000f1', campaignId: 'demo-offline', taskId: 't1', profileId: 'p1', profileName: 'דנה', createdAt: Date.now() - 60_000, points: 10, status: 'queued' }
    localStorage.setItem('givemitz:outbox:demo-offline', JSON.stringify([queued]))
    localStorage.setItem('givemitz:device:demo-offline', JSON.stringify({ profiles: [{ id: 'p1', name: 'דנה', color: 'sky', restoreCode: 'AAA' }], activeId: 'p1' }))
    mount()
    await flushAll()
    expect(S.calls).toEqual([queued.id])
    expect(S.store.get(queued.id)?.status).toBe('approved')
  })
  it('still offline during a replay: stays queued (never "failed"), nothing lost', async () => {
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('רוני') })
    S.down = true
    await act(async () => { await ref.me!.report('t1') })
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await flushAll()
    expect(ref.me!.mine.map((x) => x.status)).toEqual(['queued'])
    S.down = false
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await flushAll()
    expect(ref.me!.mine.map((x) => x.status)).toEqual(['approved'])
    expect(S.store.size).toBe(1)
  })
})
