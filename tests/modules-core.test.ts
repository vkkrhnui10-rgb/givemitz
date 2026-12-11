/** R52–R54 modules: parsers, gates, pure rules and the live ModulesApi against a fake campaign-api (no network). */
import { describe, expect, it, vi } from 'vitest'
import { adminModuleFields, createLiveModules, dailyChallengeFrom, publicModuleFields } from '../src/api/live/modules'
import { fromSnapshotV2 } from '../src/api/live/mappers'
import { boardName, capsOf, clockText, DEMO_CAPS, flashState, modulesOf, quizChoices, todaysChallenge, withModules } from '../src/domain/modules'
import { flashInputError, quizInputError } from '../src/api/modules'
import { RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import type { Campaign, Task } from '../src/domain/app'

const CID = '00000000-0000-4000-8000-0000000000c1'
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'
const PID = '00000000-0000-4000-8000-0000000000b1'
const RUN = '00000000-0000-4000-8000-0000000000d1'
const NOW = Date.parse('2026-12-11T12:00:00.000Z')

const task = (p: Partial<Task> = {}): Task => ({ id: T1, kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'manual', active: true, ...p })
const camp = (p: Partial<Campaign> & { modules?: unknown } = {}): Campaign => ({
  id: CID, slug: 'abcdef', name: 'ק', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [task(), task({ id: T2, title: 'שנייה', special: true })], groups: [], competition: 'none',
  startsAt: '2026-12-10T00:00:00.000Z', durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 }, createdAt: '', demo: false, ...p,
} as Campaign)

describe('parsers (owner record / public snapshot)', () => {
  it('owner capabilities: present only after R54; raffles and wheel always false', () => {
    expect(adminModuleFields({ name: 'x' })).toEqual({})
    const m = adminModuleFields({ capabilities: { daily_challenge: true, flash_tasks: true, quiz: 'yes', reward_shop: true, raffles: true, wheel: true }, daily_challenge_enabled: false, reward_shop_enabled: true }).modules!
    expect(m.caps).toEqual({ dailyChallenge: true, flashTasks: true, quiz: false, rewardShop: true, raffles: false, wheel: false, studioHistory: false })
    expect(adminModuleFields({ capabilities: { studio_history_v1: true } }).modules!.caps!.studioHistory).toBe(true)
    expect(m.dailyChallengeOn).toBe(false)
    expect(m.rewardShop).toBe(true)
  })
  it('public daily challenge: null = off, malformed = not reported, bad days dropped', () => {
    expect(dailyChallengeFrom(null)).toBeNull()
    expect(dailyChallengeFrom({ multiplier: 3, days: [] })).toBeUndefined()
    expect(dailyChallengeFrom('x')).toBeUndefined()
    const dc = dailyChallengeFrom({ multiplier: 2, days: [{ mission_id: T1.toUpperCase(), starts_at: '2026-12-11T00:00:00.000Z', ends_at: '2026-12-12T00:00:00.000Z' }, { mission_id: 'nope', starts_at: 'a', ends_at: 'b' }, { mission_id: T2, starts_at: '2026-12-12T00:00:00.000Z', ends_at: '2026-12-11T00:00:00.000Z' }] })
    expect(dc).toEqual({ multiplier: 2, days: [{ missionId: T1, startsAt: '2026-12-11T00:00:00.000Z', endsAt: '2026-12-12T00:00:00.000Z' }] })
    expect(publicModuleFields({ name: 'x' })).toEqual({})
    expect(publicModuleFields({ reward_shop: false, daily_challenge: null }).modules).toEqual({ rewardShop: false, dailyChallenge: null })
  })
  it('the public snapshot never carries a quiz key or proof detail into the client model', () => {
    const v = fromSnapshotV2({ slug: 'abcdef', generated_at: '2026-12-11T11:59:00.000Z', campaign: { id: CID, name: 'ק', status: 'LIVE', starts_at: '2026-12-10T00:00:00.000Z', end_at: '2026-12-13T00:00:00.000Z', name_privacy: 'hidden', reward_shop: true },
      missions: [{ id: T1, title: 'חידון', task_kind: 'quiz', repeat_mode: 'once', points_per_step: 30, quiz: true, proof_mode: 'NONE', field_schema: [{ id: 'answer', type: 'choice', options: ['א', 'ב'] }] }], totals: {}, groups: [], people: [], feed: [], modules: {} })
    const text = JSON.stringify(v)
    expect(text).not.toMatch(/correct|proof_path|sha256|storage/i)
    expect(quizChoices(v.campaign.tasks[0])).toEqual(['א', 'ב'])
  })
})

