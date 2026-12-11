/**
 * ws-infra (R62): a 429 from the Edge abuse guard reaches the person as a Hebrew text with the wait from Retry-After,
 * is never shown as "uncertain" (nothing was written), and keeps the enrollment key so a later retry stays idempotent.
 */
import { describe, expect, it, vi } from 'vitest'
import { createLiveAdapter } from '../src/api/live/liveAdapter'
import { RateLimitedError, RejectedError, retryAfterSeconds } from '../src/api/contracts'
import { errorText, rateLimitedText } from '../src/lib/errors'

const URL_ = 'https://abcdefghijklmnop.supabase.co/'
const KEY = 'sb_publishable_test_key_123'
const CAMPAIGN = '00000000-0000-4000-8000-000000000010', RUN = '00000000-0000-4000-8000-000000000011'
class Mem implements Storage {
  m = new Map<string, string>(); get length() { return this.m.size }; clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }; key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }; setItem(k: string, v: string) { this.m.set(k, String(v)) }
}
function harness(handler: (b: Record<string, any>) => Response) {
  const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init: RequestInit = {}) => handler(JSON.parse(String(init.body ?? '{}')))) as unknown as typeof fetch
  const local = new Mem(), tab = new Mem()
  const api = createLiveAdapter({ projectUrl: URL_, publishableKey: KEY, turnstileSiteKey: '0x4AAAAAAAtestsitekey', publicOrigin: null, accepted: { autoApproval: false, results: false } }, {
    fetchImpl, local, tab, session: { read: async () => null } as any,
  })
  return { api, tab }
}
const json = (d: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', ...h } })

describe('rate limited (R62)', () => {
  it('Hebrew text names the wait in seconds or minutes, and says nothing was saved', () => {
    expect(rateLimitedText(0)).toBe(errorText(new RejectedError('RATE_LIMITED')))
    expect(rateLimitedText(1)).toContain('בעוד שנייה')
    expect(rateLimitedText(17)).toContain('בעוד 17 שניות')
    expect(rateLimitedText(60)).toContain('בעוד דקה')
    expect(rateLimitedText(61)).toContain('בעוד שתי דקות')
    expect(rateLimitedText(600)).toContain('בעוד 10 דקות')
    expect(errorText(new RateLimitedError(30))).toContain('שום דבר לא נשמר')
    expect(new RateLimitedError(99999).retryAfterSeconds).toBe(3600)
    expect(new RateLimitedError(Number.NaN).retryAfterSeconds).toBe(0)
    expect(new RateLimitedError(5)).toBeInstanceOf(RejectedError)
  })
  it('Retry-After: seconds or an HTTP date', () => {
    expect(retryAfterSeconds('42')).toBe(42)
    expect(retryAfterSeconds(null)).toBe(0)
    expect(retryAfterSeconds('soon')).toBe(0)
    expect(retryAfterSeconds(new Date(Date.parse('2026-12-11T10:01:00Z')).toUTCString(), Date.parse('2026-12-11T10:00:00Z'))).toBe(60)
  })
  it('join refused by the guard: RateLimitedError with the wait, not "uncertain"; the same enrollment key is kept for later', async () => {
    const keys: string[] = []
    let n = 0
    const h = harness((b) => {
      if (b.action === 'public-get') return json({ campaign_id: CAMPAIGN, run: { id: RUN } })
      keys.push(b.enrollment_key)
      if (++n === 1) return json({ code: 'RATE_LIMITED', error: 'x' }, 429, { 'retry-after': '25' })
      return json({ profile_id: '00000000-0000-4000-8000-000000000013', device_token: 'a'.repeat(64), run_id: RUN, recovery_key: 'x', replayed: false }, 201)
    })
    const p = { id: 'x', name: 'נועה', color: 'spark' as const, restoreCode: '' }
    const e = await h.api.profiles.register(CAMPAIGN, p, { challenge: 'c1' }).catch((x) => x)
    expect(e).toBeInstanceOf(RateLimitedError)
    expect((e as RateLimitedError).retryAfterSeconds).toBe(25)
    expect(errorText(e)).toContain('בעוד 25 שניות')
    await h.api.profiles.register(CAMPAIGN, p, { challenge: 'c2' })
    expect(keys[1]).toBe(keys[0])
  })
  it('restore refused by the guard: RateLimitedError (not "code not found", not uncertain)', async () => {
    const h = harness(() => json({ code: 'RATE_LIMITED' }, 429, { 'retry-after': '120' }))
    const e = await h.api.profiles.restore(CAMPAIGN, '00000000-0000-4000-8000-000000000013.' + 'b'.repeat(64)).catch((x) => x)
    expect(e).toBeInstanceOf(RateLimitedError)
    expect(errorText(e)).toContain('בעוד שתי דקות')
  })
})
