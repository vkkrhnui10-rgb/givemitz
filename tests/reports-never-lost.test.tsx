/** A report is lost only if the server refused it: not because two were sent together, not because of another tab or a blocked storage. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLiveAdapter } from '../src/api/live/liveAdapter'
import { UncertainError } from '../src/api/contracts'
import { readStore, saveProfile } from '../src/api/live/credentials'
import { useParticipant } from '../src/features/participant/useParticipant'
import type { Campaign, Report } from '../src/domain/app'
import { U } from './helpers/quizView'

const mem = () => { const m = new Map<string, string>(); return { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: () => null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, v) } } as Storage }
const report = (k: number) => ({ id: U(k), campaignId: U(1), taskId: U(30), profileId: U(9), profileName: 'ד', createdAt: 1, points: 1, status: 'queued' }) as Report
function adapter(net: { down: boolean }) {
  const local = mem(), landed: string[] = []
  saveProfile(U(1), { profileId: U(9), runId: U(2), deviceToken: 'a'.repeat(64), recoveryKey: 'x', name: 'ד', color: 'sky' }, local)
  const fetchImpl = (async (_u: string, i: RequestInit) => {
    const b = JSON.parse(String(i.body)) as { reports: { client_request_id: string }[] }
    await new Promise((r) => setTimeout(r, 10))
    if (net.down) return new Response('{}', { status: 503 })
    landed.push(...b.reports.map((r) => r.client_request_id))
    return new Response(JSON.stringify({ results: b.reports.map((r) => ({ client_request_id: r.client_request_id, status: 'accepted', submission_id: U(77) })) }), { status: 200 })
  }) as unknown as typeof fetch
  const api = createLiveAdapter({ projectUrl: 'https://abcdefghijklmnop.supabase.co/', publishableKey: 'sb_publishable_test_key_123', turnstileSiteKey: null, publicOrigin: null, accepted: {} } as never, { fetchImpl, local, tab: mem(), session: { read: async () => null } as never })
  return { api, landed }
}

describe('sending', () => {
  it('two reports in the same moment both arrive', async () => {
    const { api, landed } = adapter({ down: false })
    const all = await Promise.all([api.reports.submit(report(11)), api.reports.submit(report(12)), api.reports.submit(report(13))])
    expect(all.map((r) => r.status)).toEqual(['pending', 'pending', 'pending']); expect(landed).toEqual([U(11), U(12), U(13)])
  })
  it('a long time without a connection: more than the queue can hold still waits, and everything arrives once', async () => {
    const net = { down: true }, { api, landed } = adapter(net), ids = Array.from({ length: 23 }, (_, i) => 100 + i)
    for (const k of ids) await expect(api.reports.submit(report(k))).rejects.toBeInstanceOf(UncertainError)
    net.down = false
    for (const k of ids) expect((await api.reports.submit(report(k))).status).toBe('pending')
    expect([...landed].sort()).toEqual(ids.map(U))
  })
})

describe('on this device', () => {
  const camp = { id: 'demo-x', slug: 'x', name: 'x', demo: true, tasks: ['t1', 't2'].map((id) => ({ id, title: id, points: 1 })), groups: [] } as unknown as Campaign
  const tab = () => { const o = {} as { me: ReturnType<typeof useParticipant> }; const H = () => { o.me = useParticipant(camp); return null }; const r = createRoot(document.createElement('div')); act(() => r.render(<H />)); return { o, close: () => act(() => r.unmount()) } }
  const stored = () => (JSON.parse(localStorage.getItem('givemitz:outbox:demo-x') ?? '[]') as Report[]).map((x) => x.taskId)
  const online = (v: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v })
  beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); online(true) })
  const start = () => localStorage.setItem('givemitz:device:demo-x', JSON.stringify({ profiles: [{ id: 'p', name: 'n', color: 'sky', restoreCode: '' }], activeId: 'p' }))

  it('two open tabs keep each other\'s reports, and show them', async () => {
    start(); online(false); const a = tab(), b = tab()
    await act(async () => { await a.o.me.report('t1') }); await act(async () => { await b.o.me.report('t2') })
    expect(stored()).toEqual(['t1', 't2'])
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'givemitz:outbox:demo-x' })) })
    expect(a.o.me.mine).toHaveLength(2)
    a.close(); b.close(); expect(stored()).toEqual(['t1', 't2'])
  })
  it('a storage that refuses to write: the report waits on the page', async () => {
    start(); online(false); const a = tab()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    await act(async () => { await a.o.me.report('t1') }); await act(async () => { await a.o.me.report('t2') })
    expect(a.o.me.mine.map((r) => r.status)).toEqual(['queued', 'queued'])
    vi.restoreAllMocks(); await act(async () => { await a.o.me.report('t1') }); expect(stored()).toHaveLength(3); a.close()
  })
  it('a browser that blocks storage opens the page', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError') })
    expect(readStore(U(1))).toEqual({ v: 1, profiles: [] })
    saveProfile(U(1), { profileId: U(9), runId: U(2), deviceToken: 'a'.repeat(64), recoveryKey: 'x', name: 'ד', color: 'sky' })
    expect(readStore(U(1)).activeId).toBe(U(9))
  })
})