describe('pure rules', () => {
  it('capability gate: live needs the server caps, demo uses the demo set (no shop, no raffles/wheel)', () => {
    expect(capsOf(camp())).toBeUndefined()
    expect(capsOf(withModules(camp(), { caps: { ...DEMO_CAPS, quiz: true } }))?.quiz).toBe(true)
    expect(capsOf(camp({ demo: true }))).toEqual(DEMO_CAPS)
    expect(DEMO_CAPS.raffles || DEMO_CAPS.wheel || DEMO_CAPS.rewardShop).toBe(false)
  })
  it("today's challenge: live comes only from the server window; demo rotates special tasks", () => {
    expect(todaysChallenge(camp(), { demoOn: true, now: NOW })).toBeNull() // live, no field → nothing
    const live = withModules(camp(), { dailyChallenge: { multiplier: 2, days: [{ missionId: T2, startsAt: '2026-12-11T00:00:00.000Z', endsAt: '2026-12-12T00:00:00.000Z' }] } })
    expect(todaysChallenge(live, { demoOn: false, now: NOW })?.task.id).toBe(T2)
    expect(todaysChallenge(live, { demoOn: false, now: Date.parse('2026-12-12T00:00:00.000Z') })).toBeNull() // end is exclusive
    expect(todaysChallenge(withModules(camp(), { dailyChallenge: null }), { demoOn: true, now: NOW })).toBeNull()
    const demo = camp({ demo: true })
    expect(todaysChallenge(demo, { demoOn: false, now: NOW })).toBeNull()
    expect(todaysChallenge(demo, { demoOn: true, now: NOW })).toMatchObject({ task: { id: T2 }, demo: true, multiplier: 2 })
  })
  it('flash state: soon → open (countdown) → closed', () => {
    const t = task({ scheduledFrom: '2026-12-11T12:30:00.000Z', availableUntil: '2026-12-11T13:00:00.000Z' })
    expect(flashState(task(), NOW).kind).toBe('none')
    expect(flashState(t, NOW).kind).toBe('soon')
    const open = flashState(t, Date.parse('2026-12-11T12:45:30.000Z'))
    expect(open).toMatchObject({ kind: 'open', left: 14.5 * 60_000 })
    expect(clockText((open as { left: number }).left)).toBe('14:30')
    expect(flashState(t, Date.parse('2026-12-11T13:00:00.000Z')).kind).toBe('closed')
    expect(clockText(-5)).toBe('00:00')
  })
  it('board names follow privacy: hidden → nothing, initials → initials only', () => {
    expect(boardName('יוסף כהן', 'hidden')).toBeNull()
    expect(boardName('יוסף כהן', undefined)).toBeNull()
    expect(boardName('יוסף כהן', 'initials')).toBe('י. כ.')
    expect(boardName('י.', 'initials')).toBe('י.')
    expect(boardName('יוסף כהן', 'full')).toBe('יוסף כהן')
    expect(boardName('', 'full')).toBeNull()
  })
  it('input rules match the server limits', () => {
    expect(quizInputError(['א'], 'א')).toMatch(/2/)
    expect(quizInputError(['א', 'א'], 'א')).toMatch(/זהות/)
    expect(quizInputError(['א', '<b>'], 'א')).toMatch(/</)
    expect(quizInputError(['א', 'ב'], 'ג')).toMatch(/נכונה/)
    expect(quizInputError(['א', 'ב'], 'ב')).toBeNull()
    expect(flashInputError(null, '2026-12-11T11:00:00.000Z', NOW)).toMatch(/עברה/)
    expect(flashInputError('2026-12-11T14:00:00.000Z', '2026-12-11T13:00:00.000Z', NOW)).toMatch(/אחרי/)
    expect(flashInputError(null, '2026-12-19T13:00:00.000Z', NOW)).toMatch(/7/)
    expect(flashInputError(null, '2026-12-11T13:00:00.000Z', NOW)).toBeNull()
  })
})

