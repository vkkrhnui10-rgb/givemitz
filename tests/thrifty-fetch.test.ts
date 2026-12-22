import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OFF_MS, REUSE_MS, thriftyFetch } from '../src/api/live/thriftyFetch'

const URL_ = 'https://x.supabase.co/functions/v1/campaign-api'
const post = (action: string, extra: object = {}) => ({ method: 'POST', body: JSON.stringify({ action, run_id: 'r', device_token: 'secret-token', ...extra }) })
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
    vi.useFakeTimers(); const net = vi.fn(async () => ok({ points: 5 })), f = thriftyFetch(net as never)
    await f(URL_, post('participant-progress')); vi.advanceTimersByTime(REUSE_MS + 1)
    await f(URL_, post('participant-progress')); expect(net).toHaveBeenCalledTimes(2)
    await f(URL_, post('submit-reports-batch')); await f(URL_, post('participant-progress')); expect(net).toHaveBeenCalledTimes(4)
  })
  it('a read that started before a write is never reused after it', async () => {
    let free: (r: Response) => void = () => {}
    const net = vi.fn().mockImplementationOnce(() => new Promise((r) => { free = r })).mockImplementation(async () => ok({ points: 9 })), f = thriftyFetch(net as never)
    const old = f(URL_, post('participant-progress')); await f(URL_, post('submit-reports-batch')); free(ok({ points: 1 })); await old
    expect(await (await f(URL_, post('participant-progress'))).json()).toEqual({ points: 9 })
  })
  it('remembers an add-on that is off, for this tab, without keeping any personal detail', async () => {
    const net = vi.fn(async () => ok({ enabled: false })); await thriftyFetch(net as never)(URL_, post('participant-wheel-state'))
    expect(await (await thriftyFetch(net as never)(URL_, post('participant-wheel-state'))).json()).toEqual({ enabled: false }) // a reload
    expect(net).toHaveBeenCalledTimes(1); expect(JSON.stringify({ ...sessionStorage })).not.toContain('secret-token')
    vi.useFakeTimers({ now: Date.now() + OFF_MS + 1 }); await thriftyFetch(net as never)(URL_, post('participant-wheel-state')); expect(net).toHaveBeenCalledTimes(2)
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
})
