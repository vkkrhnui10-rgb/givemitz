import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProductRuntime } from 'gm/integration/product-runtime.mjs'
import { abortSignalAny, installPolyfills } from '../src/lib/polyfills'

/**
 * Task 5 part 2: Safari before 17.4 (every iPhone on iOS 16, and iOS 17.0-17.3), Chrome before 116 and Firefox before 124
 * have no AbortSignal.any. The vendored runtime calls it on every request that carries a signal: a participant's report,
 * history and progress, and every signed-in workspace call. The app is built for Safari 16.4, so it must supply it.
 */
const real = (AbortSignal as unknown as { any?: unknown }).any
afterEach(() => { (AbortSignal as unknown as { any?: unknown }).any = real; vi.unstubAllGlobals() })

function participantHistory() {
  const fetchImpl = vi.fn(async (_u: string, o: { signal?: AbortSignal }) => {
    expect(o.signal).toBeInstanceOf(AbortSignal)
    return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const rt = createProductRuntime({ projectUrl: 'https://gmtest00000000000000.supabase.co', publishableKey: 'sb_publishable_test', readSession: async () => null, confirmExport: async () => false, fetchImpl, visibility: undefined })
  const p = rt.openParticipant({ campaignId: '11111111-1111-4111-8111-111111111111', runId: '22222222-2222-4222-8222-222222222222', profileId: '33333333-3333-4333-8333-333333333333', deviceToken: 'a'.repeat(64) })
  return { call: () => p.history(), fetchImpl }
}

describe('AbortSignal.any where the browser lacks it', () => {
  it('without it, a participant call through the runtime fails before reaching the server (the iOS 16 bug)', async () => {
    delete (AbortSignal as unknown as { any?: unknown }).any
    const { call, fetchImpl } = participantHistory()
    await expect(call()).rejects.toThrow(/any/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it('with the polyfill, the same call reaches the server', async () => {
    delete (AbortSignal as unknown as { any?: unknown }).any
    installPolyfills()
    const { call, fetchImpl } = participantHistory()
    const err = await call().then(() => null, (e: Error) => e)
    expect(String(err)).not.toMatch(/any/) // (this fake server's answer is not a real history page; reaching it is the point)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  it('aborts when any of the signals aborts, with its reason, and at once if one already has', () => {
    const a = new AbortController(), b = new AbortController()
    const s = abortSignalAny([a.signal, b.signal])
    expect(s.aborted).toBe(false)
    b.abort('timeout')
    expect(s.aborted).toBe(true)
    expect(s.reason).toBe('timeout')
    a.abort('late') // no effect after the first
    expect(s.reason).toBe('timeout')
    const c = new AbortController(); c.abort('first')
    expect(abortSignalAny([new AbortController().signal, c.signal]).reason).toBe('first')
  })
  it('leaves a browser that has it alone', () => {
    const own = vi.fn()
    const g = { AbortSignal: { any: own } }
    installPolyfills(g as never)
    expect(g.AbortSignal.any).toBe(own)
  })
})