function fakeDeps(over: Partial<Parameters<typeof createLiveModules>[0]> = {}) {
  const store = new Map<string, string>()
  const local = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage
  const deps = {
    owner: vi.fn(async () => ({})),
    workspace: vi.fn(async () => ({})),
    missionVersion: vi.fn(async () => 3),
    invalidate: vi.fn(),
    transport: vi.fn(async () => ({ status: 200, data: {} })),
    findProfile: vi.fn(() => ({ runId: RUN, profileId: PID, deviceToken: 'a'.repeat(64) })),
    local,
    ...over,
  }
  return { deps, store, m: createLiveModules(deps as any) }
}

describe('live ModulesApi (fake campaign-api)', () => {
  it('daily challenge: sends {on}, invalidates the owner cache; R54 missing → unavailable, never success', async () => {
    const { deps, m } = fakeDeps({ owner: vi.fn(async () => ({ daily_challenge_enabled: true, changed: true })) })
    expect(await m.setDailyChallenge(CID, true)).toEqual({ on: true, changed: true })
    expect(deps.owner).toHaveBeenCalledWith('write', CID, 'admin-set-daily-challenge', { on: true })
    expect(deps.invalidate).toHaveBeenCalledWith(CID)
    const locked = fakeDeps({ owner: vi.fn(async () => { throw new RejectedError('MODULE_LOCKED') }) })
    await expect(locked.m.setDailyChallenge(CID, true)).rejects.toBeInstanceOf(UnavailableError)
    const bad = fakeDeps({ owner: vi.fn(async () => ({ ok: true })) })
    await expect(bad.m.setDailyChallenge(CID, true)).rejects.toBeInstanceOf(UncertainError)
  })
  it('flash window: uses the cached mission version; refuses a bad window before sending', async () => {
    const ends = new Date(Date.now() + 3600_000).toISOString()
    const { deps, m } = fakeDeps({ owner: vi.fn(async () => ({ mission_id: T1, version: 4, scheduled_from: null, available_until: ends, changed: true })) })
    expect(await m.flashWindow(CID, T1, { startsAt: null, endsAt: ends })).toEqual({ scheduledFrom: null, availableUntil: ends, changed: true })
    expect(deps.owner).toHaveBeenCalledWith('write', CID, 'admin-flash-window', { mission_id: T1, expected_version: 3, starts_at: null, ends_at: ends })
    await expect(m.flashWindow(CID, T1, { startsAt: null, endsAt: new Date(Date.now() - 1000).toISOString() })).rejects.toMatchObject({ code: 'INVALID_FLASH_WINDOW' })
    expect(deps.owner).toHaveBeenCalledTimes(1)
  })
  it('quiz key: read/save shapes; the owner sees the key, nothing else does', async () => {
    const reply = { quiz: { mission_id: T1, configured: true, options: ['א', 'ב'], correct: 'ב', version: 5, locked: false, changed: true } }
    const { deps, m } = fakeDeps({ owner: vi.fn(async () => reply) })
    expect(await m.quizRead(CID, T1)).toEqual({ configured: true, options: ['א', 'ב'], correct: 'ב', version: 5, locked: false })
    await m.quizSave(CID, T1, { options: [' א', 'ב '], correct: 'ב', version: 4 })
    expect(deps.owner).toHaveBeenLastCalledWith('write', CID, 'admin-quiz', { op: 'save', mission_id: T1, expected_version: 4, options: ['א', 'ב'], correct: 'ב' })
    await expect(m.quizSave(CID, T1, { options: ['א', 'ב'], correct: 'ג', version: 4 })).rejects.toMatchObject({ code: 'INVALID_QUIZ' })
  })
  it('quiz answer: same request id on an explicit retry; the result never names the correct answer', async () => {
    const calls: any[] = []
    let fail = true
    const { m } = fakeDeps({ transport: vi.fn(async (b: any) => { calls.push(b); if (fail) throw new TypeError('network'); return { status: 200, data: { submission_id: T2, correct: false, status: 'REJECTED', points: 0, replayed: true } } }) })
    await expect(m.answerQuiz(CID, PID, T1, 'א')).rejects.toBeInstanceOf(UncertainError)
    fail = false
    const r = await m.answerQuiz(CID, PID, T1, 'א')
    expect(calls[0].client_request_id).toBe(calls[1].client_request_id)
    expect(calls[1]).toMatchObject({ action: 'participant-quiz-answer', campaign_id: CID, run_id: RUN, mission_id: T1, profile_id: PID, answer: 'א' })
    expect(r).toEqual({ correct: false, status: 'rejected', points: 0, replayed: true })
    expect(JSON.stringify(r)).not.toMatch(/ב/)
    expect(m.quizAnswered(CID, PID, T1)).toEqual({ correct: false })
  })
  it('quiz answer: second attempt → refused (one answer); module not applied → unavailable', async () => {
    const once = fakeDeps({ transport: vi.fn(async () => ({ status: 409, data: { code: 'DAILY_LIMIT_REACHED' } })) })
    await expect(once.m.answerQuiz(CID, PID, T1, 'ב')).rejects.toMatchObject({ code: 'DAILY_LIMIT_REACHED' })
    const locked = fakeDeps({ transport: vi.fn(async () => ({ status: 409, data: { code: 'MODULE_LOCKED' } })) })
    await expect(locked.m.answerQuiz(CID, PID, T1, 'ב')).rejects.toBeInstanceOf(UnavailableError)
  })
  it('reward shop view: maps the vendored participant view; buy reuses its request id on retry', async () => {
    const view = { campaign_id: CID, run_id: RUN, profile_id: PID, enabled: true, can_buy: true, wallet: { earned: 50, spent: 10, available: 40, deficit: 0 }, items: [{ id: T2, name: 'כובע', description: '', points: 30, stock: 3, active: true, version: 2, available: 3 }], orders: [] }
    const bodies: any[] = []
    const { m } = fakeDeps({ transport: vi.fn(async (b: any) => { bodies.push(b); if (b.action === 'participant-shop-view') return { status: 200, data: view }; return { status: 503, data: {} } }) })
    const v = await m.shopView!(CID, PID)
    expect(v.wallet).toEqual({ earned: 50, spent: 10, available: 40, deficit: 0 })
    expect(v.items[0]).toMatchObject({ id: T2, name: 'כובע', points: 30, available: 3, version: 2 })
    await expect(m.shopBuy!(CID, PID, { id: T2, version: 2 })).rejects.toBeInstanceOf(UncertainError)
    await expect(m.shopBuy!(CID, PID, { id: T2, version: 2 })).rejects.toBeInstanceOf(UncertainError)
    const buys = bodies.filter((b) => b.action === 'participant-shop-buy')
    expect(buys).toHaveLength(2)
    expect(buys[0].request_id).toBe(buys[1].request_id)
    expect(buys[0].confirmed).toBe(true)
  })
  it('modulesOf reads the field the integrator adds to Campaign', () => {
    expect(modulesOf(camp())).toBeUndefined()
    expect(modulesOf(withModules(camp(), { rewardShop: true }))).toEqual({ rewardShop: true })
  })
})

describe('routed modules (live build entry point)', () => {
  it('waits for the live adapter; quizAnswered reads device storage without waiting; no adapter module → unavailable', async () => {
    const { routedModules } = await import('../src/api/routedModules')
    const { quizDoneKey } = await import('../src/api/moduleKeys')
    const store = new Map<string, string>([[quizDoneKey(CID, PID, T1), JSON.stringify({ correct: true })]])
    const local = { getItem: (k: string) => store.get(k) ?? null } as unknown as Storage
    const inner = { setDailyChallenge: vi.fn(async () => ({ on: true, changed: true })) }
    const r = routedModules(Promise.resolve({ modules: inner as any }), () => local)
    expect(r.quizAnswered(CID, PID, T1)).toEqual({ correct: true })
    expect(await r.setDailyChallenge(CID, true)).toEqual({ on: true, changed: true })
    const none = routedModules(Promise.resolve({}), () => local)
    await expect(none.quizRead(CID, T1)).rejects.toBeInstanceOf(UnavailableError)
  })
})
