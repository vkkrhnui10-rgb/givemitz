import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFF_MS, REUSE_MS, TOGETHER_MS, thriftyFetch } from '../src/api/live/thriftyFetch'

const URL_ = 'https://x.supabase.co/functions/v1/campaign-api'
const post = (action: string, extra: object = {}) => ({ method: 'POST', body: JSON.stringify({ action, run_id: 'r', device_token: 'secret-token', ...extra }) })
const gone = () => new Promise((r) => setTimeout(r, TOGETHER_MS + 8)) // the read has left
const ok = (x: unknown, status = 200, headers = {}) => new Response(JSON.stringify(x), { status, headers })
beforeEach(() => { sessionStorage.clear(); vi.useRealTimers() })

describe('thriftyFetch', () => {
  it('one call for the same read asked twice at once or soon after; another person is another call', async () => {
    const net = vi.fn(async () => ok({ points: 5 })), f = thriftyFetch(net as never)
    const [a, b] = await Promise.all([f(URL_, post('participant-progress')), f(URL_, post('participant-progress'))])
    expect([await a.json(), await b.json()]).toEqual([{ points: 5 }, { points: 5 }])
    await f(URL_, post('participant-progress')); expect(net).toHaveBeenCalledTimes(1)
    await f(URL_, post('participant-progress', { device_token: 'other' })); expect(net).toHaveBeenCalledTimes(2)
  })
  it('asks again after the reuse time, and at once after any write', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); const net = vi.fn(async () => ok({ points: 5 })), f = thriftyFetch(net as never)
    await f(URL_, post('participant-progress')); vi.advanceTimersByTime(REUSE_MS + 1)
    await f(URL_, post('participant-progress')); expect(net).toHaveBeenCalledTimes(2)
    await f(URL_, post('submit-reports-batch')); await f(URL_, post('participant-progress')); expect(net).toHaveBeenCalledTimes(4)
  })
  it('a read that started before a write is never reused after it', async () => {
    let free: (r: Response) => void = () => {}
    const net = vi.fn().mockImplementationOnce(() => new Promise((r) => { free = r })).mockImplementation(async () => ok({ points: 9 })), f = thriftyFetch(net as never)
    const old = f(URL_, post('participant-progress')); await gone(); await f(URL_, post('submit-reports-batch')); free(ok({ points: 1 })); await old
    expect(await (await f(URL_, post('participant-progress'))).json()).toEqual({ points: 9 })
  })
  it('remembers an add-on that is off, for this tab, without keeping any personal detail', async () => {
    const net = vi.fn(async () => ok({ enabled: false })); await thriftyFetch(net as never)(URL_, post('participant-wheel-state'))
    expect(await (await thriftyFetch(net as never)(URL_, post('participant-wheel-state'))).json()).toEqual({ enabled: false }) // a reload
    expect(net).toHaveBeenCalledTimes(1); expect(JSON.stringify({ ...sessionStorage })).not.toContain('secret-token')
    vi.useFakeTimers({ now: Date.now() + OFF_MS + 1, toFake: ['Date'] }); await thriftyFetch(net as never)(URL_, post('participant-wheel-state')); expect(net).toHaveBeenCalledTimes(2)
  })
  it('forgets "off" when settings change, never keeps an error, and passes the wait time on', async () => {
    const net = vi.fn(async (_u: string, i: RequestInit) => (String(i.body).includes('wheel') ? ok({ enabled: false }) : ok({ code: 'RATE' }, 429, { 'retry-after': '7' }))), f = thriftyFetch(net as never)
    await f(URL_, post('participant-wheel-state')); await f(URL_, post('admin-wheel-save-x')); await f(URL_, post('participant-wheel-state')); expect(net).toHaveBeenCalledTimes(3)
    const r = await f(URL_, post('participant-progress')); expect([r.status, r.headers.get('retry-after')]).toEqual([429, '7'])
    await f(URL_, post('participant-progress')); expect(net).toHaveBeenCalledTimes(5)
  })
  it('a caller that gave up does not take the other one down', async () => {
    const net = vi.fn().mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new DOMException('x', 'AbortError')), 5))).mockImplementation(async () => ok({ points: 5 })), f = thriftyFetch(net as never)
    const a = f(URL_, post('participant-progress')).catch(() => 'gone'), b = f(URL_, post('participant-progress'))
    expect(await a).toBe('gone'); expect(await (await b).json()).toEqual({ points: 5 })
  })
  it('leaves files, other services and quiz reads alone', async () => {
    const net = vi.fn(async () => ok({ v: 1 })), f = thriftyFetch(net as never)
    for (let i = 0; i < 2; i++) { await f('https://x.supabase.co/storage/v1/object/public/a.json'); await f(URL_, post('participant-live-state')) }
    expect(net).toHaveBeenCalledTimes(4)
  })
  it('different reads of the same moment are one call, and each gets its own answer', async () => {
    const net = vi.fn(async (_u: string, i: RequestInit) => { const b = JSON.parse(String(i.body)); return ok({ results: b.calls.map((c: { action: string }) => (c.action === 'participant-wheel-state' ? { status: 409, retry: null, body: '{"code":"MODULE_LOCKED"}' } : { status: 200, retry: null, body: JSON.stringify({ of: c.action }) })) }) }), f = thriftyFetch(net as never)
    const [a, b, c] = await Promise.all(['participant-progress', 'participant-wheel-state', 'participant-boxes'].map((x) => f(URL_, post(x))))
    expect(net).toHaveBeenCalledTimes(1); expect(JSON.parse(String(net.mock.calls[0][1].body)).action).toBe('read-bundle')
    expect([await a.json(), b.status, await c.json()]).toEqual([{ of: 'participant-progress' }, 409, { of: 'participant-boxes' }])
  })
  it('a server that does not know bundles gets the reads one by one, and is not asked for a bundle again in this tab', async () => {
    const net = vi.fn(async (_u: string, i: RequestInit) => (String(i.body).includes('read-bundle') ? ok({ error: 'Unsupported action' }, 400) : ok({ v: 1 }))), f = thriftyFetch(net as never)
    const r = await Promise.all([f(URL_, post('participant-progress')), f(URL_, post('participant-boxes'))]); expect(r.map((x) => x.status)).toEqual([200, 200]); expect(net).toHaveBeenCalledTimes(3)
    await Promise.all([f(URL_, post('participant-missions')), f(URL_, post('participant-tickets'))]); expect(net).toHaveBeenCalledTimes(5)
  })
  it('one read that gives up does not end the shared call; more than twelve reads are two calls and none is lost', async () => {
    const net = vi.fn(async (_u: string, i: RequestInit) => { await new Promise((r) => setTimeout(r, 30)); i.signal?.throwIfAborted(); const b = JSON.parse(String(i.body)); return b.calls ? ok({ results: b.calls.map(() => ({ status: 200, retry: null, body: '{"v":1}' })) }) : ok({ v: 1 }) }), f = thriftyFetch(net as never)
    const stop = new AbortController(), a = f(URL_, { ...post('participant-progress'), signal: stop.signal }).catch(() => 'gone'), rest = Array.from({ length: 13 }, (_, i) => f(URL_, post('participant-boxes', { n: i })))
    await gone(); stop.abort(); expect(await a).toBe('gone')
    expect((await Promise.all(rest)).every((r) => r.status === 200)).toBe(true); expect(net).toHaveBeenCalledTimes(2)
  })
})
