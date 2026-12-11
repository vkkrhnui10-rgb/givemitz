/** Wiring of R54 modules into the shared files (requests/ws-modules.md W2-R1..R5). Add with those diffs. */
import { describe, expect, it } from 'vitest'
import { campaignFromAdmin, fromSnapshotV2 } from '../src/api/live/mappers'
import { modulesOf } from '../src/domain/modules'
import { errorText } from '../src/lib/errors'
import { RejectedError, UnavailableError } from '../src/api/contracts'

const CID = '00000000-0000-4000-8000-0000000000c1'
const T1 = '00000000-0000-4000-8000-0000000000a1'
describe('R54 module wiring', () => {
  it('owner record and public snapshot carry Campaign.modules; absent fields stay absent', () => {
    const o = campaignFromAdmin({ id: CID, name: 'x', capabilities: { daily_challenge: true, flash_tasks: true, quiz: true, reward_shop: false, raffles: false, wheel: false }, daily_challenge_enabled: true, reward_shop_enabled: false })
    expect(modulesOf(o)).toEqual({ caps: { dailyChallenge: true, flashTasks: true, quiz: true, rewardShop: false, raffles: false, wheel: false, studioHistory: false }, dailyChallengeOn: true, rewardShop: false })
    expect(modulesOf(campaignFromAdmin({ id: CID, name: 'x' }))).toBeUndefined()
    const p = fromSnapshotV2({ slug: 'abcdef', generated_at: '2026-12-11T12:00:00.000Z', campaign: { id: CID, name: 'x', status: 'LIVE', reward_shop: true, daily_challenge: { multiplier: 2, days: [{ mission_id: T1, starts_at: '2026-12-11T00:00:00.000Z', ends_at: '2026-12-12T00:00:00.000Z' }] } }, missions: [], totals: {}, groups: [], people: [], feed: [], modules: {} })
    expect(modulesOf(p.campaign)).toEqual({ rewardShop: true, dailyChallenge: { multiplier: 2, days: [{ missionId: T1, startsAt: '2026-12-11T00:00:00.000Z', endsAt: '2026-12-12T00:00:00.000Z' }] } })
    expect(modulesOf(fromSnapshotV2({ campaign: { id: CID }, missions: [] }).campaign)).toBeUndefined()
  })
  it('module error codes have their own Hebrew text in errors.ts', () => {
    const generic = errorText(new RejectedError('__none__'))
    for (const c of ['INVALID_FLASH_WINDOW', 'INVALID_QUIZ', 'VERSION_CONFLICT', 'CONFLICT', 'QUIZ_LOCKED', 'INVALID_INPUT', 'RATE_LIMITED']) expect(errorText(new RejectedError(c))).not.toBe(generic)
    expect(errorText(new UnavailableError('MODULE_NOT_CONNECTED'))).not.toBe(errorText(new UnavailableError('__none__')))
  })
})

// ---- live adapter end to end with a mocked fetch (same harness style as tests/live-adapter.test.ts) ----
import { vi } from 'vitest'
import { createLiveAdapter } from '../src/api/live/liveAdapter'
import { saveProfile } from '../src/api/live/credentials'

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const USER = U(1), SESSION = U(2), CAMPAIGN = U(10), RUN = U(11), MISSION = U(12), PROFILE = U(13)
class Mem implements Storage { m = new Map<string, string>(); get length() { return this.m.size } clear() { this.m.clear() } getItem(k: string) { return this.m.get(k) ?? null } key(i: number) { return [...this.m.keys()][i] ?? null } removeItem(k: string) { this.m.delete(k) } setItem(k: string, v: string) { this.m.set(k, String(v)) } }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

function harness(handlers: Record<string, (b: Record<string, any>) => Response>) {
  const calls: Record<string, any>[] = []
  const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : {}
    calls.push(body)
    const h = handlers[body.action]
    return h ? h(body) : json({ error: 'unexpected ' + body.action }, 400)
  }) as unknown as typeof fetch
  const local = new Mem(), tab = new Mem()
  const api = createLiveAdapter({ projectUrl: 'https://abcdefghijklmnop.supabase.co/', publishableKey: 'sb_publishable_test_key_123', turnstileSiteKey: null, publicOrigin: null, accepted: {} }, {
    fetchImpl, local, tab,
    session: { read: async () => ({ userId: USER, sessionId: SESSION, accessToken: 'h.p.s', email: 'a@b.co', emailVerified: true, name: 'x' }), signInWithGoogle: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn(), signOut: vi.fn() } as any,
  })
  return { api, calls, local }
}
const owner = {
  'get-admin-campaign': () => json({ campaign: { id: CAMPAIGN, slug: 'tribes-war-2026', name: 'x', status: 'LIVE', version: 3, entitlement: { run_id: RUN }, capabilities: { daily_challenge: true, flash_tasks: true, quiz: true, reward_shop: false, raffles: false, wheel: false }, daily_challenge_enabled: false } }),
  'admin-mission-catalog': () => json({ catalog: { campaign_id: CAMPAIGN, missions: [{ id: MISSION, title: 'm', points_per_step: 5, verify_mode: 'MANUAL', is_active: true, version: 7, task_kind: 'custom', repeat_mode: 'UNLIMITED' }] } }),
  'admin-get-story': () => json({ story: {} }),
}

describe('live adapter exposes the modules API (wired)', () => {
  it('owner: capabilities on the owner record; flash window sends the cached mission version; MODULE_LOCKED → not connected', async () => {
    const ends = new Date(Date.now() + 3600_000).toISOString()
    const h = harness({ ...owner, 'admin-flash-window': (b) => json({ mission_id: b.mission_id, version: 8, scheduled_from: null, available_until: ends, changed: true }), 'admin-set-daily-challenge': () => json({ code: 'MODULE_LOCKED' }, 409) })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    expect(modulesOf(c)?.caps?.quiz).toBe(true)
    const r = await h.api.modules!.flashWindow(CAMPAIGN, MISSION, { startsAt: null, endsAt: ends })
    expect(r.availableUntil).toBe(ends)
    expect(h.calls.find((x) => x.action === 'admin-flash-window')).toMatchObject({ campaign_id: CAMPAIGN, mission_id: MISSION, expected_version: 7, starts_at: null, ends_at: ends })
    await expect(h.api.modules!.setDailyChallenge(CAMPAIGN, true)).rejects.toBeInstanceOf(UnavailableError)
  })
  it('participant: quiz answer with the stored credential through the report transport', async () => {
    const h = harness({ 'participant-quiz-answer': (b) => json({ submission_id: U(30), correct: b.answer === 'ב', status: b.answer === 'ב' ? 'APPROVED' : 'REJECTED', points: b.answer === 'ב' ? 5 : 0, replayed: false }) })
    saveProfile(CAMPAIGN, { profileId: PROFILE, runId: RUN, deviceToken: 'a'.repeat(64), recoveryKey: 'k', name: 'n', color: 'sky' }, h.local)
    expect(await h.api.modules!.answerQuiz(CAMPAIGN, PROFILE, MISSION, 'ב')).toEqual({ correct: true, status: 'approved', points: 5, replayed: false })
    expect(h.calls[0]).toMatchObject({ action: 'participant-quiz-answer', campaign_id: CAMPAIGN, run_id: RUN, profile_id: PROFILE, mission_id: MISSION, answer: 'ב' })
    expect(h.api.modules!.quizAnswered(CAMPAIGN, PROFILE, MISSION)).toEqual({ correct: true })
  })
})
