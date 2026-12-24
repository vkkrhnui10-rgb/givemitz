import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useAsync, type Async } from '../src/lib/useAsync'
import { readAgainSoon, useQuietRefresh } from '../src/lib/useQuietRefresh'

/** e2e-stack F-1b-03 / F-1b-04: an open dashboard never re-read its pending reports or numbers. */
const hidden = (v: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => v })

async function mount(el: React.ReactElement) {
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => { root.render(el) })
  return root
}

describe('useAsync.refresh', () => {
  it('reads again in the background: no loading state, new data shown, old data kept on failure', async () => {
    let n = 0, fail = false
    const seen: Async<number>[] = []
    function C() { const a = useAsync(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve(++n)), []); seen.push(a); return null }
    await mount(<C />)
    expect(seen.at(-1)!.data).toBe(1)
    const before = seen.length
    await act(async () => { seen.at(-1)!.refresh() })
    expect(seen.slice(before).some((s) => s.loading)).toBe(false)
    expect(seen.at(-1)!.data).toBe(2)
    fail = true
    await act(async () => { seen.at(-1)!.refresh() })
    expect(seen.at(-1)!.data).toBe(2)
    expect(seen.at(-1)!.error).toBe(null)
  })
  it('drops a background read that started before the inputs changed', async () => {
    let release: (v: string) => void = () => {}
    const seen: Async<string>[] = []
    function C({ id }: { id: string }) { const a = useAsync(() => (id === 'a' ? new Promise<string>((r) => { release = r }) : Promise.resolve('b')), [id]); seen.push(a); return null }
    const root = await mount(<C id="a" />)
    await act(async () => { release('a1') })
    let late: (v: string) => void = () => {}
    await act(async () => { seen.at(-1)!.refresh(); late = release })
    await act(async () => { root.render(<C id="b" />) })
    await act(async () => { late('stale a') })
    expect(seen.at(-1)!.data).toBe('b')
  })
})

describe('useQuietRefresh and readAgainSoon', () => {
  beforeEach(() => { vi.useFakeTimers(); hidden(false) })
  afterEach(() => { vi.useRealTimers(); hidden(false) })
  it('runs every read on the interval while the tab is visible, not while hidden, and once when it comes back', async () => {
    const a = vi.fn(), b = vi.fn()
    function C() { useQuietRefresh([a, b], 30_000); return null }
    const root = await mount(<C />)
    await act(async () => { vi.advanceTimersByTime(30_000) })
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1])
    hidden(true)
    await act(async () => { vi.advanceTimersByTime(90_000) })
    expect(a).toHaveBeenCalledTimes(1)
    hidden(false)
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(a).toHaveBeenCalledTimes(2)
    await act(async () => { root.unmount() })
    await act(async () => { vi.advanceTimersByTime(120_000) })
    expect(a).toHaveBeenCalledTimes(2)
  })
  it('reads again a few times after a write', () => {
    const r = vi.fn()
    readAgainSoon(r)
    vi.advanceTimersByTime(2499); expect(r).toHaveBeenCalledTimes(0)
    vi.advanceTimersByTime(1); expect(r).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(30_000); expect(r).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(65_000); expect(r).toHaveBeenCalledTimes(4)
    expect(() => readAgainSoon(undefined)).not.toThrow()
  })
  it('a second write restarts the schedule instead of adding four more reads', () => {
    const r = vi.fn()
    readAgainSoon(r)
    vi.advanceTimersByTime(2000)
    readAgainSoon(r)
    vi.advanceTimersByTime(95_000)
    expect(r).toHaveBeenCalledTimes(4)
  })
  it('a background read after the screen closed is not sent', async () => {
    const read = vi.fn(() => Promise.resolve(1))
    let a: Async<number> | undefined
    function C() { a = useAsync(read, []); return null }
    const root = await mount(<C />)
    expect(read).toHaveBeenCalledTimes(1)
    await act(async () => { root.unmount() })
    a!.refresh()
    expect(read).toHaveBeenCalledTimes(1)
  })
})

describe('snapshot reads after an organiser write skip the browser copy for a while', () => {
  it('asks the server again (no-cache) inside the window, and uses the normal cache outside it', async () => {
    const { revalidateSnapshots, revalidating } = await import('../src/api/live/snapshotFreshness')
    const seen: (RequestCache | undefined)[] = []
    let t = 1_000_000
    const net = revalidating(async (_i, init) => { seen.push(init?.cache); return new Response('{}') }, () => t)
    await net('https://x.supabase.co/a.json', { cache: 'default' })
    revalidateSnapshots(120_000, t)
    await net('https://x.supabase.co/a.json', { cache: 'default' })
    t += 120_001
    await net('https://x.supabase.co/a.json', { cache: 'default' })
    expect(seen).toEqual(['default', 'no-cache', 'default'])
  })
})
